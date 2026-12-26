// 部屋に置く物（オブジェクト）。物の種類・置いた物・性質・部屋を登録先で管理する。
//
// 登録先
//   object-type: 物の種類。{ create(params, def), traits? }。create は three.js のオブジェクトを返す。
//                traits は、その種類の物に既定で付ける性質（椅子なら seat と movable）
//   object-trait: 性質の処理。{ apply({ id, def, value, object, objects }) }。登録を取り消す関数を返してもよい
//   object: 置いた物。{ type, position: [x, z] | [x, y, z], rotation（度）, params?, label?, <性質の名前>: 値 }
//   room: 部屋。{ id, requires?, objects: { id: 物 }, bounds?, group?, colliders?, supports?, ... }。
//         defineRoom で作り、loadRoom で部屋そのものを登録先 room に登録して物を置く。
//         空間としての性質（bounds・group・colliders・supports・build・prepare・preview・
//         viewDistance・ceilingAt・camera）は部屋自身が持ち、createRooms が読む
//
// metaroom が用意する性質
//   wall: true で近くの壁の表面に付ける。rotation を書いた場合は向きを変えず、奥行きだけを合わせる
//   seat: 座れる。true で座面の高さと向きを形から求める。違うときだけ
//         { height?, face?（座った人が向く方向。物の向きからの差・度）, approach?（近づく方向・度）, ...ほかの項目 } で指定する
//   movable: 持ち運べる・配置を変えられる（object-move プラグインに渡す）。{ radius, gripHeight, gripWidth, lift, top?, size? }
//   collider: 通れない。true で物の外形（箱・円・凸多角形）を判定にする。{ top: true } で上に乗れる（机など）
// 「調べる」「画面を映す」などの性質は、プラグインが object-trait に登録して追加する
import * as THREE from 'three';
import { runDisposers } from '../plugins.js';
import { StaticObject } from './world-object.js';
import { followingShape } from './collider.js';
import { footprintOf, outerVertices, verticesOf } from './footprint.js';
import { attachToWall, measureSeat } from './shape-probe.js';

const DEG = Math.PI / 180;
// この順に付ける。壁に付けて位置を決めてから座席を作り、持ち運べる椅子は座席と一緒に動かす
const CORE_TRAITS = ['wall', 'seat', 'movable', 'collider'];
const RESERVED = new Set(['type', 'position', 'rotation', 'params', 'label']);

// 物のローカル座標の範囲 [minX, maxX, minZ, maxZ] の四隅を、ワールド座標で返す
function footprintCorners(object, [x0, x1, z0, z1]) {
  const corner = new THREE.Vector3();
  return [[x0, z0], [x1, z0], [x0, z1], [x1, z1]].flatMap(([x, z]) =>
    object.localToWorld(corner.set(x, 0, z)).toArray());
}

// 当たり判定を求める頂点を、物のローカル座標で返す
function verticesIn(object, box) {
  if (box) return [[box[0], box[2]], [box[1], box[2]], [box[0], box[3]], [box[1], box[3]]].flatMap(([x, z]) => [x, 0, z]);
  return outerVertices(verticesOf(object, object.matrixWorld.clone().invert()));
}

export function defineRoom(room) {
  if (!room?.id) throw new Error('部屋には id が必要です');
  // 旧形（部屋の中に areas/rooms を持つ）は黙って無視せず、理由付きで弾く
  if (room.areas !== undefined || room.rooms !== undefined)
    throw new Error('部屋の空間性質は defineRoom の直下に書いてください（areas/rooms フィールドは廃止）');
  return { requires: [], objects: {}, ...room };
}

// 部屋ごとに分けた一覧。今いる部屋の分だけを調べるため、ほかの部屋の物が増えても処理は増えない
function createRoomList() {
  const fixed = new Map(); // 部屋の id（部屋に属さない物は null）→ 配列
  const carried = []; // 持ち運べる物。動いた先の部屋で調べる
  return {
    fixed: (room) => {
      if (!fixed.has(room)) fixed.set(room, []);
      return fixed.get(room);
    },
    carried,
    in(room) {
      const here = room === null ? [] : (fixed.get(room) ?? []);
      const moved = carried.filter((entry) => entry.present(room)).map(({ item }) => item);
      return [...(fixed.get(null) ?? []), ...here, ...moved];
    }
  };
}

