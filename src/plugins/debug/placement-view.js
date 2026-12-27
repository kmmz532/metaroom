// 配置と操作の診断。今いる部屋のコライダー・座席・操作の届き方と、見つかった問題を3Dの線と一覧で示す。
// 表示するだけで、配置や操作は変えない。
//
// options
//   spawns(): 省略可。{ 部屋の ID: [{ id, position }] }。到着地点も調べる
//   ignoreOverlaps: 省略可。意図した面の重なり（world/overlap-check.js の applyIgnores）
import * as THREE from 'three';
import { colliderBottom, colliderTop } from '../../physics/collision.js';
import { findFloating } from '../../world/floating-check.js';
import { auditPlacements } from '../../world/placement-audit.js';
import { applyIgnores, findOverlaps } from '../../world/overlap-check.js';

const REFRESH_SECONDS = 0.5;
const RANGE = 12; // 線を描く範囲（m）
const ACTION_RANGE = 6;
const LIST_LIMIT = 30;
const SETTLE_MS = 1500; // 部屋へ入ってから、重なりを調べるまで待つ時間

const COLORS = {
  collider: 0x38bdf8, soft: 0x64748b, seat: 0x4ade80,
  ready: 0x4ade80, approach: 0xfacc15, blocked: 0xf87171, idle: 0x94a3b8, issue: 0xff3b5c, selected: 0xffffff
};
// 目の前にあっても使えない状態だけを、問題として一覧に出す
const BLOCKED = ['occluded', 'behind', 'destroyed', 'invalid'];

// 線分の頂点と色を集める
export function createLines() {
  const positions = [];
  const colors = [];
  const color = new THREE.Color();
  const line = (a, b, hex) => {
    positions.push(...a, ...b);
    color.set(hex);
    for (let i = 0; i < 2; i++) colors.push(color.r, color.g, color.b);
  };
  const loop = (points, y, hex) => points.forEach(([x, z], i) => {
    const [nx, nz] = points[(i + 1) % points.length];
    line([x, y, z], [nx, y, nz], hex);
  });
  return {
    positions, colors, line,
    collider(box, hex, floor) {
      const corners = outlineOf(box);
      const bottom = Math.max(colliderBottom(box), floor - 1);
      const top = Math.min(colliderTop(box), floor + 3); // 高さの上限がない壁は、頭上で切る
      if (!(top >= bottom)) return;
      loop(corners, bottom, hex);
      loop(corners, top, hex);
      for (const [x, z] of corners) line([x, bottom, z], [x, top, z], hex);
    },
    cross([x, y, z], size, hex) {
      line([x - size, y, z], [x + size, y, z], hex);
      line([x, y - size, z], [x, y + size, z], hex);
      line([x, y, z - size], [x, y, z + size], hex);
    },
    circle(x, y, z, radius, hex) {
      loop(ring(x, z, radius), y, hex);
    }
  };
}

const ring = (x, z, radius, count = 16) => Array.from({ length: count }, (_, i) => {
  const angle = (i / count) * Math.PI * 2;
  return [x + Math.cos(angle) * radius, z + Math.sin(angle) * radius];
});

function outlineOf(box) {
  if (box.polygon) return box.polygon.map((p) => (Array.isArray(p) ? p : [p.x, p.z]));
  if (box.round) return ring((box.minX + box.maxX) / 2, (box.minZ + box.maxZ) / 2, (box.maxX - box.minX) / 2);
  return [[box.minX, box.minZ], [box.maxX, box.minZ], [box.maxX, box.maxZ], [box.minX, box.maxZ]];
}

const gapTo = (box, { x, z }) => Math.hypot(Math.max(box.minX - x, 0, x - box.maxX), Math.max(box.minZ - z, 0, z - box.maxZ));

