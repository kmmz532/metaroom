import * as THREE from 'three';

export const clampNumber = (value, min, max, label) => {
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(label + ' is out of range');
  return n;
};

export function createCodeLabRuntime({ THREE: three = THREE, group, player, hooks, host, uiHost, invalidate = () => {} }) {
  let running = false;
  let cancelled = false;
  let activeWorker = null;
  let workerResolve = null;
  let workerTimeout = null;
  let workerRunId = 0;
  const workerObjects = new Map();
  const canExecute = () => running || Boolean(activeWorker) || Boolean(uiHost?.hasPanels?.());
  let move = { forward: 0, right: 0 };
  let moveRemaining = 0;
  let moveResolve = null;
  let moveReject = null;
  const objects = new Set();
  const pressedKeys = new Set();
  const isEditorTarget = target => Boolean(target?.closest?.('.code-lab-hologram-editor') || target?.isContentEditable || ['INPUT', 'TEXTAREA'].includes(target?.tagName));
  const onKeyDown = event => { if (!isEditorTarget(event.target)) { pressedKeys.add(event.code); pressedKeys.add(event.key); } };
  const onKeyUp = event => { pressedKeys.delete(event.code); pressedKeys.delete(event.key); };
  const onWindowBlur = () => pressedKeys.clear();
  globalThis.addEventListener?.('keydown', onKeyDown);
  globalThis.addEventListener?.('keyup', onKeyUp);
  globalThis.addEventListener?.('blur', onWindowBlur);
  const activeAnimations = new Map();
  const easingFunctions = {
    linear: t => t, easeIn: t => t * t,
    easeOut: t => 1 - (1 - t) ** 2,
    easeInOut: t => t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2
  };
  const updateAnimations = (dt) => {
    for (const [mesh, animation] of activeAnimations) {
      if (!objects.has(mesh)) { activeAnimations.delete(mesh); animation.resolve(); continue; }
      animation.elapsed += Math.min(Math.max(dt, 0), 0.1);
      const raw = Math.min(1, (animation.elapsed + 1e-9) / animation.duration), t = animation.easing(raw);
      const mix = (from, to) => from + (to - from) * t;
      for (const key of ['x', 'y', 'z']) {
        if (animation.to.position[key] !== undefined) mesh.position[key] = mix(animation.from.position[key], animation.to.position[key]);
        if (animation.to.rotation[key] !== undefined) mesh.rotation[key] = mix(animation.from.rotation[key], animation.to.rotation[key]);
      }
      if (animation.to.scale !== undefined) {
        const target = typeof animation.to.scale === 'number' ? { x: animation.to.scale, y: animation.to.scale, z: animation.to.scale } : animation.to.scale;
        for (const key of ['x', 'y', 'z']) if (target[key] !== undefined) mesh.scale[key] = mix(animation.from.scale[key], target[key]);
      }
      invalidate();
      if (raw >= 1) {
        if (animation.loop) {
          animation.elapsed = 0;
          if (animation.yoyo) { const previous = animation.from; animation.from = animation.to; animation.to = previous; }
          else {
            mesh.position.set(animation.from.position.x, animation.from.position.y, animation.from.position.z);
            mesh.rotation.set(animation.from.rotation.x, animation.from.rotation.y, animation.from.rotation.z);
            mesh.scale.set(animation.from.scale.x, animation.from.scale.y, animation.from.scale.z);
          }
        } else { activeAnimations.delete(mesh); animation.resolve(); }
      }
    }
  };
  // 簡易物理: 重力・床・物の上に乗る・中心が外れたら滑って崩れる。
  const bodies = new Map(); // mesh -> {kind, half, vx, vy, vz, spin, sleeping}
  const halfOf = (mesh) => 0.325 * mesh.scale.x * (bodies.get(mesh)?.kind === 'sphere' ? 1.08 : 1);
  const vectorValue = (value = {}, label = 'vector') => ({
    x: clampNumber(value.x ?? 0, -1000, 1000, label + '.x'),
    y: clampNumber(value.y ?? 0, -1000, 1000, label + '.y'),
    z: clampNumber(value.z ?? 0, -1000, 1000, label + '.z')
  });
  const stepPhysics = (dt) => {
    const step = Math.min(Math.max(dt, 0), 0.05);
    if (!step || !bodies.size) return;
    let moved = false;
    for (const [mesh, body] of bodies) {
      if (!body.enabled || body.mass === 0 || body.sleeping) continue;
      moved = true;
      const half = halfOf(mesh);
      body.vx += body.force.x / body.mass * step;
      body.vy += (body.force.y / body.mass - 9.8 * body.gravity) * step;
      body.vz += body.force.z / body.mass * step;
      mesh.position.x += body.vx * step;
      mesh.position.y += body.vy * step;
      mesh.position.z += body.vz * step;
      mesh.rotation.z += body.spin * step;
      // 支え: 真下で重なる一番高い面（床 or 他の物の上面）
      let supportTop = 0, support = null;
      for (const other of bodies.keys()) {
        if (other === mesh) continue;
        const oh = halfOf(other);
        const overlapX = half + oh - Math.abs(mesh.position.x - other.position.x);
        const overlapZ = half + oh - Math.abs(mesh.position.z - other.position.z);
        const top = other.position.y + oh;
        if (overlapX > 0.05 && overlapZ > 0.05 && top <= mesh.position.y - half + 0.25 && top > supportTop) {
          supportTop = top; support = other;
        }
      }
      if (mesh.position.y - half <= supportTop) {
        mesh.position.y = supportTop + half;
        // 中心が支えの footprint から外れていたら滑って崩れる
        if (support) {
          const oh = halfOf(support);
          const dx = mesh.position.x - support.position.x;
          const dz = mesh.position.z - support.position.z;
          if (Math.abs(dx) > oh * 0.85 || Math.abs(dz) > oh * 0.85) {
            body.vx += Math.sign(dx || 1) * 2.2 * step * 10;
            body.vz += Math.sign(dz) * 2.2 * step * 10;
            body.spin += Math.sign(dx || 1) * 3 * step;
            body.vy = 0;
            continue;
          }
        }
        body.vy = Math.abs(body.vy) > 1.2 ? -body.vy * body.restitution : 0;
        const drag = Math.max(0, 1 - body.friction * step * 8);
        body.vx *= drag; body.vz *= drag; body.spin *= drag;
        if (body.vy === 0 && Math.hypot(body.vx, body.vz) < 0.05) {
          body.vx = body.vz = body.spin = 0;
          body.sleeping = true;
          mesh.rotation.z = Math.round(mesh.rotation.z / (Math.PI / 2)) * (Math.PI / 2);
        }
      }
      mesh.position.x = Math.max(-5.5, Math.min(5.5, mesh.position.x));
      mesh.position.z = Math.max(-8.5, Math.min(2.5, mesh.position.z));
    }
    if (moved) invalidate();
  };
  const offMove = hooks?.filter?.('input:move', (input) => canExecute() && moveRemaining > 0
    ? { forward: input.forward + move.forward, right: input.right + move.right }
    : input, { priority: -100 });
  const offTick = hooks?.on?.('simulation:tick', (dt) => {
    stepPhysics(dt);
    updateAnimations(dt);
    if (!canExecute() || moveRemaining <= 0) return;
    const elapsed = Math.min(dt, 0.1);
    moveRemaining = moveRemaining <= elapsed + 1e-9 ? 0 : moveRemaining - elapsed;
    if (moveRemaining === 0) {
      move = { forward: 0, right: 0 };
      const resolve = moveResolve;
      moveResolve = null;
      moveReject = null;
      resolve?.();
    }
  });

  const wait = (seconds) => new Promise((resolve, reject) => {
    if (!canExecute() || cancelled) return reject(new Error('Execution stopped'));
    moveRemaining = clampNumber(seconds, 0.01, 30, 'duration');
    moveResolve = resolve;
    moveReject = reject;
  });
  const avatar = {
    walk: async (seconds = 1) => { move = { forward: 1, right: 0 }; await wait(seconds); },
    strafe: async (seconds = 1, direction = 'right') => {
      if (!['left', 'right'].includes(direction)) throw new Error('direction must be left or right');
      move = { forward: 0, right: direction === 'right' ? 1 : -1 };
      await wait(seconds);
    },
    turn: async (degrees = 90) => {
      if (!canExecute() || cancelled) throw new Error('Execution stopped');
      const angle = clampNumber(degrees, -3600, 3600, 'degrees') * Math.PI / 180;
      // 瞬間移動だと向きが変わったことが分かりにくいので、少し時間をかけて回す。
      const from = player.group.rotation.y;
      const duration = Math.min(900, Math.max(120, Math.abs(degrees) / 270 * 1000));
      const startedAt = Date.now();
      await new Promise((resolve, reject) => {
        const step = () => {
          if (cancelled || !canExecute()) return reject(new Error('Execution stopped'));
          const t = Math.min(1, (Date.now() - startedAt) / duration);
          player.group.rotation.y = from - angle * (1 - (1 - t) ** 3);
          invalidate();
          if (t < 1) setTimeout(step, 16);
          else resolve();
        };
        step();
      });
    },
    position: () => player.group.position.toArray()
  };
  const createPrimitive = (kind, options = {}) => {
    if (!canExecute() || cancelled) throw new Error('Execution stopped');
    if (objects.size >= 100) throw new Error('Code Lab object limit reached (100)');
    const x = clampNumber(options.x ?? 0, -5, 5, 'x');
    const y = clampNumber(options.y ?? 0.5, 0.05, 5, 'y');
    const z = clampNumber(options.z ?? -2, -8, 2, 'z');
    const color = Number.isInteger(options.color) ? options.color : 0x39d5ff;
    const geometryFactories = {
      box: () => new three.BoxGeometry(0.65, 0.65, 0.65),
      sphere: () => new three.SphereGeometry(0.35, 20, 14),
      cylinder: () => new three.CylinderGeometry(0.35, 0.35, 0.7, 20),
      cone: () => new three.ConeGeometry(0.4, 0.8, 20),
      torus: () => new three.TorusGeometry(0.35, 0.12, 12, 24)
    };
    const geometryFactory = geometryFactories[kind];
    if (!geometryFactory) throw new Error('Unsupported object type: ' + kind);
    const geometry = geometryFactory();
    const mesh = new three.Mesh(geometry, new three.MeshStandardMaterial({
      color, roughness: 0.48, metalness: 0.12
    }));
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    objects.add(mesh);
    bodies.set(mesh, {
      kind, vx: 0, vy: 0, vz: 0, spin: 0, sleeping: false,
      mass: 1, gravity: 1, restitution: 0.25, friction: 0.4,
      enabled: true, force: { x: 0, y: 0, z: 0 }
    });
    const handle = {
      physics: (options = {}) => {
        const body = bodies.get(mesh);
        if (!body) return false;
        if (options.mass !== undefined) body.mass = clampNumber(options.mass, 0, 1000, 'physics.mass');
        if (options.gravity !== undefined) body.gravity = clampNumber(options.gravity, 0, 5, 'physics.gravity');
        if (options.restitution !== undefined) body.restitution = clampNumber(options.restitution, 0, 1, 'physics.restitution');
        if (options.friction !== undefined) body.friction = clampNumber(options.friction, 0, 1, 'physics.friction');
        if (options.enabled !== undefined) body.enabled = Boolean(options.enabled);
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
        if (body.mass > 0) {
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
      animate: (properties = {}, options = {}) => {
        const duration = clampNumber(options.duration ?? 1, 0.01, 60, 'animation duration');
        const easing = easingFunctions[options.easing || 'easeInOut'];
        if (!easing) throw new Error('easing must be linear, easeIn, easeOut or easeInOut');
        const from = { position: { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z }, rotation: { x: mesh.rotation.x, y: mesh.rotation.y, z: mesh.rotation.z }, scale: { x: mesh.scale.x, y: mesh.scale.y, z: mesh.scale.z } };
        const to = { position: { ...from.position }, rotation: { ...from.rotation }, scale: { ...from.scale } };
        for (const key of ['x', 'y', 'z']) {
          if (properties.position?.[key] !== undefined) to.position[key] = clampNumber(properties.position[key], -20, 20, 'position.' + key);
          if (properties.rotation?.[key] !== undefined) to.rotation[key] = clampNumber(properties.rotation[key], -3600, 3600, 'rotation.' + key) * Math.PI / 180;
        }
        if (typeof properties.scale === 'number') {
          const scale = clampNumber(properties.scale, 0.1, 5, 'scale');
          to.scale = { x: scale, y: scale, z: scale };
        } else if (properties.scale && typeof properties.scale === 'object') {
          for (const key of ['x', 'y', 'z']) if (properties.scale[key] !== undefined) to.scale[key] = clampNumber(properties.scale[key], 0.1, 5, 'scale.' + key);
        }
        activeAnimations.get(mesh)?.resolve();
        const body = bodies.get(mesh); if (body) body.sleeping = true;
        return new Promise((resolve, reject) => activeAnimations.set(mesh, { from, to, duration, elapsed: 0, easing, loop: Boolean(options.loop), yoyo: Boolean(options.yoyo), resolve, reject }));
      },
      stopAnimation: () => { const animation = activeAnimations.get(mesh); if (animation) { activeAnimations.delete(mesh); animation.resolve(); } },
      move: (p = {}) => {
        const b = bodies.get(mesh); if (b) b.sleeping = false;
        mesh.position.x += clampNumber(p.x ?? 0, -10, 10, 'x');
        mesh.position.y += clampNumber(p.y ?? 0, -10, 10, 'y');
        mesh.position.z += clampNumber(p.z ?? 0, -10, 10, 'z');
        invalidate();
      },
      rotate: (degrees = 0) => {
        mesh.rotation.y += clampNumber(degrees, -3600, 3600, 'degrees') * Math.PI / 180;
        invalidate();
      },
      scale: (value = 1) => {
        const s = clampNumber(value, 0.1, 5, 'scale');
        mesh.scale.setScalar(s);
        const b = bodies.get(mesh); if (b) b.sleeping = false;
        invalidate();
      },
      color: (value = 0x39d5ff) => { mesh.material.color.set(Number(value)); invalidate(); },
      opacity: (value = 1) => {
        const opacity = clampNumber(value, 0, 1, 'opacity');
        mesh.material.opacity = opacity;
        mesh.material.transparent = opacity < 1;
        mesh.material.needsUpdate = true;
        invalidate();
      },
      emissive: (value = 0x000000, intensity = 1) => {
        mesh.material.emissive.set(Number(value));
        mesh.material.emissiveIntensity = clampNumber(intensity, 0, 5, 'emissive intensity');
        invalidate();
      },
      visible: (value = true) => { mesh.visible = Boolean(value); invalidate(); },
      remove: () => {
        if (!objects.has(mesh)) return false;
        handle.stopAnimation();
        group.remove(mesh);
        mesh.geometry.dispose();
        mesh.material.dispose();
        objects.delete(mesh);
        bodies.delete(mesh);
        invalidate();
        return true;
      }
    };
    invalidate();
    return handle;
  };
  const finishWorker = (error) => {
    const worker = activeWorker;
    const keepWorkerForUi = !error && Boolean(uiHost?.hasPanels?.());
    activeWorker = null;
    if (workerTimeout !== null) clearTimeout(workerTimeout);
    workerTimeout = null;
    worker?.terminate();
    if (error) uiHost?.dispose?.();
    if (!keepWorkerForUi) workerObjects.clear();
    running = false;
    move = { forward: 0, right: 0 };
    moveRemaining = 0;
    const settleMove = error ? moveReject : moveResolve;
    moveResolve = null;
    moveReject = null;
    settleMove?.(error ? new Error('Execution stopped') : undefined);
    invalidate();
    const resolve = workerResolve;
    workerResolve = null;
    resolve?.(error || null);
  };
  const runInWorker = (code, onLog) => new Promise((resolve) => {
    if (activeWorker) {
      activeWorker.terminate();
      activeWorker = null;
      uiHost?.dispose?.();
      workerObjects.clear();
    }
    running = true;
    cancelled = false;
    try {
      const worker = new Worker(new URL('./code-lab.worker.js', import.meta.url), { type: 'module' });
      activeWorker = worker;
      workerResolve = resolve;
      workerTimeout = setTimeout(() => finishWorker(new Error('Execution timed out after 60 seconds')), 60_000);
      const dispatch = async (method, args) => {
        if (activeWorker !== worker) throw new Error('Execution stopped');
        switch (method) {
          case 'avatar.walk': return avatar.walk(args.seconds);
          case 'avatar.strafe': return avatar.strafe(args.seconds, args.direction);
          case 'avatar.turn': return avatar.turn(args.degrees);
          case 'avatar.position': return avatar.position();
          case 'input.isKeyDown': return pressedKeys.has(String(args.key));
          case 'ui.create': return uiHost?.createPanel(args.id, args.options, callbackId => worker.postMessage({ type: 'ui-event', panelId: args.id, callbackId }));
          case 'ui.add': return uiHost?.addElement(args.id, args.element);
          case 'ui.clear': return uiHost?.clearPanel(args.id);
          case 'ui.remove': return uiHost?.removePanel(args.id);
          case 'metaroom.call': {
            if (!host?.plugins?.get) throw new Error('Metaroom host API is unavailable');
            const pluginName = String(args.plugin || '');
            const methodName = String(args.method || '');
            if (!pluginName || !methodName) throw new Error('plugin and method are required');
            const plugin = host.plugins.get(pluginName);
            const method = plugin?.[methodName];
            if (typeof method !== 'function') throw new Error('Metaroom API not found: ' + pluginName + '.' + methodName);
            return await method.apply(plugin, Array.isArray(args.args) ? args.args : []);
          }
          case 'wait': return wait(args.seconds);
          case 'objects.create': {
            const handle = createPrimitive(args.kind, args.options);
            workerObjects.set(args.id, handle);
            return true;
          }
          case 'objects.animate': return workerObjects.get(args.id)?.animate(args.properties, args.options);
          case 'objects.stopAnimation': return workerObjects.get(args.id)?.stopAnimation();
          case 'objects.physics': return workerObjects.get(args.id)?.physics(args.options);
          case 'objects.applyForce': return workerObjects.get(args.id)?.applyForce(args.force);
          case 'objects.applyImpulse': return workerObjects.get(args.id)?.applyImpulse(args.impulse);
          case 'objects.clearForce': return workerObjects.get(args.id)?.clearForce();
          case 'objects.velocity': return workerObjects.get(args.id)?.velocity(args.value);
          case 'objects.move': return workerObjects.get(args.id)?.move(args.position);
          case 'objects.rotate': return workerObjects.get(args.id)?.rotate(args.degrees);
          case 'objects.scale': return workerObjects.get(args.id)?.scale(args.value);
          case 'objects.color': return workerObjects.get(args.id)?.color(args.value);
          case 'objects.opacity': return workerObjects.get(args.id)?.opacity(args.value);
          case 'objects.emissive': return workerObjects.get(args.id)?.emissive(args.value, args.intensity);
          case 'objects.visible': return workerObjects.get(args.id)?.visible(args.value);
          case 'objects.remove': {
            const handle = workerObjects.get(args.id);
            handle?.remove();
            workerObjects.delete(args.id);
            return true;
          }
          case 'objects.clear':
            for (const handle of workerObjects.values()) handle.remove();
            workerObjects.clear();
            return true;
          default: throw new Error('Unknown Code Lab command: ' + method);
        }
      };
      worker.onmessage = ({ data }) => {
        if (activeWorker !== worker) return;
        if (data.type === 'log') {
          onLog({ level: data.level, text: data.text });
        } else if (data.type === 'call') {
          Promise.resolve().then(() => dispatch(data.method, data.args || {})).then((value) => {
            if (data.id === undefined) return;
            try {
              worker.postMessage({ type: 'response', id: data.id, value });
            } catch (error) {
              worker.postMessage({
                type: 'response',
                id: data.id,
                error: 'API result cannot be transferred to Code Lab: ' + String(error?.message || error)
              });
            }
          }).catch((error) => {
            if (data.id !== undefined) worker.postMessage({ type: 'response', id: data.id, error: String(error?.message || error) });
            else worker.postMessage({ type: 'command-error', error: String(error?.message || error) });
          });
        } else if (data.type === 'ui-callbacks-idle') {
          if (!running && !uiHost?.hasPanels?.()) finishWorker(null);
        } else if (data.type === 'complete') {
          const error = data.error ? Object.assign(new Error(data.error.message), { stack: data.error.stack }) : null;
          if (!error && uiHost?.hasPanels?.()) {
            if (workerTimeout !== null) clearTimeout(workerTimeout);
            workerTimeout = null;
            running = false;
            move = { forward: 0, right: 0 };
            moveRemaining = 0;
            invalidate();
            const done = workerResolve;
            workerResolve = null;
            done?.(null);
          } else finishWorker(error);
        }
      };
      worker.onerror = (event) => finishWorker(new Error(event.message || 'Code Lab worker failed'));
      worker.onmessageerror = () => finishWorker(new Error('Code Lab worker message could not be deserialized'));
      worker.postMessage({ type: 'start', code: String(code), runId: ++workerRunId });
    } catch (error) {
      if (activeWorker) finishWorker(error);
      else { running = false; resolve(error); }
    }
  });

  const metaroom = {
    call: async (pluginName, methodName, ...args) => {
      if (!host?.plugins?.get) throw new Error('Metaroom host API is unavailable');
      if (typeof pluginName !== 'string' || typeof methodName !== 'string') throw new Error('plugin and method must be strings');
      const plugin = host.plugins.get(pluginName);
      const method = plugin?.[methodName];
      if (typeof method !== 'function') throw new Error('Metaroom API not found: ' + pluginName + '.' + methodName);
      return await method.apply(plugin, args);
    },
    plugins: {
      get: (pluginName) => new Proxy({}, {
        get: (_target, methodName) => methodName === 'then' ? undefined
          : (...args) => metaroom.call(pluginName, String(methodName), ...args)
      })
    }
  };
  let fallbackPanelId = 0;
  const ui = {
    panel: (options = {}) => {
      if (!uiHost) throw new Error('Code Lab UI host is unavailable');
      const id = 'fallback-ui-' + (++fallbackPanelId);
      uiHost.createPanel(id, options, callbackId => callbacks.get(callbackId)?.());
      const callbacks = new Map();
      return {
        text: value => uiHost.addElement(id, { type: 'text', text: String(value) }),
        button: (label, callback) => {
          if (typeof callback !== 'function') throw new Error('ui.button needs a callback');
          const callbackId = 'fallback-callback-' + callbacks.size;
          callbacks.set(callbackId, callback);
          return uiHost.addElement(id, { type: 'button', label: String(label), callbackId, onClick: callback });
        },
        clear: () => { callbacks.clear(); return uiHost.clearPanel(id); },
        remove: () => { callbacks.clear(); return uiHost.removePanel(id); }
      };
    }
  };
  const api = {
    avatar,
    input: { isKeyDown: key => pressedKeys.has(String(key)) },
    metaroom,
    ui,
    objects: {
      box: (options) => createPrimitive('box', options),
      sphere: (options) => createPrimitive('sphere', options),
      cylinder: (options) => createPrimitive('cylinder', options),
      cone: (options) => createPrimitive('cone', options),
      torus: (options) => createPrimitive('torus', options),
      clear: () => {
        for (const animation of activeAnimations.values()) animation.resolve();
        activeAnimations.clear();
        for (const object of [...objects]) {
          group.remove(object); object.geometry.dispose(); object.material.dispose(); objects.delete(object); bodies.delete(object);
        }
        // objects Set 側ですべて破棄済み。handle.remove() を重ねて呼ばない。
        workerObjects.clear();
        invalidate();
      }
    },
    async run(code, { onLog = () => {} } = {}) {
      if (running || activeWorker) this.stop();
      else if (uiHost?.hasPanels?.()) uiHost.dispose?.();
      if (typeof Worker === 'function') return runInWorker(code, onLog);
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
        const execute = new Function('avatar', 'objects', 'wait', 'console', 'metaroom', 'input', 'ui', '"use strict"; return (async () => {\n' + String(code) + '\n})();\n//# sourceURL=metaroom-code-lab-user.js');
        await execute(avatar, this.objects, wait, output, metaroom, this.input, ui);
        return null;
      } catch (error) {
        return error;
      } finally {
        if (this.token === token) {
          running = false;
          move = { forward: 0, right: 0 };
          moveRemaining = 0;
          moveResolve?.();
          moveResolve = null;
          moveReject = null;
          invalidate();
        }
      }
    },
    stop() {
      if (!running && !activeWorker) return;
      cancelled = true;
      if (activeWorker) {
        const reject = moveReject;
        moveResolve = null;
        moveReject = null;
        reject?.(new Error('Execution stopped'));
        for (const handle of workerObjects.values()) handle.remove();
        workerObjects.clear();
        finishWorker(new Error('Execution stopped'));
        return;
      }
      running = false;
      move = { forward: 0, right: 0 };
      moveRemaining = 0;
      for (const animation of activeAnimations.values()) animation.reject(new Error('Execution stopped'));
      activeAnimations.clear();
      const reject = moveReject;
      moveResolve = null;
      moveReject = null;
      reject?.(new Error('Execution stopped'));
      this.objects.clear();
    },
    dispose() {
      this.stop();
      if (activeWorker) { activeWorker.terminate(); activeWorker = null; }
      if (workerTimeout !== null) clearTimeout(workerTimeout);
      workerTimeout = null;
      this.objects.clear();
      offMove?.();
      offTick?.();
      globalThis.removeEventListener?.('keydown', onKeyDown);
      globalThis.removeEventListener?.('keyup', onKeyUp);
      globalThis.removeEventListener?.('blur', onWindowBlur);
      pressedKeys.clear();
      uiHost?.dispose?.();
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
