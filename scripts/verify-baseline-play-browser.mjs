// Plays the standalone production build with real key, mouse and touch input.
// The debug handle only places the avatar at a start pose and reads the result.
import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { preview } from 'vite';

const { chromium } = await import(process.env.METAROOM_PLAYWRIGHT_MODULE ?? 'playwright');
const server = await preview({
  configFile: false,
  build: { outDir: resolve('dist-v2-baseline') },
  preview: { host: '127.0.0.1', port: 0, strictPort: true }
});
const url = `http://127.0.0.1:${server.httpServer.address().port}/?debug`;
const NORTH = Math.PI, SOUTH = 0, WEST = -Math.PI / 2;
const TIMEOUT = 60_000; // software WebGL is slow
let browser;
const errors = [];

async function open(options) {
  const context = await browser.newContext({ viewport: { width: 800, height: 500 }, ...options });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(url);
  await page.waitForFunction(() => Boolean(globalThis.baseline?.world), undefined, { timeout: TIMEOUT });
  return page;
}
const place = (page, position, yaw) => page.evaluate(([to, angle]) => {
  const { player, app } = globalThis.baseline;
  player.group.position.set(...to);
  player.group.rotation.y = angle;
  player.view.setYaw(angle);
  app.invalidate(); // a still scene is not drawn, so a direct change must request a frame
}, [position, yaw]);
const state = page => page.evaluate(() => {
  const { player, portals, door, world } = globalThis.baseline;
  const { x, y, z } = player.group.position;
  return { x, y, z, yaw: player.view.state.yaw, room: portals.room(), phase: player.sitState.phase,
    seat: player.sitState.seat?.label ?? null, open: door.state.open, count: door.state.count,
    crateZ: world.crate.mesh.position.z };
});
async function until(page, label, predicate, argument) {
  try { await page.waitForFunction(predicate, argument, { timeout: TIMEOUT }); }
  catch (error) { assert.fail(`${label}: ${error.message}\n${JSON.stringify(await state(page))}`); }
}
async function hold(page, key, label, predicate, argument) {
  await page.keyboard.down(key);
  try { await until(page, label, predicate, argument); }
  finally { await page.keyboard.up(key); }
}
const frames = (page, count = 20) => page.evaluate(n => new Promise(done => {
  const next = () => n-- > 0 ? requestAnimationFrame(next) : done();
  next();
}), count);
const prompt = async page => {
  await frames(page);
  const button = page.locator('#btn-action');
  return await button.isVisible() ? button.innerText() : '';
};
const showsPrompt = (page, name) => until(page, `prompt ${name}`, wanted => {
  const button = document.querySelector('#btn-action');
  return button.checkVisibility() && button.textContent.includes(wanted);
}, name);
async function sitAndStand(page, seat) {
  await page.keyboard.press('KeyX');
  await until(page, `sit on ${seat}`, () => globalThis.baseline.player.sitState.phase === 'seated');
  assert.equal((await state(page)).seat, seat);
  await page.keyboard.press('KeyX');
  await until(page, `stand up from ${seat}`, () => !globalThis.baseline.player.sitState.active);
}

async function floors(page) {
  await place(page, [3.3, 0, 5.4], NORTH);
  await hold(page, 'KeyW', 'climb the stairs', () => {
    const { y, z } = globalThis.baseline.player.group.position;
    return Math.abs(y - 3) < .02 && z < -2.2;
  });
  await page.evaluate(yaw => globalThis.baseline.player.view.setYaw(yaw), WEST);
  await hold(page, 'KeyW', 'cross the upper floor', () => globalThis.baseline.player.group.position.x < -1.8);
  assert.ok(Math.abs((await state(page)).y - 3) < .02);
  await sitAndStand(page, 'upper-seat');
  assert.ok(Math.abs((await state(page)).y - 3) < .02, 'Standing up must keep the upper floor');
  await place(page, [3.3, 3, -1.5], SOUTH);
  await hold(page, 'KeyW', 'descend the stairs', () => {
    const { y, z } = globalThis.baseline.player.group.position;
    return Math.abs(y) < .02 && z > 5;
  });
  await place(page, [-2, 0, -2.3], NORTH);
  await sitAndStand(page, 'ground-seat');
  assert.ok(Math.abs((await state(page)).y) < .02, 'Standing up must keep the ground floor');
  console.log('PASS A1: stairs up and down, and the seat on the current floor');
}

