// サンプルの本番ビルドが起動し、すべての場所へ移動して描画でき、エラーが出ないことをChromeで確認する。
//   npm run sample:verify [ビルドの場所（既定 dist-sample）]
import { resolve } from 'node:path';
import { ROOMS, wait, withSample } from './sample-browser.mjs';

// GPUのない環境ではシェーダーの準備に時間がかかるため、待つ時間を長くする
await withSample({ outDir: resolve(process.argv[2] ?? 'dist-sample'), query: 'debug&noavatar', timeout: 90000, failFast: true }, async ({ evaluate, enter, errors }) => {
  console.log('起動');
  for (const room of ROOMS) {
    await enter(room);
    // active を宣言しない毎フレームの処理は、静止中も描画を止めなくする
    const undeclared = await evaluate(() => globalThis.metaroomSample.rendering.activeHookDetails.filter(({ legacy }) => legacy).map(({ owner, name }) => `${owner}:${name}`));
    if (undeclared.length) throw new Error(`${room} に active のない毎フレームの処理があります: ${undeclared.join(', ')}`);
    console.log(room);
  }
  await wait(500);
  if (errors.length) throw new Error(`ページのエラー ${errors.length}件\n${[...new Set(errors)].join('\n')}`);
});
console.log('すべての場所を表示できました');