export function createPlacementView(context, { spawns = () => ({}), ignoreOverlaps = [] } = {}) {
  const { t, render: { scene } } = context;
  let shown = false;
  let group = null;
  let panel = null;
  let selected = null; // 選んだ問題の key
  let overlapIssues = [];
  let clock = 0;
  let scanTimer = null;

  const roomId = () => context.player?.rooms.currentId() ?? null;

  // 今いる部屋の座席・到着地点・接近位置のうち、立つ場所が塞がっているもの
  function placement() {
    const { player } = context;
    const id = roomId();
    const room = id === null ? null : player.rooms.current();
    if (!room) return { checked: [], skipped: [], warnings: [] };
    // 身体（柔らかい判定）は動くため、配置の問題としない
    const colliders = player.colliders().filter((box) => box.mode !== 'soft');
    return auditPlacements({
      rooms: [[id, Object.create(room, { colliders: { value: colliders } })]],
      seatsByRoom: { [id]: player.seats() },
      spawnsByRoom: spawns(),
      interactables: context.registry('interactable').entries()
    });
  }

  // 今いる部屋の、ちらつく面・遮られた看板・宙に浮いた物。{ issues, ignored, unused }
  const overlaps = () => {
    const options = { skip: context.player?.group };
    return applyIgnores(roomId(), [...findOverlaps(scene, options), ...findFloating(scene, options)], ignoreOverlaps);
  };

  const operations = () => context.player?.interaction?.inspect() ?? [];

  function issues() {
    const { position } = context.player;
    const list = placement().warnings.map(({ targetId, kind, position: at }) =>
      ({ key: `${kind}:${targetId}`, text: t(`metaroom.debug.placement.${kind}`), name: targetId, at }));
    for (const { id, action, point, distance, state, blocker, error } of operations()) {
      if (!BLOCKED.includes(state) || (!error && !(distance <= ACTION_RANGE))) continue;
      list.push({
        key: `${state}:${id}:${action?.key ?? action?.verb ?? ''}`, text: t(`metaroom.debug.placement.${state}`),
        name: [action?.name || id, action?.verb, blocker?.id && `← ${blocker.id}`, error?.message].filter(Boolean).join(' '),
        at: point?.toArray()
      });
    }
    for (const { kind, at, what } of overlapIssues)
      list.push({ key: `${kind}:${at}`, text: t(`metaroom.debug.placement.${kind}`), name: what.join(' / '), at });
    for (const issue of list)
      issue.distance = issue.at ? Math.hypot(...issue.at.map((v, i) => v - position.getComponent(i))) : Infinity;
    return list.sort((a, b) => a.distance - b.distance);
  }

  function draw(list) {
    const { position } = context.player;
    const solid = createLines(); // 物に隠れる線
    const over = createLines(); // 手前に重ねる線
    for (const box of context.player.colliders())
      if (gapTo(box, position) < RANGE) solid.collider(box, box.mode === 'soft' ? COLORS.soft : COLORS.collider, position.y);
    for (const { x, seatY, wz, approachYaw, faceYaw = 0 } of context.player.seats()) {
      if (Math.hypot(x - position.x, wz - position.z) > RANGE) continue;
      const yaw = approachYaw ?? faceYaw;
      over.circle(x, seatY + 0.02, wz, 0.18, COLORS.seat);
      over.line([x, seatY + 0.02, wz], [x + Math.sin(yaw) * 0.45, seatY + 0.02, wz + Math.cos(yaw) * 0.45], COLORS.seat);
    }
    for (const { point, distance, state, blocker } of operations()) {
      if (!point || distance > ACTION_RANGE) continue;
      const color = BLOCKED.includes(state) ? COLORS.blocked : COLORS[state] ?? COLORS.idle;
      over.cross(point.toArray(), 0.08, color);
      if (blocker) over.collider(blocker, COLORS.blocked, position.y);
    }
    for (const { key, at } of list) {
      if (!at) continue;
      const color = key === selected ? COLORS.selected : COLORS.issue;
      over.cross(at, 0.12, color);
      over.line(at, [at[0], at[1] + (key === selected ? 4 : 1.2), at[2]], color);
    }
    [solid, over].forEach(({ positions, colors }, i) => {
      const { geometry } = group.children[i];
      geometry.dispose();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    });
  }

  function list(found) {
    const summary = panel.querySelector('.debug-placement-summary');
    summary.textContent = t('metaroom.debug.placement.count', { count: found.length });
    const rows = found.slice(0, LIST_LIMIT).map(({ key, text, name, distance }) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.classList.toggle('selected', key === selected);
      row.textContent = `${Number.isFinite(distance) ? `${distance.toFixed(1)} m ` : ''}${text}: ${name}`;
      row.addEventListener('click', () => { selected = key === selected ? null : key; refresh(); });
      return row;
    });
    panel.querySelector('.debug-placement-list').replaceChildren(...rows);
  }

  function refresh() {
    if (!shown || !context.player) return;
    const found = issues();
    draw(found);
    list(found);
    context.invalidate();
  }

  function scan() {
    scanTimer = null;
    if (!shown || !context.player) return;
    overlapIssues = overlaps().issues;
    refresh();
  }
  const scanLater = () => {
    clearTimeout(scanTimer);
    overlapIssues = [];
    scanTimer = setTimeout(scan, SETTLE_MS);
  };

  function open() {
    group = new THREE.Group();
    group.name = 'placement-view';
    for (const depthTest of [true, false]) {
      const lines = new THREE.LineSegments(new THREE.BufferGeometry(),
        new THREE.LineBasicMaterial({ vertexColors: true, depthTest, transparent: true, opacity: depthTest ? 0.6 : 1, toneMapped: false }));
      lines.frustumCulled = false;
      lines.renderOrder = depthTest ? 0 : 999;
      lines.raycast = () => {}; // 物を指す操作の邪魔をしない
      group.add(lines);
    }
    scene.add(group);
    panel = document.createElement('div');
    panel.className = 'debug-placement';
    const bar = document.createElement('div');
    bar.className = 'debug-panel-bar';
    const summary = document.createElement('span');
    summary.className = 'debug-placement-summary';
    const button = (label, run) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.textContent = t(label);
      element.addEventListener('click', run);
      return element;
    };
    bar.append(summary, button('metaroom.debug.placement.rescan', scan), button('metaroom.debug.close', () => setShown(false)));
    const rows = document.createElement('div');
    rows.className = 'debug-placement-list';
    panel.append(bar, rows);
    for (const type of ['pointerdown', 'wheel', 'touchstart', 'keydown'])
      panel.addEventListener(type, (event) => event.stopPropagation());
    document.body.append(panel);
  }

  function close() {
    clearTimeout(scanTimer);
    for (const { geometry, material } of group.children) { geometry.dispose(); material.dispose(); }
    group.removeFromParent();
    panel.remove();
    group = panel = selected = null;
    overlapIssues = [];
    context.invalidate();
  }

  function setShown(value) {
    if (shown === Boolean(value)) return;
    shown = Boolean(value);
    if (!shown) { close(); return; }
    open();
    refresh();
    scanLater();
  }

  context.hooks.on('room:enter', () => { if (shown) { selected = null; scanLater(); } });
  context.hooks.on('simulation:tick', (dt) => {
    clock += dt;
    if (clock < REFRESH_SECONDS) return;
    clock = 0;
    refresh();
  }, { active: () => shown });
  context.onDispose(() => setShown(false));

  return { get shown() { return shown; }, setShown, placement, overlaps, operations, issues };
}
