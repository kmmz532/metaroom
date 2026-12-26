import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import {
  cleanCustomValue,
  cleanPaint,
  createCustomizer,
  createUvIslandMask,
  readCustomValue,
  recolorPixels,
  stampStroke,
  wornZones
} from '../src/avatar/appearance-model.js';
import { hexToHsv, hsvToHex } from '../src/plugins/avatar-customize/color-wheel.js';
import { addPreset, cleanPresets, completeValue, exportPresets, importPresets, mergePresets, removePreset } from '../src/plugins/avatar-customize/presets.js';

const definition = {
  zones: [
    { id: 'cap', color: '#4080c0' },
    { id: 'coat', color: '#ffffff' }
  ],
  choices: [
    {
      id: 'legs',
      value: 'long',
      options: [
        { id: 'long', nodes: ['Long Part'], morphs: { hem: 0 } },
        { id: 'short', nodes: ['Short Part'], covers: ['Hips'], morphs: { hem: 1 } }
      ]
    }
  ],
  toggles: [
    { id: 'pin', nodes: ['Pin'], covers: ['Under'] },
    { id: 'lower', nodes: ['Long Part', 'Short Part'] }
  ],
  layers: new Map()
};

test('定義にない項目・標準と同じ値・不正な値を除く', () => {
  const value = {
    colors: { cap: '#FF0000', coat: '#ffffff', other: '#000000' },
    choices: { legs: 'short', other: 'x' },
    hidden: ['pin', 'other']
  };
  assert.deepEqual(cleanCustomValue(definition, value), {
    colors: { cap: '#ff0000' },
    choices: { legs: 'short' },
    hidden: ['pin']
  });
  const standard = { colors: {}, choices: {}, hidden: [] };
  assert.deepEqual(cleanCustomValue(definition, { colors: { cap: 'url(x)' }, choices: { legs: 1 } }), standard);
  for (const broken of [null, 'a', [], { colors: 1 }, { hidden: 'pin' }]) {
    assert.equal(readCustomValue(broken), null);
    assert.deepEqual(cleanCustomValue(definition, broken), standard);
  }
  assert.equal(readCustomValue({ hidden: ['x'.repeat(3000)] }), null);
});

test('着けている物に使われている色だけを選び出す', () => {
  const zones = [
    { id: 'plain' },
    { id: 'long', nodes: ['Long Part'] },
    { id: 'short', nodes: ['Short Part'] },
    { id: 'legs', nodes: ['Long Part', 'Short Part'] },
    { id: 'hips', nodes: ['Hips'] },
    { id: 'body', nodes: ['Body'] }
  ];
  const ids = (value) =>
    wornZones({ ...definition, zones }, { colors: {}, choices: {}, hidden: [], ...value }).map(({ id }) => id);
  assert.deepEqual(ids({}), ['plain', 'long', 'legs', 'hips', 'body']);
  assert.deepEqual(ids({ choices: { legs: 'short' } }), ['plain', 'short', 'legs', 'body']);
  assert.deepEqual(ids({ hidden: ['lower'] }), ['plain', 'hips', 'body']);
});

test('選択に合わせて、メッシュの表示とモーフを切り替える', () => {
  const root = new THREE.Group();
  const [long, short, pin, under, body, hips] = ['Long_Part', 'Short_Part', 'Pin', 'Under', 'Body', 'Hips'].map((name) => {
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial());
    mesh.name = name;
    root.add(mesh);
    return mesh;
  });
  body.morphTargetDictionary = { hem: 0 };
  body.morphTargetInfluences = [0];
  const customizer = createCustomizer(definition, root);
  assert.deepEqual([long.visible, short.visible, pin.visible, under.visible], [true, false, true, false]);
  assert.equal(hips.visible, true);
  customizer.set({ choices: { legs: 'short' }, hidden: ['pin'] });
  assert.equal(hips.visible, false);
  assert.deepEqual([long.visible, short.visible, pin.visible, under.visible], [false, true, false, true]);
  assert.equal(body.morphTargetInfluences[0], 1);
  customizer.set({ choices: { legs: 'short' }, hidden: ['lower'] });
  assert.deepEqual([long.visible, short.visible, hips.visible], [false, false, true]);
});

