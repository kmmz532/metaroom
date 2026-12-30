import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  BoxObject,
  Collider,
  StaticObject,
  CylinderObject,
  FloorObject,
  Interactable,
  LightObject,
  Seat,
  ShapeObject,
  SphereObject,
  TextObject,
  createCreatorApi
} from '../src/creator-api.js';
import { createHooks, createPluginHost, createRegistries } from '../src/plugins.js';
import { createActionFinder } from '../src/interaction/actions.js';

// Nodeにはなく、three.jsのFileLoaderが読み込みの途中経過を伝えるために使う
globalThis.ProgressEvent ??= class ProgressEvent extends Event {};

function setup() {
  const scene = new THREE.Scene();
  const hooks = createHooks();
  const registries = createRegistries(hooks);
  const api = createCreatorApi({ scene, hooks, registries });
  const colliders = () => hooks.applyFilters('player:colliders', []);
  return { scene, hooks, registries, api, colliders };
}

test('addBox places a mesh with a standable collider in one call', () => {
  const { scene, api, colliders } = setup();
  const box = api.addBox({ position: [0, 0.5, -3], color: 0x39d5ff });
  assert.equal(scene.children.includes(box), true);
  assert.equal(box.material.color.getHex(), 0x39d5ff);
  assert.deepEqual(colliders(), [{ minX: -0.5, maxX: 0.5, minZ: -3.5, maxZ: -2.5, minY: 0, topY: 1 }]);
  // 消すと当たり判定も外れる（見えない壁を残さない）
  assert.equal(box.dispose(), true);
  assert.equal(scene.children.includes(box), false);
  assert.deepEqual(colliders(), []);
  assert.equal(box.dispose(), false);
});

test('addBox defaults sit on the floor and accept size forms', () => {
  const { api, colliders } = setup();
  const box = api.addBox({ size: [2, 1, 1] });
  assert.deepEqual(box.position.toArray(), [0, 0.5, -3]);
  assert.equal(colliders()[0].maxX, 1);
  const plain = api.addBox({ collider: false, position: { x: 5 } });
  assert.equal(plain.position.x, 5);
  assert.equal(colliders().length, 1);
  assert.throws(() => api.addBox({ colour: 'red' }), /知らないオプション colour/);
  assert.throws(() => api.addBox({ size: 0 }), /size は正の数/);
  assert.throws(() => api.addBox({ position: ['a', 0, 0] }), /position/);
});

test('addSphere, addCylinder and addFloor place shapes without THREE boilerplate', () => {
  const { scene, api, colliders } = setup();
  const ball = api.addSphere({ radius: 0.5, position: [2, 0.5, -3], color: '#ff8800' });
  const pillar = api.addCylinder({ radius: 0.4, height: 1.2, position: [-2, 0.6, -3] });
  const floor = api.addFloor({ size: [10, 8], color: 0x334155 });
  assert.equal(scene.children.length, 3);
  assert.equal(ball.geometry.type, 'SphereGeometry');
  assert.equal(pillar.geometry.type, 'CylinderGeometry');
  assert.equal(floor.rotation.x, -Math.PI / 2);
  // 床は当たり判定なし、球と柱はあり
  assert.equal(colliders().length, 2);
  assert.ok(Math.abs(colliders()[1].topY - 1.2) < 1e-6);
});

test('addCollider attaches to a hand-made mesh and removes cleanly', () => {
  const { scene, api, colliders } = setup();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial());
  mesh.position.set(1, 1, -2);
  scene.add(mesh);
  const handle = api.addCollider(mesh, { top: false });
  assert.equal(colliders().length, 1);
  assert.equal(colliders()[0].topY, undefined);
  assert.equal(handle.remove(), true);
  assert.deepEqual(colliders(), []);
});

test('sound has no core entry; it belongs to the audio plugin playSfx', () => {
  const { api } = setup();
  assert.equal(api.playSound, undefined);
});

