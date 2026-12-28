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

export function installWorkshopExhibits({ x, z, group, box, material, canvasTexture, exhibit, hooks, text, wood, frame, colliders, seats, credit, shared, entities }) {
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
  // G: a small indoor stone garden. The rake cycles parallel, crosswise and fan patterns.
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
    for (const [dx, dz, scale] of [[-0.65, -0.5, 0.35], [0.5, 0.45, 0.24], [0.7, -0.65, 0.18]]) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(scale, 0), stone);
      rock.scale.y = 0.65;
      rock.position.set(x + garden.x + dx, 0.34 + scale * 0.35, z + garden.z + dz);
      group.add(rock);
    }
    // Visitors compose a second layer of sand ripples, one stone at a time.
    const ripples = [[-0.65, -0.5, 0.35], [0.5, 0.45, 0.24], [0.7, -0.65, 0.18]].map(([dx, dz, scale]) => {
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
    const rippleCounts = [0, 0, 0];
    const rippleMarkers = [];
    const applyRipple = (i, count) => {
      rippleCounts[i] = count;
      ripples[i].children.forEach((ring, j) => { ring.visible = j < count; });
      rippleMarkers[i]?.material.color.setHex(count ? 0xcbb99a : 0x666b70);
    };
    ripples.forEach((rings, i) => {
      const offset = (i - 1) * 0.95;
      rippleMarkers[i] = box(garden.x + offset, 0.36, garden.z + 1.43, 0.24, 0.08, 0.1, material(0x666b70));
      exhibit('ai-test-stone-ripple-' + i, () => ({
        target: { x: x + garden.x + offset, z: z + garden.z + 2.45 },
        reach: 0.4, name: text('stoneGarden') + ' · ' + (i + 1),
        verb: '◎ ' + rippleCounts[i] + '/3',
        run: () => shared ? shared.cycle('workshop', 'ripple' + i)
          : applyRipple(i, (rippleCounts[i] + 1) % 4)
      }));
    });
    let direction = 0;
    const applyGarden = next => {
      direction = next;
      patterns.rotation.y = direction === 1 ? Math.PI / 2 : 0;
      patterns.children.forEach((line, i) => {
        line.rotation.y = direction === 2 ? (i - 5) * 0.045 : 0;
        line.scale.x = direction === 2 ? 0.86 : 1;
      });
    };
    // Theatre state lives in a later block; its bind is registered there.
    // This bind covers only the stone garden fields.
    shared?.bind('workshop', state => {
      applyGarden(state.garden);
      for (let i = 0; i < 3; i++) applyRipple(i, state['ripple' + i]);
    });
    exhibit('ai-test-stone-garden', () => ({
      target: { x: x + garden.x, z: z + garden.z + 1.9 }, reach: 0.75,
      name: text('stoneGarden'), verb: text('stoneGarden.verb'),
      run: () => shared ? shared.cycle('workshop', 'garden')
        : applyGarden((direction + 1) % 3)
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
  // E: a miniature theatre with three interchangeable stage scenes.
  // West-east doorway is on the south side; keep the stage in the north-east corner.
  {
    const stage = roomPoint('E', 3.4, -3.4);
    const scenes = [
      { sky: 0x233653, ground: 0x41634e, prop: 0x99b8ce },
      { sky: 0xd68c65, ground: 0xc8a36c, prop: 0xffd79a },
      { sky: 0x164e63, ground: 0x287c83, prop: 0x85ded2 }
    ];
    box(stage.x, 0.28, stage.z, 2.8, 0.56, 2.2, wood);
    const ground = box(stage.x, 0.59, stage.z, 2.5, 0.06, 1.9, material(scenes[0].ground));
    const backdrop = box(stage.x, 1.36, stage.z - 0.96, 2.6, 1.6, 0.12, material(scenes[0].sky));
    // A proscenium frames the miniature performance and hides the raw backdrop edges.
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
    let sceneIndex = 0;
    // Each scene has a different choreography, so changing scenery also
    // changes the miniature performance rather than just its palette.
    let stageTime = 0;
    // A second control lets visitors direct the performance without changing scenery.
    const tempos = [1, 0, 0.35, 2];
    let tempoIndex = 0;
    const tempoLamp = new THREE.MeshBasicMaterial({ color: 0x76c98b });
    box(stage.x + 0.95, 0.42, stage.z + 1.12, 0.32, 0.2, 0.04, tempoLamp);
    const tempoLabels = ['1×', 'Ⅱ', '0.35×', '2×'];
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
    const applyTempo = next => {
      tempoIndex = next;
      tempoSign.material = tempoFaces[tempoIndex];
      tempoLamp.color.setHex([0x76c98b, 0xe57373, 0x75d9e8, 0xf5bd68][tempoIndex]);
    };
    exhibit('ai-test-theatre-tempo', () => ({
      target: { x: x + stage.x + 1.15, z: z + stage.z + 1.55 }, reach: 0.45,
      name: `${text('theatre', { scene: text('theatre.' + (sceneIndex + 1)) })} · ${tempoLabels[tempoIndex]}`,
      verb: `→ ${tempoLabels[(tempoIndex + 1) % tempos.length]}`,
      run: () => shared ? shared.cycle('workshop', 'tempo') : applyTempo((tempoIndex + 1) % tempos.length)
    }));
    hooks.on('frame', rawDt => {
      const dt = Math.min(rawDt, 0.05);
      if (!group.visible || tempos[tempoIndex] === 0) return;
      stageTime = (stageTime + dt * tempos[tempoIndex]) % (Math.PI * 20);
      props[sceneIndex].children.forEach((prop, i) => {
        const phase = stageTime + i * Math.PI * 2 / 3;
        prop.position.z = -0.15 + Math.sin(phase) * [0.22, 0.12, 0.30][sceneIndex];
        prop.rotation.y = Math.sin(phase * 0.5) * [0.45, 0.8, 0.25][sceneIndex];
        prop.rotation.z = sceneIndex === 0 ? Math.sin(phase) * 0.12 : 0;
      });
    }, { active: () => group.visible && tempos[tempoIndex] !== 0 });
    // Lighting is a separate artistic choice and never changes the room lighting.
    const lighting = [
      { label: '☀', tint: 0xffffff, glow: 0 },
      { label: '◐', tint: 0xffc080, glow: 0.16 },
      { label: '☾', tint: 0x789de8, glow: 0.12 }
    ];
    let lightingIndex = 0;
    const lightingLamp = new THREE.MeshBasicMaterial({ color: lighting[0].tint });
    box(stage.x - 0.95, 0.42, stage.z + 1.12, 0.32, 0.2, 0.04, lightingLamp);
    const applyLighting = () => {
      const { tint, glow } = lighting[lightingIndex];
      const apply = (mesh, color) => {
        mesh.material.color.setHex(color).multiply(new THREE.Color(tint));
        mesh.material.emissive.setHex(tint);
        mesh.material.emissiveIntensity = glow;
      };
      apply(ground, scenes[sceneIndex].ground);
      apply(backdrop, scenes[sceneIndex].sky);
      props[sceneIndex].children.forEach(prop => apply(prop, scenes[sceneIndex].prop));
      lightingLamp.color.setHex(tint);
    };
    exhibit('ai-test-theatre-lighting', () => ({
      target: { x: x + stage.x - 1.15, z: z + stage.z + 1.55 }, reach: 0.4,
      name: text('theatre', { scene: text('theatre.' + (sceneIndex + 1)) }) + ' · ' + lighting[lightingIndex].label,
      verb: '→ ' + lighting[(lightingIndex + 1) % lighting.length].label,
      run: () => shared ? shared.cycle('workshop', 'lighting')
        : (lightingIndex = (lightingIndex + 1) % lighting.length, applyLighting())
    }));
    const updateStage = () => {
      applyLighting();
      stageTime = 0;
      props.forEach((set, i) => {
        set.visible = i === sceneIndex;
        set.children.forEach(prop => { prop.position.z = -0.15; prop.rotation.set(0, 0, 0); });
      });
    };
    updateStage();
    shared?.bind('workshop', state => {
      applyTempo(state.tempo);
      if (state.scene !== sceneIndex) { sceneIndex = state.scene; updateStage(); }
      if (state.lighting !== lightingIndex) { lightingIndex = state.lighting; applyLighting(); }
    });
    colliders.push({ minX: x + stage.x - 1.4, maxX: x + stage.x + 1.4,
      minZ: z + stage.z - 1.1, maxZ: z + stage.z + 1.1, topY: 2.18 });
    exhibit('ai-test-mini-theatre', () => ({
      target: { x: x + stage.x, z: z + stage.z + 1.55 }, reach: 0.7,
      name: text('theatre', { scene: text('theatre.' + (sceneIndex + 1)) }), verb: text('theatre.verb'),
      run: () => shared ? shared.cycle('workshop', 'scene')
        : (sceneIndex = (sceneIndex + 1) % scenes.length, updateStage())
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