test('標準の色では元の画素を保ち、変えた部分だけを陰影を残して塗り直す', () => {
  // 標準の色・その半分の明るさ・対象外・別の部分
  const pixels = Uint8ClampedArray.from([64, 128, 192, 255, 32, 64, 96, 255, 9, 9, 9, 255, 255, 255, 255, 255]);
  const mask = Uint8ClampedArray.from([1, 0, 0, 255, 1, 0, 0, 255, 0, 0, 0, 255, 2, 0, 0, 255]);
  const base = [[0, 0, 0], [64, 128, 192], [255, 255, 255]];
  const same = new Uint8ClampedArray(pixels);
  recolorPixels(same, pixels, mask, base, base, [false, true, true]);
  assert.deepEqual(same, pixels);
  const output = new Uint8ClampedArray(pixels);
  recolorPixels(output, pixels, mask, base, [[0, 0, 0], [200, 100, 0], [0, 0, 0]], [false, true, false]);
  assert.deepEqual([...output.slice(0, 3)], [200, 100, 0]);
  assert.deepEqual([...output.slice(4, 7)], [100, 50, 0]);
  assert.deepEqual([...output.slice(8)], [...pixels.slice(8)]);
});

test('服装を変えた後の塗り直しが終わった時点で再描画を要求する', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const startMask = Promise.withResolvers();
  const globals = {
    createImageBitmap: async () => {
      await startMask.promise;
      return { width: 1, height: 1, data: new Uint8ClampedArray([2, 0, 0, 255]), close() {} };
    },
    document: {
      createElement() {
        let source;
        const canvas = { width: 0, height: 0, imageData: null };
        canvas.getContext = () => ({
          drawImage: (image) => { source = image; },
          getImageData: () => ({ data: source.data }),
          putImageData: (imageData) => { canvas.imageData = imageData; }
        });
        return canvas;
      }
    },
    ImageData: class {
      constructor(data, width, height) {
        Object.assign(this, { data, width, height });
      }
    }
  };
  for (const [key, value] of Object.entries(globals)) {
    const original = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (original) Object.defineProperty(globalThis, key, original);
      else delete globalThis[key];
    });
  }
  const map = new THREE.Texture({ data: new Uint8ClampedArray([255, 255, 255, 255]) });
  const material = new THREE.MeshBasicMaterial({ map, name: 'wardrobe' });
  // 影の絵が別の材質では、元の絵との比を保って塗り直す
  const shade = new THREE.Texture({ data: new Uint8ClampedArray([255, 127, 255, 255]) });
  material.shadeMultiplyTexture = shade;
  const root = new THREE.Group();
  const long = new THREE.Mesh(new THREE.BufferGeometry(), material);
  const short = new THREE.Mesh(new THREE.BufferGeometry(), material);
  long.name = 'Long_Part';
  short.name = 'Short_Part';
  root.add(long, short);
  const frames = [];
  const customizer = createCustomizer({
    ...definition,
    layers: new Map([['wardrobe', { zones: ['coat'], mask: async () => new Uint8Array() }]])
  }, root, { invalidate: () => frames.push({ short: short.visible, color: [...(material.map.image?.imageData?.data ?? material.map.image?.data ?? [])] }) });
  t.after(() => customizer.dispose());
  customizer.set({ colors: { coat: '#ff0000' } });
  const finished = customizer.set({ choices: { legs: 'short' }, colors: { coat: '#336699' } });
  assert.deepEqual(frames.at(-1), { short: true, color: [255, 255, 255, 255] });
  startMask.resolve();
  await finished;
  assert.deepEqual(frames.at(-1), { short: true, color: [51, 102, 153, 255] });
  assert.equal(material.map.isDataTexture, true);
  assert.equal(material.map.userData.refreshOnResume, true);
  assert.deepEqual([...material.shadeMultiplyTexture.image.data], [51, 52, 153, 255]);
  assert.equal(material.shadeMultiplyTexture.userData.refreshOnResume, true);
  await customizer.set({});
  assert.equal(material.map, map);
  assert.equal(material.shadeMultiplyTexture, shade);
});

