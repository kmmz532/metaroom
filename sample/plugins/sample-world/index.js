// サンプルの世界（ロビー・庭・工場・部屋・ポータル）の組み立て。
// main.js は登録だけにして、配線はここに閉じる。
import * as THREE from 'three';
import { loadPref } from 'metaroom/prefs.js';
import { createLobby } from '../../rooms/lobby/index.js';
import { VESTIBULE } from '../../rooms/lobby/doorway.js';
import { installGarden } from '../../rooms/garden/install.js';
import { createFambiaFactoryRoom, FAMBIA_FACTORY_ROOM, FAMBIA_FACTORY_BOUNDS } from '../../rooms/fambia-factory/index.js';
import fambiaFactory from '../fambia-factory/index.js';
import portalGate from '../portal-gate/index.js';
import { resolveRoomPortals } from 'metaroom/plugins/portal/room-portals.js';
import { createDestinationRegistry } from 'metaroom/world';
import { LOBBY_PORTALS } from '../../rooms/lobby/portals.js';
import { GARDEN_PORTALS } from '../../rooms/garden/portals.js';
import { FAMBIA_FACTORY_PORTALS } from '../../rooms/fambia-factory/portals.js';

export default function sampleWorld() {
  return {
    id: 'sample-world',
    setup(context) {
      const { t, render: { scene } } = context;
      // ---- 描画 ----
      // 天井からの光は、影を付ける見た目（shaders プラグイン）のときだけ点ける
      const ceilingLight = new THREE.DirectionalLight(0xffffff, 0);
      ceilingLight.userData.shadowIntensity = 1;
      scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.2), ceilingLight);

      // ---- 部屋（幅 8 m × 奥行き 8 m、天井 5.6 m・2階あり） ----
      // 部屋と庭は別の部屋。それぞれのグループに入れ、今いる部屋だけを表示する
      const roomGroup = new THREE.Group();
      const gardenGroup = new THREE.Group();
      const fambiaFactoryRoot = new THREE.Group();
      scene.add(roomGroup, gardenGroup, fambiaFactoryRoot);
      const HALF = 4;
      const CEILING = 5.6;
      const { colliders, seats, surfaceAt, cameraCutaway, worldDoors: lobbyDoors } = createLobby(roomGroup, HALF, CEILING);

      // ---- 庭（部屋から離れた場所にある、もう1つの部屋。幅 48 m × 奥行き 48 m） ----
      const garden = installGarden(context, gardenGroup);
      // Register factory definitions before constructing the room that consumes them.
      context.use(fambiaFactory());
      const fambiaFactoryWorld = createFambiaFactoryRoom(fambiaFactoryRoot, context);
      fambiaFactoryRoot.visible = false;

      // ---- 部屋（歩ける空間。createPlayer が今いる部屋の範囲にプレイヤーとカメラを収める） ----
      context.register('room', FAMBIA_FACTORY_ROOM, {
        bounds: FAMBIA_FACTORY_BOUNDS,
        group: fambiaFactoryRoot,
        colliders: () => fambiaFactoryWorld.colliders,
        supports: () => fambiaFactoryWorld.supports
      });
      context.register('room', 'room', {
        // ロビーは身体同士が柔らかく押し合う
        avatarCollision: 'soft',
        bounds: { minX: -HALF, maxX: HALF, minZ: -HALF - VESTIBULE.depth, maxZ: HALF },
        group: roomGroup,
        // The orbit camera may pass outside the lobby shell; cameraCutaway
        // hides only the wall surfaces crossed between camera and avatar.
        camera: { margin: 2.5, bounds: { minX: -HALF, maxX: HALF, minZ: -HALF - 0.65, maxZ: HALF } },
        cameraCutaway,
        colliders: () => colliders,
        supports: () => colliders.filter((box) => box.topY !== undefined)
      });

      // ---- ポータル（各部屋の宣言を対にして、移動先は自動で決まる） ----
      const gates = resolveRoomPortals([...LOBBY_PORTALS, ...GARDEN_PORTALS, ...FAMBIA_FACTORY_PORTALS])
        .map((gate) => ({ ...gate, name: gate.name ?? t(gate.nameKey) }));
      context.use(portalGate({ showView: loadPref('sample:portal-view', true, (value) => typeof value === 'boolean') }));
      for (const def of gates) {
        def.gate = context.plugin('portal-gate').create({
          color: def.color, view: def.view, sign: { name: def.name, note: t('sample.portal.to') }
        });
        def.gate.position.set(def.at[0], 0, def.at[1]);
        def.gate.rotation.y = def.rotation;
        const roomGroups = { room: roomGroup, garden: gardenGroup, [FAMBIA_FACTORY_ROOM]: fambiaFactoryRoot };
        roomGroups[def.rooms[0]].add(def.gate);
      }
      // 移った先は、向こうのポータルの1.2 m 手前で、ポータルに背を向ける
      const exitOf = (id) => {
        const { at, rotation } = gates.find((g) => g.id === id);
        return { x: at[0] + Math.sin(rotation) * 1.2, z: at[1] + Math.cos(rotation) * 1.2, facing: rotation };
      };
      // 到着地点は Destination として登録する（V2-04）。ポータルは参照だけを渡し、
      // 位置・向きはここ（到着側）が決める
      const destinations = createDestinationRegistry();
      for (const gate of gates) {
        destinations.register(
          { worldId: 'sample', roomId: gate.rooms[0], spawnId: `gate:${gate.id}` },
          () => { const exit = exitOf(gate.id); return { position: [exit.x, 0, exit.z], yaw: exit.facing }; });
      }
      return { roomGroup, gardenGroup, fambiaFactoryRoot, garden, gates, exitOf, destinations, seats, surfaceAt, CEILING, worldDoor: id => lobbyDoors[id] ?? garden.worldDoors[id] };
    }
  };
}