test('addFloor は [幅, 奥行き] でも [幅, 高さ, 奥行き] でも同じ大きさになる', () => {
  const { api } = setup();
  for (const size of [[8, 6], [8, 1, 6]]) {
    const { width, height } = api.addFloor({ size }).geometry.parameters;
    assert.deepEqual([width, height], [8, 6]);
  }
});

test('addBox interact declares a nearby action without registry boilerplate', () => {
  const { api, registries } = setup();
  let opened = 0;
  const box = api.addBox({
    position: [0, 0.5, -3],
    interact: [
      { verb: '開ける', name: '箱', run: (target) => { assert.equal(target, box); opened++; } },
      { verb: '叩く', run: () => { opened += 10; } }
    ]
  });
  const finder = createActionFinder({
    registries,
    distanceTo: (target) => Math.hypot(target.x, target.z + 2),
    reach: 2
  });
  const selection = finder.findSelection();
  assert.equal(selection.action.verb, '開ける');
  assert.deepEqual(selection.choices.map((choice) => choice.verb), ['開ける', '叩く']);
  selection.action.run();
  assert.equal(opened, 1);
  // 消すと操作も外れる（見えない案内を残さない）
  box.dispose();
  assert.equal(finder.find(), null);
});

test('addInteractable accepts a function shorthand and rejects bad specs with reasons', () => {
  const { scene, api, registries } = setup();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
  mesh.position.set(0, 0.5, -1);
  scene.add(mesh);
  let runs = 0;
  const handle = api.addInteractable(mesh, () => { runs++; });
  const finder = createActionFinder({ registries, distanceTo: () => 0.5, reach: 2 });
  assert.equal(finder.find().verb, '調べる');
  finder.find().run();
  assert.equal(runs, 1);
  assert.equal(handle.remove(), true);
  assert.equal(finder.find(), null);
  assert.throws(() => api.addInteractable(mesh, { verb: '開ける' }), /run/);
  assert.throws(() => api.addBox({ interact: { run: () => {}, bogus: 1 } }), /知らないオプション bogus/);
  assert.equal(scene.children.filter((child) => child !== mesh).length, 0);
});

test('seat: true makes a placed box sittable and dispose removes the seat', () => {
  const { scene, api, registries } = setup();
  const bench = api.addBox({ size: [1.8, 0.45, 0.6], position: [2, 0.225, -3], seat: true });
  const seats = [...registries.of('seat').values()].map((entry) => entry.seat);
  // 幅1.8 mには3人が並んで座れる
  assert.deepEqual(seats, [1.4, 2, 2.6].map((x) => ({ x, wz: -3, seatY: 0.45, faceYaw: 0 })));
  const one = api.addBox({ size: [1.8, 0.45, 0.6], position: [2, 0.225, -6], seat: { count: 1 } });
  assert.equal(registries.of('seat').values().length, 4);
  one.dispose();
  bench.dispose();
  assert.equal(registries.of('seat').values().length, 0);
  assert.equal(scene.children.includes(bench), false);
});

test('addSeat derives the seat from a hand-made mesh and validates options', () => {
  const { scene, api, registries } = setup();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 1), new THREE.MeshStandardMaterial());
  mesh.position.set(-2, 0.25, -4);
  mesh.rotation.y = Math.PI;
  scene.add(mesh);
  const handle = api.addSeat(mesh, { offset: [0.2, 0] });
  assert.deepEqual(handle.seat, { x: -1.8, wz: -4, seatY: 0.5, faceYaw: Math.PI });
  assert.equal(handle.remove(), true);
  assert.equal(handle.remove(), false);
  assert.equal(registries.of('seat').values().length, 0);
  assert.throws(() => api.addSeat(mesh, { yaw: 0, faceYaw: 1 }), /どちらか一方/);
  assert.throws(() => api.addBox({ seat: { height: 0 } }), /height は正の数/);
  assert.throws(() => api.addBox({ seat: { colour: 1 } }), /知らないオプション colour/);
  // 失敗した指定では物も置かれない
  assert.equal(scene.children.length, 1);
});

