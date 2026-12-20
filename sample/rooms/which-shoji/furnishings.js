// The furniture of each kind of room, kept along the walls so that the central path stays clear.
// The world passes its box and obstacle helpers; shapes are cached there because rooms are rebuilt often.
import * as THREE from 'three';
import { bevelledBox, cushionGeometry, turnedGeometry } from 'metaroom/shapes.js';
import { ROOM_WIDTH } from './layout.js';
import { DISPLAY_POT_PROFILE } from './display-pot.js';

const HALF = ROOM_WIDTH / 2;
const UP = new THREE.Vector3(0, 1, 0);

// Turned profiles [radius, height]. Those of open vessels come back down inside.
const TURNED = {
  cup: [[0, 0], [.026, 0], [.028, .008], [.038, .022], [.042, .075], [.038, .075], [.034, .024], [0, .020]],
  saucer: [[0, 0], [.035, 0], [.058, .012], [.056, .015], [.030, .008], [0, .008]],
  teapot: [[0, 0], [.050, 0], [.078, .030], [.080, .058], [.052, .088], [.040, .092], [.038, .098], [.012, .106], [.010, .114], [.014, .122], [0, .128]],
  flask: [[0, 0], [.034, 0], [.042, .030], [.040, .075], [.017, .115], [.015, .135], [.024, .152], [.018, .152], [.010, .135], [0, .130]],
  soup: [[0, 0], [.030, 0], [.030, .010], [.058, .030], [.063, .056], [.050, .072], [.024, .080], [.024, .088], [0, .088]],
  bowl: [[0, 0], [.036, 0], [.036, .012], [.062, .028], [.074, .085], [.069, .085], [.056, .034], [0, .026]],
  caddy: [[0, 0], [.034, 0], [.044, .020], [.046, .052], [.046, .054], [.043, .078], [.030, .090], [0, .093]],
  whisk: [[0, 0], [.013, 0], [.013, .050], [.018, .056], [.034, .085], [.030, .112], [.012, .100], [0, .090]],
  kettle: [[0, 0], [.095, 0], [.125, .028], [.162, .100], [.158, .150], [.110, .190], [.074, .200], [.074, .208], [.050, .220], [.014, .228], [.012, .240], [.019, .252], [0, .262]],
  trivet: [[0, 0], [.150, 0], [.170, .030], [.160, .038], [.110, .030], [0, .030]],
  slender: [[0, 0], [.062, 0], [.066, .010], [.092, .110], [.088, .190], [.040, .285], [.030, .350], [.046, .392], [.038, .392], [.022, .350], [0, .330]],
  jar: DISPLAY_POT_PROFILE,
  basin: [[0, 0], [.060, 0], [.064, .016], [.180, .070], [.196, .100], [.188, .100], [.160, .070], [0, .052]],
  plate: [[0, 0], [.090, 0], [.094, .010], [.215, .042], [.213, .048], [.092, .020], [0, .018]],
  burner: [[0, 0], [.030, 0], [.048, .020], [.050, .045], [.036, .062], [.032, .062], [.028, .046], [0, .044]],
  pail: [[0, 0], [.105, 0], [.122, .145], [.112, .145], [.097, .016], [0, .016]],
  hoop: [[.108, 0], [.112, 0], [.114, .012], [.110, .012]],
  kokeshi: [[0, 0], [.036, 0], [.038, .010], [.030, .080], [.034, .122], [.018, .132]],
  head: [[0, 0], [.018, 0], [.036, .020], [.040, .044], [.030, .070], [0, .080]],
  hair: [[.0405, .046], [.0420, .048], [.034, .072], [0, .084]],
  lanternBase: [[0, 0], [.200, 0], [.200, .060], [.120, .110], [.080, .130], [.070, .420], [.085, .440], [.150, .490], [.170, .540], [0, .540]],
  lanternRoof: [[0, 0], [.130, 0], [.270, -.015], [.275, .015], [.150, .100], [.050, .150], [.034, .170], [.052, .200], [.040, .240], [0, .275]]
};