test('ペイントは UV の v が小さい側（画像の上側）に描く', () => {
  // glTF の UV は左上が原点。反転して描くと前髪のペイントが
  // 後ろ髪のテクスチャ島に落ちて、描けていないように見える
  const width = 100;
  const height = 100;
  const data = new Uint8ClampedArray(width * height * 4);
  stampStroke(data, width, height,
    { material: 'hair', color: '#ff0000', size: 0.02, points: [[0.5, 0.1]] }, null);
  const at = (x, y) => data[(y * width + x) * 4];
  assert.equal(at(50, 10), 255);
  assert.equal(at(50, 90), 0);
});

test('ペイントは近くの別の UV 島（後ろ髪や小さい島）へにじまない', () => {
  // 左の島と、ブラシ半径の内側に置かれた右の島
  const square = (x0, y0, x1, y1) => [x0, y0, x1, y0, x0, y1, x1, y0, x1, y1, x0, y1];
  const triangles = [...square(0.40, 0.40, 0.50, 0.60), ...square(0.53, 0.40, 0.63, 0.60)];
  const width = 100;
  const height = 100;
  const mask = createUvIslandMask(triangles, width, height);
  const data = new Uint8ClampedArray(width * height * 4);
  // 左の島の右端を、右の島まで届く太さで塗る
  stampStroke(data, width, height,
    { material: 'hair', color: '#ff0000', size: 0.08, points: [[0.49, 0.5]] }, null, mask);
  const at = (x, y) => data[(y * width + x) * 4];
  assert.equal(at(49, 50), 255); // 中心の島は塗れる
  assert.equal(at(51, 50), 255); // 島の外の余白は2画素まで塗れる
  assert.equal(at(55, 50), 0); // 別の島は塗れない
  // 島をまたぐ補間もしない（補間点が別の島に落ちない）
  const crossed = new Uint8ClampedArray(width * height * 4);
  stampStroke(crossed, width, height,
    { material: 'hair', color: '#ff0000', size: 0.01, points: [[0.49, 0.5], [0.54, 0.5]] }, null, mask);
  assert.ok(crossed[(50 * width + 54) * 4] > 128); // 実際に触れた点は塗れる（縁は薄く混ざる）
  assert.equal(mask.reachable(0.49, 0.5, 0.54, 0.5, 0.1), false);
  assert.equal(mask.reachable(0.41, 0.5, 0.49, 0.5, 0.1), true);
});

test('描き足した線は、一度に描いた線と同じ画素になり、縁は滑らかに混ざる', () => {
  const width = 200;
  const height = 100;
  const points = Array.from({ length: 12 }, (_, i) => [0.2 + i * 0.02, 0.4 + (i % 3) * 0.03]);
  const stroke = { material: 'hair', color: '#404040', size: 0.03, mode: 'multiply', points };
  const once = new Uint8ClampedArray(width * height * 4).fill(200);
  const grown = once.slice();
  stampStroke(once, width, height, stroke, null);
  const progress = {};
  for (const count of [1, 4, 5, 12])
    stampStroke(grown, width, height, { ...stroke, points: points.slice(0, count) }, null, null, progress);
  assert.deepEqual(grown, once);
  const reds = new Set(once.filter((_, i) => i % 4 === 0));
  assert.equal(Math.min(...reds), 50); // 同じ画素に重ねて乗算しない
  assert.ok(reds.size > 3);
});

test('描いている途中のストロークは、同じものに点だけを足して返す', () => {
  const stroke = { material: 'hair', color: '#FF0000', size: 0.02, points: [[0.12344, 0.5]] };
  const [first] = cleanPaint([stroke]);
  stroke.points.push([0.2, 0.6]);
  const [second] = cleanPaint([stroke]);
  assert.equal(second, first);
  assert.deepEqual(second.points, [[0.1234, 0.5], [0.2, 0.6]]);
  assert.equal(cleanPaint([second])[0], second);
});

