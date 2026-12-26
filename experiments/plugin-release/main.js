// 標準プラグインの登録と停止を繰り返し、停止後に残る資源を数える（scripts/verify-plugin-release-browser.mjs が開く）
import 'metaroom/ui/style.css';
import * as THREE from 'three';
import { createMetaroom, createPlayer } from 'metaroom';
import { canvasTexture } from './probe-texture.js';
import { countListeners, countTimers } from './count.js';

const modules = import.meta.glob('../../src/plugins/*/index.js');
const listeners = countListeners();
const timers = countTimers();
const app = createMetaroom({ title: 'release', help: false });
const { host, scene, renderer } = app;
const room = new THREE.Group();
const floor = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshStandardMaterial());
floor.rotation.x = -Math.PI / 2;
room.add(floor);
scene.add(room);
const bounds = { minX: -5, maxX: 5, minZ: -5, maxZ: 5 };
host.registries.register('room', 'room', { group: room, bounds });
const player = createPlayer(app, { avatar: { defaultModels: [] }, spawn: [0, 0, 3] });
app.start();

const place = (object) => {
  object.position.set(0, 0, -1);
  room.add(object);
  return () => object.removeFromParent();
};
// 登録に必要な設定（options）と、登録後の利用（use。後始末の関数を返せる）。書いていないプラグインは引数なしで登録する
const CASES = {
  'avatar-customize': { options: () => ({ player }) },
  'avatar-export-for-vrc': { needs: ['avatar-customize'], options: () => ({ player }) },
  'emote-customize': { options: () => ({ player }) },
  'expression-customize': { options: () => ({ player }) },
  ball: { needs: ['portal'], options: () => ({ group: room, room: 'room', bounds, storage: { x: 0, z: -1 } }) },
  'spatial-pen': { needs: ['portal'], options: () => ({ group: room, room: 'room', bounds }) },
  hologram: { options: () => ({ group: room }) },
  mirror: { use: (api) => place(api.create({ width: 1, height: 1 })) },
  monitor: { needs: ['screen'] },
  'video-player': { needs: ['screen'] },
  'object-move': { options: () => ({ objects: new Map(), room: { halfW: 5, halfD: 5 }, colliders: [], player: () => player.group }) },
  paint: { options: () => ({ texture: canvasTexture() }) },
  'player-control': { skip: 'createPlayer の破棄経路で確認する' },
  water: { use: (api) => place(api.create({ radius: 1 })) },
  vr: { options: () => ({ renderer, camera: app.camera, scene, follow: () => ({ position: player.group.position, yaw: 0 }) }) },
  'world-link': { options: () => ({ player, links: [] }) }
};

const frame = () => new Promise((done) => { app.invalidate(); requestAnimationFrame(() => requestAnimationFrame(done)); });
const frames = async (count) => { for (let i = 0; i < count; i++) await frame(); };
function measure() {
  let objects = 0;
  scene.traverse(() => objects++);
  const { geometries, textures } = renderer.info.memory;
  return { geometries, textures, objects, elements: document.querySelectorAll('*').length, listeners: listeners(), intervals: timers() };
}

const load = async (id) => modules[`../../src/plugins/${id}/index.js`]();
async function install(id) {
  const { default: create, lang } = await load(id);
  const { options = () => undefined, use } = CASES[id] ?? {};
  const plugin = create(options());
  await host.use(lang && !plugin.lang ? { ...plugin, lang } : plugin);
  const clean = use?.(host.plugins.get(plugin.id));
  await frames(3);
  return () => { clean?.(); host.unload(plugin.id); };
}

globalThis.pluginRelease = {
  ready: () => !app.isPreparing(),
  // 停止できる標準プラグインの一覧。既定の公開がプラグインでないもの（部品だけのもの）は含めない
  async ids() {
    const found = [];
    for (const path of Object.keys(modules)) {
      const id = path.split('/').at(-2);
      if (!CASES[id]?.skip && typeof (await modules[path]()).default === 'function') found.push(id);
    }
    return found;
  },
  // 初回だけ作る共有の資源があるため、1回目の後を基準とし、さらに cycles 回繰り返した後の増加量を返す
  async check(id, cycles = 3) {
    const needs = [];
    for (const need of CASES[id]?.needs ?? []) needs.push(await install(need));
    const cycle = async () => { (await install(id))(); await frames(2); };
    await cycle();
    const before = measure();
    for (let i = 0; i < cycles; i++) await cycle();
    const after = measure();
    for (const remove of needs.reverse()) remove();
    return Object.fromEntries(Object.keys(after).map((key) => [key, after[key] - before[key]]).filter(([, value]) => value > 0));
  }
};
