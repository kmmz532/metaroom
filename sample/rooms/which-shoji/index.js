import * as THREE from 'three';
import { freezeStatic, mergeStaticMeshes } from 'metaroom/static-batch.js';
import { cushionGeometry } from 'metaroom/shapes.js';
import { surfaceUV } from '../surfaces.js';
import { createChaseCreature } from '../night-hotel/chase-creature.js';
import { chaseLowPass, lowPassOverlap, interpolateChaseRoute } from '../night-hotel/chase-layout.js';
import { charmModel } from './items.js';
import { createShojiMaterials, makeSign, makePresenceMaterial } from './materials.js';
import { CHAPTERS, chapterAt, CREST_LABELS, doorPositions, doorWidth, kanjiNumber, ROOM_DEPTH, ROOM_WIDTH, ROOMS, SHOJI_ORIGIN, correctDoor, partitionSpans, roomCentre, roomKanji, roomNumber, roomWindow, partyRoomWindow, threshold, pursuitScreens } from './layout.js';

const HEIGHT = 2.75;
const HALF = ROOM_WIDTH / 2;

// A separate world; the plugin only receives doors, collisions and a reset/update API.
export function createWhichShoji(group) {
  group.position.set(SHOJI_ORIGIN.x, 0, SHOJI_ORIGIN.z);
  const solid = [];
  const supports = [];
  const doors = [], chests = [], shelters = [], lamps = [], charms = [];
  const roofs = [], roomViews = new Map(), rooms = new Map(), lightPool = [];
  let currentPlan = ROOMS, runStart = 0, openedThrough = 0, windowKey = '', windowRooms = [];
  let terminal = null, backstop = null, apparition = null, chaser = null, blankMarker = null, sealMarker = null;
  const crestMaterials = new Map(), presenceMaterials = new Map(), lanternMaterials = new Map();
  // Boxes of the same size and surface share a geometry. A room merges them once it is complete.
  const geometries = new Map();
  let m;
  function boxGeometry(w, h, d, material) {
    const key = [w, h, d, material.userData.surface?.kind].join();
    if (!geometries.has(key)) {
      const made = new THREE.BoxGeometry(w, h, d);
      geometries.set(key, material.userData.surface ? surfaceUV(made, material) : made);
    }
    return geometries.get(key);
  }
  function box(parent, material, x, y, z, w, h, d) {
    const mesh = new THREE.Mesh(boxGeometry(w, h, d, material), material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const moving = object => { object.userData.moving = true; return object; };
  function collider(x, z, w, d, extent = {}) {
    return { minX: SHOJI_ORIGIN.x + x - w / 2, maxX: SHOJI_ORIGIN.x + x + w / 2,
      minZ: SHOJI_ORIGIN.z + z - d / 2, maxZ: SHOJI_ORIGIN.z + z + d / 2, ...extent };
  }
  function obstacle(x, z, w, d, height) {
    const b = collider(x, z, w, d, { topY: height });
    solid.push(b); supports.push(b);
  }
  function sign(parent, label, x, y, z, w, h, yaw = 0, material = null) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material ?? makeSign(label));
    mesh.position.set(x, y, z); mesh.rotation.y = yaw; parent.add(mesh);
    return mesh;
  }
  // A paper screen on a thin lattice. Tall ones have a wooden board at the foot.
  function panel(parent, x, z, width, height, y = height / 2) {
    const board = height > 1.9 ? .34 : 0, bottom = y - height / 2, top = y + height / 2, frame = .038, bar = .013;
    box(parent, m.paper, x, (bottom + board + top) / 2, z, width - .04, height - board - .04, .010);
    for (const edge of [-1, 1]) box(parent, m.wood, x + edge * (width - frame) / 2, y, z, frame, height, .042);
    for (const at of [bottom + frame / 2, top - frame / 2]) box(parent, m.wood, x, at, z, width, frame, .042);
    if (board) {
      box(parent, m.ceiling, x, bottom + board / 2, z, width - .04, board, .018);
      box(parent, m.wood, x, bottom + board, z, width, frame, .042);
    }
    const inner = width - frame * 2, low = bottom + (board || frame), tall = top - frame - low;
    const columns = Math.max(2, Math.round(inner / .24)), rows = Math.max(2, Math.round(tall / .25));
    for (let i = 1; i < columns; i++) box(parent, m.wood, x - inner / 2 + inner * i / columns, low + tall / 2, z, bar, tall, .028);
    for (let i = 1; i < rows; i++) box(parent, m.wood, x, low + tall * i / rows, z, inner, bar, .028);
  }
  // A row of sliding doors covered with paper, in lacquered frames with round pulls.
  function fusuma(parent, x, z, width, height) {
    const count = Math.max(1, Math.round(width / 1.04)), each = width / count;
    for (let i = 0; i < count; i++) {
      const at = x - width / 2 + each * (i + .5), depth = z + (i % 2 ? .018 : -.018);
      box(parent, m.paper, at, height / 2, depth, each - .02, height - .03, .030);
      for (const edge of [-1, 1]) box(parent, m.lacquer, at + edge * (each / 2 - .014), height / 2, depth, .028, height, .040);
      for (const y of [.016, height - .016]) box(parent, m.lacquer, at, y, depth, each, .032, .040);
      for (const face of [-1, 1]) {
        const pull = new THREE.Mesh(new THREE.CylinderGeometry(.034, .034, .006, 20), m.bronze);
        pull.rotation.x = Math.PI / 2;
        pull.position.set(at + (i % 2 ? 1 : -1) * (each / 2 - .10), .98, depth + face * .018);
        parent.add(pull);
      }
    }
    box(parent, m.wood, x, height + .035, z, width, .07, .13);
  }
  // A painted folding screen. The picture continues over the leaves.
  function byobu(parent, x, z, width, height) {
    const count = Math.max(2, Math.round(width / .52)), each = width / count, fold = .16;
    for (let i = 0; i < count; i++) {
      const leaf = new THREE.Group();
      leaf.position.set(x - width / 2 + each * (i + .5), height / 2, z);
      leaf.rotation.y = i % 2 ? fold : -fold;
      parent.add(leaf);
      for (const face of [-1, 1]) {
        const picture = new THREE.PlaneGeometry(each - .05, height - .07), uv = picture.attributes.uv;
        for (let n = 0; n < uv.count; n++) uv.setX(n, ((face > 0 ? i : count - 1 - i) + uv.getX(n)) / count);
        const mesh = new THREE.Mesh(picture, m.screen);
        mesh.position.z = face * .0125;
        mesh.rotation.y = face > 0 ? 0 : Math.PI;
        leaf.add(mesh);
      }
      box(leaf, m.dark, 0, 0, 0, each - .02, height - .02, .022);
      for (const edge of [-1, 1]) {
        box(leaf, m.lacquer, edge * (each / 2 - .014), 0, 0, .028, height, .032);
        box(leaf, m.lacquer, 0, edge * (height / 2 - .016), 0, each, .032, .032);
      }
    }
  }
  function lantern(parent, x, z, theme) {
    box(parent, m.dark, x, 2.69, z, .10, .10, .10);
    box(parent, m.wood, x, 2.625, z, .50, .030, .50);
    box(parent, lanternMaterials.get(theme.id), x, 2.40, z, .40, .42, .40);
    box(parent, m.wood, x, 2.18, z, .50, .030, .50);
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(parent, m.wood, x + a * .215, 2.40, z + b * .215, .026, .44, .026);
    for (const side of [-1, 1]) {
      for (const y of [2.31, 2.49]) {
        box(parent, m.wood, x, y, z + side * .205, .42, .010, .010);
        box(parent, m.wood, x + side * .205, y, z, .010, .010, .42);
      }
      box(parent, m.wood, x, 2.40, z + side * .205, .010, .42, .010);
      box(parent, m.wood, x + side * .205, 2.40, z, .010, .42, .010);
    }
  }
  const zabuton = cushionGeometry(.52, .08, .52, { radius: .035, crown: .022 });
  function lowTable(parent, x, z) {
    box(parent, m.lacquer, x, .39, z, 1.28, .045, .8);
    for (const side of [-1, 1]) {
      box(parent, m.lacquer, x, .325, z + side * .33, 1.12, .085, .03);
      box(parent, m.lacquer, x + side * .55, .325, z, .03, .085, .66);
    }
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(parent, m.lacquer, x + a * .55, .185, z + b * .33, .06, .37, .06);
    obstacle(x, z, 1.28, .8, .415);
    for (const side of [-1, 1]) {
      const pad = new THREE.Mesh(zabuton, m.cushion);
      pad.position.set(x, .045, z + side * .80); parent.add(pad);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(.055, .038, .078, 12), m.linen);
      cup.position.set(x + side * .27, .454, z + .12); parent.add(cup);
    }
  }
  function room(index) {
    const centre = roomCentre(index), type = ROOMS[index]?.name ?? 'exit', theme = chapterAt(index), plan = currentPlan[index];
    const solidStart = solid.length, supportStart = supports.length, doorStart = doors.length, chestStart = chests.length, shelterStart = shelters.length, lampStart = lamps.length, charmStart = charms.length;
    const root = new THREE.Group(); group.add(root);
    const part = new THREE.Group(); root.add(part);
    // Parts that are moved, hidden or referred to later. The rest is merged.
    const keep = new THREE.Group(); root.add(keep);
    const hasTatami = !['corridor', 'store', 'bath', 'exit'].includes(type);
    // Never put the wood and mat tops on the same plane (z-fighting).
    box(part, type === 'bath' ? m.bathStone : m.wood, 0, hasTatami ? -.08 : -.065, centre, ROOM_WIDTH, hasTatami ? .10 : .13, ROOM_DEPTH);
    // Individual rush mats have topY=0; the subfloor surface is lower.
    const matWidth = .92, matLength = 1.84;
    if (hasTatami) for (let col = 0; col < 8; col++) for (let row = 0; row < 3; row++) {
      box(part, m.tatami, (col - 3.5) * matWidth, -.012, centre + (row - 1) * matLength, matWidth - .007, .024, matLength - .007);
    }
    if (hasTatami) {
      const side = (ROOM_WIDTH - 8 * matWidth) / 2, end = (ROOM_DEPTH - 3 * matLength) / 2;
      for (const sign of [-1, 1]) {
        box(part, m.wood, sign * (HALF - side / 2), -.015, centre, side, .03, ROOM_DEPTH);
        box(part, m.wood, 0, -.015, centre + sign * (ROOM_DEPTH / 2 - end / 2), 8 * matWidth, .03, end);
      }
    }
    const roof = new THREE.Group(); root.add(roof); roofs.push(roof);
    // Boards held by thin battens.
    box(roof, m.ceiling, 0, HEIGHT + .05, centre, ROOM_WIDTH, .1, ROOM_DEPTH);
    for (let n = -7; n <= 7; n++) box(roof, m.wood, 0, HEIGHT - .018, centre + n * .48, ROOM_WIDTH, .036, .032);
    for (const side of [-1, 1]) box(roof, m.wood, side * (HALF - .05), HEIGHT - .04, centre, .10, .08, ROOM_DEPTH);
    for (const side of [-1, 1]) {
      const x = side * (HALF + .06);
      box(part, m.plaster, x, HEIGHT / 2, centre, .16, HEIGHT, ROOM_DEPTH);
      box(part, m.wood, side * (HALF - .03), .05, centre, .06, .10, ROOM_DEPTH);
      box(part, m.wood, side * (HALF - .045), 2.45, centre, .09, .10, ROOM_DEPTH);
      // The posts stand beside the windows.
      for (const offset of [-3.5, -2.36, -.84, .84, 2.36, 3.5]) box(part, m.wood, side * (HALF - .04), HEIGHT / 2, centre + offset, .10, HEIGHT, .10);
      // Fixed latticed windows; no exterior passage or fake collision gaps.
      for (const offset of [-1.6, 1.6]) {
        const screen = new THREE.Group(); screen.position.set(side * (HALF - .045), 0, centre + offset);
        screen.rotation.y = -side * Math.PI / 2; part.add(screen);
        panel(screen, 0, 0, 1.40, 1.40, 1.68);
        box(screen, m.wood, 0, .95, .02, 1.46, .06, .12);
      }
    }
    lantern(part, 0, centre, theme);
    if (type === 'reception') {
      // A staffed-inn style counter with an upright guest register instead of another screen.
      box(part, m.lacquer, -2.55, .48, centre - .40, 2.05, .96, .89);
      box(part, m.wood, -2.55, .96, centre - .40, 2.14, .10, .98);
      obstacle(-2.55, centre - .40, 2.14, .98, 1.01);
      for (let n = 0; n < 17; n++) box(part, m.wood, -3.49 + n * .1175, .49, centre + .052, .030, .84, .024);
      box(part, m.wood, -2.55, .07, centre + .052, 2.05, .10, .036);
      // The register stands on a slanted rest, beside a brush pot and a call bell.
      box(part, m.dark, -2.55, 1.30, centre - .09, 1.05, .66, .06);
      box(part, m.lacquer, -2.55, 1.03, centre - .02, 1.12, .05, .22);
      const pot = new THREE.Mesh(new THREE.CylinderGeometry(.05, .045, .12, 18), m.ink);
      pot.position.set(-1.80, 1.07, centre - .14); part.add(pot);
      for (const lean of [-.14, .10]) {
        const brush = new THREE.Mesh(new THREE.CylinderGeometry(.006, .009, .24, 8), m.dark);
        brush.position.set(-1.80 + lean * .1, 1.18, centre - .14); brush.rotation.z = lean; part.add(brush);
      }
      const bell = new THREE.Mesh(new THREE.SphereGeometry(.055, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), m.bronze);
      bell.position.set(-3.30, 1.02, centre - .10); part.add(bell);
      const ledger = sign(keep, '宿帳', -2.55, 1.30, centre - .035, .93, .56);
      terminal = { object: ledger, target: { x: SHOJI_ORIGIN.x - 2.55, z: SHOJI_ORIGIN.z + centre + .58 }, size: [.93, .56] };
      lowTable(part, 2.77, centre + .2);
    } else if (type === 'guest') {
      lowTable(part, 2.77, centre + .2);
      // Tokonoma alcove with a small scroll and a ceramic vase.
      box(part, m.dark, -3.50, .10, centre - .25, .95, .2, 1.45);
      obstacle(-3.50, centre - .25, .95, 1.45, .2);
      const vase = new THREE.Mesh(new THREE.CylinderGeometry(.13, .22, .40, 18), m.ink);
      vase.position.set(-3.51, .4, centre - .62); part.add(vase);
    } else if (type === 'hall') {
      for (const x of [-2.75, 2.75]) for (const z of [-.9, 1.1]) lowTable(part, x, centre + z);
    } else if (type === 'tea') {
      lowTable(part, 2.75, centre + .2);
      // A low shelf with a kettle and bowls; leave the central path open.
      box(part, m.lacquer, -3.45, .28, centre + .25, 1.05, .56, 1.85);
      obstacle(-3.45, centre + .25, 1.05, 1.85, .56);
      const kettle = new THREE.Mesh(new THREE.SphereGeometry(.19, 16, 12), m.ink);
      kettle.scale.y = .73; kettle.position.set(-3.45, .70, centre + .06); part.add(kettle);
      const handle = new THREE.Mesh(new THREE.TorusGeometry(.12, .025, 8, 16), m.ink);
      handle.position.set(-3.45, .85, centre + .06); part.add(handle);
      for (const offset of [-.51, .52]) {
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(.13, .08, .07, 16), m.bronze);
        bowl.position.set(-3.45, .6, centre + offset); part.add(bowl);
      }
    } else if (type === 'corridor') {
      // Engawa-like wood passage with a small dry garden behind a low border.
      box(part, m.gardenStone, 2.98, .06, centre, 1.95, .12, 4.3);
      obstacle(2.98, centre, 1.95, 4.3, .12);
      for (const [x, z, size] of [[2.6, -.9, .43], [3.1, .3, .58], [2.66, 1.23, .27]]) {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(size, 0), m.bathStone);
        rock.scale.set(1.2, .65, .9); rock.position.set(x, .19, centre + z); part.add(rock);
      }
      for (const z of [-.8, .9]) {
        box(part, m.wood, -3.43, .33, centre + z, 1.05, .12, 1.18);
        obstacle(-3.43, centre + z, 1.05, 1.18, .39);
      }
      for (let n = -2; n <= 2; n++) box(part, m.dark, 2.0, .10, centre + n * .85, .10, .20, .86);
    } else if (type === 'maze') {
      // Folding partitions leave alternating side passages wider than 2 metres.
      // A deterministic orientation preserves navigation across regeneration.
      const mirror = currentPlan[index].clueSide;
      for (const [i, offset] of [1.55, 0, -1.55].entries()) {
        const side = i % 2 === 0 ? mirror : -mirror;
        const width = 6.25, x = side * (HALF - width / 2), z = centre + offset;
        fusuma(part, x, z, width, 2.10);
        solid.push(collider(x, z, width, .15));
      }
    } else if (type === 'gallery') {
      // A gallery of ceramics and flowers along the walls, with a clear central aisle.
      for (const side of [-1, 1]) for (const offset of [-1.15, 1.15]) {
        const x = side * 3.42, z = centre + offset;
        box(part, m.lacquer, x, .39, z, .82, .78, .94);
        box(part, m.wood, x, .81, z, .92, .08, 1.04);
        obstacle(x, z, .92, 1.04, .85);
        const vase = new THREE.Mesh(new THREE.CylinderGeometry(.10, .20, .40, 16), side < 0 ? m.bronze : m.linen);
        vase.position.set(x, 1.05, z); part.add(vase);
        if (offset > 0) {
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(.012, .018, .42, 6), m.plant);
          stem.position.set(x, 1.42, z); part.add(stem);
          const flower = new THREE.Mesh(new THREE.IcosahedronGeometry(.12, 0), m.cushion);
          flower.position.set(x, 1.66, z); part.add(flower);
        }
      }
    } else if (type === 'store') {
      // Stacked wooden chests in an old linen store; opening paths stay unobstructed.
      for (const side of [-1, 1]) for (const offset of [-1.25, .65]) {
        const x = side * 3.38, z = centre + offset;
        const height = offset < 0 ? 1.18 : .72;
        box(part, m.dark, x, height / 2, z, .95, height, 1.40);
        for (let y = .18; y < height; y += .36) {
          box(part, m.wood, x - side * .49, y, z, .06, .30, 1.28);
          box(part, m.bronze, x - side * .53, y, z, .035, .055, .18);
        }
        obstacle(x, z, 1.03, 1.40, height);
      }
    } else if (type === 'old') {
      box(part, m.linen, -2.86, .09, centre + .15, 1.2, .18, 2.05);
      box(part, m.cushion, -2.86, .20, centre + .87, .85, .12, .38);
      obstacle(-2.86, centre + .15, 1.2, 2.05, .18);
      box(part, m.wood, 3.37, .78, centre + .4, .9, 1.56, 1.52);
      obstacle(3.37, centre + .4, .9, 1.52, 1.56);
      for (const y of [.32, .85, 1.36]) box(part, m.dark, 2.90, y, centre + .4, .04, .08, 1.48);
    } else if (type === 'bath') {
      // Stone bathing room and a deep wooden tub. Both keep the centre clear.
      const tx = 2.45, tz = centre + .12;
      box(part, m.wood, tx, .26, tz, 2.55, .52, 3.14);
      box(part, m.water, tx, .56, tz, 2.20, .025, 2.79);
      for (const a of [-1, 1]) {
        box(part, m.wood, tx + a * 1.18, .63, tz, .20, .18, 3.14);
        box(part, m.wood, tx, .63, tz + a * 1.47, 2.55, .18, .20);
      }
      obstacle(tx, tz, 2.55, 3.14, .72);
      for (const offset of [-1.15, .4, 1.45]) {
        box(part, m.wood, -3.15, .18, centre + offset, .55, .36, .55);
        obstacle(-3.15, centre + offset, .55, .55, .36);
        box(part, m.bronze, -3.98, .85, centre + offset, .22, .055, .11);
      }
    }
    if (plan) {
      // Wall-mounted lamp switch. It remains reachable even when the room is dark.
      const x = 3.91, z = centre + 2.58;
      box(part, m.wood, x, 1.1, z, .16, .43, .31);
      const indicator = box(keep, m.bronze, x - .10, 1.1, z, .05, .13, .13);
      sign(part, '灯', x - .11, 1.43, z, .24, .30, -Math.PI / 2);
      lamps.push({ room: index, indicator, target: { x: SHOJI_ORIGIN.x + 3.23, z: SHOJI_ORIGIN.z + z } });
    }
    if (plan?.amulet) {
      const x = 1.42, z = centre + 2.60;
      box(part, m.lacquer, x, .37, z, .64, .74, .54);
      obstacle(x, z, .64, .54, .74);
      const pouch = moving(new THREE.Group()); keep.add(pouch); pouch.position.set(x, .88, z);
      pouch.add(charmModel());
      charms.push({ room: index, object: pouch, target: { x: SHOJI_ORIGIN.x + x, z: SHOJI_ORIGIN.z + z - .65 } });
    }
    if (plan?.threat === 'chase') {
      // Alternating screens create a slalom without requiring new movement controls.
      for (const [side, offset] of pursuitScreens(plan)) {
        const x = side * .72, z = centre + offset;
        byobu(part, x, z, 2.65, 1.65);
        solid.push(collider(x, z, 2.65, .15));
      }
      // Map the hotel's 031/033 low passages to 051/053.
      const low = chaseLowPass(index + 1 - 20);
      if (low) {
        const z = centre + low.z;
        box(part, m.wood, 0, low.clearance + .18, z, ROOM_WIDTH, .36, low.depth);
        box(part, m.lacquer, 0, low.clearance + .36, z, ROOM_WIDTH, .12, low.depth + .07);
        for (const x of [-1.3, 1.3]) sign(part, '屈', x, low.clearance + .18, z + low.depth / 2 + .015, .25, .25);
        solid.push(collider(0, z, ROOM_WIDTH, low.depth, { crouchPass: true }));
      }
    }
    if (plan?.mode === 'key' || plan?.loot) {
      // Three low lacquer boxes along the clear inner edge of the furniture.
      for (const [slot, [x, offset]] of [[-1.40, -1.1], [1.40, .20], [-1.40, 1.15]].entries()) {
        const z = centre + offset;
        box(part, m.lacquer, x, .16, z, .55, .32, .47);
        const lid = moving(box(keep, m.wood, x, .36, z, .59, .08, .51));
        box(part, m.bronze, x, .29, z + .25, .11, .09, .045);
        obstacle(x, z, .59, .51, .4);
        chests.push({ room: index, slot, lid, z, target: { x: SHOJI_ORIGIN.x + x, z: SHOJI_ORIGIN.z + z + .56 } });
      }
    }
    if (plan?.threat === 'procession' || plan?.threat === 'echo') {
      // A folding screen covers a reachable rear corner. Its inner side remains open.
      const x = -3.0, z = centre + 2.14;
      byobu(part, x, z, 1.55, 1.94);
      solid.push(collider(x, z, 1.55, .13));
      sign(part, '隠', x, 2.11, z + .05, .34, .36);
      shelters.push({ room: index, target: { x: SHOJI_ORIGIN.x - 1.78, z: SHOJI_ORIGIN.z + centre + 2.76 },
        position: { x: SHOJI_ORIGIN.x + x, z: SHOJI_ORIGIN.z + centre + 2.76 },
        bounds: collider(x, centre + 2.76, 1.4, .94) });
    }
    if (plan) {
      // Display hints only in puzzle rooms; conventional doors have the next room's number.
      const clues = (plan.mode === 'puzzle' ? plan.clues : []).map((crest, i) => {
        const ordered = plan.rule === 'sequence';
        const material = ordered ? makeSign(kanjiNumber(i + 1) + ' ' + CREST_LABELS[crest], { width: 384, height: 256 }) : crestMaterials.get(crest);
        const scroll = sign(keep, '', 0, 1.68, centre + .10, ordered ? .72 : .46, ordered ? .48 : .78, 0, material);
        scroll.name = 'which-shoji-clue';
        return scroll;
      });
      const numberMaterial = plan.mode === 'puzzle' ? null : makeSign(index === ROOMS.length - 1 ? '出口' : roomKanji(index + 1), { wood: true, ruby: index === ROOMS.length - 1 ? '' : roomNumber(index + 1) });
      const view = { index, clues, numberMaterial, doors: [] }; roomViews.set(index, view);
      // This room's own number hangs over the way in, apart from the numbers of the doors ahead.
      sign(part, '', 0, 2.48, centre + ROOM_DEPTH / 2 - .19, .70, .29, Math.PI, makeSign(roomKanji(index), { wood: true, ruby: roomNumber(index), width: 384, height: 160 }));
      const z = threshold(index);
      const positions = doorPositions(plan), width = doorWidth(plan);
      for (const [left, right] of partitionSpans(positions, width)) {
        const x = (left + right) / 2, w = right - left;
        box(part, m.plaster, x, HEIGHT / 2, z, w, HEIGHT, .17);
        solid.push(collider(x, z, w, .2));
      }
      box(part, m.plaster, 0, 2.46, z, ROOM_WIDTH, .54, .17);
      box(part, m.wood, 0, 2.225, z, ROOM_WIDTH, .09, .30);
      box(part, m.wood, 0, 2.715, z, ROOM_WIDTH, .07, .24);
      currentPlan[index].crests.forEach((crest, doorIndex) => {
        const x = positions[doorIndex];
        const leaves = [-1, 1].map(side => {
          const leaf = moving(new THREE.Group()); leaf.position.set(x + side * width / 4, 0, z + .13);
          keep.add(leaf);
          panel(leaf, 0, 0, width / 2, 2.18);
          box(leaf, m.dark, -side * (width / 4 - .07), 1.02, .055, .075, .14, .035);
          return { leaf, side, start: leaf.position.x };
        });
        const marker = sign(keep, '', x, 2.44, z + .16, .36, .38, 0, crestMaterials.get(crest));
        const blocker = box(keep, m.black, x, 1.09, z - .065, width, 2.18, .10);
        // Seen from the next room, an empty room's doors are closed as well.
        const back = new THREE.Group(); back.position.set(x, 0, z - .135); keep.add(back);
        for (const side of [-1, 1]) {
          panel(back, side * width / 4, 0, width / 2, 2.18);
          box(back, m.dark, side * .07, 1.02, -.022, .05, .12, .012);
        }
        const seal = sign(keep, '', x + .36, 2.44, z + .17, .20, .23, 0, sealMarker); seal.visible = false;
        const shadow = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(1.18, width - .05), 2.06), presenceMaterials.get(theme.presence));
        shadow.position.set(x, 1.08, z + .015); shadow.visible = false; keep.add(moving(shadow));
        const door = { room: index, index: doorIndex, crest, correct: false, marker, blocker, back, shadow, seal, width, confirmed: false, leaves, amount: 0, open: false, timeout: 0,
          target: { x: SHOJI_ORIGIN.x + x, z: SHOJI_ORIGIN.z + z + .65 },
          collision: collider(x, z, width, .20) };
        doors.push(door); view.doors.push(door);
      });
      applyPlan(view);
    } else {
      sign(part, '出口', 0, 2.32, threshold(index) + .12, .8, .43);
    }
    freezeStatic([root]);
    mergeStaticMeshes([root], new Set([roof, keep, ...keep.children]));
    rooms.set(index, { root, roof, solid: solid.slice(solidStart), supports: supports.slice(supportStart), doors: doors.slice(doorStart), chests: chests.slice(chestStart), shelters: shelters.slice(shelterStart), lamps: lamps.slice(lampStart), charms: charms.slice(charmStart) });
  }
  function* build() {
    m = createShojiMaterials();
    for (const [crest, label] of Object.entries(CREST_LABELS)) crestMaterials.set(crest, makeSign(label));
    for (const theme of CHAPTERS) {
      if (!presenceMaterials.has(theme.presence)) presenceMaterials.set(theme.presence, makePresenceMaterial(theme.presence));
      const lanternMaterial = m.light.clone();
      lanternMaterial.color.setHex(theme.color); lanternMaterial.emissive.setHex(theme.color);
      lanternMaterials.set(theme.id, lanternMaterial);
    }
    blankMarker = makeSign('', { wood: true });
    sealMarker = makeSign('済', { background: '#9c3427', color: '#fbeeda' });
    apparition = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.4), presenceMaterials.get('mask'));
    apparition.visible = false; group.add(apparition);
    // A fixed-size pool avoids adding a point light for every new guest room.
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xffcf91, 0, 8.2, 2);
      group.add(light); lightPool.push(light);
    }
    // The two outside walls are solid, with separate entry/exit actions.
    for (const z of [ROOM_DEPTH / 2, threshold(ROOMS.length)]) {
      box(group, m.plaster, 0, HEIGHT / 2, z, ROOM_WIDTH, HEIGHT, .18);
      box(group, m.wood, 0, 2.4, z + (z > 0 ? -.10 : .10), ROOM_WIDTH, .12, .09);
      panel(group, 0, z + (z > 0 ? -.14 : .14), 1.7, 2.18);
    }
    backstop = box(group, m.dark, 0, HEIGHT / 2, 0, ROOM_WIDTH, HEIGHT, .17);
    backstop.visible = false;
    for (const index of roomWindow(runStart, runStart)) {
      if (!rooms.has(index)) room(index);
      yield;
    }
    windowKey = ''; windowRooms = [];
    ensureAround(runStart);
  }
  function applyPlan(view) {
    const roomPlan = currentPlan[view.index];
    for (const [i, scroll] of view.clues.entries()) {
      const side = roomPlan.clueSide * (i % 2 === 0 ? 1 : -1);
      if (roomPlan.rule !== 'sequence') scroll.material = crestMaterials.get(roomPlan.clues[i]);
      else if (view.clues.length === 3 && i !== 1) scroll.position.z = roomCentre(view.index) + (i === 0 ? .67 : -.67);
      scroll.position.x = side * (HALF - .22);
      scroll.rotation.y = -side * Math.PI / 2;
    }
    for (const door of view.doors) {
      door.crest = roomPlan.crests[door.index];
      door.correct = correctDoor(roomPlan, door.index);
      door.marker.material = roomPlan.mode === 'puzzle' ? crestMaterials.get(door.crest) : door.correct ? view.numberMaterial : blankMarker;
      door.blocker.visible = door.back.visible = !door.correct;
      door.shadow.visible = false; door.seal.visible = false; door.confirmed = false;
      door.open = door.correct && view.index < openedThrough;
      door.amount = door.open ? 1 : 0; door.timeout = 0;
      for (const { leaf, side, start } of door.leaves) leaf.position.x = start + side * door.width * .51 * door.amount;
    }
  }
  function reset(plan = ROOMS, start = 0) {
    currentPlan = plan; runStart = start; openedThrough = start; windowKey = ''; windowRooms = [];
    // Gameplay-dependent furniture and clues are rebuilt for a changed seed.
    if (m) { for (const index of [...rooms.keys()]) releaseRoom(index); ensureAround(start); }
    if (apparition) apparition.visible = false;
    if (chaser) chaser.visible = false;
  }
  function markProgress(next) {
    openedThrough = next;
    for (const door of doors) if (door.correct && door.room < next) door.open = true;
  }
  function releaseRoom(index) {
    const record = rooms.get(index);
    if (!record) return;
    const shared = new Set([zabuton, ...geometries.values(), ...Object.values(m), ...crestMaterials.values(), ...presenceMaterials.values(), ...lanternMaterials.values(), blankMarker, sealMarker]);
    const resources = new Set();
    record.root.traverse(node => {
      if (node.geometry && !shared.has(node.geometry)) resources.add(node.geometry);
      if (node.material && !shared.has(node.material)) {
        resources.add(node.material);
        if (node.material.map) resources.add(node.material.map);
      }
    });
    record.root.removeFromParent();
    for (const resource of resources) resource.dispose();
    for (const [list, items] of [[solid, record.solid], [supports, record.supports], [doors, record.doors], [chests, record.chests], [shelters, record.shelters], [lamps, record.lamps], [charms, record.charms], [roofs, [record.roof]]]) {
      const removed = new Set(items);
      for (let i = list.length - 1; i >= 0; i--) if (removed.has(list[i])) list.splice(i, 1);
    }
    rooms.delete(index); roomViews.delete(index);
    if (index === 0) terminal = null;
  }
  function ensureAround(index, occupied = []) {
    if (!m) return;
    const wanted = partyRoomWindow([index, ...occupied], runStart);
    const key = wanted.join(',');
    if (!wanted.length || key === windowKey) return;
    for (const i of wanted) if (!rooms.has(i)) room(i);
    for (const i of [...rooms.keys()]) if (!wanted.includes(i)) releaseRoom(i);
    windowKey = key;
    windowRooms = wanted;
    if (backstop) {
      backstop.visible = wanted[0] > 0;
      backstop.position.z = threshold(wanted[0] - 1);
    }
  }
  function update(dt, camera, room, reduced = false, run = null, occupied = []) {
    ensureAround(room, occupied);
    // Dim the current lantern briefly when an incorrect shoji is opened.
    const pressure = doors.reduce((value, door) => door.room === room && !door.correct ? Math.max(value, door.timeout) : value, 0);
    const encounter = run?.encounter;
    for (const lamp of lamps) lamp.indicator.visible = !run?.isBlackout(lamp.room);
    for (const charm of charms) charm.object.visible = !run?.charmTaken(charm.room);
    const risk = encounter && encounter.room === room;
    const warning = risk && ['warning', 'gap'].includes(encounter.phase);
    const passing = risk && ['passing', 'chase'].includes(encounter.phase);
    for (const chest of chests) {
      const opened = run?.searched(chest.room, chest.slot);
      chest.lid.rotation.x = THREE.MathUtils.damp(chest.lid.rotation.x, opened ? -1.05 : 0, 8, dt);
      chest.lid.position.z = chest.z + (opened ? -.19 : 0);
      chest.lid.position.y = opened ? .50 : .36;
    }
    if (apparition) {
      apparition.visible = Boolean(encounter && encounter.phase === 'passing');
      if (apparition.visible) {
        const fraction = encounter.time / encounter.duration;
        const distance = encounter.pass % 2 === 1 ? 1 - fraction : fraction;
        apparition.material = presenceMaterials.get(encounter.kind === 'listener' ? 'hands' : 'figure');
        apparition.position.set(0, 1.23, roomCentre(encounter.room) + ROOM_DEPTH * (.5 - distance));
        apparition.rotation.y = Math.atan2(camera.position.x - SHOJI_ORIGIN.x, camera.position.z - SHOJI_ORIGIN.z - apparition.position.z);
        apparition.scale.setScalar(1);
      }
    }
    // Articulated 3D pursuer reuses the hotel's rig, with a pale oni-like mask.
    const chaseActive = encounter?.kind === 'chase' && ['warning', 'chase'].includes(encounter.phase);
    if (chaseActive && !chaser) {
      chaser = createChaseCreature({ skinColor: 0x29201d, tendonColor: 0x522e26, maskColor: 0xe1d5bb, glowColor: 0xed8b64, noh: true });
      group.add(chaser);
    }
    if (chaser) {
      chaser.visible = Boolean(chaseActive);
      if (chaseActive) {
        const index = encounter.room;
        const fraction = encounter.phase === 'chase' ? encounter.time / encounter.duration : 0;
        const z = ROOM_DEPTH * (.5 - (-.24 + 1.24 * fraction));
        const plan = currentPlan[index], exitX = doorPositions(plan)[plan.crests.indexOf(plan.clue)];
        const points = [[ROOM_DEPTH / 2, 0], ...pursuitScreens(plan).flatMap(([side, offset]) => [
          [offset + .55, -side * 1.7], [offset - .55, -side * 1.7]
        ]), [-ROOM_DEPTH / 2, exitX]];
        const route = interpolateChaseRoute(points.map(([z, x]) => ({ z, x })), z);
        const x = route.x, yaw = Math.PI - route.yaw;
        const low = chaseLowPass(index + 1 - 20);
        const crouch = low ? Math.max(0, 1 - Math.abs(z - low.z) / 1.15) : 0;
        const intro = encounter.phase === 'warning' ? encounter.time / encounter.duration : 1;
        chaser.position.set(x, reduced ? 0 : -1.1 * (1 - intro), roomCentre(index) + z);
        chaser.rotation.y = yaw;
        chaser.userData.animate(reduced ? 0 : encounter.time, { crouch, intro });
      }
    }
    lightPool.forEach((light, i) => {
      const index = room + i - 1;
      light.position.set(0, 2.08, roomCentre(index));
      const theme = chapterAt(index);
      light.color.setHex(theme.color);
      const dim = reduced ? .65 : .35;
      const threatDim = i !== 1 ? 1 : passing ? .30 : warning ?
        reduced ? .65 : .62 + .22 * Math.sin(encounter.time * 5) : 1;
      light.intensity = THREE.MathUtils.damp(light.intensity,
        index < 0 || index > ROOMS.length ? 0 : theme.intensity * (run?.isBlackout(index) ? .10 : i === 1 && (pressure > 0 || run?.isDimmed(index)) ? dim : 1) * threatDim, 6, dt);
    });
    for (const roof of roofs) roof.visible = camera.position.y < HEIGHT + .10;
    for (const door of doors) {
      const confirmed = Boolean(run?.isSelected(door.room, door.index));
      if (confirmed) { door.open = true; door.timeout = 0; }
      else if (door.confirmed && !door.correct) door.open = false;
      door.confirmed = confirmed; door.seal.visible = confirmed;
      if (door.timeout > 0) {
        door.timeout = Math.max(0, door.timeout - dt);
        if (!door.timeout && !door.correct) door.open = false;
      }
      door.amount = THREE.MathUtils.damp(door.amount, door.open ? 1 : 0, 8, dt);
      door.shadow.visible = !door.correct && !door.confirmed && door.open && door.amount > .24;
      if (door.shadow.visible) {
        const theme = chapterAt(door.room);
        // The deeper apparition appears to draw near; reduced motion keeps it still.
        const approach = !reduced && theme.presence === 'mask' ? .22 * (1 - door.timeout / theme.wrongSeconds) : 0;
        door.shadow.scale.setScalar(1 + approach);
      } else door.shadow.scale.setScalar(1);
      for (const { leaf, side, start } of door.leaves) leaf.position.x = start + side * door.width * .51 * door.amount;
    }
  }
  function dispose() {
    const resources = new Set([zabuton, ...geometries.values(), ...Object.values(m ?? {}), ...crestMaterials.values(), ...presenceMaterials.values(), ...lanternMaterials.values(), blankMarker, sealMarker]);
    for (const material of [...crestMaterials.values(), ...presenceMaterials.values(), blankMarker, sealMarker]) if (material?.map) resources.add(material.map);
    group.traverse(node => {
      if (node.geometry) resources.add(node.geometry);
      if (node.material) resources.add(node.material);
      if (node.material?.map && !Object.values(m ?? {}).some(made => made.map === node.material.map)) resources.add(node.material.map);
      if (node.isLight) resources.add(node);
    });
    group.removeFromParent();
    for (const resource of resources) resource?.dispose?.();
  }
  return {
    build, doors, chests, shelters, lamps, charms, reset, markProgress, update, dispose,
    isHidden: (room, pos) => shelters.some(s => s.room === room && pos.y < .45 && pos.x > s.bounds.minX && pos.x < s.bounds.maxX && pos.z > s.bounds.minZ && pos.z < s.bounds.maxZ), terminal: () => terminal, supports: () => supports,
    lowClearance: (pos, radius = .25) => solid.some(c => c.crouchPass && lowPassOverlap(c, pos, radius)),
    colliders: (crouched = false) => {
      const boxes = [...solid.filter(c => !crouched || !c.crouchPass), ...doors.filter(d => !d.correct || d.amount < .93).map(d => d.collision)];
      for (const index of windowRooms) {
        if (index > 0 && !rooms.has(index - 1)) boxes.push(collider(0, threshold(index - 1), ROOM_WIDTH, .20));
        if (index < ROOMS.length && !rooms.has(index + 1)) boxes.push(collider(0, threshold(index), ROOM_WIDTH, .20));
      }
      return boxes;
    }
  };
}
