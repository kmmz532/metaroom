import * as THREE from 'three';
import { createShojiMaterials, makeSign } from './materials.js';
import { CREST_LABELS, DOOR_WIDTH, DOOR_X, ROOM_DEPTH, ROOM_WIDTH, ROOMS, SHOJI_ORIGIN, correctDoor, partitionSpans, roomCentre, threshold } from './layout.js';

const HEIGHT = 2.75;
const HALF = ROOM_WIDTH / 2;

// A separate world; the plugin only receives doors, collisions and a reset/update API.
export function createWhichShoji(group) {
  group.position.set(SHOJI_ORIGIN.x, 0, SHOJI_ORIGIN.z);
  const solid = [];
  const supports = [];
  const doors = [];
  const roofs = [];
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  let m;
  function box(parent, material, x, y, z, w, h, d) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }
  function collider(x, z, w, d, extent = {}) {
    return { minX: SHOJI_ORIGIN.x + x - w / 2, maxX: SHOJI_ORIGIN.x + x + w / 2,
      minZ: SHOJI_ORIGIN.z + z - d / 2, maxZ: SHOJI_ORIGIN.z + z + d / 2, ...extent };
  }
  function obstacle(x, z, w, d, height) {
    const b = collider(x, z, w, d, { topY: height });
    solid.push(b); supports.push(b);
  }
  function sign(parent, label, x, y, z, w, h, yaw = 0) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), makeSign(label));
    mesh.position.set(x, y, z); mesh.rotation.y = yaw; parent.add(mesh);
    return mesh;
  }
  function panel(parent, x, z, width, height, y = height / 2) {
    box(parent, m.paper, x, y, z, width - .045, height - .04, .045);
    for (const edge of [-1, 1]) {
      box(parent, m.wood, x + edge * (width / 2 - .022), y, z, .045, height, .075);
      box(parent, m.wood, x, y + edge * (height / 2 - .022), z, width, .045, .075);
    }
    for (let i = 1; i < 3; i++) box(parent, m.wood, x - width / 2 + width * i / 3, y, z, .025, height, .065);
    for (let i = 1; i < 6; i++) box(parent, m.wood, x, y - height / 2 + height * i / 6, z, width, .027, .065);
  }
  function lantern(parent, x, z) {
    box(parent, m.wood, x, 2.65, z, .47, .12, .47);
    box(parent, m.light, x, 2.40, z, .40, .40, .40);
    box(parent, m.wood, x, 2.17, z, .47, .085, .47);
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(parent, m.wood, x + a * .205, 2.4, z + b * .205, .034, .45, .034);
    const light = new THREE.PointLight(0xffcf91, 5.2, 8.2, 2);
    light.position.set(x, 2.08, z); parent.add(light);
  }
  function lowTable(parent, x, z) {
    box(parent, m.lacquer, x, .37, z, 1.28, .09, .8);
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(parent, m.wood, x + a * .52, .17, z + b * .29, .10, .34, .10);
    obstacle(x, z, 1.28, .8, .415);
    for (const side of [-1, 1]) {
      box(parent, m.cushion, x, .045, z + side * .80, .48, .09, .48);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(.055, .038, .078, 12), m.linen);
      cup.position.set(x + side * .27, .454, z + .12); parent.add(cup);
    }
  }
  function room(index) {
    const centre = roomCentre(index);
    const part = new THREE.Group(); group.add(part);
    box(part, m.wood, 0, -.065, centre, ROOM_WIDTH, .13, ROOM_DEPTH);
    // Individual rush mats with the wood perimeter visible (not a green carpet).
    const matWidth = .92, matLength = 1.84;
    for (let col = 0; col < 8; col++) for (let row = 0; row < 3; row++) {
      box(part, m.tatami, (col - 3.5) * matWidth, -.012, centre + (row - 1) * matLength, matWidth - .007, .024, matLength - .007);
    }
    const roof = new THREE.Group(); group.add(roof); roofs.push(roof);
    box(roof, m.plaster, 0, HEIGHT + .05, centre, ROOM_WIDTH, .1, ROOM_DEPTH);
    for (let n = -2; n <= 2; n++) box(roof, m.wood, 0, HEIGHT - .06, centre + n * 1.44, ROOM_WIDTH, .13, .12);
    for (const side of [-1, 1]) {
      const x = side * (HALF + .06);
      box(part, m.plaster, x, HEIGHT / 2, centre, .16, HEIGHT, ROOM_DEPTH);
      for (const y of [.12, .88, 2.53]) box(part, m.wood, side * (HALF - .04), y, centre, .14, .12, ROOM_DEPTH);
      for (let n = -2; n <= 2; n++) box(part, m.wood, side * (HALF - .04), HEIGHT / 2, centre + n * 1.44, .14, HEIGHT, .09);
      // Fixed latticed windows; no exterior passage or fake collision gaps.
      for (const offset of [-1.6, 1.6]) {
        const screen = new THREE.Group(); screen.position.set(side * (HALF - .13), 0, centre + offset);
        screen.rotation.y = -side * Math.PI / 2; part.add(screen);
        panel(screen, 0, 0, 1.30, 1.40, 1.68);
      }
    }
    lantern(part, 0, centre);
    if (index === 0) {
      lowTable(part, 2.77, centre + .2);
      // Tokonoma alcove with a small scroll and a ceramic vase.
      box(part, m.dark, -3.50, .10, centre - .25, .95, .2, 1.45);
      obstacle(-3.50, centre - .25, .95, 1.45, .2);
      const vase = new THREE.Mesh(new THREE.CylinderGeometry(.13, .22, .40, 18), m.ink);
      vase.position.set(-3.51, .4, centre - .62); part.add(vase);
    } else if (index === 1) {
      for (const x of [-2.75, 2.75]) lowTable(part, x, centre + .2);
    } else if (index === 2) {
      box(part, m.linen, -2.86, .09, centre + .15, 1.2, .18, 2.05);
      box(part, m.cushion, -2.86, .20, centre + .87, .85, .12, .38);
      obstacle(-2.86, centre + .15, 1.2, 2.05, .18);
      box(part, m.wood, 3.37, .78, centre + .4, .9, 1.56, 1.52);
      obstacle(3.37, centre + .4, .9, 1.52, 1.56);
      for (const y of [.32, .85, 1.36]) box(part, m.dark, 2.90, y, centre + .4, .04, .08, 1.48);
    }
    if (index < ROOMS.length) {
      // A hanging clue on the left wall, and three distinct crests at the shoji.
      sign(part, CREST_LABELS[ROOMS[index].clue], -3.98, 1.68, centre + 1.05, .46, .78, Math.PI / 2);
      const z = threshold(index);
      for (const [left, right] of partitionSpans()) {
        const x = (left + right) / 2, w = right - left;
        box(part, m.plaster, x, HEIGHT / 2, z, w, HEIGHT, .17);
        solid.push(collider(x, z, w, .2));
      }
      box(part, m.wood, 0, 2.46, z, ROOM_WIDTH, .54, .20);
      ROOMS[index].crests.forEach((crest, doorIndex) => {
        const x = DOOR_X[doorIndex], correct = correctDoor(ROOMS[index], doorIndex);
        const leaves = [-1, 1].map(side => {
          const leaf = new THREE.Group(); leaf.position.set(x + side * DOOR_WIDTH / 4, 0, z + .13);
          part.add(leaf);
          panel(leaf, 0, 0, DOOR_WIDTH / 2, 2.18);
          box(leaf, m.dark, -side * (DOOR_WIDTH / 4 - .07), 1.02, .055, .075, .14, .035);
          return { leaf, side, start: leaf.position.x };
        });
        sign(part, CREST_LABELS[crest], x, 2.44, z + .16, .36, .38);
        if (!correct) {
          box(part, m.black, x, 1.09, z - .065, DOOR_WIDTH, 2.18, .10);
        }
        doors.push({ room: index, crest, correct, leaves, amount: 0, open: false, timeout: 0,
          target: { x: SHOJI_ORIGIN.x + x, z: SHOJI_ORIGIN.z + z + .65 },
          collision: collider(x, z, DOOR_WIDTH, .20) });
      });
    } else {
      sign(part, '出口', 0, 2.32, threshold(index) + .12, .8, .43);
    }
  }
  function* build() {
    m = createShojiMaterials();
    // The two outside walls are solid, with separate entry/exit actions.
    for (const z of [ROOM_DEPTH / 2, threshold(ROOMS.length)]) {
      box(group, m.plaster, 0, HEIGHT / 2, z, ROOM_WIDTH, HEIGHT, .18);
      box(group, m.wood, 0, 2.4, z + (z > 0 ? -.10 : .10), ROOM_WIDTH, .12, .09);
      panel(group, 0, z + (z > 0 ? -.14 : .14), 1.7, 2.18);
    }
    for (let i = 0; i <= ROOMS.length; i++) {
      room(i);
      yield;
    }
  }
  function reset() {
    for (const door of doors) {
      door.open = false; door.amount = 0; door.timeout = 0;
      for (const { leaf, start } of door.leaves) leaf.position.x = start;
    }
  }
  function update(dt, camera) {
    for (const roof of roofs) roof.visible = camera.position.y < HEIGHT + .10;
    for (const door of doors) {
      if (door.timeout > 0) {
        door.timeout = Math.max(0, door.timeout - dt);
        if (!door.timeout && !door.correct) door.open = false;
      }
      door.amount = THREE.MathUtils.damp(door.amount, door.open ? 1 : 0, 8, dt);
      for (const { leaf, side, start } of door.leaves) leaf.position.x = start + side * DOOR_WIDTH * .51 * door.amount;
    }
  }
  function dispose() {
    const resources = new Set([geometry]);
    group.traverse(node => {
      if (node.geometry) resources.add(node.geometry);
      if (node.material) resources.add(node.material);
      if (node.material?.map && node.material.map !== m?.tatami.map) resources.add(node.material.map);
      if (node.isLight) resources.add(node);
    });
    group.removeFromParent();
    for (const resource of resources) resource.dispose?.();
  }
  return {
    build, doors, reset, update, dispose, supports: () => supports,
    colliders: () => [...solid, ...doors.filter(d => !d.correct || d.amount < .93).map(d => d.collision)]
  };
}
