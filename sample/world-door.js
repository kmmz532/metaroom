// ほかのワールドへの入口に付ける扉と、その奥に見える行き先の絵。開閉のきっかけは plugins/world-doors が渡す。
// 扉は { set(open), update(dt), moving(), picture } の形にそろえる（picture は行き先の絵を映す材質。省略可）
import * as THREE from 'three';

// place(share) は、開いた割合（0〜1）に合わせて扉を置く
export function easedDoor(seconds, place, extra = {}) {
  let open = false, share = 0;
  place(0);
  return {
    ...extra,
    set: next => { open = next; },
    moving: () => share !== Number(open),
    update(dt) {
      if (share === Number(open)) return;
      share = THREE.MathUtils.clamp(share + (open ? dt : -dt) / seconds, 0, 1);
      place(THREE.MathUtils.smootherstep(share, 0, 1));
    }
  };
}

// 行き先の絵を映す板。絵が届くまでは暗いままにする
export function destinationPicture(width, height) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), new THREE.MeshBasicMaterial({ color: 0x17110c }));
  mesh.name = 'destination-picture'; // 名前のある物は、後から絵を替えられるように、まとめられずに残る
  return mesh;
}

// ホテルの入口: 奥へ開く扉と、行き先の絵で突き当たる短い前室。createDoor の扉の枠に合わせる
export function hotelDoor({ pivot }, picture) {
  return easedDoor(0.9, share => { pivot.rotation.y = share * Math.PI * 0.49; }, { picture: picture.material });
}