export function createFurnishings({ box, shape, obstacle, registerFurnitureShelter, registerSearchSurface, registerDisplayPot, materials: m }) {
  function put(parent, geometry, material, x, y, z, turn = null) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    if (turn) mesh.rotation.set(...turn);
    parent.add(mesh);
    return mesh;
  }
  const turned = (parent, name, material, x, y, z, turn) =>
    put(parent, shape('turned:' + name, material, () => turnedGeometry(TURNED[name], 20)), material, x, y, z, turn);
  const block = (parent, material, x, y, z, w, h, d, turn) =>
    put(parent, shape(['block', w, h, d].join(), material, () => bevelledBox(w, h, d, .010)), material, x, y, z, turn);
  const pad = (parent, material, x, y, z, w, h, d, options, turn) =>
    put(parent, shape(['pad', w, h, d].join(), material, () => cushionGeometry(w, h, d, options)), material, x, y, z, turn);
  const ball = (parent, material, x, y, z, r, scale = [1, 1, 1]) => {
    const mesh = put(parent, shape('ball:' + r, material, () => new THREE.SphereGeometry(r, 12, 8)), material, x, y, z);
    mesh.scale.set(...scale);
    return mesh;
  };
  // A round bar between two points.
  function rod(parent, material, from, to, r, sides = 8) {
    const a = new THREE.Vector3(...from), b = new THREE.Vector3(...to), length = +a.distanceTo(b).toFixed(3);
    const mesh = put(parent, shape(['rod', r, length, sides].join(), material, () => new THREE.CylinderGeometry(r, r, length, sides)), material, ...a.clone().add(b).multiplyScalar(.5));
    mesh.quaternion.setFromUnitVectors(UP, b.sub(a).normalize());
    return mesh;
  }
  const ring = (parent, material, x, y, z, r, tube, arc = Math.PI * 2, turn = null) =>
    put(parent, shape(['ring', r, tube, arc].join(), material, () => new THREE.TorusGeometry(r, tube, 6, 18, arc)), material, x, y, z, turn);
  const card = (parent, material, x, y, z, w, h, turn) =>
    put(parent, shape(['card', w, h].join(), material, () => new THREE.PlaneGeometry(w, h)), material, x, y, z, turn);

  // Camellias on a leaning branch, with a lower one reaching the other way.
  function flowers(parent, x, y, z, size = 1) {
    const at = (a, b, c) => [x + a * size, y + b * size, z + c * size];
    for (const path of [[[0, -.08, 0], [.03, .16, .05], [-.02, .34, .12], [.03, .50, .15]], [[0, -.08, 0], [.02, .10, -.07], [.05, .17, -.20]], [[.03, .16, .05], [.10, .25, .02]]]) {
      for (let i = 1; i < path.length; i++) rod(parent, m.wood, at(...path[i - 1]), at(...path[i]), .006, 6);
    }
    for (const [a, b, c, turn] of [[.03, .24, .09, .4], [-.03, .39, .12, 2.2], [.04, .45, .16, 4], [.04, .13, -.13, 1.2], [.08, .20, .04, 5.2], [.02, .18, -.19, 3]]) {
      ball(parent, m.plant, ...at(a, b, c), .048, [1, .16, .48]).rotation.set(.4, turn, .5);
    }
    for (const [a, b, c] of [[.03, .51, .16], [.11, .26, .02], [.05, .18, -.21]]) {
      for (let i = 0; i < 5; i++) {
        const angle = i / 5 * Math.PI * 2;
        ball(parent, m.petal, ...at(a + Math.cos(angle) * .026, b, c + Math.sin(angle) * .026), .030, [1, .62, 1]);
      }
      ball(parent, m.gold, ...at(a, b + .018, c), .013);
    }
  }
  // Hung on the left wall, facing the room.
  function hangingScroll(parent, x, y, z) {
    const turn = [0, Math.PI / 2, 0], front = x + .004;
    card(parent, m.brocade, x, y, z, .52, 1.26, turn);
    card(parent, m.landscape, front, y - .03, z, .42, .84, turn);
    rod(parent, m.dark, [front, y - .63, z - .30], [front, y - .63, z + .30], .018, 10);
    rod(parent, m.dark, [front, y + .63, z - .27], [front, y + .63, z + .27], .010, 10);
    for (const side of [-1, 1]) rod(parent, m.dark, [front, y + .63, z + side * .12], [front, y + .74, z], .003, 5);
  }
  // A paper lamp standing on the floor.
  function andon(parent, x, z, lit = true) {
    block(parent, m.lacquer, x, .03, z, .32, .06, .32);
    for (const a of [-1, 1]) for (const b of [-1, 1]) box(parent, m.lacquer, x + a * .125, .41, z + b * .125, .022, .72, .022);
    box(parent, lit ? m.light : m.paper, x, .46, z, .235, .52, .235);
    for (const y of [.20, .46, .72]) for (const side of [-1, 1]) {
      box(parent, m.lacquer, x, y, z + side * .122, .25, .012, .012);
      box(parent, m.lacquer, x + side * .122, y, z, .012, .012, .25);
    }
    ring(parent, m.lacquer, x, .77, z, .11, .007, Math.PI);
    obstacle(x, z, .32, .32, .86);
  }
  // Drawers on the face towards `side`, with iron pulls and straps at the corners.
  function drawers(parent, x, z, width, height, depth, rows, side, columns = 1) {
    block(parent, m.dark, x, height / 2, z, width, height, depth);
    block(parent, m.wood, x, height + .012, z, width + .05, .035, depth + .06);
    box(parent, m.lacquer, x, .03, z, width + .03, .06, depth + .03);
    const face = x + side * width / 2, tall = (height - .12) / rows, wide = (depth - .06) / columns;
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
      const y = .09 + tall * (row + .5), at = z - depth / 2 + .03 + wide * (column + .5);
      block(parent, m.wood, face + side * .012, y, at, .030, tall - .025, wide - .025);
      for (const grip of wide > .9 ? [-.3, .3] : [0]) {
        const pull = at + wide * grip;
        box(parent, m.iron, face + side * .029, y + .02, pull, .006, .045, .13);
        ring(parent, m.iron, face + side * .040, y + .015, pull, .045, .006, Math.PI, [0, Math.PI / 2, Math.PI]);
      }
      ball(parent, m.iron, face + side * .028, y + tall * .24, at, .016, [.5, 1, 1]);
    }
    for (const end of [-1, 1]) for (const y of [.10, height - .05]) box(parent, m.iron, face + side * .004, y, z + end * (depth / 2 - .035), .010, .09, .075);
  }
  // Folded bedding: each fold is a soft slab.
  function folded(parent, x, y, z, colours, w = .62, d = .86) {
    colours.forEach((colour, i) => pad(parent, colour, x + (i % 2 ? .012 : -.008), y + .05 + i * .092, z + (i % 2 ? -.014 : .010), w, .10, d, { radius: .045, crown: .008 }));
  }
  function pail(parent, x, y, z) {
    turned(parent, 'pail', m.hinoki, x, y, z);
    turned(parent, 'hoop', m.copper, x, y + .020, z);
    turned(parent, 'hoop', m.copper, x, y + .105, z).scale.set(1.075, 1, 1.075);
  }

  function lowTable(parent, x, z, setting = 'tea', sheltered = false) {
    block(parent, m.lacquer, x, .39, z, 1.28, .045, .8);
    for (const side of [-1, 1]) {
      box(parent, m.lacquer, x, .325, z + side * .33, 1.12, .085, .03);
      box(parent, m.lacquer, x + side * .55, .325, z, .03, .085, .66);
      // A line of gold along the edge of the top.
      box(parent, m.gold, x, .4130, z + side * .36, 1.18, .002, .006);
      box(parent, m.gold, x + side * .59, .4130, z, .006, .002, .72);
    }
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      block(parent, m.lacquer, x + a * .55, .185, z + b * .33, .06, .37, .06);
      block(parent, m.lacquer, x + a * .56, .02, z + b * .34, .09, .04, .09);
    }
    obstacle(x, z, 1.28, .8, .415);
    if (sheltered) {
      // A low kotatsu-style cloth covers the legs, leaving a believable
      // enclosed space beneath the tabletop. It adds no collision footprint.
      let flap;
      for (const side of [-1, 1]) {
        pad(parent, m.quilt, x, .185, z + side * .375, 1.24, .34, .05, { radius: .025, crown: .012 });
        const cloth = pad(parent, m.quilt, x + side * .61, .185, z, .05, .34, .74, { radius: .025, crown: .012 });
        if (side === -Math.sign(x)) flap = cloth;
      }
      registerFurnitureShelter?.({ kind: 'table', x, z, flap });
    }
    const top = .413;
    // Leave the inner corner of the existing tabletop free for a small item.
    registerSearchSurface?.({ x: x - Math.sign(x) * .46, y: top, z: z + .25,
      targetX: x - Math.sign(x) * 1.04, targetZ: z + .25 });
    for (const side of [-1, 1]) {
      pad(parent, m.cushion, x, .045, z + side * .80, .52, .08, .52, { radius: .035, crown: .022 });
      // The tuft that holds the filling in place.
      for (const turn of [-.7, .7]) box(parent, m.linen, x, .109, z + side * .80, .052, .004, .006).rotation.y = turn;
      const at = z + side * .20;
      if (setting === 'tea') {
        turned(parent, 'saucer', m.wood, x + side * .30, top, at);
        turned(parent, 'cup', m.celadon, x + side * .30, top + .010, at);
      } else {
        block(parent, m.dark, x, top + .008, at, .44, .016, .28);
        turned(parent, 'soup', m.cushion, x + .13, top + .016, at - .01);
        turned(parent, 'soup', m.ink, x - .13, top + .016, at - .01);
        turned(parent, 'saucer', m.porcelain, x, top + .016, at - side * .05);
        for (const gap of [-.006, .006]) rod(parent, m.wood, [x - .11, top + .021, at + side * .10 + gap], [x + .11, top + .021, at + side * .10 + gap], .0035, 6);
      }
    }
    if (setting === 'tea') {
      block(parent, m.wood, x - .03, top + .007, z, .34, .014, .22);
      turned(parent, 'teapot', m.iron, x - .08, top + .014, z);
      rod(parent, m.iron, [x - .08, top + .064, z + .07], [x - .08, top + .084, z + .15], .011);
      rod(parent, m.iron, [x - .15, top + .064, z], [x - .195, top + .104, z], .012);
      turned(parent, 'caddy', m.lacquer, x + .08, top + .014, z);
    } else for (const offset of [-.46, .46]) turned(parent, 'flask', offset < 0 ? m.porcelain : m.celadon, x + offset, top, z);
  }

  const kinds = {
    guest(parent, centre, plan) {
      lowTable(parent, 2.77, centre + .2, 'tea', true);
      andon(parent, 3.82, centre + 1.55);
      // Tokonoma: a raised floor behind a lacquered sill, with its own post.
      const z = centre - .25;
      box(parent, m.wood, -3.53, .10, z, .89, .19, 1.45);
      block(parent, m.lacquer, -3.06, .10, z, .075, .205, 1.45);
      for (let i = 0; i < 3; i++) box(parent, m.ceiling, -3.53, .198, z + (i - 1) * .48, .86, .008, .474);
      obstacle(-3.50, z, .95, 1.45, .2);
      rod(parent, m.ceiling, [-3.12, .2, z - .64], [-3.12, 2.72, z - .64], .058, 16);
      obstacle(-3.12, z - .64, .12, .12, 2.72);
      // A puzzle hangs its own sign here.
      if (plan?.mode !== 'puzzle') hangingScroll(parent, -4.10, 1.56, centre - .02);
      turned(parent, 'slender', m.celadon, -3.56, .202, z - .34);
      flowers(parent, -3.56, .58, z - .34, .9);
      block(parent, m.dark, -3.50, .215, z + .40, .17, .025, .17);
      turned(parent, 'burner', m.bronze, -3.50, .228, z + .40);
    },
    hall(parent, centre) {
      for (const x of [-2.75, 2.75]) for (const z of [-.9, 1.1]) lowTable(parent, x, centre + z, 'meal');
    },
    tea(parent, centre) {
      lowTable(parent, 2.75, centre + .2, 'tea', true);
      // A low cupboard with sliding doors, laid out for making tea.
      const x = -3.45, z = centre + .25, front = x + .5;
      block(parent, m.lacquer, x, .28, z, .98, .50, 1.80);
      block(parent, m.wood, x, .545, z, 1.05, .035, 1.88);
      box(parent, m.dark, x, .03, z, .92, .06, 1.74);
      for (const side of [-1, 1]) {
        const door = z + side * .43, depth = front + side * .006;
        box(parent, m.paper, depth - .006, .29, door, .012, .36, .84);
        for (const y of [.12, .46]) box(parent, m.dark, depth + .002, y, door, .016, .022, .86);
        for (const edge of [-1, 1]) box(parent, m.dark, depth + .002, .29, door + edge * .42, .016, .36, .022);
        rod(parent, m.bronze, [depth, .29, z + side * .12], [depth + .008, .29, z + side * .12], .024, 16);
      }
      obstacle(x, z, 1.05, 1.85, .56);
      const top = .563;
      turned(parent, 'trivet', m.ink, x, top, z - .36);
      turned(parent, 'kettle', m.iron, x, top + .03, z - .36);
      rod(parent, m.iron, [x + .12, top + .14, z - .36], [x + .22, top + .21, z - .36], .020, 10);
      ring(parent, m.iron, x, top + .19, z - .36, .115, .009, Math.PI);
      block(parent, m.dark, x + .08, top + .008, z + .34, .46, .016, .66);
      turned(parent, 'bowl', m.glaze, x + .16, top + .016, z + .16);
      turned(parent, 'bowl', m.celadon, x + .16, top + .016, z + .48);
      turned(parent, 'caddy', m.lacquer, x - .05, top + .016, z + .32);
      turned(parent, 'whisk', m.bamboo, x - .05, top + .016, z + .50);
      // A ladle resting on a bamboo stand.
      turned(parent, 'cup', m.bamboo, x - .34, top, z - .02);
      rod(parent, m.bamboo, [x - .34, top + .06, z - .02], [x - .18, top + .13, z + .34], .006);
      turned(parent, 'cup', m.bamboo, x - .17, top + .10, z + .36);
    },
    corridor(parent, centre) {
      // A dry garden of raked gravel, seen from the boards.
      const x = 2.98;
      box(parent, m.gardenStone, x, .055, centre, 1.95, .11, 4.3);
      card(parent, m.gravel, x, .121, centre, 1.95, 4.3, [-Math.PI / 2, 0, 0]);
      obstacle(x, centre, 1.95, 4.3, .12);
      for (const [rx, rz, size, turn] of [[2.6, -.9, .40, .3], [3.1, .3, .54, 1.6], [2.66, 1.23, .25, 2.4]]) {
        const rock = put(parent, shape('rock:' + size, m.bathStone, () => {
          const geometry = new THREE.SphereGeometry(size, 14, 10), { position } = geometry.attributes, p = new THREE.Vector3();
          // Broad hollows and a slanted top.
          for (let i = 0; i < position.count; i++) {
            p.fromBufferAttribute(position, i);
            const s = 1 + .13 * Math.sin(p.x / size * 4.1 + size * 9) * Math.cos(p.z / size * 3.3) + .09 * Math.sin(p.y / size * 5.2 + p.x / size * 2);
            position.setXYZ(i, p.x * s, Math.min(p.y * s, size * .72 + p.x * .22), p.z * s);
          }
          geometry.computeVertexNormals();
          return geometry;
        }), m.bathStone, rx, .16, centre + rz, [0, turn, 0]);
        rock.scale.set(1.15, .80, .85);
        for (const [a, r] of [[.5, .40], [2.4, .30]]) ball(parent, m.moss, rx + Math.cos(a) * size * .92, .115, centre + rz + Math.sin(a) * size * .80, +(r * size * 1.4).toFixed(3), [1.3, .34, 1]);
      }
      // A stone lantern in the far corner.
      const lz = centre - 1.72, lx = 3.42;
      turned(parent, 'lanternBase', m.gardenStone, lx, .12, lz);
      for (const a of [-1, 1]) for (const b of [-1, 1]) box(parent, m.gardenStone, lx + a * .10, .78, lz + b * .10, .06, .24, .06);
      box(parent, m.light, lx, .78, lz, .17, .22, .17);
      turned(parent, 'lanternRoof', m.gardenStone, lx, .91, lz);
      obstacle(lx, lz, .42, .42, 1.18);
      // A bamboo fence under the windows, tied with dark cord.
      for (let i = 0; i < 34; i++) rod(parent, m.bamboo, [4.06, .10, centre - 2.06 + i * .125], [4.06, .84 + (i % 3) * .012, centre - 2.06 + i * .125], .032);
      for (const y of [.32, .70]) {
        rod(parent, m.bamboo, [4.01, y, centre - 2.12], [4.01, y, centre + 2.12], .022);
        for (let i = 0; i < 9; i++) box(parent, m.ink, 4.005, y, centre - 2 + i * .5, .055, .055, .016);
      }
      rod(parent, m.wood, [2.0, .10, centre - 2.13], [2.0, .10, centre + 2.13], .075, 12);
      // Benches with a red felt cover.
      for (const z of [-.8, .9]) {
        const at = centre + z;
        for (let i = 0; i < 5; i++) block(parent, m.ceiling, -3.43 + (i - 2) * .21, .355, at, .20, .045, 1.18);
        for (const end of [-1, 1]) {
          box(parent, m.wood, -3.43, .30, at + end * .44, .96, .07, .07);
          for (const side of [-1, 1]) block(parent, m.wood, -3.43 + side * .42, .165, at + end * .44, .075, .33, .075);
        }
        box(parent, m.cushion, -3.43, .384, at, 1.07, .010, .74);
        for (const side of [-1, 1]) box(parent, m.cushion, -3.43 + side * .532, .30, at, .010, .17, .74);
        obstacle(-3.43, at, 1.05, 1.18, .39);
        registerSearchSurface?.({ x: -3.14, y: .39, z: at, targetX: -2.57, targetZ: at });
      }
    },
    gallery(parent, centre) {
      // Four different pieces, each on its own stand with a card.
      for (const side of [-1, 1]) for (const offset of [-1.15, 1.15]) {
        const x = side * 3.42, z = centre + offset, face = x - side * .40;
        block(parent, m.lacquer, x, .40, z, .80, .74, .92);
        box(parent, m.dark, x, .03, z, .72, .06, .84);
        block(parent, m.wood, x, .81, z, .92, .08, 1.04);
        for (const y of [.16, .64]) box(parent, m.gold, face - side * .002, y, z, .006, .010, .75);
        for (const end of [-1, 1]) box(parent, m.gold, face - side * .002, .40, z + end * .37, .006, .49, .010);
        obstacle(x, z, .92, 1.04, .85);
        const displayJar = side < 0 && offset < 0;
        if (!displayJar || !registerDisplayPot) registerSearchSurface?.({ x: x - side * .28, y: .85, z: z - .35, targetX: x - side * .88, targetZ: z - .35 });
        block(parent, m.dark, x, .862, z, .50, .024, .56);
        card(parent, m.paper, x - side * .36, .853, z + .34, .13, .17, [-Math.PI / 2, 0, 0]);
        if (displayJar) {
          if (registerDisplayPot) registerDisplayPot({ x, y: .874, z, targetX: x - side * .79, targetZ: z });
          else turned(parent, 'jar', m.glaze, x, .874, z);
        }
        else if (side < 0) {
          turned(parent, 'basin', m.celadon, x, .874, z);
          flowers(parent, x, .98, z, 1);
        } else if (offset < 0) {
          // A dish with painted rings, leaning on a wooden stand.
          const dish = new THREE.Group();
          dish.position.set(x + .05, 1.115, z); dish.rotation.z = Math.PI / 2 - .22; parent.add(dish);
          turned(dish, 'plate', m.porcelain, 0, 0, 0);
          for (const [r, y] of [[.197, .0455], [.098, .0235], [.060, .0195]]) ring(dish, m.indigo, 0, y, 0, r, .0035, Math.PI * 2, [Math.PI / 2, 0, 0]);
          for (const end of [-1, 1]) {
            rod(parent, m.lacquer, [x - .10, .885, z + end * .10], [x + .14, .885, z + end * .10], .012);
            rod(parent, m.lacquer, [x + .06, .885, z + end * .10], [x + .12, 1.16, z + end * .05], .012);
            rod(parent, m.lacquer, [x - .06, .885, z + end * .10], [x - .06, .925, z + end * .10], .012);
          }
        } else {
          turned(parent, 'slender', m.indigo, x, .874, z - .10);
          turned(parent, 'bowl', m.glaze, x - .06, .874, z + .16);
        }
      }
    },
    store(parent, centre) {
      // Tall chests of drawers at the back, low ones with bedding and a wicker trunk in front.
      for (const side of [-1, 1]) for (const offset of [-1.25, .65]) {
        const x = side * 3.38, z = centre + offset, tall = offset < 0, height = tall ? 1.18 : .72;
        drawers(parent, x, z, .92, height, 1.34, tall ? 4 : 2, -side, side < 0 ? 2 : 1);
        if (tall) {
          for (const [at, w] of [[-.30, .46], [.26, .40]]) {
            block(parent, m.ceiling, x, height + .13, z + at, w, .20, .44);
            for (const a of [-1, 1]) box(parent, m.cushion, x, height + .13, z + at + a * .10, w + .006, .206, .016);
          }
        } else if (side < 0) folded(parent, x, height + .03, z, [m.linen, m.indigoCloth, m.linen]);
        else {
          block(parent, m.wicker, x, height + .17, z, .64, .26, .92);
          block(parent, m.wicker, x, height + .27, z, .67, .10, .95);
          for (const a of [-.24, .24]) box(parent, m.dark, x, height + .18, z + a, .684, .292, .030);
        }
        obstacle(x, z, 1.03, 1.40, height + .30);
      }
    },
    old(parent, centre) {
      // Bedding left as if someone had just got up.
      const x = -2.86, z = centre + .15;
      pad(parent, m.linen, x, .075, z, 1.12, .13, 2.03, { radius: .055, crown: .018 });
      const quilt = pad(parent, m.quilt, x + .06, .19, z - .30, 1.18, .13, 1.34, { radius: .06, crown: .045 }, [0, .07, 0]);
      pad(parent, m.linen, x + .10, .245, z + .30, 1.14, .07, .30, { radius: .034, crown: .02 }, [.10, .12, 0]);
      pad(parent, m.indigoCloth, x - .05, .20, z + .77, .50, .13, .26, { radius: .06, crown: .02 }, [0, -.10, 0]);
      obstacle(x, z, 1.2, 2.05, .24);
      registerFurnitureShelter?.({ kind: 'futon', x, z, quilt });
      andon(parent, -3.90, centre + .98, false);
      // A tall chest with a row of wooden dolls on it.
      const cx = 3.37, cz = centre + .4;
      drawers(parent, cx, cz, .86, 1.53, 1.46, 5, -1, 2);
      obstacle(cx, cz, .9, 1.52, 1.56);
      registerSearchSurface?.({ x: cx - .26, y: 1.56, z: cz + .13, targetX: cx - .88, targetZ: cz + .13 });
      for (const [offset, turn] of [[-.50, -1.4], [-.32, -1.7], [-.16, -1.2], [.42, -1.9]]) {
        const doll = new THREE.Group();
        doll.position.set(cx - .20, 1.56, cz + offset); doll.rotation.y = turn; parent.add(doll);
        turned(doll, 'kokeshi', offset > 0 ? m.indigo : m.petal, 0, 0, 0);
        turned(doll, 'head', m.porcelain, 0, .130, 0);
        turned(doll, 'hair', m.ink, 0, .130, 0);
        for (const eye of [-1, 1]) ball(doll, m.ink, eye * .014, .168, .0375, .004, [1.5, .6, .6]);
      }
    },
    bath(parent, centre) {
      // A deep tub of upright staves.
      const tx = 2.45, tz = centre + .12, wide = 2.55, long = 3.14;
      box(parent, m.dark, tx, .26, tz, wide - .08, .52, long - .08);
      const staves = (length, along) => {
        const count = Math.round(length / .18), each = length / count, face = +(each - .006).toFixed(3);
        for (let i = 0; i < count; i++) for (const side of [-1, 1]) {
          const at = -length / 2 + each * (i + .5);
          if (along) block(parent, m.hinoki, tx + side * (wide / 2 - .025), .32, tz + at, .05, .64, face);
          else block(parent, m.hinoki, tx + at, .32, tz + side * (long / 2 - .025), face, .64, .05);
        }
      };
      staves(long, true); staves(wide, false);
      for (const y of [.14, .48]) box(parent, m.copper, tx, y, tz, wide + .012, .035, long + .012);
      box(parent, m.water, tx, .60, tz, wide - .10, .02, long - .10);
      for (const a of [-1, 1]) {
        block(parent, m.hinoki, tx + a * 1.185, .68, tz, .19, .08, long);
        block(parent, m.hinoki, tx, .68, tz + a * 1.48, wide - .36, .08, .18);
      }
      // The spout that feeds it, and a pail left on the rim.
      rod(parent, m.bamboo, [HALF, 1.02, tz], [3.35, .90, tz], .045, 12);
      rod(parent, m.bamboo, [3.62, .72, tz], [3.62, .92, tz], .025, 10);
      pail(parent, 1.27, .72, tz + .95);
      obstacle(tx, tz, wide, long, .72);
      // Washing places: a stool, a pail and a tap for each, over a duckboard.
      box(parent, m.bathStone, -4.10, .51, centre + .15, .06, .80, 3.9);
      block(parent, m.hinoki, -4.02, .928, centre + .15, .22, .035, 3.9);
      for (let i = 0; i < 9; i++) block(parent, m.hinoki, -3.80 + i * .155, .030, centre + .15, .115, .026, 3.7);
      for (const offset of [-1.15, .4, 1.45]) {
        const z = centre + offset;
        block(parent, m.hinoki, -3.15, .335, z, .36, .035, .28);
        for (const side of [-1, 1]) block(parent, m.hinoki, -3.15, .18, z + side * .105, .32, .28, .028);
        box(parent, m.hinoki, -3.15, .15, z, .030, .06, .20);
        pail(parent, -3.62, .044, z + .10);
        obstacle(-3.15, z, .55, .55, .36);
        registerSearchSurface?.({ x: -3.15, y: .36, z, targetX: -2.47, targetZ: z });
        rod(parent, m.bronze, [-4.08, .70, z], [-3.92, .70, z], .018, 10);
        rod(parent, m.bronze, [-3.92, .70, z], [-3.89, .61, z], .015, 10);
        rod(parent, m.bronze, [-4.00, .70, z], [-4.00, .77, z], .010);
        rod(parent, m.bronze, [-4.00, .775, z - .04], [-4.00, .775, z + .04], .010);
      }
    }
  };
  return { lowTable, kinds };
}
