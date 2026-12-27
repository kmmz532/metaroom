// サンプルで、WebGL Contextの喪失と復帰、撮影、VRの開始と終了を行い、表示と操作が元に戻ることを確かめる。
//   npm run sample:build
//   npm run sample:recovery -- [ビルド先] [部屋...]
// VRは模擬の機器で行う。ヘッドセットでの見え方と操作は、実機で確認する。
import assert from 'node:assert/strict';
import { ROOMS, wait, withSample } from './sample-browser.mjs';
import { connectHeadset } from './vr-headset.mjs';

const [outDir = 'dist-sample', ...names] = process.argv.slice(2);
const rooms = names.length ? names : ['garden', 'room', 'night-hotel'];
for (const name of rooms) if (!ROOMS.includes(name)) throw new Error(`部屋がありません: ${name}`);

// ページの中で使う関数を用意する
function install() {
  const app = globalThis.metaroomSample;
  const { renderer, player, host } = app;
  app.quality.set('standard'); // 自動では、負荷によって解像度が変わる
  const test = (globalThis.recovery = { photos: [], frames: 0 });
  host.hooks.on('frame', () => test.frames++, { active: () => false });
  // 画面を縮めた画素（RGB）。アニメーションによる細かい違いを除いて比べる
  const small = Object.assign(document.createElement('canvas'), { width: 16, height: 9 });
  const context = small.getContext('2d', { willReadFrequently: true });
  test.pixels = (source) => {
    context.clearRect(0, 0, 16, 9);
    context.drawImage(source, 0, 0, 16, 9);
    return [...context.getImageData(0, 0, 16, 9).data].filter((_, index) => index % 4 !== 3);
  };
  test.look = () => {
    player.render();
    return test.pixels(renderer.domElement);
  };
  // 撮影した画像は、保存せずに控える
  HTMLAnchorElement.prototype.click = function () {
    test.photos.push(fetch(this.href).then((response) => response.blob()).then(createImageBitmap));
  };
  test.state = () => {
    const size = renderer.getSize({ set(x, y) { return [x, y]; } });
    const { camera } = app;
    return {
      size, ratio: renderer.getPixelRatio(), window: [innerWidth, innerHeight], fov: camera.fov, zoom: camera.zoom,
      aspect: camera.aspect, mode: player.view.state.mode, avatar: player.avatar.root?.visible,
      heading: Math.atan2(-camera.matrixWorld.elements[8], -camera.matrixWorld.elements[10]),
      reasons: app.rendering.activeReasons, hooks: app.rendering.activeHookDetails.map(({ owner, name }) => `${owner}:${name}`).sort()
    };
  };

  // ページを隠した状態・見える状態にする。隠すと描画が止まる
  test.hide = (hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
    document.dispatchEvent(new Event('visibilitychange'));
  };
}

const difference = (a, b) => a.reduce((sum, value, index) => sum + Math.abs(value - b[index]), 0) / a.length / 255;
const LIMIT = 0.03; // 元の画面との差の上限（0〜1）
const LOSSES = 5;
const GROWTH_LIMIT = 0.6; // MB。修正前は約1〜2 MB
const spread = (pixels) => Math.max(...pixels) - Math.min(...pixels);

