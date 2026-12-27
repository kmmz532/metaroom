// サンプルの各部屋で、ちらつきの原因になる面の重なり、物に遮られた看板、宙に浮いた物を探す。
//   npm run sample:build
//   npm run sample:overlaps -- [ビルド先] [部屋...]
// 意図した重なりは sample/overlap-ignore.json に { room, at: [x, y, z], radius?, reason } を書いて除外する。
// at は報告された位置（部屋を置いた後のワールド座標）、radius は既定で 0.3 m。
// 同じ理由のものが並ぶ場所は、at の代わりに min・max で範囲を指定する。kind（'face'・'sign'）で種類を限定できる。該当のない行は「不要な除外」として報告する。
// 判定は src/world/overlap-check.js にあり、画面の「配置と操作の診断」と共用する。
import { ROOMS, wait, withSample } from './sample-browser.mjs';

const [outDir = 'dist-sample', ...names] = process.argv.slice(2);
const rooms = names.length ? names : ROOMS;

let total = 0;
await withSample({ outDir, query: 'debug&noavatar', timeout: 90000, size: [320, 180] }, async ({ evaluate, enter }) => {
  for (const room of rooms) {
    await enter(room);
    await wait(1500);
    const { issues, ignored, unused } = await evaluate(() => metaroomSample.host.plugins.get('debug').placement.overlaps());
    total += issues.length;
    console.log(`${room}: ${issues.length}件（除外 ${ignored}件）`);
    for (const { kind, at, size, what } of issues)
      console.log(kind === 'face'
        ? `  面の重なり [${at}] ${size} m² ${what.join(' と ')}`
        : kind === 'float' ? `  宙に浮いた物 [${at}] ${size} m ${what.join('・')}`
        : `  遮られた看板 [${at}] ${Math.round(size * 100)}% ${what[0]} の前に ${what.slice(1).join('・')}`);
    for (const { at, min, max, reason } of unused) console.log(`  不要な除外 [${at ?? `${min} 〜 ${max}`}] ${reason}`);
  }
});
process.exit(total ? 1 : 0);