test('addLight places point/directional/ambient lights and disposes', () => {
  const { scene, api } = setup();
  const lamp = api.addLight({ position: [0, 3, -3], color: 0xffd9a0 });
  assert.equal(lamp.isPointLight, true);
  assert.equal(scene.children.includes(lamp), true);
  assert.equal(api.addLight({ type: 'directional' }).isDirectionalLight, true);
  assert.equal(api.addLight({ type: 'ambient' }).isAmbientLight, true);
  assert.throws(() => api.addLight({ type: 'spot' }), /type/);
  assert.throws(() => api.addLight({ intensity: -1 }), /intensity/);
  assert.equal(lamp.dispose(), true);
  assert.equal(scene.children.includes(lamp), false);
  assert.equal(lamp.dispose(), false);
});

test('addText needs a browser canvas and rejects unknown options first', () => {
  const { api } = setup();
  assert.throws(() => api.addText('hi', { colour: 'red' }), /知らないオプション colour/);
  assert.throws(() => api.addText('hi'), /canvas/);
});

test('class form: construct without app, objects.add activates, remove and re-add', () => {
  const { scene, api, colliders, registries } = setup();
  let opened = null;
  const bench = new BoxObject({
    size: [1.8, 0.45, 0.6],
    position: [2, 0.225, -3],
    seat: true,
    interact: { verb: '開ける', run: (target) => { opened = target; } }
  });
  assert.ok(bench instanceof BoxObject);
  assert.ok(bench instanceof ShapeObject);
  assert.ok(bench instanceof StaticObject);
  // 作っただけでは部屋に入っていない（表示・判定・座席・操作なし）
  assert.equal(bench.added, false);
  assert.equal(scene.children.includes(bench.mesh), false);
  assert.deepEqual(colliders(), []);
  assert.equal([...registries.of('seat').values()].length, 0);
  const finder = createActionFinder({ registries, distanceTo: () => 0.5, reach: 2 });
  assert.equal(finder.find(), null);

  assert.equal(api.objects.add(bench), bench);
  assert.equal(bench.added, true);
  assert.equal(scene.children.includes(bench.mesh), true);
  assert.equal(bench.object, bench.mesh);
  assert.deepEqual(bench.position.toArray(), [2, 0.225, -3]);
  assert.equal(colliders().length, 1);
  assert.equal(bench.collider, colliders()[0]);
  assert.equal([...registries.of('seat').values()].length, 3);
  assert.equal(bench.seat.seat.seatY, 0.45);
  finder.find().run();
  assert.equal(opened, bench);
  // 同じ部屋への再 add は何もしない
  api.objects.add(bench);
  assert.equal(colliders().length, 1);

  bench.setColor('#ff8800');
  assert.equal(bench.mesh.material.color.getHex(), 0xff8800);
  bench.visible = false;
  assert.equal(bench.mesh.visible, false);

  // remove は素材を破棄しないので、また add できる
  assert.equal(api.objects.remove(bench), true);
  assert.equal(bench.added, false);
  assert.equal(scene.children.includes(bench.mesh), false);
  assert.deepEqual(colliders(), []);
  assert.equal([...registries.of('seat').values()].length, 0);
  assert.equal(finder.find(), null);
  assert.equal(api.objects.remove(bench), false);
  api.objects.add(bench);
  assert.equal(colliders().length, 1);

  assert.equal(bench.dispose(), true);
  assert.equal(bench.disposed, true);
  assert.equal(scene.children.includes(bench.mesh), false);
  assert.deepEqual(colliders(), []);
  assert.equal(bench.dispose(), false);
  assert.throws(() => api.objects.add(bench), /dispose\(\) 済み/);
  assert.throws(() => api.objects.add({}), /BoxObject \/ AvatarEntity 等/);
  assert.throws(() => api.objects.remove({}), /BoxObject \/ AvatarEntity 等/);

  for (const Klass of [SphereObject, CylinderObject, FloorObject]) {
    const obj = new Klass();
    assert.equal(obj.added, false);
    api.objects.add(obj);
    assert.equal(scene.children.includes(obj.mesh), true);
    obj.dispose();
  }
  assert.throws(() => new BoxObject({ colour: 'red' }), /知らないオプション colour/);
});

