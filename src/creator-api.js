// 制作者向けの小さなAPI。Three.js を直接触らなくても、物を置いて音を鳴らせる。
//
//   app.addBox({ position: [0, 0.5, -3], color: 0x39d5ff })
//     箱を置く。既定で当たり判定付き（上に乗れる）。戻り値は THREE.Mesh で、
//     mesh.dispose() で消せる（当たり判定も一緒に外れる）
//   app.addSphere({ radius: 0.5, position: [2, 0.5, -3], color: '#ff8800' })
//   app.addCylinder({ radius: 0.4, height: 1.2, position: [-2, 0.6, -3] })
//   app.addFloor({ size: [10, 10], color: 0x334155 })
//     床の板（当たり判定なし。地面そのものは y=0 にある）
//   app.addCollider(mesh, { top: true, margin: 0, follow: false })
//     自分で作った物に当たり判定を付ける。戻り値の remove() で外せる。
//     フック player:colliders を毎回書かなくてよい
//   app.playSound('audio/click')
//   app.playSound('./bell.mp3', { volume: 0.8, rate: 1.2, pan: -0.5, delay: 0.2 })
//   app.playSound('./bell.mp3', { shared: true, at: [0, 1, -3] })
//     shared: true でマルチプレイの参加者にも鳴らす。at を渡すとその位置の音として
//     聞こえる（遠い人には小さく、左右もずれる）。loop: true は繰り返し再生で
//     自分の画面だけ（shared とは併用できない）。戻り値の stop() で止められる
//
// プラグインの context からも同じものが使える（context.addBox / context.playSound 等）。
// 細かい見た目が要る場合は今までどおり THREE を直接使ってよい。ここは入口を短くするためのもの。
import * as THREE from 'three';
import { createAudio } from './audio.js';
import { colliderFromObject } from './world/collider.js';

const SHAPE_KEYS = new Set([
  'size', 'width', 'height', 'depth', 'radius', 'radiusTop', 'radiusBottom',
  'position', 'rotationY', 'color', 'opacity', 'name', 'parent', 'collider',
  'castShadow', 'receiveShadow'
]);
const SOUND_KEYS = new Set(['volume', 'rate', 'pan', 'delay', 'loop', 'shared', 'at']);

function checkKeys(api, options, allowed) {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new Error(`${api}: オプションはオブジェクトで指定してください`);
  const unknown = Object.keys(options).filter((key) => !allowed.has(key));
  if (unknown.length)
    throw new Error(`${api}: 知らないオプション ${unknown.join('・')}（使えるのは ${[...allowed].join('・')}）`);
}

function positive(api, name, value) {
  if (!Number.isFinite(value) || value <= 0)
    throw new Error(`${api}: ${name} は正の数で指定してください（${value}）`);
  return value;
}

// [x, y, z]・{ x, y, z }・THREE.Vector3 のどれでも受ける。省略した軸は既定値。
function positionOf(api, position, fallback) {
  if (position === undefined) return [...fallback];
  const values = Array.isArray(position)
    ? position
    : [position?.x, position?.y, position?.z];
  return values.map((value, i) => {
    if (value === undefined) return fallback[i];
    if (!Number.isFinite(value)) throw new Error(`${api}: position は [x, y, z] の数で指定してください`);
    return value;
  });
}

function sizeOf(api, options, fallback) {
  const { size } = options;
  let values;
  if (size === undefined) values = [options.width, options.height, options.depth];
  else if (typeof size === 'number') values = [size, size, size];
  else if (Array.isArray(size)) values = size;
  else values = [size?.width, size?.height, size?.depth];
  return values.map((value, i) => positive(api, 'size', value ?? fallback[i]));
}

