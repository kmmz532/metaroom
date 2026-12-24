# Code Lab

Code Lab は、Metaroom のワールド内で JavaScript を書き、アバター・3D オブジェクト・UI・読み込み済みプラグインを操作するための実験環境です。

この文書は現在の実装に合わせたリファレンスです。利用できる本体 API は、ワールドが読み込んでいるプラグインによって変わります。

## まず実行する

```js
const box = objects.box({ x: 0, y: 0.5, z: -2, color: 0x39d5ff });
await avatar.walk(1);
await avatar.turn(90);
box.move({ x: 1, y: 0, z: 0 });
console.log('できた！');
```

「実行」を押すとコードが動きます。実行中は同じボタンで停止できます。コードは入力中に自動保存されます。

## Code Lab が用意する API

### `avatar`

| API | 説明 |
| --- | --- |
| `await avatar.walk(seconds = 1)` | 前進する。時間は秒 |
| `await avatar.strafe(seconds = 1, direction = 'right')` | 左右に移動。direction は `left` / `right` |
| `await avatar.turn(degrees = 90)` | 指定角度だけ回転。単位は度 |
| `avatar.position()` | 現在位置を `[x, y, z]` で取得 |

移動時間は 0.01〜30 秒、回転角度は -3600〜3600 度です。

### `objects`

次の関数で3Dオブジェクトを作れます。座標の単位はメートル相当で、Code Lab の作業エリアを基準にします。

```js
const box = objects.box({ x: 0, y: 0.5, z: -2, color: 0xff8844 });
const ball = objects.sphere({ x: 1, y: 1, z: -3 });
const cylinder = objects.cylinder({ x: -1, y: 0.5, z: -2 });
const cone = objects.cone({ x: 0, y: 0.5, z: -4 });
const ring = objects.torus({ x: 2, y: 1, z: -3 });
```

生成できる数は同時に最大100個です。位置の指定範囲は x: -5〜5、y: 0.05〜5、z: -8〜2 です。

作成したオブジェクトのハンドルで操作できます。

| API | 説明 |
| --- | --- |
| `move({ x, y, z })` | 相対移動 |
| `rotate(degrees)` | Y軸まわりに回転 |
| `scale(number)` | 大きさを変更（0.1〜5） |
| `color(hex)` | 色を変更 |
| `opacity(number)` | 透明度を変更（0〜1） |
| `emissive(color, intensity = 1)` | 発光色・強さを設定 |
| `visible(boolean)` | 表示・非表示 |
| `animate(properties, options)` | アニメーション |
| `stopAnimation()` | アニメーション停止 |
| `physics(options)` | 物理設定 |
| `applyForce({ x, y, z })` | 力を加える |
| `applyImpulse({ x, y, z })` | 瞬間的な力を加える |
| `clearForce()` | 力を解除 |
| `velocity()` / `velocity({ x, y, z })` | 速度の取得・設定 |
| `remove()` | オブジェクトを削除 |

`objects.clear()` は Code Lab で作成したオブジェクトをすべて削除します。

### `wait`・`input`・`console`

```js
await wait(0.5);                       // 0.5秒待つ
if (await input.isKeyDown('Space')) {  // キー状態を調べる
  console.log('Space が押されている');
}
console.warn('警告');
console.error('エラー');
```

`input.isKeyDown` には `Space`、`KeyW` など KeyboardEvent の `code` または `key` を渡せます。エディターにフォーカスがある間は、キー入力はゲーム側に渡しません。

### `ui`

ワールド内に簡単なパネルを作れます。

```js
const panel = ui.panel({ title: 'マイゲーム' });
await panel.text('スコア: 0');
await panel.button('スタート', () => console.log('開始！'));

// 不要になったら片付ける
await panel.remove();
```

パネルは最大8枚、各パネルの要素は最大8個です。要素は現在、テキストとボタンに対応しています。追加・削除などの操作は Promise を返すため、必要に応じて `await` してください。

## Metaroom 本体・プラグイン API を使う

Code Lab からは、ワールドに読み込まれている Metaroom プラグインの公開 API も呼び出せます。Code Lab 独自 API だけに閉じていません。

### プラグインを取得して呼ぶ

```js
// portal プラグインの公開 API を取得
const portal = metaroom.plugins.get('portal');

// 公開されているメソッドを呼び出す
console.log('現在の部屋:', await portal.room());
console.log('出入口一覧:', await portal.list());
```

同じ呼び出しは `metaroom.call` でも書けます。

```js
const room = await metaroom.call('portal', 'room');
console.log(room);
```

形式は次のとおりです。

- `metaroom.plugins.get(pluginId)` — プラグイン API の呼び出し口を取得
- `plugin.method(...args)` — そのプラグインのメソッドを呼ぶ
- `metaroom.call(pluginId, methodName, ...args)` — 同じ処理を直接呼ぶ

### 重要な制約

- `pluginId` はプラグインの ID（例: `portal`）です。
- 対象プラグインが現在のワールドに読み込まれている必要があります。
- 呼べるのは、そのプラグインが公開しているメソッドだけです。内部実装や非公開関数を自由に呼べるわけではありません。
- 引数と戻り値は Worker と本体の間で受け渡せるデータに限られます。関数、DOM 要素、Three.js の Mesh などを直接渡すことはできません。
- メソッドの名前・引数・戻り値はプラグインごとに異なります。各プラグインの README と実装を確認してください。
- 読み込まれていないプラグインや存在しないメソッドを呼ぶとエラーになります。

本体 API の全体像は [プラグイン API リファレンス](../../../../docs/plugin-api.md) を参照してください。利用できるプラグイン ID はワールドの構成に依存します。

## JavaScript

`const` / `let` / 関数 / 配列 / オブジェクト / `if` / `for` / `while` / `async` / `await` / `Math` など、通常の JavaScript を利用できます。

```js
for (let i = 0; i < 8; i++) {
  const angle = i / 8 * Math.PI * 2;
  objects.sphere({
    x: Math.cos(angle) * 2,
    y: 0.5,
    z: -3 + Math.sin(angle) * 2,
    color: 0xff77cc
  });
  await wait(0.1);
}
```

## 実行環境と安全上の注意

- 対応ブラウザーではコードを Web Worker で実行し、60秒でタイムアウトします。
- Worker が使えない環境では互換用の実行経路を使います。
- Worker 内では `window`、`document`、`THREE` などのブラウザー・描画オブジェクトへ直接アクセスできません。用意された API を使ってください。
- 実行コードは信頼できる自分のコードだけを実行してください。共有されたコードは内容を確認してから実行してください。
- 共有機能はコード文字列を参加者へ送る機能です。共有コードを自動実行することはありません。
- 物理・アニメーション・UI パネル・作成したオブジェクトは、不要になったら停止・削除してください。

## 例題とミッション

画面の「例題」から基本操作、繰り返し、座標計算、UI、物理を試せます。「ミッション」では課題を選び、コードを変更して実行すると達成状況が判定されます。

## 開発者向け

Code Lab の実装は `sample/plugins/code-lab/` にあります。部屋ごとの例題・ミッションは `sample/rooms/<room>/code-lab-content.js` に分離し、`installCodeLab({ examples, challenges, evaluateChallenge, ... })` で渡します。
