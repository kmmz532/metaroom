// サンプルの本番ビルドが起動し、すべての場所へ移動して描画でき、エラーが出ないことをChromeで確認する。
//   npm run sample:verify [ビルドの場所（既定 dist-sample）]
import { resolve } from 'node:path';
import { ROOMS, wait, withSample } from './sample-browser.mjs';

const FRAMES = 3; // 場所ごとに、描画できたとみなすフレーム数

// GPUのない環境ではシェーダーの準備に時間がかかるため、待つ時間を長くする
await withSample({ outDir: resolve(process.argv[2] ?? 'dist-sample'), query: 'debug&noavatar', timeout: 90000, failFast: true }, async ({ evaluate, until, goTo, errors }) => {
  console.log('起動');
  for (const room of ROOMS) {
    await goTo(room);
    // 移動の後に計測を消し、その場所で描いたフレームだけを数える
    await until(`${room} への移動`, (name) => {
      const { player, performance: monitor } = globalThis.metaroomSample;
      if (!player.rooms.currentId()?.startsWith(name)) return false;
      monitor.reset();
      return true;
    }, room);
    await until(`${room} の描画`, (name, frames) => {
      const app = globalThis.metaroomSample;
      app.invalidate?.();
      return Object.entries(app.performance.data().places).some(([id, place]) => id.startsWith(name) && place.frames >= frames && place.calls?.max > 0);
    }, room, FRAMES);
    // active を宣言しない毎フレームの処理は、静止中も描画を止めなくする
    const undeclared = await evaluate(() => globalThis.metaroomSample.rendering.activeHookDetails.filter(({ legacy }) => legacy).map(({ owner, name }) => `${owner}:${name}`));
    if (undeclared.length) throw new Error(`${room} に active のない毎フレームの処理があります: ${undeclared.join(', ')}`);
    console.log(room);
  }
  await wait(500);
  if (errors.length) throw new Error(`ページのエラー ${errors.length}件\n${[...new Set(errors)].join('\n')}`);
});
console.log('すべての場所を表示できました');
