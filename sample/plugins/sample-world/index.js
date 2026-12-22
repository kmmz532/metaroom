// サンプルの世界（ロビー・庭・工場・エリア・ポータル）の組み立て。
// main.js は登録だけにして、配線はここに閉じる。
import * as THREE from 'three';
import { loadPref } from 'metaroom/prefs.js';
import { createLobby } from '../../rooms/lobby/index.js';
import { installGarden } from '../../rooms/garden/install.js';
import { createFambiaFactoryRoom, FAMBIA_FACTORY_AREA, FAMBIA_FACTORY_BOUNDS } from '../../rooms/fambia-factory/index.js';
import fambiaFactory from '../fambia-factory/index.js';
import portalGate from '../portal-gate/index.js';
import { resolveRoomPortals } from 'metaroom/plugins/portal/room-portals.js';
import { LOBBY_PORTALS } from '../../rooms/lobby/portals.js';
import { GARDEN_PORTALS } from '../../rooms/garden/portals.js';
import { FAMBIA_FACTORY_PORTALS } from '../../rooms/fambia-factory/portals.js';

export default function sampleWorld() {
  return {
    id: 'sample-world',
    setup(context) {
      const app = context.app;
      const { t, scene, host } = app;
      // ---- 描画 ----
      // 天井からの光は、影を付ける見た目（shaders プラグイン）のときだけ点ける
      const ceilingLight = new THREE.DirectionalLight(0xffffff, 0);
      ceilingLight.userData.shadowIntensity = 1;
      scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.2), ceilingLight);

      // ---- 部屋（幅 8 m × 奥行き 8 m、天井 2.8 m） ----
      // 部屋と庭は別のエリア。それぞれのグループに入れ、今いるエリアだけを表示する
      const roomGroup = new THREE.Group();
      const gardenGroup = new THREE.Group();
      const fambiaFactoryRoot = new THREE.Group();
      scene.add(roomGroup, gardenGroup, fambiaFactoryRoot);
      const HALF = 4;
      const CEILING = 2.8;
      const { colliders, seats, surfaceAt } = createLobby(roomGroup, HALF, CEILING);

      // ---- 庭（部屋から離れた場所にある、もう1つのエリア。幅 48 m × 奥行き 48 m） ----
      const garden = installGarden(app, gardenGroup);
      // Register factory definitions before constructing the room that consumes them.
      host.use(fambiaFactory());
      const fambiaFactoryWorld = createFambiaFactoryRoom(fambiaFactoryRoot, app);
      fambiaFactoryRoot.visible = false;

      // ---- エリア（歩ける空間。createPlayer が今いるエリアの範囲にプレイヤーとカメラを収める） ----
      host.registries.register('area', FAMBIA_FACTORY_AREA, {
        bounds: FAMBIA_FACTORY_BOUNDS,
        group: fambiaFactoryRoot,
        colliders: () => fambiaFactoryWorld.colliders,
        supports: () => fambiaFactoryWorld.supports
      });
      host.registries.register('area', 'room', {
        bounds: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF },
        group: roomGroup,
        camera: { bounds: { minX: -HALF, maxX: HALF, minZ: -HALF - 0.65, maxZ: HALF } },
        colliders: () => colliders,
        supports: () => colliders.filter((box) => box.topY !== undefined)
      });

      // ---- ポータル（各部屋の宣言を対にして、移動先は自動で決まる） ----
      const gates = resolveRoomPortals([...LOBBY_PORTALS, ...GARDEN_PORTALS, ...FAMBIA_FACTORY_PORTALS])
        .map((gate) => ({ ...gate, name: gate.name ?? t(gate.nameKey) }));
      host.use(portalGate({ showView: loadPref('sample:portal-view', true, (value) => typeof value === 'boolean') }));
      for (const def of gates) {
        def.gate = host.plugins.get('portal-gate').create({
          color: def.color, view: def.view, sign: { name: def.name, note: t('sample.portal.to') }
        });
        def.gate.position.set(def.at[0], 0, def.at[1]);
        def.gate.rotation.y = def.rotation;
        const areaGroups = { room: roomGroup, garden: gardenGroup, [FAMBIA_FACTORY_AREA]: fambiaFactoryRoot };
        areaGroups[def.areas[0]].add(def.gate);
      }
      // 移った先は、向こうのポータルの1.2 m 手前で、ポータルに背を向ける
      const exitOf = (id) => {
        const { at, rotation } = gates.find((g) => g.id === id);
        return { x: at[0] + Math.sin(rotation) * 1.2, z: at[1] + Math.cos(rotation) * 1.2, facing: rotation };
      };
      return { roomGroup, gardenGroup, fambiaFactoryRoot, garden, gates, exitOf, seats, surfaceAt, CEILING };
    }
  };
}