export function createCreatorApi({ scene, hooks, assets, invalidate = () => {}, audioFactory = createAudio } = {}) {
  if (!scene?.add) throw new Error('createCreatorApi: scene が必要です');
  if (!hooks?.filter || !hooks?.on || !hooks?.emit) throw new Error('createCreatorApi: hooks が必要です');

  // ---- 当たり判定 ----
  function addCollider(object, { top = true, margin = 0, follow = false } = {}) {
    const collider = colliderFromObject(object, { top, margin, follow });
    const off = hooks.filter('player:colliders', (list) => [...list, collider]);
    let removed = false;
    return {
      collider,
      remove() {
        if (removed) return false;
        removed = true;
        off();
        invalidate();
        return true;
      }
    };
  }

  // ---- 物を置く ----
  function place(api, geometry, options, defaultPosition, defaultCollider = true) {
    checkKeys(api, options, SHAPE_KEYS);
    const {
      rotationY = 0, color = 0x9ca3af, opacity = 1, name, parent = scene,
      collider = defaultCollider, castShadow = true, receiveShadow = true
    } = options;
    if (!parent?.add) throw new Error(`${api}: parent は THREE の Group / Scene で指定してください`);
    if (!Number.isFinite(rotationY)) throw new Error(`${api}: rotationY は数で指定してください`);
    if (!(opacity >= 0 && opacity <= 1)) throw new Error(`${api}: opacity は 0〜1 で指定してください`);
    const material = new THREE.MeshStandardMaterial({
      color, roughness: 0.8, metalness: 0,
      ...(opacity < 1 ? { transparent: true, opacity } : {})
    });
    const mesh = new THREE.Mesh(geometry, material);
    if (name !== undefined) mesh.name = String(name);
    mesh.position.set(...positionOf(api, options.position, defaultPosition));
    mesh.rotation.y = rotationY;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    parent.add(mesh);
    // 当たり判定は置いた後の姿勢で測る。collider: { top: false, margin, follow } でも指定できる
    const handle = collider ? addCollider(mesh, collider === true ? {} : collider) : null;
    mesh.collider = handle?.collider ?? null;
    let disposed = false;
    mesh.dispose = () => {
      if (disposed) return false;
      disposed = true;
      handle?.remove();
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      invalidate();
      return true;
    };
    invalidate();
    return mesh;
  }

  const addBox = (options = {}) => {
    const [width, height, depth] = sizeOf('addBox', options, [1, 1, 1]);
    return place('addBox', new THREE.BoxGeometry(width, height, depth), options, [0, height / 2, -3]);
  };

  const addSphere = (options = {}) => {
    checkKeys('addSphere', options, SHAPE_KEYS);
    const radius = positive('addSphere', 'radius', options.radius ?? 0.5);
    return place('addSphere', new THREE.SphereGeometry(radius, 32, 24), options, [0, radius, -3]);
  };

  const addCylinder = (options = {}) => {
    checkKeys('addCylinder', options, SHAPE_KEYS);
    const radius = options.radius ?? 0.5;
    const radiusTop = positive('addCylinder', 'radiusTop', options.radiusTop ?? radius);
    const radiusBottom = positive('addCylinder', 'radiusBottom', options.radiusBottom ?? radius);
    const height = positive('addCylinder', 'height', options.height ?? 1);
    return place(
      'addCylinder',
      new THREE.CylinderGeometry(radiusTop, radiusBottom, height, 32),
      options,
      [0, height / 2, -3]
    );
  };

  const addFloor = (options = {}) => {
    checkKeys('addFloor', options, SHAPE_KEYS);
    const [width, , depth] = sizeOf('addFloor', options, [10, 1, 10]);
    const mesh = place('addFloor', new THREE.PlaneGeometry(width, depth), options, [0, 0, 0], false);
    mesh.rotation.x = -Math.PI / 2;
    mesh.castShadow = false;
    return mesh;
  };

  // ---- 音 ----
  // 音声の土台は最初に鳴らすときに作る（作るだけでブラウザの操作待ちの仕組みが付くため）。
  // 全体の音量は audio プラグインと同じ保存先（volume）を読む。
  let audio = null;
  const sound = () => (audio ??= audioFactory({}));

  function resolveSource(source) {
    if (typeof source !== 'string' || !source)
      throw new Error('playSound: 音の名前かURLを指定してください（例: playSound(\'audio/click\')）');
    const url = assets?.url?.(source);
    if (url) return url;
    // 素材の名前でもURLらしくもないものは、書き間違いとして理由を出す
    if (!/^(data:|blob:|https?:\/\/|\/|\.\/|\.\.\/)/.test(source) && !/\.[a-z0-9]+([?#]|$)/i.test(source) && !source.includes('/'))
      throw new Error(`playSound: 音が見つかりません: ${source}（素材の名前か、音声ファイルのURLを指定してください）`);
    return source;
  }

  function playLocal(source, { volume = 1, rate = 1, pan = 0, delay = 0, loop = false } = {}) {
    const url = resolveSource(source);
    const base = sound();
    base.addEffect(url, { url });
    if (loop) {
      const handle = base.playLoop(url, { gain: volume, pan });
      return { stop: (fade) => handle.stop(fade), set: ({ volume: v, pan: p } = {}) => handle.set({ gain: v, pan: p }) };
    }
    // 初めての音は読み込み・デコードを待つ（足音のような溜め込み防止で捨てない）
    return base.playSfx(url, delay, { gain: volume, pan, rate, maxWait: 5 }) ?? { stop: () => false };
  }

  // 参加者が shared で鳴らした音。audio プラグインの audio:sfx とは別の名前で受け、
  // 両方入っていても二重に鳴らない。
  hooks.on('multiplayer:event', (name, data, { spatial } = {}) => {
    if (name !== 'audio:play' || typeof data?.source !== 'string') return;
    const at = Array.isArray(data.at) && data.at.length === 3 && data.at.every(Number.isFinite)
      ? { x: data.at[0], y: data.at[1], z: data.at[2] }
      : null;
    const heard = at && spatial ? spatial(at) : { gain: 1, pan: 0 };
    const volume = Number.isFinite(data.volume) ? Math.max(0, Math.min(2, data.volume)) : 1;
    const rate = Number.isFinite(data.rate) ? Math.max(0.25, Math.min(4, data.rate)) : 1;
    try {
      playLocal(data.source, { volume: volume * heard.gain, pan: heard.pan, rate });
    } catch { /* 相手の素材がこちらに無い場合は鳴らさない */ }
  });

  function playSound(source, options = {}) {
    checkKeys('playSound', options, SOUND_KEYS);
    const { volume = 1, rate = 1, pan = 0, delay = 0, loop = false, shared = false, at } = options;
    if (!(volume >= 0) || !Number.isFinite(volume)) throw new Error('playSound: volume は 0 以上の数で指定してください');
    positive('playSound', 'rate', rate);
    if (!(pan >= -1 && pan <= 1)) throw new Error('playSound: pan は -1〜1 で指定してください');
    if (!(delay >= 0) || !Number.isFinite(delay)) throw new Error('playSound: delay は 0 以上の秒数で指定してください');
    if (typeof shared !== 'boolean') throw new Error('playSound: shared は true か false で指定してください');
    if (loop && shared) throw new Error('playSound: loop は自分の画面だけです。shared とは併用できません');
    resolveSource(source); // 書き間違いは鳴らす前に理由を出す
    const handle = playLocal(source, { volume, rate, pan, delay, loop });
    if (shared) {
      const data = { source, volume, rate, ...(at !== undefined ? { at: positionOf('playSound', at, [0, 0, 0]) } : {}) };
      const send = () => hooks.emit('multiplayer:send', 'audio:play', data);
      if (delay > 0) setTimeout(send, delay * 1000);
      else send();
    }
    return handle;
  }

  return { addBox, addSphere, addCylinder, addFloor, addCollider, playSound };
}
