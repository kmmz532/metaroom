import * as THREE from 'three';
import { EntityObject } from 'metaroom/world/entity/entity-object.js';
import { roomPoint } from './layout.js';

// Pattern quest on top of the mosaic table: the board shows a target
// pattern and every visitor paints the same nine tiles together.
// Matching all nine clears the round (gold celebration), the clear
// count is kept, and the next pattern uses more colours. Tiles,
// cursor and progress are this entity, shared by every visitor.
export const MOSAIC_CELEBRATE_SECONDS = 8;
export const MOSAIC_COLORS = [0x34465b, 0xf4bd68, 0x70d6c5, 0xc3a6ed];

// Deterministic target for a round, so every screen (and the tests)
// agree without syncing the pattern itself. Later rounds draw from
// more colours; the pattern is never the blank starting board.
export function mosaicPattern(round) {
  const colors = Math.min(MOSAIC_COLORS.length, 2 + Math.floor(round / 2));
  let seed = (round + 1) * 2654435761 % 4294967296;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  let pattern;
  do {
    pattern = Array.from({ length: 9 }, () => Math.floor(next() * colors));
  } while (pattern.filter(value => value !== 0).length < 3);
  return pattern;
}

export function mosaicMatches(state) {
  const pattern = mosaicPattern(state.round);
  return state.tiles.every((tile, i) => tile === pattern[i]);
}

// One shared mosaic operation. Returns true only when it clears the
// round, so callers can celebrate exactly once.
export function applyMosaicAction(state, action, now) {
  // Replace the tile array instead of mutating it, so the shared
  // state diff actually carries the new board to other screens.
  if (action !== 'next') state.tiles = state.tiles.slice();
  if (action === 'paint') {
    state.tiles[state.cursor] = (state.tiles[state.cursor] + 1) % MOSAIC_COLORS.length;
  } else if (action === 'next') {
    state.cursor = (state.cursor + 1) % 9;
    return false;
  } else if (action === 'rotate') {
    const previous = state.tiles.slice();
    for (let i = 0; i < 9; i++) {
      const row = Math.floor(i / 3), col = i % 3;
      state.tiles[col * 3 + 2 - row] = previous[i];
    }
    state.cursor = (state.cursor % 3) * 3 + 2 - Math.floor(state.cursor / 3);
  } else if (action === 'mirror') {
    for (let row = 0; row < 3; row++) {
      const left = row * 3, right = left + 2;
      [state.tiles[left], state.tiles[right]] = [state.tiles[right], state.tiles[left]];
    }
    state.cursor = Math.floor(state.cursor / 3) * 3 + 2 - state.cursor % 3;
  } else return false;
  if (!mosaicMatches(state)) return false;
  state.clears++;
  state.round++;
  state.tiles = Array(9).fill(0);
  state.cursor = 0;
  state.celebrateUntil = now + MOSAIC_CELEBRATE_SECONDS;
  return true;
}

export class MosaicQuest extends EntityObject {
  static state = { tiles: Array(9).fill(0), cursor: 0, round: 0, clears: 0, celebrateUntil: 0 };
  static actions = {
    paint: { reach: Infinity },
    next: { reach: Infinity },
    rotate: { reach: Infinity },
    mirror: { reach: Infinity }
  };
  paint() { applyMosaicAction(this.state, 'paint', this.world.time); }
  next() { applyMosaicAction(this.state, 'next', this.world.time); }
  rotate() { applyMosaicAction(this.state, 'rotate', this.world.time); }
  mirror() { applyMosaicAction(this.state, 'mirror', this.world.time); }
}

// Pattern quest on top of the stone garden: the board shows a target
// composition (rake direction plus the ripple count around each of the
// three stones) and every visitor rakes the same sand together.
// Matching the whole composition clears the round (gold sand), the
// clear count is kept, and later rounds ask for more ripples in total.
// Direction, ripples and progress are this entity, shared by everyone.
export const GARDEN_CELEBRATE_SECONDS = 8;
// Stone positions inside the garden, shared by the 3D garden and the
// top-down target board so the board reads as a map of the real sand.
export const GARDEN_STONES = [[-0.65, -0.5, 0.35], [0.5, 0.45, 0.24], [0.7, -0.65, 0.18]];

// Deterministic target for a round, so every screen (and the tests)
// agree without syncing the target itself. The total ripple count
// grows with the round; the target is never the fresh raked sand
// (direction 0 with no ripples) a round starts from.
export function gardenTarget(round) {
  const total = Math.min(9, 2 + round);
  let seed = (round + 1) * 2246822519 % 4294967296;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const direction = Math.floor(next() * 3);
  const ripples = [0, 0, 0];
  for (let placed = 0; placed < total;) {
    const stone = Math.floor(next() * 3);
    if (ripples[stone] < 3) { ripples[stone]++; placed++; }
  }
  return { direction, ripples };
}

export function gardenMatches(state) {
  const target = gardenTarget(state.round);
  return state.direction === target.direction &&
    state.ripples.every((count, i) => count === target.ripples[i]);
}

// One shared garden operation: 'rake' cycles the sand pattern, a stone
// index 0-2 cycles that stone's ripples. Returns true only when it
// clears the round, so callers can celebrate exactly once.
export function applyGardenAction(state, action, now) {
  if (action === 'rake') {
    state.direction = (state.direction + 1) % 3;
  } else if (Number.isInteger(action) && action >= 0 && action < 3) {
    // Replace the ripple array instead of mutating it, so the shared
    // state diff actually carries the new counts to other screens.
    state.ripples = state.ripples.slice();
    state.ripples[action] = (state.ripples[action] + 1) % 4;
  } else return false;
  if (!gardenMatches(state)) return false;
  state.clears++;
  state.round++;
  state.direction = 0;
  state.ripples = [0, 0, 0];
  state.celebrateUntil = now + GARDEN_CELEBRATE_SECONDS;
  return true;
}