async function interactions(page) {
  await place(page, [-5, 0, 2], SOUTH);
  assert.doesNotMatch(await prompt(page), /Board/, 'A far board must not be offered');
  await place(page, [-5, 0, 4.7], SOUTH);
  await showsPrompt(page, 'Board');
  await place(page, [-.55, 0, 2], -WEST);
  assert.doesNotMatch(await prompt(page), /Switch/, 'A switch behind the wall must not be offered');
  let before = await state(page);
  await page.keyboard.press('KeyE');
  await frames(page);
  assert.equal((await state(page)).count, before.count);
  await place(page, [.95, 0, 2], WEST);
  await showsPrompt(page, 'Switch');
  await page.keyboard.press('KeyE');
  await until(page, 'toggle by key', count => globalThis.baseline.door.state.count === count, before.count + 1);

  before = await state(page);
  await place(page, [5, 0, 1.7], SOUTH);
  await showsPrompt(page, 'Crate');
  await page.keyboard.press('KeyE');
  await until(page, 'approach and move the crate',
    z => Math.abs(globalThis.baseline.world.crate.mesh.position.z - z) > 1, before.crateZ);
  assert.ok((await state(page)).z > 1.9, 'The avatar must walk before the action');
  console.log('PASS A2: prompts follow distance and occlusion; key input runs them and approaches first');
}

async function touch(page) {
  await place(page, [-5, 0, 4.7], SOUTH);
  await showsPrompt(page, 'Board');
  const { count } = await state(page);
  await page.locator('#btn-action').tap();
  await until(page, 'toggle by touch', wanted => globalThis.baseline.door.state.count === wanted, count + 1);
  console.log('PASS A2: touch runs the offered action once (emulated touch)');
}

async function travel(page) {
  // The fixture uses the real hover-revealed desktop toolbar.
  const menu = async (id, clickCount = 1) => {
    await page.mouse.move(400, 1);
    await page.getByRole('button', { name: id, exact: true }).click({ clickCount, timeout: 10_000 });
  };
  const inRoom = id => until(page, `arrive at ${id}`, room => globalThis.baseline.portals.room() === room &&
    !globalThis.baseline.portals.isUsing(), id);
  const arrival = async () => {
    const { x, y, z, yaw, room } = await state(page);
    return { room, pose: [x, y, z, Math.cos(yaw), Math.sin(yaw)].map(value => +value.toFixed(2) + 0) };
  };
  const enterPortal = async presses => {
    await place(page, [5, 0, -4.6], NORTH);
    await showsPrompt(page, 'annex');
    for (let i = 0; i < presses; i++) await page.keyboard.press('KeyE');
    await inRoom('annex');
  };
  // On a slow machine a late press lands after the arrival and starts walking to
  // the door, so the arrival itself is measured with a single press.
  await enterPortal(5);
  await menu('lab');
  await inRoom('lab');
  await page.mouse.move(400, 300);
  await enterPortal(1);
  const byPortal = await arrival();
  await menu('lab');
  await inRoom('lab');
  await menu('annex');
  await inRoom('annex');
  assert.deepEqual(await arrival(), byPortal, 'Portal and menu must share the arrival');
  await menu('lab', 4);
  await menu('annex', 4);
  await menu('lab', 5);
  await inRoom('lab');
  await page.mouse.move(400, 300);
  const start = await state(page);
  await hold(page, 'KeyW', 'move after repeated travel',
    z => globalThis.baseline.player.group.position.z < z - .5, start.z);
  console.log('PASS A3: portal and menu share the arrival; repeated input leaves a playable state');
}

async function interrupted(page) {
  const approach = async () => {
    await place(page, [5, 0, 1.7], SOUTH);
    await showsPrompt(page, 'Crate');
    await page.keyboard.press('KeyE');
    await until(page, 'start the approach', () => globalThis.baseline.player.interaction.isApproaching() &&
      globalThis.baseline.player.group.position.z > 1.75);
  };
  const pose = () => page.evaluate(() => ({ z: globalThis.baseline.player.group.position.z,
    crateZ: globalThis.baseline.world.crate.mesh.position.z }));
  const stops = async (label, before) => {
    await until(page, `stop approaching ${label}`, () => !globalThis.baseline.player.interaction.isApproaching());
    await frames(page, 5);
    const stopped = await pose();
    await frames(page, 15);
    const later = await pose();
    assert.ok(Math.abs(later.z - stopped.z) < .02, `The avatar must not keep walking to ${label}`);
    assert.equal(later.crateZ, before, `The action must not run on ${label}`);
  };
  await approach();
  const moved = await page.evaluate(() => {
    const { crate } = globalThis.baseline.world;
    crate.mesh.position.x -= 9; crate.data.minX -= 9; crate.data.maxX -= 9;
    return crate.mesh.position.z;
  });
  await stops('a moved target', moved);
  await page.evaluate(() => {
    const { crate } = globalThis.baseline.world;
    crate.mesh.position.x += 9; crate.data.minX += 9; crate.data.maxX += 9;
  });
  await approach();
  // Removing the plugin removes every operation of the device.
  await page.evaluate(() => globalThis.baseline.app.host.unload('baseline-device'));
  await stops('a removed target', moved);
  const start = await pose();
  await page.evaluate(yaw => globalThis.baseline.player.view.setYaw(yaw), NORTH);
  await hold(page, 'KeyW', 'walk after an interrupted approach',
    z => globalThis.baseline.player.group.position.z < z - .3, start.z);
  console.log('PASS A2: an approach stops when its target moves away or is removed');
}