test('class form covers text, light and attachments for hand-made meshes', () => {
  const { scene, api, colliders, registries } = setup();
  const lamp = new LightObject({ position: [0, 3, -3], color: 0xffd9a0 });
  assert.equal(lamp.light.isPointLight, true);
  assert.equal(scene.children.includes(lamp.light), false);
  api.objects.add(lamp);
  assert.equal(scene.children.includes(lamp.light), true);
  lamp.setIntensity(5).setColor('#ffffff');
  assert.equal(lamp.intensity, 5);
  assert.throws(() => lamp.setIntensity(-1), /intensity/);
  assert.equal(api.objects.remove(lamp), true);
  assert.equal(scene.children.includes(lamp.light), false);
  api.objects.add(lamp);
  assert.equal(lamp.dispose(), true);
  assert.equal(scene.children.includes(lamp.light), false);

  assert.throws(() => new TextObject('hi', { colour: 'red' }), /知らないオプション colour/);
  assert.throws(() => new TextObject('hi'), /canvas/);

  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 1), new THREE.MeshStandardMaterial());
  mesh.position.set(-2, 0.25, -4);
  scene.add(mesh);
  const collider = new Collider(mesh, { top: false });
  assert.equal(collider.added, false);
  assert.deepEqual(colliders(), []);
  api.objects.add(collider);
  assert.equal(colliders().length, 1);
  assert.equal(collider.collider.topY, undefined);
  let operated = null;
  const interactable = new Interactable(mesh, (target) => { operated = target; });
  const finder = createActionFinder({ registries, distanceTo: () => 0.5, reach: 2 });
  assert.equal(finder.find(), null);
  api.objects.add(interactable);
  finder.find().run();
  assert.equal(operated, mesh);
  const seat = new Seat(mesh);
  assert.equal(seat.seat, null);
  api.objects.add(seat);
  assert.equal(seat.seat.seatY, 0.5);
  assert.equal(interactable.dispose(), true);
  assert.equal(seat.remove(), true);
  api.objects.add(seat);
  assert.equal(seat.seat.seatY, 0.5);
  assert.equal(collider.remove(), true);
  assert.deepEqual(colliders(), []);
  assert.equal(collider.remove(), false);
});

test('objects namespace groups the same functions; direct form stays usable', () => {
  const { scene, api, colliders } = setup();
  // 名前空間形と直下形は同じ関数（どちらで書いても同じ、移行の強制なし）
  for (const name of ['addBox', 'addSphere', 'addCylinder', 'addFloor', 'addCollider', 'addInteractable', 'addSeat', 'addText', 'addLight'])
    assert.equal(api.objects[name], api[name], name);
  const viaNamespace = api.objects.addBox({ position: [0, 0.5, -3] });
  const viaDirect = api.addBox({ position: [2, 0.5, -3] });
  assert.equal(scene.children.includes(viaNamespace), true);
  assert.equal(scene.children.includes(viaDirect), true);
  assert.equal(colliders().length, 2);
  viaNamespace.dispose();
  viaDirect.dispose();
  assert.deepEqual(colliders(), []);
  // クラス形は作って objects.add で入れる
  const viaClass = new BoxObject({ position: [-2, 0.5, -3] });
  assert.equal(scene.children.includes(viaClass.mesh), false);
  api.objects.add(viaClass);
  assert.equal(scene.children.includes(viaClass.mesh), true);
  viaClass.dispose();
  // コンストラクタに app / context / objects は渡せない
  assert.throws(() => new BoxObject(api.objects, { position: [-4, 0.5, -3] }), /知らないオプション/);

  // app.js と同じく services へ広げると、プラグインの context.objects として届く
  const host = createPluginHost({ ...api });
  let seen = null;
  host.use({
    id: 'objects-probe',
    setup(context) {
      seen = context;
      context.objects.addBox({ position: [4, 0.5, -3] });
      const bench = new BoxObject({ position: [6, 0.225, -3], size: [1.8, 0.45, 0.6], seat: true });
      context.objects.add(bench);
      bench.dispose();
    }
  });
  assert.equal(seen.objects.addBox, api.addBox);
  assert.equal(seen.addBox, api.addBox);
  assert.equal(colliders().length, 1);
});

