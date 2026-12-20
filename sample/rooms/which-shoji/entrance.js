// The inn's way in: two lattice doors behind a divided curtain. The garden's façade and room 001
// use the same one. Local +Z faces the visitor, and the right-hand door slides behind the left one.
//
//   const entrance = createEntrance(parent, { box, mesh, wood, paper, pale, cloth, beyond })
//     box(parent, material, x, y, z, w, h, d) and mesh(parent, geometry, material, x, y, z) build the parts
//   entrance.slide(open, { snap }): opens or closes; entrance.brush(): the curtain sways
//   entrance.update(dt), entrance.moving(), entrance.handle: where a hand takes hold of the door
import * as THREE from 'three';

export const ENTRANCE_OPENING_X = .72;
export const ENTRANCE_THRESHOLD_DEPTH = .30;
const SLIDE_SECONDS = .8;
export const slideEase = t => 1 - (1 - Math.max(0, Math.min(1, t))) ** 2;

export function createEntrance(parent, { box, mesh, wood, paper, pale, cloth, beyond }) {
  const moving = (owner, x, y, z) => {
    const group = new THREE.Group();
    group.position.set(x, y, z); group.userData.moving = true; owner.add(group);
    return group;
  };
  const root = new THREE.Group();
  root.name = 'ryokan-entrance';
  parent.add(root);
  // What shows through the open door.
  box(root, beyond, 0, 1.28, .004, 2.84, 2.1, .008);
  box(root, wood, 0, .20, ENTRANCE_THRESHOLD_DEPTH / 2, 2.84, .06, ENTRANCE_THRESHOLD_DEPTH);
  for (const side of [-1, 1]) box(root, wood, side * 1.5, 1.4, .15, .17, 2.5, .30);
  box(root, wood, 0, 2.44, .17, 3.2, .16, .34);

  function door(x, z) {
    const leaf = moving(root, x, 1.28, z), w = 1.36, h = 2.1, count = Math.round(w / .15);
    box(leaf, paper, 0, 0, 0, w, h, .03);
    for (const end of [-1, 1]) {
      box(leaf, wood, 0, end * (h / 2 - .04), .03, w, .08, .09);
      box(leaf, wood, end * (w / 2 - .04), 0, .03, .08, h, .09);
    }
    for (let i = 1; i < count; i++) box(leaf, wood, -w / 2 + w * i / count, 0, .035, .035, h, .04);
    box(leaf, wood, 0, h * .22, .03, w, .03, .03);
    return leaf;
  }
  door(-ENTRANCE_OPENING_X, .175);
  const leaf = door(ENTRANCE_OPENING_X, .04);
  const handle = new THREE.Object3D();
  handle.position.set(.60, -.22, .09); leaf.add(handle);

  const rod = mesh(root, new THREE.CylinderGeometry(.022, .022, 2.9, 8), pale, 0, 2.3, .42);
  rod.rotation.z = Math.PI / 2;
  const sheet = new THREE.PlaneGeometry(.69, .78, 10, 6), { position } = sheet.attributes;
  for (let n = 0; n < position.count; n++) position.setZ(n, Math.sin(position.getX(n) * 16) * .028 * (.5 - position.getY(n) / .78));
  sheet.computeVertexNormals();
  sheet.userData.metricUV = true;
  const ring = new THREE.RingGeometry(.115, .15, 28), dot = new THREE.CircleGeometry(.05, 20);
  const flaps = [0, 1, 2, 3].map(i => {
    const flap = moving(root, -1.065 + i * .71, 2.31, .42);
    mesh(flap, sheet, cloth, 0, -.39, 0);
    for (const mark of [ring, dot]) mesh(flap, mark, paper, 0, -.43, .045);
    flap.rotation.x = .03 * (i % 2 ? 1 : -1);
    return flap;
  });

  let open = false, slid = 0, sway = 0, time = 0;
  const place = () => {
    const share = open ? slideEase(slid) : 1 - slideEase(1 - slid);
    leaf.position.x = ENTRANCE_OPENING_X * (1 - 2 * share);
  };
  const entrance = {
    root, handle, flaps, leaf,
    slide(next, { snap = false } = {}) { open = next; if (snap) { slid = open ? 1 : 0; place(); } },
    brush() { sway = 1; time = 0; },
    moving: () => sway > 0 || slid !== (open ? 1 : 0),
    update(dt) {
      if (!entrance.moving()) return;
      slid = Math.max(0, Math.min(1, slid + (open ? dt : -dt) / SLIDE_SECONDS));
      place();
      time += dt;
      sway = sway > .02 ? sway * Math.exp(-1.5 * dt) : 0;
      for (const [i, flap] of flaps.entries()) flap.rotation.x = .03 * (i % 2 ? 1 : -1) + sway * .6 * Math.cos(time * 4.4 - i * .35);
    }
  };
  root.userData.entrance = entrance;
  return entrance;
}