export class StoneGardenQuest extends EntityObject {
  static state = { direction: 0, ripples: [0, 0, 0], round: 0, clears: 0, celebrateUntil: 0 };
  static actions = {
    rake: { reach: Infinity },
    ripple: {
      accepts: stone => Number.isInteger(stone) && stone >= 0 && stone < 3,
      reach: Infinity
    }
  };
  rake() { applyGardenAction(this.state, 'rake', this.world.time); }
  ripple(_player, stone) { applyGardenAction(this.state, stone, this.world.time); }
}

// Show quest on top of the miniature theatre: the marquee shows the
// production to stage (scenery, tempo and lighting) and every visitor
// directs the same stage together. Matching the whole production
// finishes the act; later shows ask for more acts in a row, and the
// final act clears with a golden curtain. Scenery, tempo, lighting,
// act progress and the choreography phase are this entity, shared by
// everyone, so the props dance in step on every screen.
export const THEATRE_CELEBRATE_SECONDS = 8;
export const THEATRE_TEMPOS = [1, 0, 0.35, 2];

// Acts per show: one at first, then two, then three for good.
export function theatreActs(round) {
  return 1 + Math.min(2, Math.floor(round / 2));
}

// Deterministic production for a show's act, so every screen (and the
// tests) agree without syncing the target itself. It is never the
// stage the act starts from: the reset stage for the first act, the
// previous act's production for the rest.
export function theatreTarget(round, act = 0) {
  let seed = ((round + 1) * 3266489917 + act * 2246822519) % 4294967296;
  const next = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  const target = {
    scene: Math.floor(next() * 3),
    tempo: Math.floor(next() * THEATRE_TEMPOS.length),
    lighting: Math.floor(next() * 3)
  };
  const start = act === 0 ? { scene: 0, tempo: 0, lighting: 0 }
    : theatreTarget(round, act - 1);
  if (target.scene === start.scene && target.tempo === start.tempo &&
    target.lighting === start.lighting) {
    target.scene = (target.scene + 1) % 3;
  }
  return target;
}

export function theatreMatches(state) {
  const target = theatreTarget(state.round, state.act);
  return state.scene === target.scene && state.tempo === target.tempo &&
    state.lighting === target.lighting;
}

// Choreography phase at a moment, derived from the shared phase
// anchor instead of accumulated locally, so every screen (including a
// late joiner, and one returning from the background) sees the props
// in the same pose.
export function theatrePhase(state, now) {
  return state.phaseBase + (now - state.phaseAt) * THEATRE_TEMPOS[state.tempo];
}

// One shared directing operation: 'scene', 'tempo' or 'lighting'
// cycles that part of the production. Returns true only when the
// final act clears the show, so callers can celebrate exactly once.
export function applyTheatreAction(state, action, now) {
  const ranges = { scene: 3, tempo: THEATRE_TEMPOS.length, lighting: 3 };
  if (!Object.hasOwn(ranges, action)) return false;
  // Freeze the current phase before the change, so a tempo change
  // speeds the dance up or slows it down without a pose jump. A new
  // scenery restarts its choreography from the top, as before.
  state.phaseBase = theatrePhase(state, now) % (Math.PI * 20);
  state.phaseAt = now;
  state[action] = (state[action] + 1) % ranges[action];
  if (action === 'scene') state.phaseBase = 0;
  if (!theatreMatches(state)) return false;
  if (state.act + 1 < theatreActs(state.round)) {
    state.act++;
    return false;
  }
  state.clears++;
  state.round++;
  state.act = 0;
  state.scene = 0;
  state.tempo = 0;
  state.lighting = 0;
  state.phaseBase = 0;
  state.phaseAt = now;
  state.celebrateUntil = now + THEATRE_CELEBRATE_SECONDS;
  return true;
}

export class TheatreQuest extends EntityObject {
  static state = { scene: 0, tempo: 0, lighting: 0, act: 0, round: 0,
    clears: 0, phaseBase: 0, phaseAt: 0, celebrateUntil: 0 };
  static actions = {
    scene: { reach: Infinity },
    tempo: { reach: Infinity },
    lighting: { reach: Infinity }
  };
  scene() { applyTheatreAction(this.state, 'scene', this.world.time); }
  tempo() { applyTheatreAction(this.state, 'tempo', this.world.time); }
  lighting() { applyTheatreAction(this.state, 'lighting', this.world.time); }
}

