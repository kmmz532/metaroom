// Run against the standalone production build, in a fresh Chromium profile.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { preview } from 'vite';

const { chromium } = await import(process.env.METAROOM_PLAYWRIGHT_MODULE ?? 'playwright');
const temp = await mkdtemp(join(tmpdir(), 'metaroom-snapshot-'));
const server = await preview({
  configFile: false,
  build: { outDir: resolve('dist-v2-baseline') },
  preview: { host: '127.0.0.1', port: 0, strictPort: true }
});
const url = `http://127.0.0.1:${server.httpServer.address().port}/?debug`;
let browser;
const errors = [];

// Direct browser storage observation, independent of the production store API.
async function stored(page, replacement) {
  return page.evaluate(value => new Promise((resolve, reject) => {
    const open = indexedDB.open('metaroom-v2-baseline-snapshots', 1);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction('world-snapshots', value === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('world-snapshots');
      const request = value === undefined ? store.get('v2-baseline') : store.put(value, 'v2-baseline');
      tx.oncomplete = () => { db.close(); resolve(value === undefined ? request.result : value); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  }), replacement);
}
async function ready(page) {
  await page.waitForFunction(() => Boolean(globalThis.baseline?.world), undefined, { timeout: 30_000 });
}
async function view(page) {
  return page.evaluate(() => {
    const { world } = globalThis.baseline;
    const door = world.runtime.read('annex-door');
    const label = world.areas.lab.group.getObjectByName('baseline-door-state-label');
    return {
      open: door.state.open, version: door.version, visible: world.door.mesh.visible,
      collider: world.areas.annex.colliders.includes(world.door.data),
      label: label.material.map.image.toDataURL()
    };
  });
}
async function checkView(page, open, version, label) {
  const actual = await view(page);
  assert.deepEqual([actual.open, actual.version, actual.visible, actual.collider],
    [open, version, !open, !open], 'State, door mesh and collider must agree');
  if (label !== undefined) assert.equal(actual.label, label, 'Canvas label must be reconstructed');
  return actual.label;
}
async function toggle(page) {
  const result = await page.evaluate(() => {
    const { runtime } = globalThis.baseline.world;
    const door = runtime.read('annex-door');
    return runtime.applyAction({ worldId: runtime.id, objectId: door.id, actionType: 'toggle',
      expectedVersion: door.version, payload: null });
  });
  assert.equal(result.ok, true);
  assert.equal(result.event.eventType, 'object-state-changed');
  assert.equal(result.event.actionType, 'toggle');
  assert.equal(result.notificationErrors, 0);
}
async function press(page, name) {
  // The fixture uses the real hover-revealed desktop toolbar.
  await page.mouse.move(640, 1);
  await page.locator('#baseline-snapshot-' + name).click({ timeout: 10_000 });
}
async function toast(page, message) {
  const locator = page.locator('#toast-box');
  await page.waitForFunction(expected => {
    const element = document.querySelector('#toast-box');
    return element?.textContent === expected && !element.classList.contains('hidden');
  }, message, { timeout: 10_000 });
  assert.equal(await locator.textContent(), message);
}
async function save(page, revision) {
  await press(page, 'save');
  for (let i = 0; i < 100; i++) {
    const record = await stored(page);
    if (record?.revision === revision) return record;
    await delay(100);
  }
  assert.fail('Snapshot was not committed at the expected storage revision');
}
async function chooseImport(page, path) {
  const chooser = page.waitForEvent('filechooser');
  await press(page, 'import');
  await (await chooser).setFiles(path);
}

try {
  browser = await chromium.launch({
    ...(process.env.METAROOM_CHROME_PATH ? { executablePath: process.env.METAROOM_CHROME_PATH } : { channel: 'chrome' }),
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader']
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  context.on('page', page => page.on('pageerror', error => {
    errors.push(error.message);
    console.error('Browser page error:', error.message);
  }));
  const a = await context.newPage();
  await a.goto(url);
  await ready(a);
  const closedLabel = await checkView(a, false, 0);
  assert.equal(await stored(a), undefined);

  await toggle(a);
  const openLabel = await checkView(a, true, 1);
  assert.notEqual(openLabel, closedLabel);
  const savedOpen = await save(a, 1);
  assert.equal(JSON.parse(savedOpen.text).objects[0].state.open, true);

  const download = a.waitForEvent('download');
  await press(a, 'export');
  const exported = join(temp, 'export.json');
  await (await download).saveAs(exported);
  assert.deepEqual(JSON.parse(await readFile(exported, 'utf8')), JSON.parse(savedOpen.text));
  await a.reload();
  await ready(a);
  await checkView(a, true, 1, openLabel);
  console.log('PASS: WorldAction, save, export and reload reconstruct the canvas label and collider');

  const b = await context.newPage();
  await b.goto(url);
  await ready(b);
  await checkView(b, true, 1, openLabel);
  await toggle(a);
  await checkView(a, false, 2);
  const savedClosed = await save(a, 2);
  await press(b, 'save');
  await toast(b, 'Snapshot save failed (save-conflict).');
  assert.deepEqual(await stored(b), savedClosed);
  console.log('PASS: a stale tab cannot overwrite the newer IndexedDB record');

  const invalidFile = join(temp, 'invalid.json');
  await writeFile(invalidFile, '{');
  await chooseImport(a, invalidFile);
  await toast(a, 'Snapshot import failed (invalid-snapshot).');
  assert.deepEqual(await stored(a), savedClosed);
  await checkView(a, false, 2);
  const incompatible = join(temp, 'incompatible.json');
  await writeFile(incompatible, JSON.stringify({ ...JSON.parse(savedOpen.text), definitionVersion: 2 }));
  await chooseImport(a, incompatible);
  await toast(a, 'Snapshot import failed (definition-version-mismatch).');
  assert.deepEqual(await stored(a), savedClosed);

  const cancelled = a.waitForEvent('dialog').then(dialog => dialog.dismiss());
  await chooseImport(a, exported);
  await cancelled;
  assert.deepEqual(await stored(a), savedClosed);
  await checkView(a, false, 2);

  const reload = a.waitForEvent('load', { timeout: 30_000 });
  const accepted = a.waitForEvent('dialog').then(async dialog => {
    assert.equal(dialog.type(), 'confirm');
    await dialog.accept();
  });
  await chooseImport(a, exported);
  await accepted;
  await reload;
  await ready(a);
  await checkView(a, true, 1, openLabel);
  const imported = await stored(a);
  assert.equal(imported.revision, 3);
  assert.deepEqual(JSON.parse(imported.text), JSON.parse(savedOpen.text));
  console.log('PASS: invalid and cancelled imports preserve data; confirmed import restores the exported state');

  const corrupt = { revision: 4, text: '{' };
  await stored(a, corrupt);
  await a.reload();
  await ready(a);
  await checkView(a, false, 0, closedLabel);
  await press(a, 'save');
  await toast(a, 'Snapshot saving is unavailable.');
  assert.deepEqual(await stored(a), corrupt);
  console.log('PASS: a corrupt saved record is not silently overwritten');
  assert.deepEqual(errors, [], 'Unexpected browser page errors');
} finally {
  await browser?.close();
  await new Promise(resolve => server.httpServer.close(resolve));
  await rm(temp, { recursive: true, force: true });
}