async function failedTravel(page) {
  const toast = message => until(page, `notice ${message}`, wanted => {
    const element = document.querySelector('#toast-box');
    return element?.textContent === wanted && !element.classList.contains('hidden');
  }, message);
  const visit = id => page.evaluate(room => globalThis.baseline.visit(room), id);
  const stays = async label => {
    const before = await state(page);
    assert.equal(before.room, 'lab', label);
    assert.equal(await page.evaluate(() => globalThis.baseline.portals.isUsing()), false, label);
    await page.evaluate(yaw => globalThis.baseline.player.view.setYaw(yaw), SOUTH);
    await hold(page, 'KeyW', `move after ${label}`, z => globalThis.baseline.player.group.position.z > z + .4, before.z);
  };
  const failure = await page.evaluate(() => {
    const { navigation, app } = globalThis.baseline;
    const { resolve, resolveSync } = navigation.registry;
    globalThis.repair = () => Object.assign(navigation.registry, { resolve, resolveSync });
    navigation.registry.resolve = async () => { throw new Error('load failed'); };
    navigation.registry.resolveSync = () => { throw new Error('load failed'); };
    return app.t('portal.failed');
  });
  await place(page, [5, 0, -4.6], NORTH);
  await showsPrompt(page, 'annex');
  await page.keyboard.press('KeyE');
  await toast(failure);
  await stays('a failed portal');
  assert.equal(await visit('annex'), true);
  await toast('Travel failed. You stayed in place.');
  await stays('a failed menu request');
  await page.evaluate(() => globalThis.repair());
  await place(page, [5, 0, -4.6], NORTH);
  await showsPrompt(page, 'annex');
  await page.keyboard.press('KeyE');
  await until(page, 'arrive after the failure is repaired', () => globalThis.baseline.portals.room() === 'annex');
  console.log('PASS A3: failed travel is announced, keeps the avatar in place and playable, and can be retried');
}