export function createObjects(host, { parent }) {
  const { registries } = host;
  for (const type of ['object-type', 'object-trait', 'object', 'room'])
    if (!registries.has(type)) registries.define(type);
  const placed = new Map(); // id → { instance, def, object, disposers }
  const parents = new Map(); // id → 置く先（loadRoom の parent。なければ createObjects の parent）
  const seats = [];
  const movable = new Map();
  const colliders = [];
  const owners = new Map(); // 物の id → 部屋の id（loadRoom で置いた物）
  // プレイヤーにつなぐ座席と当たり判定
  const connected = { seats: createRoomList(), colliders: createRoomList() };
  const worldPos = new THREE.Vector3();

  // 性質を合わせる。種類の既定（traits）に、置いた物の指定を重ねる。false を指定するとその性質を外す
  function traitsOf(type, def) {
    const traits = { ...(type.traits ?? {}) };
    for (const [key, value] of Object.entries(def)) if (!RESERVED.has(key)) traits[key] = value;
    for (const key of Object.keys(traits)) if (traits[key] === false || traits[key] == null) delete traits[key];
    return traits;
  }

  // フック object:material（書き換え）で、置く物の素材を変える。1つの物の中で共有している素材は、変えた後も共有する
  function filterMaterials(id, def, object) {
    const changed = new Map();
    object.traverse((mesh) => {
      if (!mesh.material) return;
      const change = (material) => {
        if (!changed.has(material))
          changed.set(material, host.hooks.applyFilters('object:material', material, { id, def, mesh, object }));
        return changed.get(material);
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(change) : change(mesh.material);
    });
  }

  function place(id, def, registration = null) {
    if (placed.has(id)) throw new Error(`物 ${id} はすでに置かれています`);
    const type = registries.of('object-type').get(def.type);
    if (!type) throw new Error(`物の種類 ${def.type} はありません`);
    const object = type.create(def.params ?? {}, def);
    const instance = new StaticObject(id, def.type);
    instance.setRoom(owners.get(id) ?? null);
    instance.bind(object);
    const [x, a, b] = def.position ?? [0, 0];
    if (b === undefined) object.position.set(x, 0, a);
    else object.position.set(x, a, b);
    object.rotation.y = (def.rotation ?? 0) * DEG;
    object.name ||= id;
    const record = { instance, def, object, registration, disposers: [] };
    placed.set(id, record);
    const traits = traitsOf(type, def);
    record.carriable = 'movable' in traits;
    const orderOf = (name) => (CORE_TRAITS.includes(name) ? CORE_TRAITS.indexOf(name) : CORE_TRAITS.length);
    const order = Object.keys(traits).sort((p, q) => orderOf(p) - orderOf(q));
    try {
      filterMaterials(id, def, object);
      (parents.get(id) ?? parent).add(object);
      object.updateMatrixWorld(true);
      for (const name of order) {
        const trait = registries.of('object-trait').get(name);
        if (!trait) throw new Error(`性質 ${name} はありません（物 ${id}）`);
        const off = trait.apply({ id, instance, def, value: traits[name], object, objects: api, label: def.label ?? id });
        if (typeof off === 'function') record.disposers.push(off);
      }
      instance.activate();
      host.hooks.emit('object:place', { id, instance, def, object });
    } catch (error) {
      // 途中まで付けた性質と物を片付ける
      discard(id, record);
      throw error;
    }
    return object;
  }

  function discard(id, record) {
    // Invalidate the identity before callbacks can observe partially removed resources.
    if (!record.instance.dispose()) return null;
    const failure = runDisposers(record.disposers);
    record.object.removeFromParent();
    placed.delete(id);
    return failure;
  }

  function remove(id) {
    const record = placed.get(id);
    if (!record || !record.instance.active) return false;
    const failure = discard(id, record);
    host.hooks.emit('object:remove', { id, instance: record.instance });
    if (failure) throw failure.error;
    return true;
  }

  // 置いた物（object の登録）を、登録と取り消しに合わせて置く・片付ける
  host.hooks.on('registry:object', ({ action, id, value, registration }) => {
    if (action === 'add') place(id, value, registration);
    else if (placed.get(id)?.registration === registration) remove(id);
  });

  const listItem = (list, item) => {
    list.push(item);
    return () => {
      const i = list.indexOf(item);
      if (i >= 0) list.splice(i, 1);
    };
  };

  // 物の座席・当たり判定を、プレイヤーが今いる部屋に応じて調べる一覧へ加える
  function connect(list, id, item) {
    const owner = owners.get(id) ?? null;
    const { object, carriable } = placed.get(id);
    if (!carriable) return listItem(list.fixed(owner), item);
    return listItem(list.carried, {
      item,
      present(room) {
        const at = movable.get(id)?.target.room ?? owner;
        return object.visible && (at === null || at === room); // 持っている間、元の物は隠れている
      }
    });
  }

  const coreTraits = {
    wall: {
      apply({ id, def, object }) {
        if (attachToWall(object, { keepYaw: def.rotation !== undefined }).length)
          console.warn(`物 ${id} の近くに壁が見つからないため、指定した位置に置きました`);
      }
    },
    seat: {
      apply({ id, instance, value, object, label }) {
        const { height, face, approach, ...rest } = value === true ? {} : value;
        object.getWorldPosition(worldPos);
        const measured = height === undefined || face === undefined ? measureSeat(object) : undefined;
        const seat = instance.bind({
          ...rest,
          id,
          label: rest.label ?? label,
          x: worldPos.x,
          z: worldPos.z,
          wz: worldPos.z,
          seatY: height ?? measured?.seatY ?? 0.45,
          faceYaw: face === undefined ? (measured?.faceYaw ?? object.rotation.y) : object.rotation.y + face * DEG,
          ...(approach === undefined ? {} : { approachYaw: object.rotation.y + approach * DEG })
        });
        placed.get(id).seat = seat;
        const offs = [listItem(seats, seat), connect(connected.seats, id, seat)];
        return () => offs.forEach((off) => off());
      }
    },
    movable: {
      apply({ id, instance, value, object, label }) {
        const seat = placed.get(id).seat ?? null;
        object.getWorldPosition(worldPos);
        const {
          radius = 0.34,
          gripHeight = 0.44,
          gripWidth = 0.21,
          lift = 0.32,
          top,
          size
        } = value === true ? {} : value;
        movable.set(id, instance.bind({
          id,
          group: object,
          seat,
          target: seat ?? instance.bind({ x: worldPos.x, z: worldPos.z, wz: worldPos.z }),
          label,
          radius,
          gripHeight,
          gripWidth,
          lift,
          top,
          size,
          initial: [object.position.x, object.position.z, object.rotation.y]
        }));
        return () => movable.delete(id);
      }
    },
    collider: {
      apply({ id, instance, value, object }) {
        const options = value === true ? {} : value;
        // box: [minX, maxX, minZ, maxZ] を指定すると、見た目ではなく物のローカル座標の範囲を使う（取っ手などを除く）
        const vertices = verticesOf(object);
        const measured = footprintOf(options.box
          ? footprintCorners(object, options.box)
          : outerVertices(vertices));
        if (!measured) return;
        // 持ち運べる物の判定は、物と一緒に動かす
        const collider = instance.bind(placed.get(id).carriable
          ? followingShape(object, verticesIn(object, options.box), (points) => footprintOf(points).shape)
          : measured.shape);
        if (options.top === true) {
          collider.topY = 0;
          if (vertices.length) {
            collider.topY = -Infinity;
            for (let i = 1; i < vertices.length; i += 3) collider.topY = Math.max(collider.topY, vertices[i]);
          }
        }
        else if (Number.isFinite(options.top)) collider.topY = options.top;
        const offs = [listItem(colliders, collider), connect(connected.colliders, id, collider)];
        return () => offs.forEach((off) => off());
      }
    }
  };
  for (const name of CORE_TRAITS)
    if (!registries.of('object-trait').has(name)) registries.register('object-trait', name, coreTraits[name]);
  // 見た目のない目印。調べる場所など、位置と性質だけを持つ物に使う
  if (!registries.of('object-type').has('marker'))
    registries.register('object-type', 'marker', { create: () => new THREE.Group() });

  // 座席と当たり判定をプレイヤーにつなぐ。部屋の物は、その部屋にいる間だけ調べる
  for (const [hook, list] of [['player:seats', connected.seats], ['player:colliders', connected.colliders]])
    host.hooks.filter(hook, (given, { room = null } = {}) => {
      const added = list.in(room);
      // createPlayer の seats や部屋の colliders() で渡し済みの物は重ねない
      return added.length ? [...new Set([...given, ...added])] : given;
    });

  // 部屋の物を置く。部屋を登録し、物を object に登録する。取り消す関数を返す
  // options.parent: この部屋の物を置く three.js のグループ（部屋ごとに表示を切り替える場合など）
  function loadRoom(room, { parent: roomParent } = {}) {
    const missing = room.requires.filter((id) => !host.plugins.has(id));
    if (missing.length) throw new Error(`部屋 ${room.id} には ${missing.join('・')} が必要です`);
    const offs = [registries.register('room', room.id, room)];
    try {
      for (const [id, def] of Object.entries(room.objects)) {
        owners.set(id, room.id);
        offs.push(() => owners.delete(id));
        if (roomParent) {
          parents.set(id, roomParent);
          offs.push(() => parents.delete(id));
        }
        offs.push(registries.register('object', id, def));
      }
    } catch (error) {
      runDisposers(offs);
      throw error;
    }
    return () => {
      const failure = runDisposers(offs);
      if (failure) throw failure.error;
    };
  }

  const api = {
    place,
    remove,
    loadRoom,
    get: (id) => placed.get(id)?.object,
    instance: (id) => placed.get(id)?.instance,
    definition: (id) => placed.get(id)?.def,
    ids: () => [...placed.keys()],
    // 座れる場所の配列（player/sitting に渡す）・持ち運べる物の Map（object-move に渡す）・当たり判定の配列
    seats,
    movable,
    colliders
  };
  return api;
}