test('a creator subclass inherits seat, interact and dispose', () => {
  const { scene, api, colliders, registries } = setup();
  let operated = null;
  class MyBench extends BoxObject {
    constructor() {
      super({
        size: [1.8, 0.45, 0.6],
        position: [-2, 0.225, -3],
        color: 0x8a5a2b,
        seat: true,
        interact: { verb: '調べる', run: (bench) => { operated = bench; } }
      });
    }
    sitSpot() { return this.seat.seat; }
  }
  const bench = new MyBench();
  assert.equal(bench.added, false);
  assert.equal(scene.children.includes(bench.mesh), false);
  api.objects.add(bench);
  assert.ok(bench instanceof MyBench);
  assert.ok(bench instanceof BoxObject);
  assert.equal(scene.children.includes(bench.mesh), true);
  assert.equal(colliders().length, 1);
  assert.deepEqual(bench.sitSpot(), { x: -2, wz: -3, seatY: 0.45, faceYaw: 0 });
  const finder = createActionFinder({ registries, distanceTo: () => 0.5, reach: 2 });
  finder.find().run();
  // interact の run には継承した自分のクラスそのものが渡る
  assert.equal(operated, bench);
  assert.equal(bench.dispose(), true);
  assert.equal(scene.children.includes(bench.mesh), false);
  assert.deepEqual(colliders(), []);
  assert.equal([...registries.of('seat').values()].length, 0);
  assert.equal(finder.find(), null);
});

test('モデルにも座席と操作を付けられ、並んで座る席は幅に均等に分かれる', async () => {
  const { api, registries, colliders } = setup();
  // 幅2 m、奥行き0.5 m、高さ0.5 mの面
  const points = new Float32Array([-1, 0.5, -0.25, -1, 0.5, 0.25, 1, 0.5, 0.25, 1, 0.5, 0.25, 1, 0.5, -0.25, -1, 0.5, -0.25, 0, 0, 0, 0.1, 0, 0, 0, 0.5, 0]);
  const gltf = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 9, type: 'VEC3', min: [-1, 0, -0.25], max: [1, 0.5, 0.25] }],
    bufferViews: [{ buffer: 0, byteLength: points.byteLength }],
    buffers: [{ byteLength: points.byteLength, uri: `data:application/octet-stream;base64,${Buffer.from(points.buffer).toString('base64')}` }]
  };
  const url = `data:model/gltf+json;base64,${Buffer.from(JSON.stringify(gltf)).toString('base64')}`;
  assert.throws(() => api.objects.addModel(url, { seat: { count: 0 } }), /count/);
  const bench = api.objects.addModel(url, { position: [4, 0, -6], rotationY: Math.PI / 2, seat: { count: 2 }, interact: { verb: '調べる', run() {} } });
  assert.equal(registries.of('seat').values().length, 0, '読み込むまでは座れない');
  assert.equal(await bench.ready, bench);
  const seats = [...registries.of('seat').values()].map(({ seat }) => [seat.x, seat.wz, seat.seatY].map((v) => +v.toFixed(3)));
  assert.deepEqual(seats.sort((a, b) => a[1] - b[1]), [[4, -6.5, 0.5], [4, -5.5, 0.5]]);
  assert.equal(registries.of('interactable').values().length, 1);
  bench.dispose();
  assert.deepEqual([registries.of('seat').values().length, registries.of('interactable').values().length, colliders().length], [0, 0, 0]);
});
