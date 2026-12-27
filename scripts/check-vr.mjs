// 模擬のVR機器で、VR の中のメニュー・ダイアログ・画面の操作欄・手の動きを確かめる。
//   npm run sample:build
//   npm run sample:vr -- [--shots=画像の保存先] [ビルド先] [部屋...]
// 文字の読みやすさ、持ちやすさ、酔いやすさは、実機で確認する。
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOMS, wait, withSample } from './sample-browser.mjs';
import { connectHeadset } from './vr-headset.mjs';

const args = process.argv.slice(2);
const shots = args.find((arg) => arg.startsWith('--shots='))?.slice(8);
const [outDir = 'dist-sample', ...names] = args.filter((arg) => !arg.startsWith('--'));
const rooms = names.length ? names : ['garden', 'night-hotel'];
for (const name of rooms) if (!ROOMS.includes(name)) throw new Error(`部屋がありません: ${name}`);
if (shots) await mkdir(shots, { recursive: true });

const TRIGGER = 0, PRIMARY = 4, SECONDARY = 5;

function install() {
  const app = globalThis.metaroomSample;
  document.querySelector('.debug-panel')?.remove();
  app.quality.set('standard'); // 自動では、負荷によって解像度が変わる
  app.host.plugins.get('water')?.setQuality('low'); // マウスのないVR機器の、自動の画質と同じ
  const vr = app.host.plugins.get('vr');
  const { rig, page } = vr;
  const test = (globalThis.vrTest = { vr });
  // rig を基準にした点を、右手のレーザーで指す
  test.point = (point) => {
    const { pose } = globalThis.vrHeadset.hands.right;
    const [x, y, z] = [point.x - pose.position[0], point.y - pose.position[1], point.z - pose.position[2]];
    pose.yaw = Math.atan2(-x, -z);
    pose.pitch = Math.asin(y / Math.hypot(x, y, z));
  };
  // 部品の中央を、右手のレーザーで指す
  test.aim = (selector, [u, v]) => {
    const element = [...document.querySelectorAll(selector)].find((e) => e.checkVisibility({ visibilityProperty: true }) && e.getBoundingClientRect().width);
    if (!element) return null;
    element.scrollIntoView({ block: 'nearest' });
    const r = element.getBoundingClientRect();
    const panel = page.group.children[0];
    const point = rig.position.clone().set((r.left + r.width * u) / innerWidth - 0.5, 0.5 - (r.top + r.height * v) / innerHeight, 0);
    rig.worldToLocal(panel.localToWorld(point));
    test.point(point);
    // panel: パネルの位置。頭を追って動いている間は変わる
    return { name: element.textContent.trim().slice(0, 20) || element.className, on: element.contains(page.pointer.hovered()), panel: page.group.matrixWorld.elements.map((v) => v.toFixed(3)).join() };
  };
  test.shot = () => new Promise((done) => {
    const off = app.host.hooks.on('frame', () => { off(); done(app.renderer.domElement.toDataURL('image/jpeg', 0.9)); }, { active: () => false });
  });
}