await withSample({ outDir, query: 'debug&noavatar', timeout: 90000, failFast: true, size: [480, 270] }, async ({ send, evaluate, until, enter, errors }) => {
  await evaluate(install);
  await evaluate(connectHeadset);
  const look = () => evaluate(() => globalThis.recovery.look());
  const state = () => evaluate(() => globalThis.recovery.state());
  const ready = () => until('描画の準備', () => !globalThis.metaroomSample.isPreparing());
  const drawn = async (count = 5) => {
    const from = await evaluate(() => globalThis.recovery.frames);
    await until('描画', (end) => { globalThis.metaroomSample.invalidate(); return globalThis.recovery.frames >= end; }, from + count);
  };
  const shoot = async () => {
    const count = await evaluate(() => {
      const { photos } = globalThis.recovery;
      photos.length = 0;
      globalThis.metaroomSample.player.photo.take();
      return photos.length;
    });
    assert.equal(count, 0);
  };
  const photo = () => evaluate(async () => {
    const image = await globalThis.recovery.photos[0];
    return { size: [image.width, image.height], canvas: [globalThis.metaroomSample.renderer.domElement.width, globalThis.metaroomSample.renderer.domElement.height], pixels: globalThis.recovery.pixels(image) };
  });
  const taken = () => until('撮影', () => globalThis.recovery.photos.length > 0);

  for (const room of rooms) {
    await enter(room);
    await ready();
    await drawn();
    // 素材が届いて画面が変わらなくなってから比べる
    let before = await look();
    for (let quiet = 0, i = 0; quiet < 3 && i < 40; i++) {
      await wait(400);
      const next = await look();
      quiet = difference(before, next) < 0.002 ? quiet + 1 : 0;
      before = next;
    }
    const beforeState = await state();
    assert.ok(spread(before) > 20, `${room}: 比べる画面が一様です`);
    const same = async (label) => {
      // 灯りの揺れなどの動きで一時的に違うことがあるため、続けて比べる
      let amount = 1;
      for (let i = 0; i < 10 && amount >= LIMIT; i++) {
        if (i) await wait(200);
        amount = Math.min(amount, difference(before, await look()));
      }
      assert.ok(amount < LIMIT, `${room}: ${label}の画面が元と違います（差 ${amount.toFixed(3)}）`);
      return amount;
    };
    // もう一度描いただけの差。動く物による違いの目安になる
    const noise = await same('続けて描いた後');

    // ---- 撮影 ----
    await evaluate(() => globalThis.metaroomSample.player.photo.toggle());
    await drawn();
    await shoot();
    await taken();
    const picture = await photo();
    assert.deepEqual(picture.size, picture.canvas, `${room}: 写真の大きさが画面と違います`);
    assert.ok(spread(picture.pixels) > 20, `${room}: 写真に何も写っていません`);
    await evaluate(() => globalThis.metaroomSample.player.photo.toggle());
    await drawn();
    await same('撮影の後');

    // ---- Contextの喪失と復帰。2回目は撮影も試す ----
    const amounts = [];
    for (const attempt of [1, 2]) {
      await evaluate(() => {
        globalThis.recovery.context = globalThis.metaroomSample.renderer.getContext().getExtension('WEBGL_lose_context');
        globalThis.recovery.context.loseContext();
      });
      await until('Contextの喪失', () => globalThis.metaroomSample.renderer.getContext().isContextLost() && !globalThis.metaroomSample.rendering.running);
      const stopped = await evaluate(() => globalThis.recovery.frames);
      if (attempt === 2) await shoot();
      await wait(300);
      assert.equal(await evaluate(() => globalThis.recovery.frames), stopped, `${room}: Contextを失った間も描いています`);
      assert.equal(await evaluate(() => globalThis.recovery.photos.length), attempt === 2 ? 0 : 1, `${room}: 描画できない間に写真を保存しました`);
      await evaluate(() => globalThis.recovery.context.restoreContext());
      // 復帰は要求を送らずに待つ。自分から描画を再開しなければならない
      await until('復帰後の描画', (count) => globalThis.recovery.frames > count, stopped);
      await ready();
      await drawn();
      amounts.push(await same(`Context復帰（${attempt}回目）`));
      const calls = await evaluate(() => globalThis.metaroomSample.renderer.info.render.calls);
      assert.ok(calls > 0, `${room}: 復帰後に何も描いていません`);
      await evaluate(() => globalThis.metaroomSample.performance.reset());
      await drawn();
      assert.ok(await evaluate(() => Object.values(globalThis.metaroomSample.performance.data().places).some((place) => place.calls?.max > 0)), `${room}: 復帰後に描画回数を計測できません`);
      const after = await state();
      assert.deepEqual(after.hooks, beforeState.hooks, `${room}: Contextの復帰で、描画を続ける処理が変わりました`);
    }

    // ---- VR。描画が止まった状態から始め、間に画面の大きさが変わる ----
    await evaluate(() => globalThis.recovery.hide(true));
    assert.equal(await evaluate(() => globalThis.metaroomSample.rendering.running), false, `${room}: ページを隠しても描画が止まりません`);
    await evaluate(() => globalThis.metaroomSample.host.plugins.get('vr').enter());
    await evaluate(() => globalThis.recovery.hide(false));
    const start = await evaluate(() => [globalThis.recovery.frames, globalThis.vrHeadset.session.delivered]);
    await until('VRの描画', () => globalThis.vrHeadset.session.delivered > 10);
    const [frames, delivered] = await evaluate(() => [globalThis.recovery.frames, globalThis.vrHeadset.session.delivered]);
    assert.ok(Math.abs(frames - start[0] - (delivered - start[1])) <= 1, `${room}: VRの描画が ${delivered - start[1]} 回に対し ${frames - start[0]} 回です`);
    // ヘッドセットの表示中は、ページが隠れても描き続ける
    await evaluate(() => globalThis.recovery.hide(true));
    await until('ページを隠した後のVRの描画', (count) => globalThis.recovery.frames > count + 5, await evaluate(() => globalThis.recovery.frames));
    await evaluate(() => globalThis.recovery.hide(false));
    const inside = await state();
    assert.equal(inside.mode, 1, `${room}: VRで1人称になりません`);
    assert.notEqual(inside.avatar, true, `${room}: VRで自分のアバターが目の前に出ます`);
    const turned = Math.abs(Math.atan2(Math.sin(inside.heading - beforeState.heading), Math.cos(inside.heading - beforeState.heading)));
    assert.ok(turned < 0.1, `${room}: VRに入ると向きが変わります（${turned.toFixed(2)}）`);
    const vrPixels = await evaluate(() => new Promise((done) => {
      const off = globalThis.metaroomSample.host.hooks.on('frame', () => { off(); done(globalThis.recovery.pixels(globalThis.metaroomSample.renderer.domElement)); }, { active: () => false });
    }));
    assert.ok(spread(vrPixels) > 20, `${room}: VRの画面に何も映っていません`);
    await send('Emulation.setDeviceMetricsOverride', { width: 400, height: 300, deviceScaleFactor: 1, mobile: false });
    await wait(200);
    await evaluate(() => globalThis.metaroomSample.host.plugins.get('vr').exit());
    await drawn();
    const resized = await state();
    assert.deepEqual(resized.size, resized.window, `${room}: VRの後、画面の大きさに合っていません`);
    await send('Emulation.clearDeviceMetricsOverride');
    await until('画面の大きさの復元', (size) => innerWidth === size[0] && innerHeight === size[1], beforeState.window);
    await drawn();
    const after = await state();
    for (const key of ['size', 'ratio', 'fov', 'zoom', 'aspect', 'mode', 'avatar', 'hooks'])
      assert.deepEqual(after[key], beforeState[key], `${room}: VRの後、${key} が元に戻りません`);
    const last = await same('VRの後');
    console.log(`${room}: 合格（画面の差 通常 ${noise.toFixed(3)}、復帰後 ${amounts.map((v) => v.toFixed(3)).join('・')}、VRの後 ${last.toFixed(3)}）`);
  }
  // ---- 喪失と復帰をくり返しても、メモリが増え続けない ----
  const heap = async () => {
    await send('HeapProfiler.collectGarbage');
    return (await send('Runtime.getHeapUsage')).usedSize / 1e6;
  };
  const lose = async (count) => {
    for (let i = 0; i < count; i++) {
      await evaluate(() => globalThis.recovery.context.loseContext());
      await until('Contextの喪失', () => globalThis.metaroomSample.renderer.getContext().isContextLost());
      await wait(100);
      await evaluate(() => globalThis.recovery.context.restoreContext());
      await until('Contextの復帰', () => !globalThis.metaroomSample.renderer.getContext().isContextLost());
      await drawn(3);
      await ready();
    }
    return heap();
  };
  const [settled, repeated] = [await lose(2), await lose(LOSSES)];
  const growth = (repeated - settled) / LOSSES;
  assert.ok(growth < GROWTH_LIMIT, `Contextを失うたびに、メモリが ${growth.toFixed(2)} MB 増えます`);
  console.log(`Contextの喪失1回あたりのメモリの増加: ${growth.toFixed(2)} MB`);
  if (errors.length) throw new Error(`ページのエラー ${errors.length}件\n${[...new Set(errors)].join('\n')}`);
});
console.log('描画の復帰・撮影・VRの検査に合格しました');
