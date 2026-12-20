import * as THREE from 'three';
import { freezeStatic, mergeStaticMeshes } from 'metaroom/static-batch.js';
import { surfaceUV } from '../surfaces.js';
import { createChaseCreature } from '../night-hotel/chase-creature.js';
import { isSharedItemResource } from '../night-hotel/items.js';
import { chaseLowPass, lowPassOverlap, interpolateChaseRoute } from '../night-hotel/chase-layout.js';
import { clearApproach } from '../../plugins/night-hotel/api/interaction-assist.js';
import { createShojiSpatialMap, shojiChestLayout } from './spatial.js';
import { searchLayout } from './search-layout.js';
import { updateContainerContents } from './container-contents.js';
import { createBreakablePot, updateBreakablePot } from './breakable-pot.js';
import { DISPLAY_POT_SLOT, DISPLAY_POT_PROFILE } from './display-pot.js';
import { updateShojiDoor, shojiDoorPassable } from './door-state.js';
import { shojiShelterLayout, futonShelter, tableShelter, requiresCover, shojiShelterContains } from './shelter-layout.js';
import { charmModel, SHOJI_ITEMS } from './items.js';
import { createEntrance, slideEase } from './entrance.js';
import { createFurnishings } from './furnishings.js';
import { shojiLighting, shojiVibration } from './lighting.js';
import { createShojiMaterials, makeSign, makePresenceMaterial } from './materials.js';
import { presencePlace, CHAPTERS, chapterAt, CREST_LABELS, doorPositions, doorWidth, kanjiNumber, ROOM_DEPTH, ROOM_WIDTH, ROOMS, SHOJI_ORIGIN, correctDoor, partitionSpans, roomCentre, roomKanji, roomNumber, roomWindow, partyRoomWindow, threshold, pursuitScreens, surfaceAt, canBlackoutRoom } from './layout.js';

const HEIGHT = 2.75;
const HALF = ROOM_WIDTH / 2;
// Closed leaves overlap the wall beside their opening, so that no gap shows at an angle.
const LEAF_OVERLAP = .05, LEAF_Z = .115;
// The inner face of a side wall with an opening, and of one with windows.
const OPEN_WALL = HALF - .09, WINDOW_WALL = HALF - .02;
const CUT_HEIGHT = .28;
const SLIDE_SECONDS = .65;

