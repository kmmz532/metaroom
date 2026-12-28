// サンプルの本番ビルドを配信し、インストール済みのChromeで開いて操作する。計測（measure-sample-browser.mjs）と起動確認（verify-sample-browser.mjs）で使う。
import { preview } from 'vite';
import { withChrome } from './chrome.mjs';

export { wait, withChrome } from './chrome.mjs';
// 場所を移るメニューの並び
export const ROOMS = ['garden', 'room', 'ai-test-room', 'code-lab', 'fambia-factory', 'night-hotel', 'which-shoji'];

// run({ send, evaluate, until, enter, errors }) を呼び、終わればChromeと配信を止める。
// errors には、ページで捕捉されなかった例外と console.error の内容が入る。timeout は until が待つ時間の上限（ms）。
// failFast が true なら、エラーが出た時点で待つことをやめる
// server を渡すと、ビルドの代わりにその配信（Viteの開発サーバーなど）を開く
export async function withSample({ outDir, query, plugins = [], server: given, ...options }, run) {
  const server = given ?? await preview({ configFile: false, plugins, build: { outDir }, preview: { host: 'localhost', port: 0 } });
  try {
    await withChrome({ url: `http://localhost:${server.httpServer.address().port}/?${query}`, ...options }, async (page) => {
      await page.until('起動', () => Boolean(globalThis.metaroomSample?.player) &&
        Object.values(globalThis.metaroomSample.performance.data().places).some((place) => place.calls?.max > 0));
      const goTo = (room) => page.evaluate((index) => {
        const { host } = globalThis.metaroomSample;
        const [menu] = host.hooks.applyFilters('menu:items', [{ icon: 'video' }]);
        menu.children()[index].run();
      }, ROOMS.indexOf(room));
      // 場所へ移り、その場所を frames 回描くまで待つ。GPUのない環境では時間がかかるため、決まった時間ではなく描画で判断する
      const enter = async (room, frames = 3) => {
        await goTo(room);
        await page.until(`${room} への移動`, (name) => {
          const { player, performance: monitor } = globalThis.metaroomSample;
          if (!player.rooms.currentId()?.startsWith(name)) return false;
          monitor.reset(); // 移動の後に計測を消し、その場所で描いたフレームだけを数える
          return true;
        }, room);
        await page.until(`${room} の描画`, (name, count) => {
          const app = globalThis.metaroomSample;
          app.invalidate?.();
          return Object.entries(app.performance.data().places).some(([id, place]) => id.startsWith(name) && place.frames >= count && place.calls?.max > 0);
        }, room, frames);
      };
      await run({ ...page, goTo, enter });
    });
  } finally {
    await server.close();
  }
}