async function recovery(page) {
  for (let i = 0; i < 4 && !await page.evaluate(() => globalThis.baseline.player.firstPerson()); i++) {
    await page.keyboard.press('KeyV');
    await frames(page);
  }
  assert.ok(await page.evaluate(() => globalThis.baseline.player.firstPerson()));
  await page.mouse.move(400, 440);
  // Shaders are prepared again after a loss; until then the scene is not drawn, however many frames pass.
  const drawn = async () => {
    await until(page, 'prepare the scene', () => !globalThis.baseline.app.isPreparing());
    await frames(page, 15);
  };
  const pose = async () => { await place(page, [-2.4, 0, 3], SOUTH); await drawn(); };
  const clip = { x: 150, y: 90, width: 500, height: 280 };
  let shot = 0;
  const capture = async () => {
    const png = await page.screenshot({ clip,
      ...(process.env.METAROOM_SHOTS ? { path: join(process.env.METAROOM_SHOTS, `a7-${shot++}.png`) } : {}) });
    return sharp(png).removeAlpha().raw().toBuffer();
  };
  const difference = (a, b) => {
    let changed = 0;
    for (let i = 0; i < a.length; i += 3)
      if (Math.max(...[0, 1, 2].map(c => Math.abs(a[i + c] - b[i + c]))) > 48) changed++;
    return changed / (a.length / 3);
  };
  const toggle = () => page.evaluate(() => globalThis.baseline.app.entities.perform(globalThis.baseline.door, 'set', false)
    .then(() => globalThis.baseline.app.entities.perform(globalThis.baseline.door, 'set', true)));
  const lose = () => page.evaluate(() => {
    globalThis.lostContext = globalThis.baseline.app.renderer.getContext().getExtension('WEBGL_lose_context');
    globalThis.lostContext.loseContext();
  });
  const restore = async () => {
    await page.evaluate(() => globalThis.lostContext.restoreContext());
    await until(page, 'restore WebGL', () => !globalThis.baseline.app.renderer.getContext().isContextLost());
    await frames(page, 2);
    await drawn();
  };
  await pose();
  const before = await capture();
  await page.keyboard.down('KeyD');
  await lose();
  await until(page, 'lose WebGL', () => globalThis.baseline.app.renderer.getContext().isContextLost());
  await toggle();
  await page.keyboard.up('KeyD');
  await restore();
  const still = await state(page);
  await frames(page, 15);
  const later = await state(page);
  assert.ok(Math.hypot(later.x - still.x, later.z - still.z) < .02, 'A key released during the loss must not stick');
  await pose();
  const restored = await capture();
  assert.ok(difference(before, restored) > .002, 'The label change made during the loss must be visible');
  // The same state painted again without a loss is the reference.
  await page.evaluate(() => {
    const label = globalThis.baseline.world.rooms.lab.group.getObjectByName('baseline-door-state-label');
    label.material.map.needsUpdate = true;
    globalThis.baseline.app.invalidate?.();
  });
  await pose();
  const reference = await capture();
  const drift = difference(restored, reference);
  assert.ok(drift < .001, `The restored image differs from the reference (${drift})`);

  // Static labels: a portal sign before and after another loss.
  const sign = async () => { await place(page, [5, 0, -.8], NORTH); await drawn(); };
  await sign();
  const signBefore = await capture();
  let white = 0;
  for (let i = 0; i < signBefore.length; i += 3)
    if (Math.min(signBefore[i], signBefore[i + 1], signBefore[i + 2]) > 220) white++;
  assert.ok(white > 100, 'The sign text must be in view');
  await lose();
  await restore();
  await sign();
  const signDrift = difference(signBefore, await capture());
  assert.ok(signDrift < .001, `The static scene changed after restoration (${signDrift})`);

  console.log(`PASS A7: context loss restores dynamic and static labels (${drift.toFixed(5)}, ${signDrift.toFixed(5)}) and input`);
}

async function background(page) {
  // Headless Chrome does not background a page, so visibility is simulated.
  const setHidden = hidden => page.evaluate(value => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value ? 'hidden' : 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
  // An open lane: a slow machine may walk far before the page is hidden.
  await place(page, [1.5, 0, 4], NORTH);
  await page.keyboard.down('KeyW');
  await until(page, 'walk before hiding', () => globalThis.baseline.player.group.position.z < 3.8);
  await setHidden(true);
  await page.keyboard.up('KeyW');
  await setHidden(false);
  await frames(page);
  const shown = await state(page);
  await frames(page, 15);
  assert.ok(Math.abs((await state(page)).z - shown.z) < .02, 'Movement must stop when the page is hidden');
  await hold(page, 'KeyW', 'walk after returning',
    z => globalThis.baseline.player.group.position.z < z - .3, shown.z);
  console.log('PASS A7: hiding the page stops held movement, and input works after returning (simulated visibility)');
}

try {
  browser = await chromium.launch({
    ...(process.env.METAROOM_CHROME_PATH ? { executablePath: process.env.METAROOM_CHROME_PATH } : { channel: 'chrome' }),
    args: (process.env.CHROME_FLAGS ?? '--enable-unsafe-swiftshader --use-angle=swiftshader').split(/\s+/).filter(Boolean)
  });
  const failures = [];
  const scenarios = [
    ['A7 context loss', recovery], ['A1', floors], ['A7 background', background], ['A2', interactions], ['A2 touch', touch, { hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } }],
    ['A2 interrupted', interrupted], ['A3', travel], ['A3 failure', failedTravel]
  ];
  // Independent contexts; two at a time keeps software WebGL responsive.
  const worker = async () => {
    for (let next = scenarios.shift(); next; next = scenarios.shift()) {
      const [name, scenario, options] = next;
      let page;
      const start = performance.now();
      try { page = await open(options); await scenario(page); }
      catch (error) { failures.push(name); console.error(`FAIL ${name}:`, error); }
      finally {
        await page?.context().close();
        console.log(`${name}: ${((performance.now() - start) / 1000).toFixed(1)} s`);
      }
    }
  };
  await Promise.all([worker(), worker()]);
  assert.deepEqual(failures, [], 'Failed scenarios');
  assert.deepEqual(errors, [], 'Unexpected browser page errors');
} finally {
  await browser?.close();
  await new Promise(done => server.httpServer.close(done));
}
