// サンプルの各部屋で、ちらつきの原因になる面の重なり、物に遮られた看板、宙に浮いた物を探す。
//   npm run sample:build
//   npm run sample:overlaps -- [ビルド先] [部屋...]
//     看板と、宙に浮いた物
//   npm run sample:overlaps -- --sources [部屋...]
//     面の重なり。ビルドせずに調べ、重なった物を作った行も出す
// 意図した重なりは sample/overlap-ignore.json に { room, at: [x, y, z], radius?, reason } を書いて除外する。
// at は報告された位置（部屋を置いた後のワールド座標）、radius は既定で 0.3 m。
// 同じ理由のものが並ぶ場所は、at の代わりに min・max で範囲を指定する。kind（'face'・'sign'）で種類を限定できる。該当のない行は「不要な除外」として報告する。
// 判定は src/world/overlap-check.js にあり、画面の「配置と操作の診断」と共用する。
import { createServer } from 'vite';
import { ROOMS, wait, withSample } from './sample-browser.mjs';

const args = process.argv.slice(2);
const traced = args.includes('--sources');
const [outDir, ...names] = traced ? [null, ...args.filter((arg) => arg !== '--sources')] : args.length ? args : ['dist-sample'];
const rooms = names.length ? names : ROOMS;

// 開発サーバー。メッシュを作った行を記録し、行が分からなくならないよう、描画のためにまとめる処理を止める
async function openSources() {
  const skipMerge = [
    [/src\/static-batch\.js$/, /(export function mergeStaticMeshes\([^)]*\) \{)/, '$1 return 0;'],
    [/src\/live-batch\.js$/, /(function\* steps\(\) \{)/, '$1 return;'],
    [/night-hotel\/render\.js$/, /(export function batchRoom\(group\) \{)/, '$1 return;'],
    [/night-hotel\/optimize\.js$/, /mergeScope\(scope, referenced\);/, '']
  ];
  const record = `import { Mesh } from 'three';
    const update = Mesh.prototype.updateMorphTargets;
    Mesh.prototype.updateMorphTargets = function () {
      this.madeAt = new Error().stack.split('\\n').map((line) => /((?:sample|extrapack|src)\\/[^?:]+|rooms\\/[^?:]+|plugins\\/[^?:]+)(?:\\?[^:]*)?:(\\d+):/.exec(line)).filter(Boolean)
        .slice(0, 4).map(([, file, line]) => file.split('/').slice(-2).join('/') + ':' + line).join(' < ');
      return update.call(this);
    };`;
  const server = await createServer({
    configFile: 'sample/vite.config.js', logLevel: 'error', server: { host: 'localhost', port: 0, hmr: false, watch: null },
    plugins: [{
      name: 'trace-meshes', enforce: 'pre',
      transform(code, id) {
        for (const [file, from, to] of skipMerge) if (file.test(id.split('?')[0])) {
          if (!from.test(code)) throw new Error(`${id}: まとめる処理が見つかりません`);
          return code.replace(from, to);
        }
      },
      transformIndexHtml: { order: 'pre', handler: () => [{ tag: 'script', attrs: { type: 'module' }, children: record, injectTo: 'head-prepend' }] }
    }]
  });
  return server.listen();
}

let total = 0;
await withSample({ outDir, server: traced ? await openSources() : undefined, query: 'debug&noavatar', timeout: 90000, size: [320, 180] }, async ({ evaluate, enter }) => {
  for (const room of rooms) {
    await enter(room);
    await wait(1500);
    const check = () => evaluate(() => metaroomSample.host.plugins.get('debug').placement.overlaps());
    const { issues: found, ignored, unused } = await check();
    // まとめた形では、密着して隠れた面を見分けられない。面の重なりは元の形で、看板と宙に浮いた物は公開する形で調べる
    let issues = found.filter(({ kind }) => (kind === 'face') === traced);
    if (!traced && issues.length) {
      // 動いている物がすれ違う間だけの重なりは、置き方の誤りではない。間を空けて調べ直し、変わらない物だけを残す
      await wait(700);
      const again = new Set((await check()).issues.map((issue) => JSON.stringify(issue)));
      issues = issues.filter((issue) => again.has(JSON.stringify(issue)));
    }
    total += issues.length;
    console.log(`${room}: ${issues.length}件（除外 ${ignored}件）`);
    for (const { kind, at, size, what } of issues)
      console.log(kind === 'face'
        ? `  面の重なり [${at}] ${size} m² ${what.join(' と ')}`
        : kind === 'float' ? `  宙に浮いた物 [${at}] ${size} m ${what.join('・')}`
        : `  遮られた看板 [${at}] ${Math.round(size * 100)}% ${what[0]} の前に ${what.slice(1).join('・')}`);
    // まとめた後は看板として数えない物があるため、除外の要否は元の形で判断する
    if (traced) for (const { at, min, max, reason } of unused) console.log(`  不要な除外 [${at ?? `${min} 〜 ${max}`}] ${reason}`);
  }
});
process.exit(total ? 1 : 0);
