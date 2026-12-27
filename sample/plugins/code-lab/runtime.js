import * as THREE from 'three';
import { createCodeLabPhysics } from './physics.js';
import { createCodeLabAnimations } from './animations.js';

// Code Lab は実験環境なので、コードは本体スレッドでそのまま実行する。
// Worker やサンドボックスで囲わず、context / host / app / player / THREE /
// DOM へ直接触れるようにするのが仕様（本体側の安全設計とは分ける）。
// 共有されたコードは読み込むだけでは実行せず、実行ボタンでの明示実行だけが入口。

// 数値であることだけを確認する。範囲の上限・下限は付けない。
export const finiteNumber = (value, label) => {
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(label + ' must be a finite number');
  return n;
};
// 旧名。範囲引数は無視する（制約を外したため）。
export const clampNumber = (value, _min, _max, label) => finiteNumber(value, label);

export function createCodeLabRuntime({ THREE: three = THREE, group, roomGroup, player, hooks, host, context, app, scene, camera, uiHost, invalidate = () => {} }) {
  const ctx = context || host || app?.host || null;
  let running = false;
  let cancelled = false;
  let move = { forward: 0, right: 0 };
  let moveRemaining = 0;
  let moveResolve = null;
  let moveReject = null;
  let moveTimer = null;
  const finishMove = (error = null) => {
    if (moveTimer !== null) clearTimeout(moveTimer);
    moveTimer = null;
    move = { forward: 0, right: 0 };
    moveRemaining = 0;
    const settle = error ? moveReject : moveResolve;
    moveResolve = null;
    moveReject = null;
    settle?.(error || undefined);
  };
  const objects = new Set();
  const pressedKeys = new Set();
  const isEditorTarget = target => Boolean(target?.closest?.('.code-lab-hologram-editor') || target?.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target?.tagName));
  const onKeyDown = event => { if (!isEditorTarget(event.target)) { pressedKeys.add(event.code); pressedKeys.add(event.key); } };
  const onKeyUp = event => { pressedKeys.delete(event.code); pressedKeys.delete(event.key); };
  const onWindowBlur = () => pressedKeys.clear();
  globalThis.addEventListener?.('keydown', onKeyDown);
  globalThis.addEventListener?.('keyup', onKeyUp);
  globalThis.addEventListener?.('blur', onWindowBlur);
  const animations = createCodeLabAnimations({ finiteNumber, invalidate, hasObject: mesh => objects.has(mesh) });
  const { bodies, halfOf, vectorValue, stepPhysics, hasActiveBodies } = createCodeLabPhysics({ finiteNumber, invalidate });
  const offMove = hooks?.filter?.('input:move', (input) => moveRemaining > 0
    ? { forward: input.forward + move.forward, right: input.right + move.right }
    : input, { priority: -100 });
  const offTick = hooks?.on?.('simulation:tick', (dt) => {
    stepPhysics(dt);
    animations.update(dt);
    if (moveRemaining <= 0) return;
    const elapsed = Math.min(dt, 0.1);
    moveRemaining = moveRemaining <= elapsed + 1e-9 ? 0 : moveRemaining - elapsed;
    if (moveRemaining === 0) finishMove();
  }, { active: () => moveRemaining > 0 || animations.size > 0 || hasActiveBodies() });

  // 待つ時間に上限はない。0以下は即時。停止されたら reject する。
  const wait = (seconds = 1) => new Promise((resolve, reject) => {
    if (cancelled) return reject(new Error('Execution stopped'));
    const duration = finiteNumber(seconds, 'duration');
    if (duration <= 0) return resolve();
    moveRemaining = duration;
    moveResolve = resolve;
    moveReject = reject;
    // simulation tick が止まっていても待機自体は終わるようにする。
    moveTimer = setTimeout(() => finishMove(), duration * 1000);
  });
  const avatar = {
    // 本体への直接参照。player.group.position.set(...) など何でもできる。
    player,
    entity: player,
    group: player?.group,
    walk: async (seconds = 1) => { move = { forward: 1, right: 0 }; await wait(seconds); },
    strafe: async (seconds = 1, direction = 'right') => {
      if (!['left', 'right'].includes(direction)) throw new Error('direction must be left or right');
      move = { forward: 0, right: direction === 'right' ? 1 : -1 };
      await wait(seconds);
    },
    turn: async (degrees = 90) => {
      if (cancelled) throw new Error('Execution stopped');
      const angle = finiteNumber(degrees, 'degrees') * Math.PI / 180;
      // 瞬間移動だと向きが変わったことが分かりにくいので、少し時間をかけて回す。
      const from = player.group.rotation.y;
      const duration = Math.min(900, Math.max(120, Math.abs(degrees) / 270 * 1000));
      const startedAt = Date.now();
      await new Promise((resolve, reject) => {
        const step = () => {
          if (cancelled) return reject(new Error('Execution stopped'));
          const t = Math.min(1, (Date.now() - startedAt) / duration);
          player.group.rotation.y = from - angle * (1 - (1 - t) ** 3);
          invalidate();
          if (t < 1) setTimeout(step, 16);
          else resolve();
        };
        step();
      });
    },
    position: () => player.group.position.toArray(),
    // turn(degrees) と同じ符号・単位（度）。turn(90) すると90増える。
    // rotation.y は turn で減る向きなので符号を反転し、-180 < 値 <= 180 に収める。
    rotation: () => {
      let degrees = -player.group.rotation.y * 180 / Math.PI % 360;
      if (degrees > 180) degrees -= 360;
      if (degrees <= -180) degrees += 360;
      return degrees;
    },
    teleport: (x, y, z) => {
      if (x && typeof x === 'object') ({ x, y, z } = x);
      player.group.position.set(
        finiteNumber(x ?? player.group.position.x, 'x'),
        finiteNumber(y ?? player.group.position.y, 'y'),
        finiteNumber(z ?? player.group.position.z, 'z')
      );
      invalidate();
      return avatar.position();
    },
    setRotation: (degrees) => {
      player.group.rotation.y = -finiteNumber(degrees, 'degrees') * Math.PI / 180;
      invalidate();
      return avatar.rotation();
    }
  };
  avatar.setPosition = avatar.teleport;

  const wrapObject = (mesh, kind = 'custom') => {
    if (!bodies.has(mesh)) {
      bodies.set(mesh, {
        kind, vx: 0, vy: 0, vz: 0, spin: 0, sleeping: false,
        mass: 1, gravity: 1, restitution: 0.25, friction: 0.4,
        enabled: true, floor: true, force: { x: 0, y: 0, z: 0 }
      });
    }
    const handle = {
      // THREE.Mesh そのもの。geometry / material / position を直接触れる。
      mesh,
      object: mesh,
      get body() { return bodies.get(mesh); },
      physics: (options = {}) => {
        const body = bodies.get(mesh);
        if (!body) return false;
        for (const key of ['mass', 'gravity', 'restitution', 'friction']) {
          if (options[key] !== undefined) body[key] = finiteNumber(options[key], 'physics.' + key);
        }
        if (options.enabled !== undefined) body.enabled = Boolean(options.enabled);
        if (options.floor !== undefined) body.floor = Boolean(options.floor);
        body.sleeping = false;
        invalidate();
        return true;
      },
      applyForce: (value = {}) => {
        const body = bodies.get(mesh);
        if (!body) return false;
        const force = vectorValue(value, 'force');
        body.force.x += force.x; body.force.y += force.y; body.force.z += force.z;
        body.sleeping = false;
        invalidate();
        return true;
      },
      applyImpulse: (value = {}) => {
        const body = bodies.get(mesh);
        if (!body) return false;
        const impulse = vectorValue(value, 'impulse');
        if (body.mass !== 0) {
          body.vx += impulse.x / body.mass;
          body.vy += impulse.y / body.mass;
          body.vz += impulse.z / body.mass;
        }
        body.sleeping = false;
        invalidate();
        return true;
      },
      clearForce: () => {
        const body = bodies.get(mesh);
        if (!body) return false;
        body.force = { x: 0, y: 0, z: 0 };
        invalidate();
        return true;
      },
      velocity: (value) => {
        const body = bodies.get(mesh);
        if (!body) return null;
        if (value === undefined) return { x: body.vx, y: body.vy, z: body.vz };
        const velocity = vectorValue(value, 'velocity');
        body.vx = velocity.x; body.vy = velocity.y; body.vz = velocity.z;
        body.sleeping = false;
        invalidate();
        return true;
      },
      animate: (properties = {}, options = {}) => animations.animate(mesh, properties, options, bodies.get(mesh)),
      stopAnimation: () => animations.stop(mesh),
      move: (p = {}) => {
        const b = bodies.get(mesh); if (b) b.sleeping = false;
        mesh.position.x += finiteNumber(p.x ?? 0, 'x');
        mesh.position.y += finiteNumber(p.y ?? 0, 'y');
        mesh.position.z += finiteNumber(p.z ?? 0, 'z');
        invalidate();
        return handle;
      },
      setPosition: (p = {}) => {
        const b = bodies.get(mesh); if (b) b.sleeping = false;
        if (p.x !== undefined) mesh.position.x = finiteNumber(p.x, 'x');
        if (p.y !== undefined) mesh.position.y = finiteNumber(p.y, 'y');
        if (p.z !== undefined) mesh.position.z = finiteNumber(p.z, 'z');
        invalidate();
        return handle;
      },
      position: () => mesh.position.toArray(),
      rotate: (degrees = 0) => {
        mesh.rotation.y += finiteNumber(degrees, 'degrees') * Math.PI / 180;
        invalidate();
        return handle;
      },
      setRotation: (r = {}) => {
        if (typeof r === 'number') r = { y: r };
        for (const key of ['x', 'y', 'z']) {
          if (r[key] !== undefined) mesh.rotation[key] = finiteNumber(r[key], 'rotation.' + key) * Math.PI / 180;
        }
        invalidate();
        return handle;
      },
      scale: (value = 1) => {
        if (value && typeof value === 'object') {
          mesh.scale.set(
            finiteNumber(value.x ?? mesh.scale.x, 'scale.x'),
            finiteNumber(value.y ?? mesh.scale.y, 'scale.y'),
            finiteNumber(value.z ?? mesh.scale.z, 'scale.z')
          );
        } else mesh.scale.setScalar(finiteNumber(value, 'scale'));
        const b = bodies.get(mesh); if (b) b.sleeping = false;
        invalidate();
        return handle;
      },
      color: (value = 0x39d5ff) => { mesh.material?.color?.set(value); invalidate(); return handle; },
      opacity: (value = 1) => {
        if (!mesh.material) return handle;
        mesh.material.opacity = finiteNumber(value, 'opacity');
        mesh.material.transparent = mesh.material.opacity < 1;
        mesh.material.needsUpdate = true;
        invalidate();
        return handle;
      },
      emissive: (value = 0x000000, intensity = 1) => {
        mesh.material?.emissive?.set(value);
        if (mesh.material) mesh.material.emissiveIntensity = finiteNumber(intensity, 'emissive intensity');
        invalidate();
        return handle;
      },
      visible: (value = true) => { mesh.visible = Boolean(value); invalidate(); return handle; },
      remove: () => {
        if (!objects.has(mesh)) return false;
        handle.stopAnimation();
        mesh.parent?.remove(mesh);
        mesh.geometry?.dispose?.();
        const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const material of materials) material?.dispose?.();
        objects.delete(mesh);
        bodies.delete(mesh);
        invalidate();
        return true;
      }
    };
    return handle;
  };

  const createPrimitive = (kind, options = {}) => {
    const x = finiteNumber(options.x ?? 0, 'x');
    const y = finiteNumber(options.y ?? 0.5, 'y');
    const z = finiteNumber(options.z ?? -2, 'z');
    const size = finiteNumber(options.size ?? 1, 'size');
    const geometryFactories = {
      box: () => new three.BoxGeometry(
        finiteNumber(options.width ?? 0.65 * size, 'width'),
        finiteNumber(options.height ?? 0.65 * size, 'height'),
        finiteNumber(options.depth ?? 0.65 * size, 'depth')),
      sphere: () => new three.SphereGeometry(finiteNumber(options.radius ?? 0.35 * size, 'radius'), 20, 14),
      cylinder: () => new three.CylinderGeometry(
        finiteNumber(options.radiusTop ?? options.radius ?? 0.35 * size, 'radiusTop'),
        finiteNumber(options.radiusBottom ?? options.radius ?? 0.35 * size, 'radiusBottom'),
        finiteNumber(options.height ?? 0.7 * size, 'height'), 20),
      cone: () => new three.ConeGeometry(
        finiteNumber(options.radius ?? 0.4 * size, 'radius'),
        finiteNumber(options.height ?? 0.8 * size, 'height'), 20),
      torus: () => new three.TorusGeometry(
        finiteNumber(options.radius ?? 0.35 * size, 'radius'),
        finiteNumber(options.tube ?? 0.12 * size, 'tube'), 12, 24)
    };
    const geometryFactory = geometryFactories[kind];
    if (!geometryFactory) throw new Error('Unsupported object type: ' + kind);
    const material = options.material || new three.MeshStandardMaterial({
      color: options.color ?? 0x39d5ff, roughness: 0.48, metalness: 0.12,
      ...(options.materialOptions || {})
    });
    const mesh = new three.Mesh(geometryFactory(), material);
    mesh.position.set(x, y, z);
    if (options.rotation) {
      const r = typeof options.rotation === 'number' ? { y: options.rotation } : options.rotation;
      for (const key of ['x', 'y', 'z']) if (r[key] !== undefined) mesh.rotation[key] = finiteNumber(r[key], 'rotation.' + key) * Math.PI / 180;
    }
    if (options.scale !== undefined) {
      if (typeof options.scale === 'object') mesh.scale.set(options.scale.x ?? 1, options.scale.y ?? 1, options.scale.z ?? 1);
      else mesh.scale.setScalar(finiteNumber(options.scale, 'scale'));
    }
    mesh.castShadow = options.castShadow ?? true;
    mesh.receiveShadow = options.receiveShadow ?? true;
    (options.parent || group).add(mesh);
    objects.add(mesh);
    const handle = wrapObject(mesh, kind);
    if (options.physics) handle.physics(options.physics === true ? {} : options.physics);
    invalidate();
    return handle;
  };

  // 本体への直接アクセス。plugins.get は実際のプラグインAPIをそのまま返す。
  const metaroom = {
    context: ctx,
    host: ctx,
    app: app || null,
    scene: scene || app?.scene || ctx?.render?.scene || null,
    camera: camera || app?.camera || ctx?.render?.camera || null,
    renderer: app?.renderer || ctx?.render?.renderer || null,
    hooks: hooks || ctx?.hooks || null,
    player,
    avatar,
    group: roomGroup || group,
    sandbox: group,
    THREE: three,
    plugins: {
      get: (pluginId) => ctx?.plugins?.get?.(pluginId),
      has: (pluginId) => Boolean(ctx?.plugins?.has?.(pluginId)),
      list: () => ctx?.plugins ? [...ctx.plugins.keys()] : [],
      map: ctx?.plugins || null
    },
    call: async (pluginName, methodName, ...args) => {
      const plugin = ctx?.plugins?.get?.(pluginName);
      const method = plugin?.[methodName];
      if (typeof method !== 'function') throw new Error('Metaroom API not found: ' + pluginName + '.' + methodName);
      return await method.apply(plugin, args);
    }
  };

  let panelSequence = 0;
  const ui = {
    host: uiHost || null,
    panel: (options = {}) => {
      if (!uiHost) throw new Error('Code Lab UI host is unavailable');
      const id = 'ui-' + (++panelSequence);
      const callbacks = new Map();
      let callbackSequence = 0;
      uiHost.createPanel(id, options, callbackId => callbacks.get(callbackId)?.());
      const panel = {
        id,
        get state() { return uiHost.getPanel?.(id); },
        get hologram() { return uiHost.getPanel?.(id)?.hologram; },
        // ホログラム要素をそのまま渡せる（text/button/html など何でも）。
        element: (element) => uiHost.addElement(id, element),
        text: value => uiHost.addElement(id, { type: 'text', text: String(value) }),
        button: (label, callback) => {
          if (typeof callback !== 'function') throw new Error('ui.button needs a callback');
          const callbackId = 'callback-' + (++callbackSequence);
          callbacks.set(callbackId, callback);
          try {
            return uiHost.addElement(id, { type: 'button', label: String(label), callbackId, onClick: callback });
          } catch (error) {
            callbacks.delete(callbackId);
            throw error;
          }
        },
        clear: () => {
          const result = uiHost.clearPanel(id);
          callbacks.clear();
          return result;
        },
        remove: () => {
          const result = uiHost.removePanel(id);
          callbacks.clear();
          return result;
        }
      };
      return panel;
    }
  };

  const objectsApi = {
    box: (options) => createPrimitive('box', options),
    sphere: (options) => createPrimitive('sphere', options),
    cylinder: (options) => createPrimitive('cylinder', options),
    cone: (options) => createPrimitive('cone', options),
    torus: (options) => createPrimitive('torus', options),
    // 自分で作った THREE.Object3D / Mesh をそのまま置く。
    add: (object, options = {}) => {
      if (!object || typeof object !== 'object') throw new Error('objects.add needs a THREE object');
      (options.parent || group).add(object);
      objects.add(object);
      const handle = wrapObject(object, options.kind || 'custom');
      if (options.physics) handle.physics(options.physics === true ? {} : options.physics);
      invalidate();
      return handle;
    },
    list: () => [...objects],
    group,
    sandbox: group,
    clear: () => {
      animations.clear();
      for (const object of [...objects]) {
        object.parent?.remove(object);
        object.geometry?.dispose?.();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material?.dispose?.();
        objects.delete(object);
        bodies.delete(object);
      }
      invalidate();
    }
  };

  const api = {
    avatar,
    input: {
      isKeyDown: key => pressedKeys.has(String(key)),
      keys: pressedKeys
    },
    metaroom,
    context: ctx,
    host: ctx,
    app: app || null,
    player,
    THREE: three,
    scene: metaroom.scene,
    camera: metaroom.camera,
    hooks: metaroom.hooks,
    group: roomGroup || group,
    sandbox: group,
    ui,
    objects: objectsApi,
    wait,
    async run(code, { onLog = () => {} } = {}) {
      if (running) this.stop();
      else if (uiHost?.hasPanels?.()) uiHost.dispose?.();
      running = true;
      cancelled = false;
      const token = {};
      this.token = token;
      const format = (value) => {
        if (typeof value === 'string') return value;
        if (value instanceof Error) return value.stack || value.message;
        if (typeof value === 'undefined') return 'undefined';
        try { return JSON.stringify(value); } catch { return String(value); }
      };
      const output = Object.fromEntries(['log', 'info', 'warn', 'error'].map((level) => [
        level, (...values) => onLog({ level, text: values.map(format).join(' ') })
      ]));
      try {
        // 本体スレッドで直接実行する。document / window / fetch など
        // ブラウザのグローバルも、渡した本体参照も、そのまま使える。
        const execute = new Function(
          'avatar', 'objects', 'wait', 'console', 'metaroom', 'input', 'ui',
          'context', 'host', 'app', 'player', 'THREE', 'scene', 'camera',
          'group', 'sandbox', 'hooks', 'document', 'window', 'codeLab',
          '"use strict"; return (async () => {\n' + String(code) + '\n})();\n//# sourceURL=metaroom-code-lab-user.js'
        );
        await execute(
          avatar, objectsApi, wait, output, metaroom, this.input, ui,
          ctx, ctx, app || null, player, three, metaroom.scene, metaroom.camera,
          roomGroup || group, group, metaroom.hooks,
          globalThis.document, globalThis.window ?? globalThis, api
        );
        return null;
      } catch (error) {
        return error;
      } finally {
        if (this.token === token) {
          running = false;
          finishMove();
          invalidate();
        }
      }
    },
    stop() {
      if (!running && animations.size === 0 && moveRemaining <= 0 && !uiHost?.hasPanels?.()) return;
      cancelled = true;
      running = false;
      animations.clear(new Error('Execution stopped'));
      finishMove(new Error('Execution stopped'));
      this.objects.clear();
      uiHost?.dispose?.();
    },
    dispose() {
      const cleanup = (operation) => { try { operation(); } catch {} };
      cleanup(() => this.stop());
      cleanup(() => this.objects.clear());
      cleanup(() => offMove?.());
      cleanup(() => offTick?.());
      cleanup(() => globalThis.removeEventListener?.('keydown', onKeyDown));
      cleanup(() => globalThis.removeEventListener?.('keyup', onKeyUp));
      cleanup(() => globalThis.removeEventListener?.('blur', onWindowBlur));
      pressedKeys.clear();
      cleanup(() => uiHost?.dispose?.());
    },
    get running() { return running; },
    get objectCount() { return objects.size; },
    stepPhysics,
    snapshot() {
      let boxes = 0, spheres = 0, maxTop = 0;
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      const boxPositions = [], spherePositions = [];
      for (const [mesh, body] of bodies) {
        const point = { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z };
        if (body.kind === 'sphere') { spheres++; spherePositions.push(point); }
        else if (body.kind === 'box') { boxes++; boxPositions.push(point); }
        maxTop = Math.max(maxTop, mesh.position.y + halfOf(mesh));
        minX = Math.min(minX, mesh.position.x); maxX = Math.max(maxX, mesh.position.x);
        minZ = Math.min(minZ, mesh.position.z); maxZ = Math.max(maxZ, mesh.position.z);
      }
      const spread = bodies.size ? Math.max(maxX - minX, maxZ - minZ) : 0;
      return { objectCount: objects.size, boxes, spheres, maxTop, spread, boxPositions, spherePositions };
    }
  };
  return api;
}
