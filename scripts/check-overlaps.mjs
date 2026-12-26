// サンプルの各部屋で、ちらつきの原因になる面の重なりと、物に遮られた看板を探す。
//   npm run sample:build
//   npm run sample:overlaps -- [ビルド先] [部屋...]
// 意図した重なりは sample/overlap-ignore.json に { room, at: [x, y, z], radius?, reason } を書いて除外する。
// at は報告された位置（部屋を置いた後のワールド座標）、radius は既定で 0.3 m。
// 同じ理由のものが並ぶ場所は、at の代わりに min・max で範囲を指定する。kind（'face'・'sign'）で種類を限定できる。該当のない行は「不要な除外」として報告する。
// 軸に沿った箱と平面だけを調べる。曲面、斜めの物、インスタンス描画、動く物の途中の位置は対象外。
import { readFile } from 'node:fs/promises';
import { ROOMS, wait, withSample } from './sample-browser.mjs';
import { applyIgnores } from './overlap-ignore.mjs';

const [outDir = 'dist-sample', ...names] = process.argv.slice(2);
const rooms = names.length ? names : ROOMS;
const ignores = JSON.parse(await readFile(new URL('../sample/overlap-ignore.json', import.meta.url), 'utf8'));

// ページの中で実行する。[{ kind: 'face' | 'sign', at, size, what: [物, 物] }] を返す
function inspect() {
  const FACE_GAP = 0.0015; // 面どうしがこれより近ければ重なりとみなす（m）
  const MIN_SIDE = 0.02;
  const MIN_AREA = 0.02; // これより小さい重なりは報告しない（m²）
  const SIGN_VIEW = 0.5; // 看板の正面のこの範囲にある物を調べる（m）
  const SIGN_HIDDEN = 0.2; // 看板のこの割合を超えて隠れたら報告する
  const { scene, player } = metaroomSample;
  const Vector3 = scene.position.constructor;
  scene.updateMatrixWorld(true);
  const items = [];
  const signs = [];
  (function walk(object) {
    if (!object.visible || object.type.includes('Helper') || object === player.group) return;
    const { material, geometry } = object;
    if (object.isMesh && !object.isSkinnedMesh && !object.isInstancedMesh && geometry && !Array.isArray(material) &&
      material.visible !== false && !(material.transparent && material.opacity < 0.05)) {
      const e = object.matrixWorld.elements;
      const aligned = [0, 4, 8].every((i) => [e[i], e[i + 1], e[i + 2]].filter((v) => Math.abs(v) > 1e-4).length === 1);
      const flat = geometry.type === 'PlaneGeometry';
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox.clone().applyMatrix4(object.matrixWorld);
      const item = {
        object, flat, material,
        box: [...min.toArray(), ...max.toArray()],
        color: material.color?.getHexString?.() ?? '',
        label: `${object.name || geometry.type.replace('Geometry', '')}#${material.color?.getHexString?.() ?? ''}`
      };
      if (aligned && (flat || geometry.type === 'BoxGeometry')) items.push(item);
      const { width, height } = geometry.parameters ?? {};
      if (flat && material.map && width * height > 0.02 && width < 12) signs.push(item);
    }
    object.children.forEach(walk);
  })(scene);
  const found = [];
  const round = (v) => +v.toFixed(3);
  for (let axis = 0; axis < 3; axis++) {
    const [u, w] = [(axis + 1) % 3, (axis + 2) % 3];
    for (const side of [0, 3]) {
      if (axis === 1 && !side) continue; // 下向きの面は見えない
      const list = items.filter((m) => !m.flat || m.box[axis + 3] - m.box[axis] < 1e-4)
        .sort((a, b) => a.box[axis + side] - b.box[axis + side]);
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length && list[j].box[axis + side] - list[i].box[axis + side] < FACE_GAP; j++) {
          const [a, b] = [list[i], list[j]];
          if (a.material.polygonOffset || b.material.polygonOffset || a.material === b.material) continue;
          if (a.color === b.color && !a.material.map && !b.material.map) continue; // 同じ色なら見分けられない
          const span = (k) => [Math.max(a.box[k], b.box[k]), Math.min(a.box[k + 3], b.box[k + 3])];
          const [su, sw] = [span(u), span(w)];
          const [du, dw] = [su[1] - su[0], sw[1] - sw[0]];
          if (du < MIN_SIDE || dw < MIN_SIDE || du * dw < MIN_AREA) continue;
          const at = a.box[axis + side];
          const front = at + (side ? 0.004 : -0.004);
          // 別の物が密着して隠している面は見えない
          if (items.some((m) => m !== a && m !== b && m.box[axis] < front && m.box[axis + 3] > front &&
            [[u, su], [w, sw]].every(([k, s]) => m.box[k] <= s[0] + 0.01 && m.box[k + 3] >= s[1] - 0.01))) continue;
          const point = [];
          point[axis] = at;
          point[u] = (su[0] + su[1]) / 2;
          point[w] = (sw[0] + sw[1]) / 2;
          found.push({ kind: 'face', at: point.map(round), size: round(du * dw), what: [a.label, b.label] });
        }
    }
  }
  const [COLUMNS, ROWS] = [9, 5];
  for (const sign of signs) {
    const { width, height } = sign.object.geometry.parameters;
    const normal = new Vector3(0, 0, 1).transformDirection(sign.object.matrixWorld).toArray();
    const blockers = new Map();
    let hidden = 0;
    for (let i = 0; i < COLUMNS; i++)
      for (let j = 0; j < ROWS; j++) {
        const point = new Vector3(((i + 0.5) / COLUMNS - 0.5) * width, ((j + 0.5) / ROWS - 0.5) * height, 0)
          .applyMatrix4(sign.object.matrixWorld).toArray();
        const blocker = items.find((m) => {
          if (m === sign || (m.material.transparent && m.material.opacity < 0.6)) return false;
          let [near, far] = [0.0005, SIGN_VIEW];
          for (let k = 0; k < 3; k++) {
            if (Math.abs(normal[k]) < 1e-6) {
              if (point[k] < m.box[k] || point[k] > m.box[k + 3]) return false;
              continue;
            }
            const t = [(m.box[k] - point[k]) / normal[k], (m.box[k + 3] - point[k]) / normal[k]].sort((a, b) => a - b);
            near = Math.max(near, t[0]);
            far = Math.min(far, t[1]);
          }
          return near <= far;
        });
        if (!blocker) continue;
        hidden++;
        blockers.set(blocker.label, (blockers.get(blocker.label) ?? 0) + 1);
      }
    const share = hidden / (COLUMNS * ROWS);
    if (share <= SIGN_HIDDEN) continue;
    found.push({
      kind: 'sign', at: sign.object.getWorldPosition(new Vector3()).toArray().map(round), size: round(share),
      what: [sign.label, ...[...blockers].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([label]) => label)]
    });
  }
  return found.sort((a, b) => b.size - a.size);
}

let total = 0;
await withSample({ outDir, query: 'debug&noavatar', timeout: 90000, size: [320, 180] }, async ({ evaluate, enter }) => {
  for (const room of rooms) {
    await enter(room);
    await wait(1500);
    const { issues, ignored, unused } = applyIgnores(room, await evaluate(inspect), ignores);
    total += issues.length;
    console.log(`${room}: ${issues.length}件（除外 ${ignored}件）`);
    for (const { kind, at, size, what } of issues)
      console.log(kind === 'face'
        ? `  面の重なり [${at}] ${size} m² ${what.join(' と ')}`
        : `  遮られた看板 [${at}] ${Math.round(size * 100)}% ${what[0]} の前に ${what.slice(1).join('・')}`);
    for (const { at, min, max, reason } of unused) console.log(`  不要な除外 [${at ?? `${min} 〜 ${max}`}] ${reason}`);
  }
});
process.exit(total ? 1 : 0);
