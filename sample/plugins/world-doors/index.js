// ほかのワールドへの入口の扉を、人が近づくと開き、離れると閉じる。
//
// options
//   player: { group } / currentRoom(): 今いる部屋
//   doors: [{ room, anchor: { x, y, z }, view, door }]
//     door(): world-door.js の扉を返す（部屋の組み立てが終わるまでは undefined でよい）/ view: 奥に映す絵の素材名
//     near: 扉が開く距離（既定 2.6 m）
import * as THREE from 'three';

const LEAVE = 0.5; // 開く距離よりこれだけ離れると閉じる（境で開閉を繰り返さない）

export default function worldDoors({ player: { group: player }, currentRoom, doors }) {
  return {
    id: 'world-doors',
    setup(context) {
      const states = doors.map(({ near = 2.6, ...entry }) => ({ ...entry, near, open: false }));
      const pictures = new Map();
      function show(material, view) {
        if (!pictures.has(view)) pictures.set(view, new THREE.TextureLoader().loadAsync(context.assets.url(view)).then(texture => {
          texture.colorSpace = THREE.SRGBColorSpace;
          return texture;
        }));
        pictures.get(view).then(map => {
          material.map = map;
          material.color.set(0xffffff);
          material.needsUpdate = true;
          context.invalidate?.();
        }, () => pictures.delete(view)); // 読み込めないときは暗いままにし、次に入ったときに読み直す
      }
      const distance = ({ anchor }) => Math.hypot(anchor.x - player.position.x, anchor.y - player.position.y, anchor.z - player.position.z);
      const here = state => state.room === currentRoom();
      context.hooks.on('frame', dt => {
        for (const state of states) {
          const door = state.door();
          if (!door) continue;
          if (here(state) && !state.shown && door.picture) { state.shown = true; show(door.picture, state.view); }
          const open = here(state) && distance(state) < state.near + (state.open ? LEAVE : 0);
          if (open !== state.open) {
            state.open = open;
            door.set(open);
            if (here(state)) context.plugin('audio', { optional: true })?.playSfx('audio/door', { at: state.anchor, volume: 0.5 });
          }
          if (door.moving()) door.update(dt);
        }
      }, { active: () => states.some(state => state.door()?.moving()) });
      return { isOpen: id => states.find(state => state.id === id)?.open === true };
    }
  };
}