export function installWorkshopExhibits({ x, z, group, box, material, canvasTexture, exhibit, hooks, text, wood, frame, colliders, seats, credit, entities }) {
  // H: a visitor-composed mosaic, tucked into the north-east corner.
  // Keep both central doorways and their approach paths clear.
  const mosaic = roomPoint('H', 3.4, -3.4);
  const mosaicTiles = [];
  box(mosaic.x, 0.36, mosaic.z, 2.4, 0.72, 2.4, wood);
  colliders.push({ minX: x + mosaic.x - 1.2, maxX: x + mosaic.x + 1.2,
    minZ: z + mosaic.z - 1.2, maxZ: z + mosaic.z + 1.2, topY: 0.8 });
  for (let i = 0; i < 9; i++) {
    const dx = (i % 3 - 1) * 0.7, dz = (Math.floor(i / 3) - 1) * 0.7;
    mosaicTiles.push(box(mosaic.x + dx, 0.76, mosaic.z + dz, 0.64, 0.08, 0.64,
      material(MOSAIC_COLORS[0])));
  }
  const cursor = new THREE.Mesh(new THREE.BoxGeometry(0.67, 0.025, 0.67),
    new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true }));
  group.add(cursor);
  // Target board on the north edge, facing the players on the south
  // side: the pattern to copy, the round and the clear count.
  const boardCanvas = document.createElement('canvas');
  boardCanvas.width = 512;
  boardCanvas.height = 320;
  const bctx = boardCanvas.getContext('2d', { willReadFrequently: true });
  const boardTexture = new THREE.CanvasTexture(boardCanvas);
  boardTexture.colorSpace = THREE.SRGBColorSpace;
  const quest = new MosaicQuest();
  const localQuest = { tiles: Array(9).fill(0), cursor: 0, round: 0, clears: 0, celebrateUntil: 0 };
  let placed = false;
  const questState = () => placed ? quest.state : localQuest;
  const worldNow = () => placed ? quest.world.time : performance.now() / 1000;
  const celebrating = () => worldNow() < questState().celebrateUntil;
  const drawBoard = () => {
    const state = questState();
    const pattern = mosaicPattern(state.round);
    bctx.fillStyle = 'rgba(32, 49, 59, 0.96)';
    bctx.fillRect(0, 0, 512, 320);
    bctx.strokeStyle = celebrating() ? '#ffd95e' : '#70d6c5';
    bctx.lineWidth = 6;
    bctx.strokeRect(8, 8, 496, 304);
    bctx.textAlign = 'center';
    bctx.fillStyle = '#ffffff';
    bctx.font = 'bold 34px sans-serif';
    bctx.fillText(text('mosaicBoard.title'), 256, 48, 480);
    const css = ['#34465b', '#f4bd68', '#70d6c5', '#c3a6ed'];
    for (let i = 0; i < 9; i++) {
      const px = 176 + (i % 3) * 56, py = 68 + Math.floor(i / 3) * 56;
      bctx.fillStyle = css[pattern[i]];
      bctx.fillRect(px, py, 48, 48);
      bctx.strokeStyle = '#ffffff';
      bctx.lineWidth = 2;
      bctx.strokeRect(px, py, 48, 48);
    }
    bctx.font = '26px sans-serif';
    bctx.fillStyle = '#cdd8f5';
    bctx.fillText(text('mosaicBoard.progress',
      { round: state.round + 1, clears: state.clears }), 256, 268, 480);
    bctx.font = 'bold 27px sans-serif';
    bctx.fillStyle = celebrating() ? '#ffd95e' : '#ffe0b2';
    bctx.fillText(celebrating() ? text('mosaicBoard.cleared')
      : text('mosaicBoard.next'), 256, 304, 480);
    boardTexture.needsUpdate = true;
  };
  const board = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.0),
    new THREE.MeshBasicMaterial({ map: boardTexture }));
  board.position.set(x + mosaic.x, 1.35, z + mosaic.z - 1.28);
  group.add(board);
  box(mosaic.x - 0.7, 0.45, mosaic.z - 1.32, 0.08, 0.9, 0.08, wood);
  box(mosaic.x + 0.7, 0.45, mosaic.z - 1.32, 0.08, 0.9, 0.08, wood);
  let shownCelebrating = false;
  const applyQuest = () => {
    const state = questState();
    mosaicTiles.forEach((tile, i) => {
      tile.material.color.setHex(celebrating() ? 0xffd95e : MOSAIC_COLORS[state.tiles[i]]);
    });
    cursor.position.copy(mosaicTiles[state.cursor].position);
    cursor.position.y = 0.82;
    shownCelebrating = celebrating();
    drawBoard();
  };
  if (entities) {
    entities.place('ai-test-room.mosaic-quest', quest, {
      position: { x: x + mosaic.x, y: 0, z: z + mosaic.z }, prompts: false, onChange: applyQuest
    });
    placed = true;
  }
  applyQuest();
  // Gold tiles fade back to the fresh board when the celebration ends.
  hooks.on('frame', () => {
    if (group.visible && shownCelebrating !== celebrating()) applyQuest();
  }, { active: () => group.visible });
  const operate = action => () => {
    if (placed) entities.perform(quest, action);
    else { applyMosaicAction(localQuest, action, worldNow()); applyQuest(); }
  };
  for (const [id, offset, verb] of [
    ['paint', -0.65, 'mosaic.paint'],
    ['next', 0.65, 'mosaic.next']
  ]) {
    box(mosaic.x + offset, 0.79, mosaic.z + 1.02, 0.24, 0.14, 0.24,
      material(id === 'paint' ? 0xf4bd68 : 0x70d6c5));
    exhibit('ai-test-mosaic-' + id, () => ({
      target: { x: x + mosaic.x + offset, z: z + mosaic.z + 1.65 },
      reach: 0.32, name: text('mosaic', { tile: questState().cursor + 1 }),
      verb: text(verb), run: operate(id)
    }));
  }
  // Transform the shared composition without losing its colours;
  // rotate and mirror can also complete the pattern.
  box(mosaic.x, 0.79, mosaic.z + 1.02, 0.24, 0.14, 0.24, material(0xc3a6ed));
  const rotateSign = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22),
    new THREE.MeshBasicMaterial({ map: canvasTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#34465b'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 96px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('↻', w / 2, h / 2);
    }) }));
  rotateSign.rotation.x = -Math.PI / 2;
  rotateSign.position.set(x + mosaic.x, 0.865, z + mosaic.z + 1.02);
  group.add(rotateSign);
  exhibit('ai-test-mosaic-rotate', () => ({
    target: { x: x + mosaic.x, z: z + mosaic.z + 1.65 },
    reach: 0.3, name: text('mosaic', { tile: questState().cursor + 1 }), verb: '↻ 90°',
    run: operate('rotate')
  }));
  // A mirror operation lets visitors explore symmetry without repainting.
  box(mosaic.x - 1.02, 0.79, mosaic.z, 0.24, 0.14, 0.24, material(0x75d9e8));
  const mirrorSign = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22),
    new THREE.MeshBasicMaterial({ map: canvasTexture(128, 128, (ctx, w, h) => {
      ctx.fillStyle = '#34465b'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 84px sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('↔', w / 2, h / 2);
    }) }));
  mirrorSign.rotation.x = -Math.PI / 2;
  mirrorSign.position.set(x + mosaic.x - 1.02, 0.865, z + mosaic.z);
  group.add(mirrorSign);
  exhibit('ai-test-mosaic-mirror', () => ({
    target: { x: x + mosaic.x - 1.65, z: z + mosaic.z },
    reach: 0.35, name: text('mosaic', { tile: questState().cursor + 1 }), verb: '↔',
    run: operate('mirror')
  }));
  // G: a small indoor stone garden, raked to a target composition.
  // The rake cycles parallel, crosswise and fan patterns; each stone
  // control cycles its ripples. Matching the board clears the round.
  {
    const garden = roomPoint('G', 3.5, -3.5);
    const sand = material(0xcbb99a);
    const stone = material(0x666b70);
    const groove = material(0x9c896d);
    box(garden.x, 0.15, garden.z, 3, 0.3, 3, wood);
    box(garden.x, 0.32, garden.z, 2.8, 0.04, 2.8, sand);
    colliders.push({ minX: x + garden.x - 1.5, maxX: x + garden.x + 1.5,
      minZ: z + garden.z - 1.5, maxZ: z + garden.z + 1.5, topY: 0.34 });
    const patterns = new THREE.Group();
    patterns.position.set(x + garden.x, 0.35, z + garden.z);
    group.add(patterns);
    for (let i = -5; i <= 5; i++) {
      const line = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.012, 0.025), groove);
      line.position.z = i * 0.23;
      patterns.add(line);
    }
    for (const [dx, dz, scale] of GARDEN_STONES) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(scale, 0), stone);
      rock.scale.y = 0.65;
      rock.position.set(x + garden.x + dx, 0.34 + scale * 0.35, z + garden.z + dz);
      group.add(rock);
    }
    // Visitors compose a second layer of sand ripples, one stone at a time.
    const ripples = GARDEN_STONES.map(([dx, dz, scale]) => {
      const rings = new THREE.Group();
      rings.position.set(x + garden.x + dx, 0.365, z + garden.z + dz);
      group.add(rings);
      for (let i = 0; i < 3; i++) {
        const radius = scale + 0.08 + i * 0.075;
        const ring = new THREE.Mesh(new THREE.RingGeometry(radius - 0.012, radius, 48), groove);
        ring.rotation.x = -Math.PI / 2;
        ring.visible = false;
        rings.add(ring);
      }
      return rings;
    });
    const rippleMarkers = [];
    for (let i = 0; i < 3; i++) {
      const offset = (i - 1) * 0.95;
      rippleMarkers[i] = box(garden.x + offset, 0.36, garden.z + 1.43, 0.24, 0.08, 0.1, material(0x666b70));
    }
    // Target board on the north edge, facing the players on the south
    // side: a top-down map of the target sand, with a check on each
    // part that already matches, the round and the clear count.
    const boardCanvas = document.createElement('canvas');
    boardCanvas.width = 512;
    boardCanvas.height = 384;
    const bctx = boardCanvas.getContext('2d', { willReadFrequently: true });
    const boardTexture = new THREE.CanvasTexture(boardCanvas);
    boardTexture.colorSpace = THREE.SRGBColorSpace;
    const quest = new StoneGardenQuest();
    const localQuest = { direction: 0, ripples: [0, 0, 0], round: 0, clears: 0, celebrateUntil: 0 };
    let placed = false;
    const questState = () => placed ? quest.state : localQuest;
    const worldNow = () => placed ? quest.world.time : performance.now() / 1000;
    const celebrating = () => worldNow() < questState().celebrateUntil;
    const drawBoard = () => {
      const state = questState();
      const target = gardenTarget(state.round);
      bctx.fillStyle = 'rgba(32, 49, 59, 0.96)';
      bctx.fillRect(0, 0, 512, 384);
      bctx.strokeStyle = celebrating() ? '#ffd95e' : '#cbb99a';
      bctx.lineWidth = 6;
      bctx.strokeRect(8, 8, 496, 368);
      bctx.textAlign = 'center';
      bctx.fillStyle = '#ffffff';
      bctx.font = 'bold 34px sans-serif';
      bctx.fillText(text('gardenBoard.title'), 256, 50, 480);
      // The map: sand square centred at (256, 176), 200px for the 2.8m
      // bed, north up so it lines up with the garden behind the board.
      const mapX = dx => 256 + dx * 71;
      const mapY = dz => 176 + dz * 71;
      bctx.fillStyle = celebrating() ? '#ffd95e' : '#cbb99a';
      bctx.fillRect(156, 76, 200, 200);
      bctx.strokeStyle = '#9c896d';
      bctx.lineWidth = 3;
      for (let i = -5; i <= 5; i++) {
        bctx.beginPath();
        if (target.direction === 0) {
          bctx.moveTo(164, mapY(i * 0.23)); bctx.lineTo(348, mapY(i * 0.23));
        } else if (target.direction === 1) {
          bctx.moveTo(mapX(i * 0.23), 84); bctx.lineTo(mapX(i * 0.23), 268);
        } else {
          bctx.moveTo(256, 276);
          bctx.lineTo(256 + i * 18, 84);
        }
        bctx.stroke();
      }
      GARDEN_STONES.forEach(([dx, dz, scale], i) => {
        const matched = state.ripples[i] === target.ripples[i];
        bctx.strokeStyle = matched ? '#3f7d4e' : '#9c896d';
        bctx.lineWidth = 3;
        for (let ring = 0; ring < target.ripples[i]; ring++) {
          bctx.beginPath();
          bctx.arc(mapX(dx), mapY(dz), (scale + 0.08 + ring * 0.075) * 71, 0, Math.PI * 2);
          bctx.stroke();
        }
        bctx.fillStyle = matched ? '#3f7d4e' : '#666b70';
        bctx.beginPath();
        bctx.arc(mapX(dx), mapY(dz), scale * 71, 0, Math.PI * 2);
        bctx.fill();
        bctx.fillStyle = '#ffffff';
        bctx.font = 'bold 26px sans-serif';
        bctx.fillText(matched ? '✓' : String(i + 1), mapX(dx), mapY(dz) + 9);
      });
      bctx.font = '26px sans-serif';
      bctx.fillStyle = state.direction === target.direction ? '#9fe8b1' : '#cdd8f5';
      bctx.fillText(text('gardenBoard.direction.' + (target.direction + 1)) +
        (state.direction === target.direction ? ' ✓' : ''), 256, 300, 480);
      bctx.fillStyle = '#cdd8f5';
      bctx.fillText(text('gardenBoard.progress',
        { round: state.round + 1, clears: state.clears }), 256, 330, 480);
      bctx.font = 'bold 26px sans-serif';
      bctx.fillStyle = celebrating() ? '#ffd95e' : '#ffe0b2';
      bctx.fillText(celebrating() ? text('gardenBoard.cleared')
        : text('gardenBoard.next'), 256, 360, 480);
      boardTexture.needsUpdate = true;
    };
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.35),
      new THREE.MeshBasicMaterial({ map: boardTexture }));
    board.position.set(x + garden.x, 1.45, z + garden.z - 1.78);
    group.add(board);
    box(garden.x - 0.8, 0.55, garden.z - 1.83, 0.08, 1.1, 0.08, wood);
    box(garden.x + 0.8, 0.55, garden.z - 1.83, 0.08, 1.1, 0.08, wood);
    let shownCelebrating = false;
    const applyQuest = () => {
      const state = questState();
      patterns.rotation.y = state.direction === 1 ? Math.PI / 2 : 0;
      patterns.children.forEach((line, i) => {
        line.rotation.y = state.direction === 2 ? (i - 5) * 0.045 : 0;
        line.scale.x = state.direction === 2 ? 0.86 : 1;
      });
      ripples.forEach((rings, i) => {
        rings.children.forEach((ring, j) => { ring.visible = j < state.ripples[i]; });
        rippleMarkers[i].material.color.setHex(state.ripples[i] ? 0xcbb99a : 0x666b70);
      });
      // Gold sand while the clear is celebrated, then fresh sand.
      sand.color.setHex(celebrating() ? 0xffd95e : 0xcbb99a);
      groove.color.setHex(celebrating() ? 0xc79a2e : 0x9c896d);
      shownCelebrating = celebrating();
      drawBoard();
    };
    if (entities) {
      entities.place('ai-test-room.stone-garden-quest', quest, {
        position: { x: x + garden.x, y: 0, z: z + garden.z }, prompts: false, onChange: applyQuest
      });
      placed = true;
    }
    applyQuest();
    // Gold sand fades back to the fresh bed when the celebration ends.
    hooks.on('frame', () => {
      if (group.visible && shownCelebrating !== celebrating()) applyQuest();
    }, { active: () => group.visible });
    ripples.forEach((rings, i) => {
      const offset = (i - 1) * 0.95;
      exhibit('ai-test-stone-ripple-' + i, () => ({
        target: { x: x + garden.x + offset, z: z + garden.z + 2.45 },
        reach: 0.4, name: text('stoneGarden') + ' · ' + (i + 1),
        verb: '◎ ' + questState().ripples[i] + '/3',
        run: () => {
          if (placed) entities.perform(quest, 'ripple', i);
          else { applyGardenAction(localQuest, i, worldNow()); applyQuest(); }
        }
      }));
    });
    exhibit('ai-test-stone-garden', () => ({
      target: { x: x + garden.x, z: z + garden.z + 1.9 }, reach: 0.75,
      name: text('stoneGarden'), verb: text('stoneGarden.verb'),
      run: () => {
        if (placed) entities.perform(quest, 'rake');
        else { applyGardenAction(localQuest, 'rake', worldNow()); applyQuest(); }
      }
    }));
  }
  // F: a small memory game on a tabletop, away from both door axes.
  {
    const table = roomPoint('F', 3.5, -3.5);
    box(table.x, 0.36, table.z, 2.6, 0.72, 1.4, wood);
    colliders.push({ minX: x + table.x - 1.3, maxX: x + table.x + 1.3,
      minZ: z + table.z - 0.7, maxZ: z + table.z + 0.7, topY: 0.8 });
    const colors = [0xe8a65b, 0x6ac5bb, 0xb49ce8];
    const tiles = colors.map((color, i) => box(table.x + (i - 1) * 0.75,
      0.79, table.z, 0.58, 0.14, 0.58, material(color)));
    // Distinct raised shapes identify the three buttons without colour vision.
    const symbolMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const memorySymbols = tiles.map((tile, i) => {
      const symbol = new THREE.Mesh(new THREE.RingGeometry(0.085, 0.12, [3, 4, 32][i]), symbolMaterial);
      symbol.rotation.x = -Math.PI / 2;
      symbol.position.copy(tile.position);
      symbol.position.y += 0.075;
      group.add(symbol);
      return symbol;
    });
    const indicator = box(table.x, 0.8, table.z - 0.53, 1.8, 0.12, 0.15, material(0x718096));
    let sequence = [], entered = 0, elapsed = 0, phase = 'idle';
    const maxSequence = 12;
    let best = 0;
    const bestFaces = Array.from({ length: maxSequence + 1 }, (_, score) =>
      new THREE.MeshBasicMaterial({ map: canvasTexture(256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#20313b'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 48px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('BEST ' + score, w / 2, h / 2);
      }) }));
    const bestSign = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.4), bestFaces[0]);
    bestSign.position.set(x + table.x, 1.14, z + table.z - 0.53);
    group.add(bestSign);
    // Physical progress markers remain readable without relying on tile colours.
    const markers = Array.from({ length: maxSequence }, (_, i) =>
      box(table.x + (i - 5.5) * 0.14, 0.89, table.z - 0.53, 0.09, 0.045, 0.09, material(0x34465b)));
    const updateMarkers = () => markers.forEach((marker, i) => {
      marker.visible = i < sequence.length;
      marker.material.color.setHex(i < entered ? 0x76c98b : 0x34465b);
    });
    updateMarkers();
    const show = () => {
      phase = 'show'; elapsed = 0; entered = 0;
      updateMarkers();
      indicator.material.color.setHex(0xf4bd68);
    };
    const reset = () => {
      sequence = Array.from({ length: 3 }, () => Math.floor(Math.random() * 3));
      show();
    };
    // Replay the current challenge without discarding progress in difficulty.
    // The separate control also gives visitors a way to recover from a missed cue.
    box(table.x, 0.79, table.z + 0.48, 0.32, 0.12, 0.18, material(0x75d9e8));
    const replaySign = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.16),
      new THREE.MeshBasicMaterial({ map: canvasTexture(256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#20313b'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 80px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('↻', w / 2, h / 2);
      }) }));
    replaySign.rotation.x = -Math.PI / 2;
    replaySign.position.set(x + table.x, 0.86, z + table.z + 0.48);
    group.add(replaySign);
    exhibit('ai-test-memory-replay', () => ({
      target: { x: x + table.x, z: z + table.z + 1.75 },
      reach: 0.35,
      name: text('memory.' + phase, { entered, count: sequence.length }),
      verb: '↻',
      run: () => {
        if (sequence.length === 0) reset();
        else show();
        paint(-1);
      }
    }));
    // Keep each tile identifiable even when the sequence is not flashing.
    let paintedTile = null;
    const paint = active => {
      if (paintedTile === active) return;
      paintedTile = active;
      tiles.forEach((tile, i) => {
        tile.material.color.setHex(colors[i]).multiplyScalar(i === active ? 1 : 0.32);
        tile.material.emissive.setHex(colors[i]);
        tile.material.emissiveIntensity = i === active ? 0.45 : 0;
        // Raise the active tile as a second cue independent of colour.
        tile.position.y = i === active ? 0.91 : 0.79;
        memorySymbols[i].position.y = tile.position.y + 0.075;
      });
    };
    paint(-1);
    hooks.on('frame', rawDt => {
      const dt = Math.min(rawDt, 0.05);
      if (!group.visible) return;
      if (phase === 'input') {
        elapsed += dt;
        if (elapsed >= 0.18) paint(-1);
        return;
      }
      if (phase !== 'show') return;
      elapsed += dt;
      const interval = Math.max(0.48, 0.8 - (sequence.length - 3) * 0.035);
      const step = Math.floor(elapsed / interval);
      if (step >= sequence.length) {
        phase = 'input'; elapsed = 0; paint(-1);
        indicator.material.color.setHex(0x75d9e8);
      } else paint(elapsed % interval < interval * 0.625 ? sequence[step] : -1);
    }, { active: () => group.visible });
    for (let i = 0; i < tiles.length; i++) {
      exhibit('ai-test-memory-' + i, () => ({
        target: { x: x + table.x + (i - 1) * 0.75, z: z + table.z + 1.05 },
        reach: 0.48,
        name: text('memory.' + phase, { entered, count: sequence.length }),
        verb: text(phase === 'input' ? 'memory.color.' + (i + 1) : phase === 'show' ? 'memory.watch' : 'memory.start'),
        run: () => {
          if (phase === 'show') return;
          if (phase === 'won' && sequence.length < maxSequence) {
            sequence.push(Math.floor(Math.random() * tiles.length));
            show(); return;
          }
          if (phase !== 'input') { reset(); return; }
          if (sequence[entered] !== i) {
            phase = 'lost'; indicator.material.color.setHex(0xe57373); paint(-1); return;
          }
          entered++;
          updateMarkers();
          paint(i);
          elapsed = 0;
          if (entered === sequence.length) {
            phase = 'won'; indicator.material.color.setHex(0x76c98b); paint(-1);
            if (sequence.length > best) {
              best = sequence.length;
              bestSign.material = bestFaces[best];
            }
          }
        }
      }));
    }
  }
  // E: a miniature theatre staged to the marquee's production quest.
  // West-east doorway is on the south side; keep the stage in the north-east corner.
  {
    const stage = roomPoint('E', 3.4, -3.4);
    const scenes = [
      { sky: 0x233653, ground: 0x41634e, prop: 0x99b8ce },
      { sky: 0xd68c65, ground: 0xc8a36c, prop: 0xffd79a },
      { sky: 0x164e63, ground: 0x287c83, prop: 0x85ded2 }
    ];
    // Lighting is a separate artistic choice and never changes the room lighting.
    const lighting = [
      { label: '☀', tint: 0xffffff, glow: 0 },
      { label: '◐', tint: 0xffc080, glow: 0.16 },
      { label: '☾', tint: 0x789de8, glow: 0.12 }
    ];
    const tempoLabels = ['1×', 'Ⅱ', '0.35×', '2×'];
    box(stage.x, 0.28, stage.z, 2.8, 0.56, 2.2, wood);
    const ground = box(stage.x, 0.59, stage.z, 2.5, 0.06, 1.9, material(scenes[0].ground));
    const backdrop = box(stage.x, 1.36, stage.z - 0.96, 2.6, 1.6, 0.12, material(scenes[0].sky));
    // A proscenium frames the miniature performance and hides the raw backdrop edges.
    // The curtain turns gold while a cleared show is celebrated.
    const curtain = material(0x793c49);
    box(stage.x - 1.32, 1.38, stage.z - 0.91, 0.16, 1.6, 0.24, curtain);
    box(stage.x + 1.32, 1.38, stage.z - 0.91, 0.16, 1.6, 0.24, curtain);
    box(stage.x, 2.12, stage.z - 0.91, 2.8, 0.12, 0.24, curtain);
    const props = scenes.map((_, i) => {
      const set = new THREE.Group();
      set.position.set(x + stage.x, 0.62, z + stage.z);
      group.add(set);
      for (let j = 0; j < 3; j++) {
        const geometry = i === 0 ? new THREE.ConeGeometry(0.22, 0.7, 8) :
          i === 1 ? new THREE.ConeGeometry(0.3, 0.48, 4) :
            new THREE.BoxGeometry(0.28, 0.4 + j * 0.16, 0.28);
        const prop = new THREE.Mesh(geometry, material(scenes[i].prop));
        prop.position.set((j - 1) * 0.68, i === 0 ? 0.35 : i === 1 ? 0.24 : (0.4 + j * 0.16) / 2, -0.15);
        set.add(prop);
      }
      return set;
    });
    const tempoLamp = new THREE.MeshBasicMaterial({ color: 0x76c98b });
    box(stage.x + 0.95, 0.42, stage.z + 1.12, 0.32, 0.2, 0.04, tempoLamp);
    const tempoFaces = tempoLabels.map(label => new THREE.MeshBasicMaterial({
      map: canvasTexture(256, 128, (ctx, w, h) => {
        ctx.fillStyle = '#20313b'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#ffffff'; ctx.font = 'bold 64px sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(label, w / 2, h / 2);
      })
    }));
    const tempoSign = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.15), tempoFaces[0]);
    tempoSign.position.set(x + stage.x + 0.95, 0.42, z + stage.z + 1.145);
    group.add(tempoSign);
    const lightingLamp = new THREE.MeshBasicMaterial({ color: lighting[0].tint });
    box(stage.x - 0.95, 0.42, stage.z + 1.12, 0.32, 0.2, 0.04, lightingLamp);
    // The marquee above the proscenium: the production to stage, with a
    // check on each part that already matches, the act and the clears.
    const boardCanvas = document.createElement('canvas');
    boardCanvas.width = 1024;
    boardCanvas.height = 240;
    const bctx = boardCanvas.getContext('2d', { willReadFrequently: true });
    const boardTexture = new THREE.CanvasTexture(boardCanvas);
    boardTexture.colorSpace = THREE.SRGBColorSpace;
    const quest = new TheatreQuest();
    const localQuest = { scene: 0, tempo: 0, lighting: 0, act: 0, round: 0,
      clears: 0, phaseBase: 0, phaseAt: 0, celebrateUntil: 0 };
    let placed = false;
    const questState = () => placed ? quest.state : localQuest;
    const worldNow = () => placed ? quest.world.time : performance.now() / 1000;
    const celebrating = () => worldNow() < questState().celebrateUntil;
    const drawBoard = () => {
      const state = questState();
      const target = theatreTarget(state.round, state.act);
      const check = matched => matched ? ' ✓' : '';
      bctx.fillStyle = 'rgba(32, 49, 59, 0.96)';
      bctx.fillRect(0, 0, 1024, 240);
      bctx.strokeStyle = celebrating() ? '#ffd95e' : '#e8a6b8';
      bctx.lineWidth = 6;
      bctx.strokeRect(8, 8, 1008, 224);
      bctx.textAlign = 'center';
      bctx.fillStyle = celebrating() ? '#ffd95e' : '#ffffff';
      bctx.font = 'bold 46px sans-serif';
      bctx.fillText(celebrating() ? text('theatreBoard.cleared')
        : text('theatreBoard.title'), 512, 62, 980);
      bctx.font = 'bold 44px sans-serif';
      bctx.fillStyle = '#ffe0b2';
      bctx.fillText(
        text('theatre.' + (target.scene + 1)) + check(state.scene === target.scene) +
        ' · ' + tempoLabels[target.tempo] + check(state.tempo === target.tempo) +
        ' · ' + lighting[target.lighting].label + ' ' +
        text('theatreBoard.lighting.' + (target.lighting + 1)) +
        check(state.lighting === target.lighting), 512, 140, 980);
      bctx.font = '36px sans-serif';
      bctx.fillStyle = '#cdd8f5';
      bctx.fillText(text('theatreBoard.progress', {
        round: state.round + 1, act: state.act + 1,
        acts: theatreActs(state.round), clears: state.clears
      }) + '　' + text('theatreBoard.next'), 512, 204, 980);
      boardTexture.needsUpdate = true;
    };
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.61),
      new THREE.MeshBasicMaterial({ map: boardTexture }));
    board.position.set(x + stage.x, 2.52, z + stage.z - 0.91);
    group.add(board);
    let shownCelebrating = false;
    const applyQuest = () => {
      const state = questState();
      tempoSign.material = tempoFaces[state.tempo];
      tempoLamp.color.setHex([0x76c98b, 0xe57373, 0x75d9e8, 0xf5bd68][state.tempo]);
      const { tint, glow } = lighting[state.lighting];
      const apply = (mesh, color) => {
        mesh.material.color.setHex(color).multiply(new THREE.Color(tint));
        mesh.material.emissive.setHex(tint);
        mesh.material.emissiveIntensity = glow;
      };
      apply(ground, scenes[state.scene].ground);
      apply(backdrop, scenes[state.scene].sky);
      props.forEach((set, i) => {
        set.visible = i === state.scene;
        if (i === state.scene) set.children.forEach(prop => apply(prop, scenes[i].prop));
      });
      lightingLamp.color.setHex(tint);
      curtain.color.setHex(celebrating() ? 0xd9a441 : 0x793c49);
      shownCelebrating = celebrating();
      drawBoard();
    };
    if (entities) {
      entities.place('ai-test-room.theatre-quest', quest, {
        position: { x: x + stage.x, y: 0, z: z + stage.z }, prompts: false, onChange: applyQuest
      });
      placed = true;
    }
    applyQuest();
    const operate = action => () => {
      if (placed) entities.perform(quest, action);
      else { applyTheatreAction(localQuest, action, worldNow()); applyQuest(); }
    };
    // Each scene has a different choreography, so changing scenery also
    // changes the miniature performance rather than just its palette.
    // The phase comes from the shared anchor, never from local frame
    // accumulation, so every screen poses the props identically.
    hooks.on('frame', () => {
      if (!group.visible) return;
      if (shownCelebrating !== celebrating()) applyQuest();
      const state = questState();
      const stageTime = theatrePhase(state, worldNow()) % (Math.PI * 20);
      props[state.scene].children.forEach((prop, i) => {
        const phase = stageTime + i * Math.PI * 2 / 3;
        prop.position.z = -0.15 + Math.sin(phase) * [0.22, 0.12, 0.30][state.scene];
        prop.rotation.y = Math.sin(phase * 0.5) * [0.45, 0.8, 0.25][state.scene];
        prop.rotation.z = state.scene === 0 ? Math.sin(phase) * 0.12 : 0;
      });
    }, { active: () => group.visible });
    exhibit('ai-test-theatre-tempo', () => ({
      target: { x: x + stage.x + 1.15, z: z + stage.z + 1.55 }, reach: 0.45,
      name: `${text('theatre', { scene: text('theatre.' + (questState().scene + 1)) })} · ${tempoLabels[questState().tempo]}`,
      verb: `→ ${tempoLabels[(questState().tempo + 1) % tempoLabels.length]}`,
      run: operate('tempo')
    }));
    exhibit('ai-test-theatre-lighting', () => ({
      target: { x: x + stage.x - 1.15, z: z + stage.z + 1.55 }, reach: 0.4,
      name: text('theatre', { scene: text('theatre.' + (questState().scene + 1)) }) +
        ' · ' + lighting[questState().lighting].label,
      verb: '→ ' + lighting[(questState().lighting + 1) % lighting.length].label,
      run: operate('lighting')
    }));
    colliders.push({ minX: x + stage.x - 1.4, maxX: x + stage.x + 1.4,
      minZ: z + stage.z - 1.1, maxZ: z + stage.z + 1.1, topY: 2.18 });
    exhibit('ai-test-mini-theatre', () => ({
      target: { x: x + stage.x, z: z + stage.z + 1.55 }, reach: 0.7,
      name: text('theatre', { scene: text('theatre.' + (questState().scene + 1)) }),
      verb: text('theatre.verb'),
      run: operate('scene')
    }));
  }
  // C: a sheltered rest alcove, with a bench and a timber canopy.
  // The west wall is solid; leave the north/south doorway approaches open.
  {
    const alcove = roomPoint('C', -4.5, 0);
    const cushion = material(0x647f76);
    const canopy = material(0xbda47d);
    box(alcove.x, 0.18, alcove.z, 0.75, 0.36, 2.8, wood);
    box(alcove.x, 0.41, alcove.z, 0.75, 0.1, 2.7, cushion);
    box(alcove.x - 0.39, 0.8, alcove.z, 0.12, 0.7, 2.8, wood);
    for (const dz of [-1.5, 1.5]) {
      box(alcove.x - 0.65, 1.25, alcove.z + dz, 0.12, 2.5, 0.12, wood);
    }
    box(alcove.x - 0.15, 2.55, alcove.z, 1.7, 0.12, 3.2, canopy);
    for (const dz of [-1.2, -0.6, 0, 0.6, 1.2]) {
      box(alcove.x - 0.15, 2.45, alcove.z + dz, 1.65, 0.08, 0.1, wood);
    }
    colliders.push({ minX: x + alcove.x - 0.45, maxX: x + alcove.x + 0.375,
      minZ: z + alcove.z - 1.4, maxZ: z + alcove.z + 1.4, topY: 0.46 });
    // Three independent seats along the bench. Visitors approach from its open east side.
    for (const dz of [-0.85, 0, 0.85]) {
      seats.push({
        x: x + alcove.x + 0.05, wz: z + alcove.z + dz,
        seatY: 0.46, faceYaw: Math.PI / 2, approachYaw: Math.PI / 2, kind: 'bench'
      });
    }
    for (const dz of [-1.5, 1.5]) {
      colliders.push({ minX: x + alcove.x - 0.71, maxX: x + alcove.x - 0.59,
        minZ: z + alcove.z + dz - 0.06, maxZ: z + alcove.z + dz + 0.06, topY: 2.5 });
    }
  }
  for (const [id, dx, dz, y, front] of [
    ['H', 3.4, -3.4, 0.45, 1.21],
    ['G', 3.5, -3.5, 0.15, 1.51],
    ['F', 3.5, -3.5, 0.45, 0.71],
    ['E', 3.4, -3.4, 0.35, 1.11]
  ]) {
    const point = roomPoint(id, dx, dz);
    credit(point.x, y, point.z + front);
  }
  {
    const alcove = roomPoint('C', -4.5, 0);
    credit(alcove.x - 0.15, 2.55, alcove.z + 1.61);
  }
}
