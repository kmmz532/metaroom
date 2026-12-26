// 標準プラグインの登録と停止を繰り返し、GPUの資源・画面の要素・イベント・タイマーが残らないことをChromeで確認する。
//   npm run plugins:verify [プラグインのid…（既定はすべて）]
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { withChrome } from './sample-browser.mjs';

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
const server = await createServer({
  configFile: path('../sample/vite.config.js'), root: path('../experiments/plugin-release'), logLevel: 'error',
  server: { host: 'localhost', port: 0, hmr: false, fs: { allow: [path('../..')] } }
});
await server.listen();
const failures = [];
try {
  await withChrome({ url: `http://localhost:${server.httpServer.address().port}/`, timeout: 60000 }, async ({ evaluate, until, errors }) => {
    await until('起動', () => Boolean(globalThis.pluginRelease?.ready()));
    const wanted = process.argv.slice(2);
    for (const id of wanted.length ? wanted : await evaluate(() => globalThis.pluginRelease.ids())) {
      errors.length = 0;
      const left = await evaluate((name) => globalThis.pluginRelease.check(name), id).catch((error) => ({ error: error.message }));
      if (errors.length) left.errors = [...new Set(errors)];
      if (Object.keys(left).length) failures.push(id);
      console.log(`${id}: ${Object.keys(left).length ? JSON.stringify(left) : '残りなし'}`);
    }
  });
} finally {
  await server.close();
}
if (failures.length) throw new Error(`停止後に資源が残るか、確認に失敗したプラグイン: ${failures.join('、')}`);