// A separate world; the plugin only receives doors, collisions and a reset/update API.
export function createWhichShoji(group) {
  group.position.set(SHOJI_ORIGIN.x, 0, SHOJI_ORIGIN.z);
  const solid = [];
  const supports = [];
  const doors = [], chests = [], shelters = [], lamps = [], charms = [];
  const roomViews = new Map(), rooms = new Map(), lightPool = [];
  let currentPlan = ROOMS, runStart = 0, openedThrough = 0, firstDoor = null, windowKey = '', windowRooms = [];
  let map = createShojiSpatialMap(ROOMS);
  const bounds = { ...map.bounds }, exitAnchor = { ...map.exitAnchor };
  let portableLight = null, vibrationClock = 0, lightPoolRoom = null;
  let terminal = null, entrance = null, apparition = null, chaser = null, blankMarker = null, sealMarker = null;
  const crestMaterials = new Map(), presenceMaterials = new Map(), lanternMaterials = new Map();
  // Boxes of the same size and surface share a geometry. A room merges them once it is complete.
  const geometries = new Map();
  let m, furnishings;
  const furnitureShelters = [], searchSurfaces = [], displayPots = [];
  function shape(name, material, make) {
    const key = name + ',' + material.userData.surface?.kind;
    if (!geometries.has(key)) {
      const made = make();
      geometries.set(key, material.userData.surface ? surfaceUV(made, material) : made);
    }
    return geometries.get(key);
  }
  const boxGeometry = (w, h, d, material) => shape([w, h, d].join(), material, () => new THREE.BoxGeometry(w, h, d));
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
  function shelterSight(b) {
    if (!b) return [];
    const x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    return [{ x, z: b.minZ - .025 }, { x, z: b.maxZ + .025 },
      { x: b.minX - .025, z }, { x: b.maxX + .025, z }];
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
  function lantern(parent, x, z, bulb) {
    // Swing from the ceiling attachment; the lamp's geometry remains batched.
    const pivot = moving(new THREE.Group());
    pivot.position.set(x, 2.74, z); parent.add(pivot);
    box(pivot, m.dark, 0, -.05, 0, .10, .10, .10);
    box(pivot, m.wood, 0, -.115, 0, .50, .030, .50);
    box(pivot, bulb, 0, -.34, 0, .40, .42, .40);
    box(pivot, m.wood, 0, -.56, 0, .50, .030, .50);
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(pivot, m.wood, a * .215, -.34, b * .215, .026, .44, .026);
    for (const side of [-1, 1]) {
      for (const y of [-.43, -.25]) {
        box(pivot, m.wood, 0, y, side * .205, .42, .010, .010);
        box(pivot, m.wood, side * .205, y, 0, .010, .010, .42);
      }
      box(pivot, m.wood, 0, -.34, side * .205, .010, .44, .010);
      box(pivot, m.wood, side * .205, -.34, 0, .010, .44, .010);
    }
    return pivot;
  }
  function room(index) {
    furnitureShelters.length = searchSurfaces.length = displayPots.length = 0;
    const placement = map.rooms[index], bend = placement.bend || 0, annex = map.annexes[index];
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
    const roof = new THREE.Group(); root.add(roof);
    const bulb = lanternMaterials.get(theme.id).clone(), lanterns = [];
    // Boards held by thin battens.
    box(roof, m.ceiling, 0, HEIGHT + .05, centre, ROOM_WIDTH, .1, ROOM_DEPTH);
    for (let n = -7; n <= 7; n++) box(roof, m.wood, 0, HEIGHT - .018, centre + n * .48, ROOM_WIDTH, .036, .032);
    for (const side of [-1, 1]) box(roof, m.wood, side * (HALF - .05), HEIGHT - .04, centre, .10, .08, ROOM_DEPTH);
    // In a folded map the room edges must be physical walls, not only a global clamp.
    // Each stretch is a part of its own, so that the third-person view can cut it away
    // (night-hotel/cutaway.js). What hangs on a wall belongs to the wall's group.
    const cutaways = [];
    const cutPart = (full, x, z, w, d, { minY = 0, maxY = HEIGHT, low = false, door = null } = {}) => {
      if (!full.parent) root.add(full);
      const short = low ? moving(new THREE.Group()) : null;
      if (short) { root.add(short); short.visible = false; box(short, m.wood, x, CUT_HEIGHT / 2, z, w, CUT_HEIGHT, d); }
      cutaways.push({ full, low: short, door, area: collider(x, z, w, d), minY, maxY });
      return full;
    };
    const wall = (x, z, w, d, [plasterZ, plasterDepth] = [z, d]) => {
      const full = cutPart(new THREE.Group(), x, plasterZ, w, plasterDepth, { low: true });
      box(full, m.plaster, x, HEIGHT / 2, plasterZ, w, HEIGHT, plasterDepth);
      solid.push(collider(x, z, w, d));
      return full;
    };
    const lintel = (x, z, w, d) => {
      const full = cutPart(new THREE.Group(), x, z, w, d, { minY: 2.18 });
      box(full, m.plaster, x, 2.46, z, w, .54, d);
      return full;
    };
    // Rail, posts and skirting of one stretch, from local z a to b, of a side wall with an opening.
    const trimSide = (full, side, a, b, skirting = null) => {
      box(full, m.wood, side * (OPEN_WALL - .02), 2.45, centre + (a + b) / 2, .08, .10, b - a);
      for (const z of [-3.5, -2.36, 2.36, 3.5]) if (z > a && z < b) box(full, m.wood, side * OPEN_WALL, HEIGHT / 2, centre + z, .10, HEIGHT, .10);
      if (skirting) box(full, m.wood, side * (OPEN_WALL - .01), .05, centre + (skirting[0] + skirting[1]) / 2, .06, .10, skirting[1] - skirting[0]);
    };
    // Beams of the shared wall, seen from the room behind the door.
    const rearBeams = (full, x, w) => {
      box(full, m.wood, x, 2.225, rear - .0875, w, .09, .135);
      box(full, m.wood, x, 2.715, rear - .0625, w, .07, .125);
    };
    const rear = centre + ROOM_DEPTH / 2, front = centre - ROOM_DEPTH / 2;
    const incomingWidth = index > 0 ? doorWidth(currentPlan[index - 1]) : 0;
    let overEntrance = null;
    const openings = !incomingWidth ? [] : currentPlan[index - 1].anyDoor ? doorPositions(currentPlan[index - 1]) : [0];
    for (const [left, right] of partitionSpans(openings, incomingWidth)) {
      // Only this room's half of the shared wall: the other half would fill the
      // openings of the preceding room's wrong doors.
      const x = (left + right) / 2, w = right - left;
      overEntrance = wall(x, rear, w, .18, [rear - .045, .09]);
      box(overEntrance, m.wood, x, .05, rear - .10, w, .10, .03);
      rearBeams(overEntrance, x, w);
      for (const [edge, at] of [[left, left + .035], [right, right - .035]]) if (Math.abs(edge) < HALF - .01) box(overEntrance, m.wood, at, 1.1, rear - .075, .07, 2.2, .09);
    }
    const rearCaps = openings.map(x => {
      const over = lintel(x, rear - .045, incomingWidth, .09);
      rearBeams(over, x, incomingWidth);
      if (x === 0) overEntrance = over;
      const cap = box(cutPart(new THREE.Group(), x, rear, incomingWidth, .18), m.dark, x, HEIGHT / 2, rear, incomingWidth, HEIGHT, .18);
      cap.visible = false;
      return cap;
    });
    if (index === 0) {
      // The same doors and curtain as on the garden side, lowered to the floor of the room.
      entrance = createEntrance(overEntrance, { box, wood: m.wood, paper: m.paper, pale: m.ceiling, cloth: m.noren, beyond: m.outdoors,
        mesh(parent, geometry, material, x, y, z) {
          const made = new THREE.Mesh(material.userData.surface ? surfaceUV(geometry.clone(), material) : geometry, material);
          made.position.set(x, y, z); parent.add(made);
          return made;
        } });
      entrance.root.position.set(0, -.17, rear - .11);
      entrance.root.rotation.y = Math.PI;
    }
    if (!plan) wall(0, front, ROOM_WIDTH, .18);
    for (const side of [-1, 1]) {
      if (side === bend) {
        const exit = map.doorLocal(index, plan.crests.indexOf(plan.clue));
        const z = centre + exit.z;
        for (const [a, b] of [[rear - ROOM_DEPTH, z - exit.width / 2], [z + exit.width / 2, rear]]) {
          if (b <= a) continue;
          const full = wall(side * HALF, (a + b) / 2, .18, b - a), behind = b < z;
          box(full, m.wood, side * HALF, 2.225, (a + b) / 2, .28, .09, b - a);
          // The open leaves slide along the wall, so the skirting stops where they end.
          const slide = exit.width + LEAF_OVERLAP + .05;
          trimSide(full, side, a - centre, b - centre, behind ? [a - centre, exit.z - slide] : [exit.z + slide, b - centre]);
        }
        const over = lintel(side * HALF, z, .18, exit.width);
        box(over, m.wood, side * HALF, 2.225, z, .28, .09, exit.width);
        trimSide(over, side, exit.z - exit.width / 2, exit.z + exit.width / 2);
        continue;
      }
      if (annex?.side === side) {
        // A real opening in the room perimeter, with a lintel and wooden jambs.
        for (const [a, b] of [[-ROOM_DEPTH / 2, -annex.opening / 2], [annex.opening / 2, ROOM_DEPTH / 2]]) {
          trimSide(wall(side * HALF, centre + (a + b) / 2, .18, b - a), side, a, b, [a, b]);
        }
        const over = lintel(side * HALF, centre, .18, annex.opening);
        box(over, m.wood, side * HALF, 2.225, centre, .30, .09, annex.opening);
        for (const z of [-annex.opening / 2, annex.opening / 2]) box(part, m.wood, side * HALF, 1.1, centre + z, .24, 2.2, .10);
        trimSide(over, side, -annex.opening / 2, annex.opening / 2);
        sign(over, '納戸', side * (HALF - .17), 2.48, centre, .72, .29, -side * Math.PI / 2);
        continue;
      }
      const x = side * (HALF + .06);
      const full = wall(x, centre, .16, ROOM_DEPTH);
      box(full, m.wood, side * (HALF - .03), .05, centre, .06, .10, ROOM_DEPTH);
      box(full, m.wood, side * (HALF - .045), 2.45, centre, .09, .10, ROOM_DEPTH);
      // The posts stand beside the windows.
      for (const offset of [-3.5, -2.36, -.84, .84, 2.36, 3.5]) box(full, m.wood, side * (HALF - .04), HEIGHT / 2, centre + offset, .10, HEIGHT, .10);
      // Fixed latticed windows; no exterior passage or fake collision gaps.
      for (const offset of [-1.6, 1.6]) {
        const screen = new THREE.Group(); screen.position.set(side * (HALF - .045), 0, centre + offset);
        screen.rotation.y = -side * Math.PI / 2; full.add(screen);
        panel(screen, 0, 0, 1.40, 1.40, 1.68);
        box(screen, m.wood, 0, .95, .02, 1.46, .06, .12);
      }
    }
    if (annex) {
      const x = annex.side * (annex.inner + annex.width / 2), outer = annex.side * (annex.inner + annex.width);
      // The floor and ceiling join the parent room without a step or overlapping faces.
      box(part, m.wood, x, -.065, centre, annex.width, .13, annex.depth);
      box(roof, m.ceiling, x, HEIGHT + .05, centre, annex.width, .10, annex.depth);
      for (const side of [-1, 1]) {
        box(wall(x, centre + side * annex.depth / 2, annex.width, .18), m.wood, x, .055, centre + side * (annex.depth / 2 - .09), annex.width, .11, .08);
      }
      box(wall(outer, centre, .18, annex.depth), m.wood, outer - annex.side * .10, 2.44, centre, .10, .12, annex.depth);
      lanterns.push(lantern(roof, x, centre, bulb));
      // Storage at the far corners; keep the entrance and chest approach clear.
      for (const offset of [-2.02, 2.02]) {
        const sx = outer - annex.side * .48, sz = centre + offset;
        box(part, m.lacquer, sx, .51, sz, .64, 1.02, .46);
        box(part, m.wood, sx, 1.03, sz, .72, .08, .54);
        obstacle(sx, sz, .72, .54, 1.07);
        searchSurfaces.push({ x: sx, y: 1.07, z: sz, targetX: sx - annex.side * .8, targetZ: sz });
      }
    }
    lanterns.push(lantern(roof, 0, centre, bulb));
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
      furnishings.lowTable(part, 2.77, centre + .2);
    } else if (type === 'maze' && bend) {
      // Turning wing: an offset screen and alcove obscure the lateral exit
      // without blocking the approach, or revealing the next room.
      byobu(part, -bend * 1.85, centre + .7, 2.45, 1.90);
      solid.push(collider(-bend * 1.85, centre + .7, 2.45, .15));
      byobu(part, -bend * 2.40, centre - 1.65, 1.8, 2.0);
      solid.push(collider(-bend * 2.40, centre - 1.65, 1.8, .15));
    } else if (type === 'maze') {
      // Folding partitions leave alternating side passages wider than 2 metres.
      // A deterministic orientation preserves navigation across regeneration.
      const mirror = currentPlan[index].clueSide;
      for (const [i, offset] of [1.55, 0, -1.55].entries()) {
        const side = i % 2 === 0 ? mirror : -mirror;
        const width = 6.25, x = side * (HALF - width / 2), z = centre + offset;
        fusuma(cutPart(new THREE.Group(), x, z, width, .15, { maxY: 2.17, low: true }), x, z, width, 2.10);
        solid.push(collider(x, z, width, .15));
      }
    } else if (annex) {
      // Keep the lateral corridor clear instead of putting furniture across the opening.
      furnishings.lowTable(part, -annex.side * 2.65, centre - 1.15);
    } else furnishings.kinds[type]?.(part, centre, plan);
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
        if (type === 'bath') box(part, m.hinoki, x, .83, z, 2.65, 1.65, .12);
        else byobu(part, x, z, 2.65, 1.65);
        solid.push(collider(x, z, 2.65, .15));
      }
      // Map the hotel's 031/033 low passages to 051/053.
      const low = chaseLowPass(index + 1 - 20);
      if (low) {
        const z = centre + low.z;
        const beam = cutPart(new THREE.Group(), 0, z, ROOM_WIDTH, low.depth, { minY: low.clearance, maxY: low.clearance + .42 });
        box(beam, m.wood, 0, low.clearance + .18, z, ROOM_WIDTH, .36, low.depth);
        box(beam, m.lacquer, 0, low.clearance + .36, z, ROOM_WIDTH, .12, low.depth + .07);
        for (const x of [-1.3, 1.3]) sign(beam, '屈', x, low.clearance + .18, z + low.depth / 2 + .015, .25, .25);
        solid.push(collider(0, z, ROOM_WIDTH, low.depth, { crouchPass: true }));
      }
    }
    // Keep the original large gallery jar and pedestal; only the ceramic
    // itself and its fragments are dynamic. Its target is also reserved.
    for (const entry of displayPots) {
      const { x, y, z, targetX, targetZ } = entry;
      const pot = createBreakablePot(m, x, y, z, targetX, targetZ, DISPLAY_POT_PROFILE);
      keep.add(pot.root);
      chests.push({ room: index, slot: DISPLAY_POT_SLOT, kind: 'breakablePot', lid: pot.lid, pot, z,
        target: { x: SHOJI_ORIGIN.x + targetX, z: SHOJI_ORIGIN.z + targetZ } });
    }
    if (plan?.mode === 'key' || plan?.loot) {
      const blocked = solid.slice(solidStart).map(b => ({ minX: b.minX - SHOJI_ORIGIN.x, maxX: b.maxX - SHOJI_ORIGIN.x,
        minZ: b.minZ - SHOJI_ORIGIN.z - centre, maxZ: b.maxZ - SHOJI_ORIGIN.z - centre }));
      // Reserve existing furniture entrances so a search box never blocks hiding.
      const reserved = displayPots.map(p => ({ minX: p.targetX - .32, maxX: p.targetX + .32, minZ: p.targetZ - centre - .32, maxZ: p.targetZ - centre + .32 }));
      for (const { kind, x, z } of furnitureShelters) {
        const spot = (kind === 'futon' ? futonShelter : tableShelter)(x, z - centre);
        reserved.push({ minX: spot.targetX - .28, maxX: spot.targetX + .28, minZ: spot.targetZ - .28, maxZ: spot.targetZ + .28 });
      }
      const surfaces = searchSurfaces.map(s => ({ ...s, z: s.z - centre, targetZ: s.targetZ - centre }));
      const slots = searchLayout(shojiChestLayout(plan, annex), blocked, surfaces, plan.loot ? plan.keySlot : plan.mode === 'key' ? 0 : null, reserved);
      for (const [slot, entry] of slots.entries()) {
        const { x } = entry, z = centre + entry.z;
        if (entry.surface) {
          const target = { x: SHOJI_ORIGIN.x + entry.targetX, z: SHOJI_ORIGIN.z + centre + entry.targetZ };
          if (plan.loot && slot === plan.keySlot && index > 2 && (index % 3 === 1 || index % 7 === 0) && entry.y <= .9) {
            const pot = createBreakablePot(m, x, entry.y, z, entry.targetX, centre + entry.targetZ);
            keep.add(pot.root);
            chests.push({ room: index, slot, kind: 'breakablePot', lid: pot.lid, pot, z, target });
          } else if (plan.loot) {
            const lid = moving(new THREE.Group());
            lid.position.set(x, entry.y, z); keep.add(lid);
            chests.push({ room: index, slot, kind: 'surface', lid, z, target });
          } else {
            // Search underneath a folded cloth on existing furniture. Slot
            // zero is selected independently of the actual hidden key slot.
            const baseY = entry.y + .025;
            const lid = moving(box(keep, m.linen, x, baseY, z, .29, .045, .23));
            chests.push({ room: index, slot, kind: 'stand', lid, z, target, baseY });
          }
          continue;
        }
        if (slot === 2 && index % 3 === 2) {
          // A low writing stand with a movable folded cloth concealing the search spot.
          box(part, m.wood, x, .43, z, .62, .07, .46);
          for (const side of [-1, 1]) box(part, m.wood, x + side * .25, .21, z, .07, .42, .39);
          const lid = moving(box(keep, m.lacquer, x, .49, z, .34, .045, .25));
          obstacle(x, z, .62, .46, .48);
          chests.push({ room: index, slot, kind: 'stand', lid, z, target: { x: SHOJI_ORIGIN.x + entry.targetX, z: SHOJI_ORIGIN.z + centre + entry.targetZ } });
          continue;
        }
        if (slot === 1 && index % 3 === 1) {
          // A shallow ceramic jar with a removable lid, sharing the search slot protocol.
          const jar = new THREE.Mesh(new THREE.LatheGeometry([
            new THREE.Vector2(.14, 0), new THREE.Vector2(.21, .08),
            new THREE.Vector2(.24, .20), new THREE.Vector2(.19, .32),
            new THREE.Vector2(.13, .36), new THREE.Vector2(.105, .36),
            new THREE.Vector2(.15, .20), new THREE.Vector2(.10, .04)
          ], 20), m.lacquer);
          jar.position.set(x, .025, z); part.add(jar);
          const lid = moving(new THREE.Mesh(new THREE.CylinderGeometry(.15, .16, .045, 20), m.wood));
          lid.position.set(x, .405, z); keep.add(lid);
          obstacle(x, z, .49, .49, .42);
          chests.push({ room: index, slot, kind: 'jar', lid, z, target: { x: SHOJI_ORIGIN.x + entry.targetX, z: SHOJI_ORIGIN.z + centre + entry.targetZ } });
          continue;
        }
        if (slot === 0 && index % 2 === 0) {
          // A small covered basket provides an alternative search container.
          const basket = new THREE.Mesh(new THREE.CylinderGeometry(.26, .20, .27, 16, 1, true), m.wood);
          basket.position.set(x, .165, z); part.add(basket);
          const bottom = new THREE.Mesh(new THREE.CylinderGeometry(.20, .20, .06, 16), m.wood);
          bottom.position.set(x, .04, z); part.add(bottom);
          const lid = moving(new THREE.Mesh(new THREE.CylinderGeometry(.28, .28, .05, 16), m.wood));
          lid.position.set(x, .36, z); keep.add(lid);
          obstacle(x, z, .56, .56, .4);
          chests.push({ room: index, slot, kind: 'basket', lid, z, target: { x: SHOJI_ORIGIN.x + entry.targetX, z: SHOJI_ORIGIN.z + centre + entry.targetZ } });
          continue;
        }
        // Hollow wooden chest: floor and four separate walls.
        box(part, m.lacquer, x, .035, z, .55, .07, .47);
        for (const side of [-1, 1]) {
          box(part, m.lacquer, x + side * .25, .19, z, .05, .26, .47);
          box(part, m.lacquer, x, .19, z + side * .21, .45, .26, .05);
        }
        for (const a of [-1, 1]) for (const b of [-1, 1]) for (const y of [.034, .286]) box(part, m.bronze, x + a * .245, y, z + b * .205, .068, .068, .068);
        const lid = moving(box(keep, m.wood, x, .36, z, .59, .08, .51));
        box(part, m.bronze, x, .29, z + .25, .11, .09, .045);
        obstacle(x, z, .59, .51, .4);
        chests.push({ room: index, slot, lid, z, target: { x: SHOJI_ORIGIN.x + entry.targetX, z: SHOJI_ORIGIN.z + centre + entry.targetZ } });
      }
    }
    if (index >= 3 && plan && plan.threat !== 'chase') {
      // Safe refuges are also useful before a monster arrives, especially if
      // a co-op member is still in a previous room. Avoid blocking furniture.
      const occupied = solid.slice(solidStart).map(b => ({ minX: b.minX - SHOJI_ORIGIN.x, maxX: b.maxX - SHOJI_ORIGIN.x,
        minZ: b.minZ - SHOJI_ORIGIN.z - centre, maxZ: b.maxZ - SHOJI_ORIGIN.z - centre }));
      for (const { kind, x, z, quilt, flap } of furnitureShelters) {
        const spot = (kind === 'futon' ? futonShelter : tableShelter)(x, z - centre);
        const target = { x: SHOJI_ORIGIN.x + spot.targetX, z: SHOJI_ORIGIN.z + centre + spot.targetZ };
        const clear = !occupied.some(b => spot.targetX + .3 > b.minX && spot.targetX - .3 < b.maxX &&
          spot.targetZ + .3 > b.minZ && spot.targetZ - .3 < b.maxZ);
        if (clear) {
          if (quilt) keep.add(moving(quilt));
          if (flap) keep.add(moving(flap));
          const footprint = solid.slice(solidStart).find(b =>
            Math.abs((b.minX + b.maxX) / 2 - SHOJI_ORIGIN.x - x) < .001 &&
            Math.abs((b.minZ + b.maxZ) / 2 - SHOJI_ORIGIN.z - z) < .001);
          shelters.push({ room: index, kind: spot.kind, target, quilt, flap, sight: shelterSight(footprint),
            position: { x: SHOJI_ORIGIN.x + x, z: SHOJI_ORIGIN.z + z },
            bounds: collider(x, z, spot.maxX - spot.minX, spot.maxZ - spot.minZ) });
        }
      }
      // Later-added refuge walls must not block an existing search approach.
      const searchApproaches = chests.filter(chest => chest.room === index).map(({ target }) => ({
        minX: target.x - SHOJI_ORIGIN.x - .29, maxX: target.x - SHOJI_ORIGIN.x + .29,
        minZ: target.z - SHOJI_ORIGIN.z - centre - .29, maxZ: target.z - SHOJI_ORIGIN.z - centre + .29
      }));
      for (const spot of shojiShelterLayout([...occupied, ...searchApproaches], plan.clueSide, ['guest', 'old', 'tea', 'store'].includes(type))) {
        const { x, width, screenZ, targetX, z, kind } = spot;
        const front = centre + screenZ;
        let closetDoor = null;
        if (type === 'bath') {
          box(part, m.hinoki, x, .96, front, width, 1.86, .10);
          for (const edge of [-1, 1]) box(part, m.wood, x + edge * (width / 2 - .045), .96, front, .09, 1.92, .16);
        } else if (kind === 'screen') byobu(part, x, front, width, 1.94);
        else if (kind === 'closet') {
          // Three fixed faces and a sliding inner face. The entire footprint
          // stays solid; entry/exit use the same explicit action as bedding.
          const depth = 1.12, back = front + depth, edge = x - width / 2;
          fusuma(part, x, front, width, 2.10);
          box(part, m.wood, x, 1.05, back, width, 2.10, .08);
          box(part, m.wood, x + width / 2, 1.05, front + depth / 2, .08, 2.10, depth);
          box(part, m.wood, x, 2.14, front + depth / 2, width + .06, .10, depth);
          const frame = new THREE.Group();
          frame.position.set(edge, 0, front + depth / 2);
          frame.rotation.y = Math.PI / 2;
          part.add(frame);
          box(frame, m.wood, 0, .035, 0, depth, .07, .09);
          box(frame, m.wood, 0, 2.08, 0, depth, .07, .09);
          fusuma(frame, depth / 4, 0, depth / 2, 2.05);
          const leaf = moving(new THREE.Group()); keep.add(leaf);
          leaf.position.set(edge - .04, 0, front + depth * .75);
          leaf.rotation.y = Math.PI / 2;
          fusuma(leaf, 0, 0, depth / 2, 2.05);
          const handle = new THREE.Object3D(); handle.position.set(-.18, .98, -.04); leaf.add(handle);
          closetDoor = { leaf, handle, base: leaf.position.z, travel: depth / 2, time: 0, occupied: false, transitioning: false };
          solid.push(collider(x, front + depth / 2, width, depth));
        } else {
          // A shallow linen alcove with an opaque fusuma and open inner side.
          fusuma(part, x, front, width, 2.10);
          box(part, m.wood, x, 2.20, front, width + .06, .16, .28);
          box(part, m.wood, x + spot.side * (width / 2 - .03), 1.10, front, .09, 2.20, .12);
        }
        if (kind !== 'closet') solid.push(collider(x, front, width, .15));
        sign(part, '隠', x, kind === 'screen' ? 2.11 : 2.40, front + .055, .34, .36);
        const sight = shelterSight(solid.at(-1));
        shelters.push({ room: index, kind, closetDoor, sight, target: { x: SHOJI_ORIGIN.x + targetX, z: SHOJI_ORIGIN.z + centre + z },
          position: { x: SHOJI_ORIGIN.x + x, z: SHOJI_ORIGIN.z + centre + z },
          bounds: collider(x, centre + z, 1.28, kind === 'closet' ? .50 : .76) });
      }
    }
    if (canBlackoutRoom(plan, index)) {
      // Blackouts are possible on wrong numbered doors, not only puzzles.
      // Place a switch only where a person and the AI can actually approach.
      const obstacles = solid.slice(solidStart);
      const worldPoint = (x, z) => ({ x: SHOJI_ORIGIN.x + x, z: SHOJI_ORIGIN.z + z });
      const clear = p => clearApproach(p, p, obstacles, .32);
      const candidates = [1, -1].flatMap(side => [2.58, -2.58, 2.95, -2.95, .95, -.95, 1.65, -1.65, .4, -.4].map(offset => {
        const x = side * ((annex?.side === side || bend === side ? OPEN_WALL : WINDOW_WALL) - .08), z = centre + offset;
        const target = worldPoint(x - side * .65, z);
        const face = worldPoint(x - side * .12, z);
        const wallX = SHOJI_ORIGIN.x + side * (annex?.side === side || bend === side ? HALF : HALF + .06);
        const wallZ = SHOJI_ORIGIN.z + z;
        const behind = cutaways.find(({ area, maxY }) => maxY > 2 && area.minX <= wallX && area.maxX >= wallX &&
          area.minZ <= wallZ - .2 && area.maxZ >= wallZ + .2 && area.maxX - area.minX < .35)?.full;
        return behind && clear(target) && clearApproach(target, face, obstacles, .05) ? { side, x, z, target, behind } : null;
      }));
      let chosen = candidates.find(Boolean);
      if (!chosen) {
        // A freestanding switch on a wooden post is the fallback in dense
        // rooms. Keep both its footprint and the approach on open floor.
        for (const z of [centre + 2.5, centre - 2.5, centre, centre + 1, centre - 1]) {
          for (const x of [-1.6, 1.6, -2.4, 2.4, -.8, .8, 0]) {
            const side = x > 0 ? 1 : -1, target = worldPoint(x - side * .55, z);
            if (!clear(worldPoint(x, z)) || !clear(target)) continue;
            chosen = { side, x, z, target, behind: keep, post: true };
            break;
          }
          if (chosen) break;
        }
      }
      if (!chosen) throw new Error('No accessible Which Shoji lamp switch for room ' + index);
      const { side, x, z, target, behind, post } = chosen;
      const fixture = new THREE.Group(); behind.add(fixture);
      if (post) {
        box(behind, m.wood, x, .55, z, .15, 1.1, .15);
        obstacle(x, z, .15, .15, 1.1);
      }
      box(fixture, m.wood, x, 1.1, z, .16, .43, .31);
      const indicator = box(fixture, m.bronze, x - side * .10, 1.1, z, .05, .13, .13);
      sign(fixture, '灯', x - side * .10, 1.49, z, .24, .30, side === 1 ? -Math.PI / 2 : Math.PI / 2);
      lamps.push({ room: index, fixture, indicator, target });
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
      sign(overEntrance, '', 0, index ? 2.48 : 2.54, centre + ROOM_DEPTH / 2 - .19, .70, .29, Math.PI, makeSign(roomKanji(index), { wood: true, ruby: roomNumber(index), width: 384, height: 160 }));
      const z = threshold(index);
      const positions = doorPositions(plan), width = doorWidth(plan);
      const frontPositions = bend ? positions.filter((_, i) => !correctDoor(plan, i)) : positions;
      for (const [left, right] of partitionSpans(frontPositions, width)) {
        const x = (left + right) / 2, w = right - left;
        box(cutPart(new THREE.Group(), x, z, w, .17, { low: true }), m.plaster, x, HEIGHT / 2, z, w, HEIGHT, .17);
        solid.push(collider(x, z, w, .2));
      }
      const over = lintel(0, z, ROOM_WIDTH, .17);
      box(over, m.wood, 0, 2.225, z, ROOM_WIDTH, .09, .30);
      box(over, m.wood, 0, 2.715, z, ROOM_WIDTH, .07, .24);
      currentPlan[index].crests.forEach((crest, doorIndex) => {
        const doorPlace = map.doorLocal(index, doorIndex);
        const side = doorPlace.side, doorGroup = new THREE.Group();
        keep.add(doorGroup);
        const x = side ? 0 : positions[doorIndex], z = side ? 0 : threshold(index);
        if (side) {
          doorGroup.position.set(doorPlace.x, 0, centre + doorPlace.z);
          doorGroup.rotation.y = -side * Math.PI / 2;
        }
        const leaves = [-1, 1].map(side => {
          const leaf = moving(new THREE.Group()); leaf.position.set(x + side * width / 4, 0, z + LEAF_Z);
          doorGroup.add(leaf);
          panel(leaf, side * LEAF_OVERLAP / 2, 0, width / 2 + LEAF_OVERLAP, 2.18);
          box(leaf, m.dark, -side * (width / 4 - .07), 1.02, .055, .075, .14, .035);
          const handle = new THREE.Object3D();
          handle.position.set(-side * (width / 4 - .07), 1.02, .08); leaf.add(handle);
          return { leaf, side, handle, start: leaf.position.x, homeZ: leaf.position.z };
        });
        const marker = sign(doorGroup, '', x, 2.44, z + .16, .36, .38, 0, crestMaterials.get(crest));
        const blocker = box(doorGroup, m.black, x, 1.09, z + .006, width, 2.18, .012);
        // Seen from the next room, an empty room's doors are closed as well.
        const back = new THREE.Group(); back.position.set(x, 0, z - LEAF_Z); doorGroup.add(back);
        for (const side of [-1, 1]) {
          panel(back, side * (width / 4 + LEAF_OVERLAP / 2), 0, width / 2 + LEAF_OVERLAP, 2.18);
          box(back, m.dark, side * .07, 1.02, -.022, .05, .12, .012);
        }
        const seal = sign(doorGroup, '', x + .36, 2.44, z + .17, .20, .23, 0, sealMarker); seal.visible = false;
        const shadow = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(1.18, width - .05), 2.06), presenceMaterials.get(theme.presence));
        shadow.position.set(x, 1.08, z + .022); shadow.visible = false; doorGroup.add(moving(shadow));
        const door = { room: index, index: doorIndex, crest, correct: false, marker, blocker, back, shadow, seal, width, confirmed: false, leaves, slid: 0, amount: 0, open: false, timeout: 0,
          target: side ? { x: SHOJI_ORIGIN.x + doorPlace.x - side * .65, z: SHOJI_ORIGIN.z + centre + doorPlace.z } :
            { x: SHOJI_ORIGIN.x + x, z: SHOJI_ORIGIN.z + z + .65 },
          collision: side ? collider(doorPlace.x, centre + doorPlace.z, .20, width) : collider(x, z, width, .20) };
        // The cutaway reads a hinge angle; a sliding door reports how far it is open instead.
        cutPart(doorGroup, side ? doorPlace.x : x, side ? centre + doorPlace.z : z, side ? .20 : width, side ? width : .20,
          { maxY: 2.18, door: { frame: doorGroup, pivot: { rotation: { get y() { return door.amount * 1.6; } } } } });
        doors.push(door); view.doors.push(door);
      });
      applyPlan(view);
    } else {
      sign(part, '出口', 0, 2.32, threshold(index) + .12, .8, .43);
    }
    // Every mesh and interaction/collision is transformed from room-local coordinates once.
    const origin = map.point(index, 0, -centre);
    root.position.set(origin.x - SHOJI_ORIGIN.x, 0, origin.z - SHOJI_ORIGIN.z);
    root.rotation.y = placement.quarter * Math.PI / 2;
    const transform = box => Object.assign(box, map.transformBox(index, box));
    for (const box of new Set([...solid.slice(solidStart), ...supports.slice(supportStart)])) transform(box);
    for (const part of cutaways) {
      const b = map.transformBox(index, part.area);
      part.bounds = { min: { x: b.minX, y: part.minY, z: b.minZ }, max: { x: b.maxX, y: part.maxY, z: b.maxZ } };
    }
    const cameraObstacles = supports.slice(supportStart).map(b => ({ ...b, minY: 0, maxY: b.topY }));
    for (const item of [...doors.slice(doorStart), ...chests.slice(chestStart), ...shelters.slice(shelterStart), ...lamps.slice(lampStart), ...charms.slice(charmStart)]) {
      Object.assign(item.target, map.canonical(index, item.target));
      if (item.position) Object.assign(item.position, map.canonical(index, item.position));
      if (item.sight) item.sight = item.sight.map(p => map.canonical(index, p));
      if (item.bounds) transform(item.bounds);
      if (item.collision) transform(item.collision);
    }
    if (index === 0 && terminal) Object.assign(terminal.target, map.canonical(index, terminal.target));
    freezeStatic([root]);
    mergeStaticMeshes([root], new Set([roof, keep, ...keep.children, ...cutaways.flatMap(c => c.low ? [c.full, c.low] : [c.full]), ...rearCaps,
      ...lamps.slice(lampStart).flatMap(lamp => [lamp.fixture, lamp.indicator]), ...doors.slice(doorStart).flatMap(d => [d.marker, d.blocker, d.back, d.seal, d.shadow])]));
    rooms.set(index, { root, group: root, roof, bulb, lanterns, cutaways, cameraObstacles, rearCaps, solid: solid.slice(solidStart), supports: supports.slice(supportStart), doors: doors.slice(doorStart), chests: chests.slice(chestStart), shelters: shelters.slice(shelterStart), lamps: lamps.slice(lampStart), charms: charms.slice(charmStart) });
  }
  function* build() {
    m = createShojiMaterials();
    furnishings = createFurnishings({ box, shape, obstacle, registerFurnitureShelter: spot => furnitureShelters.push(spot), registerSearchSurface: spot => searchSurfaces.push(spot), registerDisplayPot: spot => displayPots.push(spot), materials: m });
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
    apparition.name = 'which-shoji-passing';
    apparition.visible = false; group.add(apparition);
    // A fixed-size pool avoids adding a point light for every new guest room.
    for (let i = 0; i < 3; i++) {
      const light = new THREE.PointLight(0xffcf91, 0, 8.2, 2);
      group.add(light); lightPool.push(light);
    }
    // A single additional non-shadow-casting light keeps the shader light
    // count bounded even when several party members light lanterns.
    portableLight = new THREE.PointLight(0xffbd71, 0, 5.6, 2);
    portableLight.name = 'which-shoji-portable-light'; group.add(portableLight);
    for (const index of roomWindow(runStart, runStart)) {
      if (!rooms.has(index)) room(index);
      yield;
    }
    windowKey = ''; windowRooms = [];
    ensureAround(runStart);
  }
  // The right door of every room behind the party, and in 001 the one that was chosen.
  const passed = door => door.correct && door.room < openedThrough && (!currentPlan[door.room].anyDoor || firstDoor === null || door.index === firstDoor);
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
      door.open = passed(door);
      door.slid = door.amount = door.open ? 1 : 0; door.timeout = 0;
      for (const { leaf, side, start } of door.leaves) leaf.position.x = start + side * door.width * .51 * door.amount;
    }
  }
  function reset(plan = ROOMS, start = 0) {
    currentPlan = plan;
    map = createShojiSpatialMap(plan);
    Object.assign(bounds, map.bounds); Object.assign(exitAnchor, map.exitAnchor);
    runStart = start; openedThrough = start; firstDoor = null; windowKey = ''; windowRooms = [];
    // Gameplay-dependent furniture and clues are rebuilt for a changed seed.
    if (m) { for (const index of [...rooms.keys()]) releaseRoom(index); ensureAround(start); }
    if (apparition) apparition.visible = false;
    if (chaser) chaser.visible = false;
    if (portableLight) portableLight.intensity = 0;
    vibrationClock = 0; lightPoolRoom = null;
  }
  function markProgress(next, chosen = null) {
    openedThrough = next; firstDoor = chosen;
    for (const door of doors) if (passed(door)) door.open = true;
  }
  function releaseRoom(index) {
    const record = rooms.get(index);
    if (!record) return;
    const shared = new Set([...geometries.values(), ...Object.values(m), ...crestMaterials.values(), ...presenceMaterials.values(), ...lanternMaterials.values(), blankMarker, sealMarker]);
    const resources = new Set();
    record.root.traverse(node => {
      if (node.geometry && !shared.has(node.geometry) && !isSharedItemResource(node.geometry)) resources.add(node.geometry);
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!material || shared.has(material) || isSharedItemResource(material)) continue;
        resources.add(material);
        if (material.map) resources.add(material.map);
      }
    });
    record.root.removeFromParent();
    for (const resource of resources) resource.dispose();
    for (const [list, items] of [[solid, record.solid], [supports, record.supports], [doors, record.doors], [chests, record.chests], [shelters, record.shelters], [lamps, record.lamps], [charms, record.charms]]) {
      const removed = new Set(items);
      for (let i = list.length - 1; i >= 0; i--) if (removed.has(list[i])) list.splice(i, 1);
    }
    rooms.delete(index); roomViews.delete(index);
    if (index === 0) terminal = entrance = null;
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
    for (const [i, record] of rooms) for (const cap of record.rearCaps) cap.visible = !rooms.has(i - 1);
  }
  function update(dt, camera, room, reduced = false, run = null, occupied = [], concealed = [], lightSources = [], closetTransitions = []) {
    ensureAround(room, occupied);
    const encounter = run?.encounter;
    vibrationClock += Math.max(0, Math.min(.1, dt));
    for (const [index, record] of rooms) {
      const { scale } = shojiLighting(run, index, reduced);
      record.bulb.emissiveIntensity = .35 * scale;
      const vibration = shojiVibration(encounter, index, reduced);
      for (const [i, fixture] of record.lanterns.entries()) {
        fixture.rotation.z = reduced ? 0 : THREE.MathUtils.damp(fixture.rotation.z, Math.sin(vibrationClock * 8 + i + index) * .11 * vibration, 10, dt);
        fixture.rotation.x = reduced ? 0 : THREE.MathUtils.damp(fixture.rotation.x, Math.cos(vibrationClock * 11 + i) * .06 * vibration, 10, dt);
      }
    }
    if (portableLight) {
      const source = lightSources[0];
      if (source) portableLight.position.set(source.position.x - SHOJI_ORIGIN.x,
        (source.position.y ?? 0) + .85, source.position.z - SHOJI_ORIGIN.z);
      const amount = source ? 4 * Math.min(1, source.seconds / 3) : 0;
      portableLight.intensity = reduced ? amount : THREE.MathUtils.damp(portableLight.intensity, amount, 8, dt);
    }
    for (const shelter of shelters) {
      if (!shelter.quilt && !shelter.closetDoor && !shelter.flap) continue;
      const transition = closetTransitions.find(item => item.shelter === shelter);
      const inside = concealed.some(pos => shojiShelterContains(shelter, shelter.room, pos, true));
      if (shelter.quilt) {
        const progress = shelter.quiltProgress = reduced ? Number(inside) : transition?.settled ??
          THREE.MathUtils.clamp((shelter.quiltProgress ?? 0) + (inside ? 1 : -1) * dt / .85, 0, 1);
        const settled = transition?.settled ?? THREE.MathUtils.smoothstep(progress, 0, 1);
        const lift = reduced ? 0 : transition?.open ?? Math.sin(progress * Math.PI);
        shelter.quilt.scale.y = 1 + 1.5 * settled;
        shelter.quilt.position.y = .19 + .0975 * settled + .13 * lift;
        shelter.quilt.rotation.x = -.16 * lift;
      }
      if (shelter.flap) {
        const lift = reduced ? 0 : transition?.open ?? 0;
        shelter.flap.scale.y = 1 - .86 * lift;
        shelter.flap.position.y = .185 + .145 * lift;
      }
      if (shelter.closetDoor) {
        const door = shelter.closetDoor;
        if (door.occupied !== inside && !transition && !door.transitioning) door.time = .64;
        door.occupied = inside;
        door.transitioning = Boolean(transition);
        door.time = transition || reduced ? 0 : Math.max(0, door.time - dt);
        const open = reduced ? 0 : transition ? transition.open : Math.sin(Math.PI * door.time / .64);
        const rattle = !reduced && open === 0 ? .018 * Math.sin(vibrationClock * 41) * shojiVibration(encounter, shelter.room) : 0;
        door.leaf.position.z = door.base - door.travel * open + rattle;
      }
    }
    for (const lamp of lamps) {
      lamp.fixture.visible = run?.difficulty === 'hard';
      lamp.indicator.visible = !run?.isBlackout(lamp.room);
    }
    for (const charm of charms) charm.object.visible = !run?.charmTaken(charm.room);
    for (const chest of chests) {
      const opened = run?.containerOpened(chest.room, chest.slot);
      if (chest.kind === 'breakablePot') {
        updateBreakablePot(chest, run, dt, reduced);
        continue;
      }
      if (chest.kind === 'surface') {
        const kind = run?.visibleSupply(chest.room, chest.slot);
        if (kind && !chest.loose) {
          const factory = SHOJI_ITEMS.find(([id]) => id === kind)?.[1];
          if (factory) {
            chest.loose = factory(); chest.lid.add(chest.loose);
            chest.loose.scale.setScalar(.85);
            chest.loose.rotation.x = ['lantern', 'glowstick'].includes(kind) ? 0 : -Math.PI / 2;
            const bounds = new THREE.Box3().setFromObject(chest.loose);
            const origin = chest.lid.getWorldPosition(new THREE.Vector3());
            chest.loose.position.y = origin.y - bounds.min.y + .004;
          }
        }
        if (chest.loose) chest.loose.visible = Boolean(kind);
        continue;
      }
      // A newly streamed, already opened box is restored instantly. Only a
      // live opening plays the animation; the contents persist until picked up.
      const progress = chest.progress = reduced || chest.progress === undefined ? Number(Boolean(opened)) : THREE.MathUtils.clamp(
        chest.progress + (opened ? 1 : -1) * dt / .8, 0, 1);
      const eased = THREE.MathUtils.smoothstep(progress, 0, 1);
      updateContainerContents(chest, run?.revealedItem(chest.room, chest.slot), progress);
      if (chest.kind === 'stand') {
        chest.lid.position.z = chest.z - .19 * eased;
        chest.lid.position.y = (chest.baseY ?? .49) + .06 * Math.sin(Math.PI * eased);
        chest.lid.rotation.x = -.65 * eased;
        continue;
      }
      if (chest.kind === 'jar' || chest.kind === 'basket') {
        // Lift clear of the rim before moving sideways, then lower onto the floor.
        const jar = chest.kind === 'jar';
        const base = jar ? .405 : .36;
        const lift = THREE.MathUtils.smoothstep(progress, 0, .25);
        const shift = THREE.MathUtils.smoothstep(progress, .25, .7);
        const lower = THREE.MathUtils.smoothstep(progress, .7, 1);
        chest.lid.position.y = base + .13 * lift - (base + .13 - .055) * lower;
        chest.lid.position.z = chest.z - (jar ? .43 : .59) * shift;
        continue;
      }
      const angle = chest.lid.rotation.x = -1.35 * eased;
      chest.lid.position.z = chest.z - .255 + .255 * Math.cos(angle);
      chest.lid.position.y = .36 - .255 * Math.sin(angle);
    }
    if (apparition) {
      apparition.visible = Boolean(encounter && encounter.phase === 'passing');
      if (apparition.visible) {
        const { room: place, fraction: distance } = presencePlace(encounter);
        apparition.material = presenceMaterials.get(encounter.kind === 'listener' ? 'hands' : 'figure');
        const at = map.point(place, 0, ROOM_DEPTH * (.5 - distance));
        apparition.position.set(at.x - SHOJI_ORIGIN.x, 1.23, at.z - SHOJI_ORIGIN.z);
        apparition.rotation.y = Math.atan2(camera.position.x - at.x, camera.position.z - at.z);
        const phase = THREE.MathUtils.clamp(encounter.time / Math.max(.001, encounter.duration), 0, 1);
        const emerge = reduced ? 1 : THREE.MathUtils.smoothstep(phase, 0, .12);
        const vanish = reduced ? 1 : 1 - THREE.MathUtils.smoothstep(phase, .86, 1);
        const stride = reduced ? 0 : Math.sin(encounter.time * 7);
        const listener = encounter.kind === 'listener';
        apparition.position.y += stride * (listener ? .045 : .025);
        apparition.rotation.z = stride * (listener ? .055 : .018);
        apparition.scale.set(.82 + .18 * emerge, Math.max(.01, emerge * vanish) * (1 + stride * .018), 1);
        apparition.visible = emerge * vanish > .02;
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
        const warning = encounter.phase === 'warning';
        const intro = warning && !reduced ? THREE.MathUtils.smoothstep(encounter.time / encounter.duration, 0, 1) : 1;
        const at = map.point(index, x, z);
        chaser.position.set(at.x - SHOJI_ORIGIN.x, reduced ? 0 : -1.1 * (1 - intro), at.z - SHOJI_ORIGIN.z);
        chaser.rotation.y = yaw + map.rooms[index].quarter * Math.PI / 2;
        chaser.userData.animate(reduced ? 0 : encounter.time, { crouch, intro, warning: warning && !reduced });
      }
    }
    lightPool.forEach((light, i) => {
      const index = room + i - 1;
      const annex = map.annexes[index];
      const at = i === 1 && annex && map.inAnnex(index, camera.position) ?
        map.point(index, annex.side * (annex.inner + annex.width * .38), 0) : map.rooms[index]?.world;
      if (at) light.position.set(at.x - SHOJI_ORIGIN.x, 2.08, at.z - SHOJI_ORIGIN.z);
      const theme = chapterAt(index);
      light.color.setHex(theme.color);
      const { scale } = shojiLighting(run, index, reduced);
      const strength = index === 0 ? 5.6 : theme.intensity;
      const target = index < 0 || index >= ROOMS.length ? 0 : strength * scale;
      // The three lights are reassigned to neighbouring rooms as the player
      // moves. Do not carry the previous room's fade into the new assignment.
      light.intensity = lightPoolRoom === room ? THREE.MathUtils.damp(light.intensity, target, 8, dt) : target;
    });
    lightPoolRoom = room;
    for (const door of doors) {
      const accepted = passed(door), confirmed = Boolean(run?.isSelected(door.room, door.index));
      const preview = updateShojiDoor(door, accepted, confirmed, dt);
      door.blocker.visible = !door.correct || preview || !rooms.has(door.room + 1);
      door.seal.visible = confirmed;
      // Pushed off quickly, and slowing down towards the end of the track.
      door.slid = Math.max(0, Math.min(1, door.slid + (door.open ? dt : -dt) / SLIDE_SECONDS));
      door.amount = door.open ? slideEase(door.slid) : 1 - slideEase(1 - door.slid);
      door.shadow.visible = preview && door.amount > .24;
      if (door.shadow.visible) {
        const theme = chapterAt(door.room);
        // The deeper apparition appears to draw near; reduced motion keeps it still.
        const approach = !reduced && theme.presence === 'mask' ? .22 * (1 - door.timeout / theme.wrongSeconds) : 0;
        door.shadow.scale.setScalar(1 + approach);
      } else door.shadow.scale.setScalar(1);
      const vibration = shojiVibration(encounter, door.room, reduced);
      for (const { leaf, side, start, homeZ } of door.leaves) {
        leaf.position.x = start + side * door.width * .51 * door.amount;
        leaf.position.z = homeZ + .018 * (1 - door.amount) * vibration * Math.sin(vibrationClock * 43 + side + door.index);
      }
    }
  }
  function dispose() {
    const resources = new Set([...geometries.values(), ...Object.values(m ?? {}), ...crestMaterials.values(), ...presenceMaterials.values(), ...lanternMaterials.values(), blankMarker, sealMarker]);
    for (const material of [...crestMaterials.values(), ...presenceMaterials.values(), blankMarker, sealMarker]) if (material?.map) resources.add(material.map);
    group.traverse(node => {
      if (node.geometry && !isSharedItemResource(node.geometry)) resources.add(node.geometry);
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!material || isSharedItemResource(material)) continue;
        resources.add(material);
        if (material.map && !Object.values(m ?? {}).some(made => made.map === material.map)) resources.add(material.map);
      }
      if (node.isLight) resources.add(node);
    });
    group.removeFromParent();
    for (const resource of resources) resource?.dispose?.();
  }
  return {
    // For night-hotel/cutaway.js: the walls, doors, ceilings and furniture around the camera.
    cutawayRooms: () => [...rooms.values()],
    build, doors, chests, shelters, lamps, charms, reset, markProgress, update, dispose,
    bounds, exitAnchor, roomAt: position => map.locate(position), contains: position => map.locate(position) >= 0,
    roomBounds: (index, at) => map.regionBounds(index, at), progress: (index, position) => map.progress(index, position),
    spawn: index => map.spawn(index), yaw: index => map.yaw(index), nearBounds: index => map.nearBounds(index),
    // Read the rendered number sign, not the logical correctness flag.
    // The same rendered apparition/pursuer position is used for sensory queries.
    threatPosition() {
      const object = chaser?.visible ? chaser : apparition?.visible ? apparition : null;
      if (!object) return null;
      const point = object.getWorldPosition(new THREE.Vector3());
      return { x: point.x, z: point.z };
    },
    exitSign(door) {
      const view = roomViews.get(door.room);
      return Boolean(view?.numberMaterial && door.marker?.material === view.numberMaterial);
    },
    clueTargets(index) {
      const view = roomViews.get(index);
      return (view?.clues ?? []).map((scroll, slot) => {
        const point = scroll.getWorldPosition(new THREE.Vector3());
        return { slot, crest: currentPlan[index].clues[slot], target: { x: point.x, z: point.z } };
      });
    },
    surface: (x, y, z) => {
      const index = map.locate({ x, z });
      if (index < 0 || map.inAnnex(index, { x, z })) return 'wood';
      const local = map.local(index, { x, z });
      return surfaceAt(local.x, y, roomCentre(index) + local.z);
    },
    isHidden: (room, pos, concealed = false) => shelters.some(s => shojiShelterContains(s, room, pos, concealed)),
    coveredShelterAt: (room, pos) => shelters.find(s => requiresCover(s) && shojiShelterContains(s, room, pos, true)), terminal: () => terminal, entrance: () => entrance,
    doorsMoving: () => doors.some(door => door.slid !== (door.open ? 1 : 0)), supports: () => supports,
    lowClearance: (pos, radius = .25) => solid.some(c => c.crouchPass && lowPassOverlap(c, pos, radius)),
    colliders: (crouched = false) => {
      const boxes = [...solid.filter(c => !crouched || !c.crouchPass), ...doors.filter(d => !shojiDoorPassable(d, passed(d))).map(d => d.collision)];
      const cap = (index, isRear) => {
        const at = isRear ? map.entry(index) : map.exit(index), room = map.rooms[index];
        const side = !isRear && room.bend;
        const rotated = Math.abs(room.quarter % 2) === 1;
        const horizontal = Boolean(side) === rotated;
        const from = currentPlan[isRear ? index - 1 : index], width = isRear && from.anyDoor ? ROOM_WIDTH : doorWidth(from);
        const w = horizontal ? width : .20, d = horizontal ? .20 : width;
        return { minX: at.x - w / 2, maxX: at.x + w / 2, minZ: at.z - d / 2, maxZ: at.z + d / 2 };
      };
      for (const index of windowRooms) {
        if (index > 0 && !rooms.has(index - 1)) boxes.push(cap(index, true));
        if (index < ROOMS.length && !rooms.has(index + 1)) boxes.push(cap(index, false));
      }
      return boxes;
    }
  };
}
