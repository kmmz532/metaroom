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
    const { world, door } = globalThis.baseline;
    const label = world.rooms.lab.group.getObjectByName('baseline-door-state-label');
    return {
      open: door.state.open, version: door.state.count, visible: world.door.mesh.visible,
      collider: world.rooms.annex.colliders.includes(world.door.data),
      label: label.material.map.image.toDataURL()
    };
  });
}
async function checkView(page, open, version, label) {
  // A restored state reaches the presentation on the next simulation tick.
  await page.waitForFunction(([wanted, count]) => {
    const { world, door } = globalThis.baseline;
    return door.state.open === wanted && door.state.count === count && world.door.mesh.visible === !wanted;
  }, [open, version], { timeout: 10_000 }).catch(() => {});
  const actual = await view(page);
  assert.deepEqual([actual.open, actual.version, actual.visible, actual.collider],
    [open, version, !open, !open], 'State, door mesh and collider must agree');
  if (label !== undefined) assert.equal(actual.label, label, 'Canvas label must be reconstructed');
  return actual.label;
}
async function toggle(page) {
  const result = await page.evaluate(async () => {
    const { app, door } = globalThis.baseline;
    const { ok } = await app.entities.perform(door, 'toggle');
    return ok;
  });
  assert.equal(result, true);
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
  const openObjects = JSON.parse(savedOpen.text).entities.objects;
  assert.equal(openObjects['annex-door'].states.self.open, true);

  const download = a.waitForEvent('download');
  await press(a, 'export');
  const exported = join(temp, 'export.json');
  await (await download).saveAs(exported);
  const exportedSnapshot = JSON.parse(await readFile(exported, 'utf8'));
  assert.deepEqual(exportedSnapshot.entities.objects, openObjects);
  await a.reload();
  await ready(a);
  await checkView(a, true, 1, openLabel);
  console.log('PASS: action, save, export and reload reconstruct the canvas label and collider');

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
  const accept = page => page.waitForEvent('dialog').then(async dialog => {
    assert.equal(dialog.type(), 'confirm');
    await dialog.accept();
  });
  const mismatched = join(temp, 'mismatched.json');
  const damaged = structuredClone(exportedSnapshot);
  damaged.entities.objects['annex-door'].states = [];
  await writeFile(mismatched, JSON.stringify(damaged));
  let dialog = accept(a);
  await chooseImport(a, mismatched);
  await dialog;
  await toast(a, 'Snapshot import failed (invalid-state).');
  assert.deepEqual(await stored(a), savedClosed);
  await checkView(a, false, 2);
  const incompatible = join(temp, 'incompatible.json');
  await writeFile(incompatible, JSON.stringify({ ...JSON.parse(savedOpen.text), definitionVersion: 2 }));
  dialog = accept(a);
  await chooseImport(a, incompatible);
  await dialog;
  await toast(a, 'Snapshot import failed (definition-version-mismatch).');
  assert.deepEqual(await stored(a), savedClosed);

  const cancelled = a.waitForEvent('dialog').then(dialog => dialog.dismiss());
  await chooseImport(a, exported);
  await cancelled;
  assert.deepEqual(await stored(a), savedClosed);
  await checkView(a, false, 2);

  dialog = accept(a);
  await chooseImport(a, exported);
  await dialog;
  await toast(a, 'Snapshot saved.');
  await checkView(a, true, 1, openLabel);
  const imported = await stored(a);
  assert.equal(imported.revision, 3);
  assert.deepEqual(JSON.parse(imported.text), exportedSnapshot);
  await a.reload();
  await ready(a);
  await checkView(a, true, 1, openLabel);
  console.log('PASS: invalid and cancelled imports preserve data; confirmed import restores the exported state');

  // A failed write keeps the previous record, and saving works again afterwards.
  await toggle(a);
  await checkView(a, false, 2);
  for (const failure of ['throw', 'abort']) {
    await a.evaluate(kind => {
      const { put } = IDBObjectStore.prototype;
      globalThis.repairStorage = () => { IDBObjectStore.prototype.put = put; };
      IDBObjectStore.prototype.put = function (...args) {
        if (kind === 'throw') throw new DOMException('quota', 'QuotaExceededError');
        const request = put.apply(this, args);
        this.transaction.abort();
        return request;
      };
    }, failure);
    await a.evaluate(() => { document.querySelector('#toast-box').textContent = ''; });
    await press(a, 'save');
    await toast(a, 'Snapshot save failed (storage-unavailable).');
    await a.evaluate(() => globalThis.repairStorage());
    assert.deepEqual(await stored(a), imported);
  }
  await save(a, 4);
  console.log('PASS: failed storage writes keep the previous record, and a retry succeeds');

  // Objects added, grouped and removed while running.
  await a.evaluate(async () => {
    const { entities } = globalThis.baseline.app;
    const add = (x, note) => entities.spawn('marker', { position: { x, y: 0, z: 2 }, state: { note } }).then(({ ok, object }) => {
      if (!ok) throw new Error('spawn failed');
      return object;
    });
    const base = await add(-3, 'base'), child = await add(-2, 'child'), extra = await add(-1, 'extra');
    if (!(await entities.perform(child, 'join', base.id)).ok) throw new Error('join failed');
    await entities.remove(extra);
  });
  const markers = page => page.evaluate(() => {
    const { app } = globalThis.baseline;
    return Object.keys(app.entities.save().objects).filter(id => id.startsWith('marker')).sort().map(id => {
      const object = app.entities.get(id), view = app.scene.getObjectByName(id);
      return [id, object.state.note, object.parent?.id ?? null, object.position.x, view?.position.x];
    });
  });
  const settled = page => page.waitForFunction(() => {
    const { app } = globalThis.baseline;
    return Object.keys(app.entities.save().objects).filter(id => id.startsWith('marker')).length === 2;
  }, undefined, { timeout: 10_000 });
  await settled(a);
  const grown = await markers(a);
  assert.deepEqual(grown.map(([, note, parent, x, view]) => [note, parent, x, view]),
    [['base', null, -3, -3], ['child', grown[0][0], -2, -2]]);
  await save(a, 5);
  await a.reload();
  await ready(a);
  await settled(a);
  assert.deepEqual(await markers(a), grown);
  const restoredId = await a.evaluate(() => globalThis.baseline.app.entities.spawn('marker').then(({ object }) => object.id));
  assert.ok(!grown.some(([id]) => id === restoredId), 'A new object must not reuse a restored id');
  // Importing a state without the objects removes them.
  dialog = accept(a);
  await chooseImport(a, exported);
  await dialog;
  await toast(a, 'Snapshot saved.');
  assert.deepEqual(await markers(a), []);
  await checkView(a, true, 1, openLabel);
  console.log('PASS: added, grouped and removed objects survive a reload, and an import replaces them');

  const corrupt = { revision: 7, text: '{' };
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