await withSample({ outDir, query: 'debug&noavatar', timeout: 90000, failFast: true, size: [960, 540] }, async ({ evaluate, until, enter, errors }) => {
  await evaluate(connectHeadset);
  await evaluate(install);
  const frames = async (count = 4) => {
    const from = await evaluate(() => globalThis.vrHeadset.session.delivered);
    await until('VRの描画', (end) => globalThis.vrHeadset.session.delivered >= end, from + count);
  };
  const press = async (side, button) => {
    for (const pressed of [true, false]) {
      await evaluate((...values) => globalThis.vrHeadset.press(...values), side, button, pressed);
      await frames(3);
    }
  };
  const stick = async (side, x, y) => {
    await evaluate((name, ...values) => { globalThis.vrHeadset.hands[name].axes = [0, 0, ...values]; }, side, x, y);
    await frames(3);
  };
  const aim = async (selector, place = [0.5, 0.5]) => {
    // パネルが止まり、部品にレーザーが乗るまで狙い直す
    let last = null;
    for (let i = 0; i < 60; i++) {
      const found = await evaluate((...values) => globalThis.vrTest.aim(...values), selector, place);
      assert.ok(found, `${selector} が画面にありません`);
      if (found.on && found.panel === last) return found.name;
      last = found.panel;
      await frames(3);
    }
    throw new Error(`${selector} をレーザーで指せません`);
  };
  const shot = async (room, name) => {
    if (!shots) return;
    await wait(400);
    const image = await evaluate(() => globalThis.vrTest.shot());
    await writeFile(join(shots, `${room}-${name}.jpg`), Buffer.from(image.split(',')[1], 'base64'));
  };
  const state = () => evaluate(() => {
    const app = globalThis.metaroomSample;
    const { menu, modal } = app.app ?? app;
    const { group } = app.player;
    return { menu: menu?.state.open, depth: menu?.state.path.length, hover: menu?.state.hover, modal: modal?.isOpen(), at: [group.position.x, group.position.z], yaw: app.player.view.state.yaw };
  });

  for (const room of rooms) {
    await enter(room);
    await until('描画の準備', () => !globalThis.metaroomSample.isPreparing());
    await evaluate(() => {
      globalThis.vrHeadset.hands = {};
      globalThis.vrHeadset.connect('left', { position: [-0.22, 1.32, -0.45], pitch: 0.1 });
      globalThis.vrHeadset.connect('right', { position: [0.22, 1.32, -0.45], pitch: 0.1 });
    });
    await evaluate(() => globalThis.vrTest.vr.enter());
    await frames(10);
    await shot(room, '1-hud');

    // ---- 両目のカメラ。描画の後も、プレイヤーの位置にある ----
    const eyes = await evaluate(() => {
      const { renderer, player } = globalThis.metaroomSample;
      const { x, z } = player.group.position;
      return renderer.xr.getCamera().cameras.map(({ matrixWorld: { elements } }) => Math.hypot(elements[12] - x, elements[14] - z));
    });
    assert.ok(eyes.length === 2 && eyes.every((distance) => distance < 0.1), `${room}: 両目のカメラがプレイヤーの位置から ${eyes.map((v) => v.toFixed(1)).join('・')} m 離れています`);

    // ---- 手。コントローラーの位置に、アバターの手首が来る ----
    const gap = await evaluate(() => {
      const { player } = globalThis.metaroomSample;
      const { rig } = globalThis.vrTest.vr;
      const hand = player.poseContext().rig.rightHand;
      const wrist = hand.getWorldPosition(rig.position.clone());
      const [x, y, z] = globalThis.vrHeadset.hands.right.pose.position;
      return wrist.distanceTo(rig.localToWorld(rig.position.clone().set(x, y, z)));
    });
    assert.ok(gap < 0.12, `${room}: 手がコントローラーの位置に来ません（${gap.toFixed(2)} m）`);

    // ---- 円形のメニュー ----
    const before = await state();
    await press('left', PRIMARY);
    assert.equal((await state()).menu, true, `${room}: 左Xでメニューが開きません`);
    await stick('left', 0, -1);
    await stick('right', 1, 0);
    await wait(300);
    await shot(room, '2-menu');
    const inside = await state();
    assert.deepEqual(inside.at, before.at, `${room}: メニューを開いている間に歩きます`);
    assert.ok(Math.abs(inside.yaw - before.yaw) < 1e-6, `${room}: メニューを開いている間に向きが変わります`);
    assert.ok(inside.hover > 0, `${room}: スティックで項目を選べません`);
    await stick('left', 0, 0);
    await stick('right', 0, 0);
    assert.equal((await state()).hover, inside.hover, `${room}: スティックを戻すと、選んだ項目が外れます`);
    await press('right', SECONDARY);
    assert.equal((await state()).menu, false, `${room}: 右Bでメニューが閉じません`);
    // 設定の項目の向きへ倒し、倒したままトリガーで決定する
    await press('left', PRIMARY);
    const place = await evaluate(() => {
      const items = [...document.querySelectorAll('.radial-item')];
      const angle = (items.findIndex((item) => item.querySelector('.fa-gear')) / items.length) * Math.PI * 2;
      return [Math.sin(angle), -Math.cos(angle)];
    });
    await stick('right', ...place);
    await wait(200);
    await press('right', TRIGGER);
    await stick('right', 0, 0);
    assert.deepEqual(await state().then(({ menu, modal }) => [menu, modal]), [false, true], `${room}: メニューから設定を開けません`);

    // ---- ダイアログ。レーザーで押す・引く、スティックでスクロールする ----
    await aim('dialog[open] .settings > nav button'); // 前に開いた節を覚えているため、最初の節に揃える
    await press('right', TRIGGER);
    await shot(room, '3-settings');
    const range = 'dialog[open] input[type=range]';
    const value = () => evaluate((selector) => Number(document.querySelector(selector).value), range);
    const start = await value();
    await aim(range, [0.3, 0.5]);
    await evaluate((button) => globalThis.vrHeadset.press('right', button, true), TRIGGER);
    await frames(3);
    const low = await value();
    await aim(range, [0.8, 0.5]);
    await evaluate((button) => globalThis.vrHeadset.press('right', button, false), TRIGGER);
    await frames(3);
    const high = await value();
    assert.ok(high > low, `${room}: 数値を引いて変えられません（${low} → ${high}）`);
    await evaluate((selector, before) => {
      const input = document.querySelector(selector);
      input.value = before;
      for (const type of ['input', 'change']) input.dispatchEvent(new Event(type, { bubbles: true }));
    }, range, start);
    const scrolled = () => evaluate(() => Math.max(...[...document.querySelectorAll('dialog[open], dialog[open] *')].map((element) => element.scrollTop)));
    const top = await scrolled();
    await stick('right', 0, 1);
    await frames(10);
    await stick('right', 0, 0);
    assert.ok((await scrolled()) > top, `${room}: スティックでスクロールできません`);
    const tab = 'dialog[open] button[aria-current="false"]';
    const title = await aim(tab);
    await shot(room, '4-laser');
    await press('right', TRIGGER);
    assert.equal(await evaluate(() => document.querySelector('dialog[open] button[aria-current="true"]').textContent.trim()), title, `${room}: レーザーで設定の節を選べません`);
    await press('right', SECONDARY);
    assert.equal((await state()).modal, false, `${room}: 右Bでダイアログが閉じません`);

    // ---- 歩く・回る。頭を回した向きへ進む ----
    const from = await state();
    await evaluate(() => { globalThis.vrHeadset.head.yaw = 0.5; });
    await frames(3);
    await stick('left', 0, -1);
    await frames(12);
    await stick('left', 0, 0);
    const to = await state();
    const heading = Math.atan2(to.at[0] - from.at[0], to.at[1] - from.at[1]);
    const turned = Math.atan2(Math.sin(heading - from.yaw - 0.5), Math.cos(heading - from.yaw - 0.5));
    assert.ok(Math.hypot(to.at[0] - from.at[0], to.at[1] - from.at[1]) > 0.1, `${room}: 左スティックで歩けません`);
    assert.ok(Math.abs(turned) < 0.1, `${room}: 頭を向けた方へ歩きません（差 ${turned.toFixed(2)}）`);
    await evaluate(() => { globalThis.vrHeadset.head.yaw = 0; });
    await frames(3);
    await stick('right', 1, 0);
    await stick('right', 0, 0);
    const snap = (await state()).yaw - from.yaw;
    assert.ok(Math.abs(Math.atan2(Math.sin(snap + Math.PI / 6), Math.cos(snap + Math.PI / 6))) < 0.02, `${room}: 右スティックで30°回りません（${snap.toFixed(2)}）`);
    await shot(room, '5-turn');

    // ---- 頭上の名札と吹き出し。3Dの位置に出す ----
    await evaluate(() => {
      const app = globalThis.metaroomSample;
      const { bubbles } = app.host.plugins.get('chat');
      const at = app.player.group.position.clone();
      const { yaw } = app.player.view.state;
      at.x += Math.sin(yaw) * 2.5;
      at.z += Math.cos(yaw) * 2.5;
      at.y += 1.9;
      const getPosition = (out) => out.copy(at);
      bubbles.setName('vr-check', '案内係', getPosition);
      bubbles.show('vr-check', 'ようこそ。ごゆっくりどうぞ。', getPosition);
      globalThis.vrTest.at = at;
    });
    await frames(6);
    const label = await evaluate(() => {
      const [sprite] = globalThis.vrTest.vr.labels.sprites().filter(({ visible }) => visible);
      const canvas = sprite?.material.map?.image;
      const pixels = canvas && [...canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data].filter((v, i) => i % 4 === 3 && v > 100).length;
      return sprite && { gap: sprite.position.distanceTo(globalThis.vrTest.at), pixels, height: sprite.scale.y };
    });
    assert.ok(label && label.gap < 1e-6 && label.pixels > 1000 && label.height > 0.05, `${room}: 吹き出しが3Dの位置に出ません（${JSON.stringify(label)}）`);
    await shot(room, '6-label');
    await evaluate(() => globalThis.metaroomSample.host.plugins.get('chat').bubbles.remove('vr-check'));
    await frames(4);
    assert.equal(await evaluate(() => globalThis.vrTest.vr.labels.sprites().length), 0, `${room}: 消した吹き出しが残ります`);

    // ---- 空中の表示面のボタン。レーザーで指してトリガーで押す ----
    await evaluate(() => {
      const app = globalThis.metaroomSample;
      const { x, y, z } = globalThis.vrTest.at;
      const surface = app.host.plugins.get('screen').createSurface({
        group: app.scene, hooks: app.host.hooks, position: [x, y - 0.5, z], rotationY: app.player.view.state.yaw + Math.PI, width: 1, height: 0.6
      });
      globalThis.vrTest.clicks = 0;
      surface.setContent({ elements: [{ type: 'button', label: '押す', onClick: () => { globalThis.vrTest.clicks++; } }] });
      globalThis.vrTest.surface = surface;
      const point = globalThis.vrTest.vr.rig.worldToLocal(surface.panel.localToWorld(globalThis.vrTest.at.clone().set(0, 0.25, 0)));
      globalThis.vrTest.point(point);
    });
    await frames(6);
    await shot(room, '7-surface');
    await press('right', TRIGGER);
    assert.equal(await evaluate(() => globalThis.vrTest.clicks), 1, `${room}: 表示面のボタンを1回だけ押せません`);
    await evaluate(() => { globalThis.vrTest.surface.dispose(); });

    // ---- ホテルの持ち物欄。レーザーで選び、懐中電灯がコントローラーの向きを照らす ----
    if (room === 'night-hotel') {
      await evaluate(() => {
        globalThis.vrTest.beam = () => {
          let light = null;
          globalThis.metaroomSample.scene.traverse((object) => { if (object.isSpotLight && object.intensity > 0 && object.visible) light ??= object; });
          return light && light.target.position.clone().sub(light.position).normalize().toArray();
        };
      });
      const lit = () => evaluate(() => globalThis.vrTest.beam());
      const use = async (on) => {
        await aim('.night-hotel-slot');
        await press('right', TRIGGER);
        await until(on ? '点灯' : '消灯', (want) => Boolean(globalThis.vrTest.beam()) === want, on);
      };
      if (await lit()) await use(false);
      await use(true);
      await evaluate(() => Object.assign(globalThis.vrHeadset.hands.right.pose, { yaw: 0.5, pitch: -0.2 }));
      await frames(6);
      const beam = await lit();
      const hand = await evaluate(() => globalThis.metaroomSample.player.handDirection.toArray());
      assert.ok(beam.reduce((sum, v, i) => sum + v * hand[i], 0) > 0.999, `懐中電灯がコントローラーの向きを照らしません（${beam} / ${hand}）`);
      await shot(room, '8-light');
    }

    const { draws, cost } = await evaluate(() => globalThis.vrTest.vr.page.stats);
    await evaluate(() => globalThis.vrTest.vr.exit());
    assert.deepEqual(await evaluate(() => [document.documentElement.classList.contains('is-vr'), globalThis.vrTest.vr.page.group.parent, globalThis.metaroomSample.player.handDirection]), [false, null, null], `${room}: VRを終えた後に、VR用の状態が残ります`);
    console.log(`${room}: 合格（画面の描き写し ${draws}回、直近 ${cost.toFixed(1)} ms）`);
    await wait(300);
  }
  if (errors.length) throw new Error(`ページのエラー ${errors.length}件\n${[...new Set(errors)].join('\n')}`);
});
console.log('VRの操作の検査に合格しました');