test('共有画素と潰れた部品は塗らない（別の場所まで色がつくため）', () => {
  const square = (x0, y0, x1, y1) => [x0, y0, x1, y0, x0, y1, x1, y0, x1, y1, x0, y1];
  // 同じ場所を共有する2つの部品と、点に潰れた部品
  const triangles = [...square(0.4, 0.4, 0.6, 0.6), ...square(0.45, 0.45, 0.65, 0.65),
    0.2, 0.2, 0.2, 0.2, 0.2, 0.2];
  const width = 100;
  const height = 100;
  const mask = createUvIslandMask(triangles, width, height);
  const data = new Uint8ClampedArray(width * height * 4);
  stampStroke(data, width, height,
    { material: 'hair', color: '#ff0000', size: 0.05, points: [[0.5, 0.5], [0.2, 0.2]] }, null, mask);
  assert.equal(data[(50 * width + 50) * 4], 0); // 共有画素は塗らない
  assert.equal(data[(20 * width + 20) * 4], 0); // 潰れた部品も塗らない
});

test('色環の色は、カラーコードと相互に変換できる', () => {
  for (const hex of ['#000000', '#ffffff', '#ff0000', '#3c9a5f', '#276fd8', '#fabec4'])
    assert.equal(hsvToHex(hexToHsv(hex)), hex);
});

test('プリセットは名前で保存・上書き・削除でき、壊れた値は落ちる', () => {
  const value = { colors: { cap: '#ff0000' }, choices: { legs: 'short' }, hidden: ['pin'] };
  let presets = addPreset([], ' 赤い帽子 ', value);
  assert.equal(presets[0].name, '赤い帽子');
  value.colors.cap = '#00ff00'; // 保存後に編集してもプリセットは変わらない
  assert.equal(presets[0].value.colors.cap, '#ff0000');
  presets = addPreset(presets, '赤い帽子', { colors: { cap: '#0000ff' }, choices: {}, hidden: [] });
  assert.equal(presets.length, 1); // 同じ名前は上書き
  assert.equal(presets[0].value.colors.cap, '#0000ff');
  assert.equal(addPreset(presets, '  ', value), null); // 名前なしは保存しない
  assert.deepEqual(removePreset(presets, '赤い帽子'), []);
  assert.deepEqual(cleanPresets([{ name: 'x' }, null, { name: 'y', value }]).map((p) => p.name), ['y']);
  const merged = mergePresets(presets, [{ name: '赤い帽子', value }, { name: '別', value }]);
  assert.deepEqual(merged.map((p) => p.name), ['赤い帽子', '別']);
  assert.equal(merged[0].value.colors.cap, '#00ff00'); // 引き継いだ側が優先
});

test('プリセットはファイルに保存して読み込め、同じ名前でも元のものを残す', () => {
  const look = (color) => ({ colors: { cap: color }, choices: {}, hidden: [], paint: [] });
  const file = exportPresets([{ name: '赤', value: look('#ff0000') }, { name: '青', value: look('#0000ff') }]);
  assert.deepEqual(importPresets([], file).added, ['赤', '青']);
  const mine = [{ name: '赤', value: look('#aa0000') }, { name: '青', value: look('#0000ff') }];
  const { presets, added } = importPresets(mine, file);
  assert.deepEqual(added, ['赤 (2)']); // 中身も同じ「青」は増やさない
  assert.equal(presets[0].value.colors.cap, '#aa0000');
  assert.equal(presets[2].value.colors.cap, '#ff0000');
  for (const text of ['', 'null', '[]', '{"type":"other","presets":[]}', exportPresets([])]) assert.equal(importPresets(mine, text), null);
});

test('プリセットは初期値の項目も持ち、初期値が変わっても見た目が変わらない', () => {
  const definition = { zones: [{ id: 'cap', color: '#111111' }, { id: 'eyes', color: '#222222' }],
    choices: [{ id: 'shape', value: 'sharp', options: [] }] };
  assert.deepEqual(completeValue(definition, { colors: { cap: '#ff0000' }, choices: {}, hidden: ['pin'] }),
    { colors: { cap: '#ff0000', eyes: '#222222' }, choices: { shape: 'sharp' }, hidden: ['pin'] });
});
