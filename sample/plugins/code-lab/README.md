# Code Lab

Code Lab は、Metaroom のワールド内で JavaScript を書き、アバター・3D オブジェクト・UI・Metaroom 本体を操作するための実験環境です。

実験環境なので、セキュリティのための制約は付けていません。コードは本体スレッドで直接実行され、`context` / `host` / `app` / `player` / `THREE` / `scene` / `document` / `window` などへそのまま触れます。Metaroom 本体側の安全設計は別で、Code Lab を読み込んでいないワールドには影響しません。

簡単な標準 API（`avatar` / `objects` / `ui` / `wait` / `input`）もそのまま使えます。細かくやりたくなったら本体へ直接降りてください。

## まず実行する

```js
const box = objects.box({ x: 0, y: 0.5, z: -2, color: 0x39d5ff });
await avatar.walk(1);
await avatar.turn(90);
box.move({ x: 1, y: 0, z: 0 });
console.log('できた！');
```

「実行」を押すとコードが動きます。実行中は同じボタンで停止できます。コードは入力中に自動保存されます。

## 本体へ直接触る

実行コードの中では、次の名前が使えます。

| 名前 | 中身 |
| --- | --- |
| `context` / `host` | プラグインが受け取る context そのもの |
| `app` | アプリ全体（部屋側から渡された場合） |
| `player` | 自分のアバター実体（`player.group` が THREE.Group） |
| `THREE` | three.js そのもの |
| `scene` / `camera` | シーンとカメラ |
| `group` | Code Lab の部屋のグループ |
| `sandbox` | 作業台のグループ（`objects` の置き場所） |
| `hooks` | フック |
| `document` / `window` | ブラウザの DOM と window |
| `metaroom` | 下記のまとめ入口 |
| `codeLab` | Code Lab ランタイム自身 |

```js
// プラグインAPIそのものを取得して呼ぶ（関数もMeshもそのまま渡せる）
const portal = metaroom.plugins.get('portal');
console.log('現在の部屋:', portal.room());
console.log('読み込み済み:', metaroom.plugins.list());

// アバターの実物を直接動かす
player.group.position.set(0, 2, -3);
avatar.teleport(0, 0, -2);

// THREE で自分で作って置く
const mesh = new THREE.Mesh(
  new THREE.TorusKnotGeometry(0.4, 0.12, 100, 16),
  new THREE.MeshStandardMaterial({ color: 0xff77cc })
);
mesh.position.set(0, 1, -3);
objects.add(mesh);

// DOM も触れる
document.title = 'Code Lab から変更';
```

`metaroom` には `context` / `host` / `app` / `scene` / `camera` / `renderer` / `hooks` / `player` / `avatar` / `group` / `sandbox` / `THREE` と、`plugins.get(id)` / `plugins.has(id)` / `plugins.list()` / `plugins.map`、`call(pluginId, methodName, ...args)` が入っています。

## Code Lab が用意する API

### `avatar`

| API | 説明 |
| --- | --- |
| `await avatar.walk(seconds = 1)` | 前進する。時間は秒 |
| `await avatar.strafe(seconds = 1, direction = 'right')` | 左右に移動。direction は `left` / `right` |
| `await avatar.turn(degrees = 90)` | 指定角度だけ回転。単位は度 |
| `avatar.position()` | 現在位置を `[x, y, z]` で取得（`await` してもよい） |
| `avatar.rotation()` | 現在の向きを度で取得（-180 より大きく 180 以下） |
| `avatar.teleport(x, y, z)` | その場所へ直接移動 |
| `avatar.setRotation(degrees)` | 向きを直接設定 |
| `avatar.player` / `avatar.group` | アバター実体とその THREE.Group |

時間・角度に上限はありません。`rotation()` は `turn()` と同じ符号で、`turn(90)` すると値が 90 増えます。位置と向きは `if` の条件にも使えます。

```js
const [x, y, z] = avatar.position();
const angle = avatar.rotation();
if (x > 2 && angle > 45) {
  console.log('右側で、右を向いている');
}
```

### `objects`

次の関数で3Dオブジェクトを作れます。座標の単位はメートル相当で、Code Lab の作業エリアを基準にします。個数・座標・大きさに上限はありません。`size` / `width` / `height` / `depth` / `radius` / `tube` / `rotation` / `scale` / `material` / `parent` も指定できます。

```js
const box = objects.box({ x: 0, y: 0.5, z: -2, color: 0xff8844 });
const ball = objects.sphere({ x: 1, y: 1, z: -3 });
const cylinder = objects.cylinder({ x: -1, y: 0.5, z: -2 });
const cone = objects.cone({ x: 0, y: 0.5, z: -4 });
const ring = objects.torus({ x: 2, y: 1, z: -3 });
```

作成したオブジェクトのハンドルで操作できます。`handle.mesh` が THREE.Mesh そのもの、`handle.body` が物理の状態です。

| API | 説明 |
| --- | --- |
| `move({ x, y, z })` | 相対移動 |
| `setPosition({ x, y, z })` / `position()` | 位置の設定・取得 |
| `rotate(degrees)` / `setRotation({ x, y, z })` | 回転 |
| `scale(number \| { x, y, z })` | 大きさを変更 |
| `color(value)` | 色を変更（THREE の色として解釈できる値） |
| `opacity(number)` | 透明度を変更 |
| `emissive(color, intensity = 1)` | 発光色・強さを設定 |
| `visible(boolean)` | 表示・非表示 |
| `animate(properties, options)` | アニメーション（easing に関数も渡せる） |
| `stopAnimation()` | アニメーション停止 |
| `physics(options)` | 物理設定（`mass` / `gravity` / `restitution` / `friction` / `enabled` / `floor`） |
| `applyForce({ x, y, z })` | 力を加える |
| `applyImpulse({ x, y, z })` | 瞬間的な力を加える |
| `clearForce()` | 力を解除 |
| `velocity()` / `velocity({ x, y, z })` | 速度の取得・設定 |
| `remove()` | オブジェクトを削除 |

`objects.add(object)` で自分で作った THREE オブジェクトを置け、`objects.list()` で一覧、`objects.clear()` で Code Lab で作成したオブジェクトをすべて削除します。物理の床に乗せたくない場合は `physics({ floor: false })`、物理自体を止める場合は `physics({ enabled: false })` です。

### `wait`・`input`・`console`

```js
await wait(0.5);                       // 0.5秒待つ（上限なし）
if (input.isKeyDown('Space')) {        // キー状態を調べる
  console.log('Space が押されている');
}
console.warn('警告');
console.error('エラー');
```

`input.isKeyDown` には `Space`、`KeyW` など KeyboardEvent の `code` または `key` を渡せます。`input.keys` が押下中キーの Set です。エディターにフォーカスがある間は、キー入力はゲーム側に渡しません。

### `ui`

ワールド内にパネルを作れます。枚数・要素数・文字数・位置・大きさに上限はありません。

```js
const panel = ui.panel({ title: 'マイゲーム' });
panel.text('スコア: 0');
panel.button('スタート', () => console.log('開始！'));

// ホログラム要素をそのまま渡すこともできる
panel.element({ type: 'html', element: document.createElement('div'), safety: false, interactive: true });

// 不要になったら片付ける
panel.remove();
```

`panel.hologram` / `panel.state` で実物にも触れます。`ui.host` が UI ホスト自身です。

## JavaScript

`const` / `let` / 関数 / 配列 / オブジェクト / `if` / `for` / `while` / `async` / `await` / `Math` など、通常の JavaScript を利用できます。`fetch` や `import()` などブラウザでできることはだいたいできます。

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

## 実行環境と注意

- コードは本体スレッドで直接実行されます。サンドボックスもタイムアウトもありません。
- 無限ループや重い同期処理は画面ごと止まります（停止ボタンも効きません）。ページを再読み込みしてください。
- 本体の状態を壊すこともできます。壊したら再読み込みで戻ります。
- 共有機能はコード文字列を参加者へ送る機能です。共有されたコードは「みんなのコード」で読み込むだけで、自動実行はされません。実行するかどうかは受け取った人が決めます。
- 物理・アニメーション・UI パネル・作成したオブジェクトは、不要になったら停止・削除してください。

## 例題とミッション

画面の「例題」から基本操作、繰り返し、座標計算、UI、物理を試せます。「ミッション」では課題を選び、コードを変更して実行すると達成状況が判定されます。

## 開発者向け

Code Lab の実装は `sample/plugins/code-lab/` にあります。部屋ごとの例題・ミッションは `sample/rooms/<room>/code-lab-content.js` に分離し、`installCodeLab({ examples, challenges, evaluateChallenge, ... })` で渡します。本体への直接参照は `app` / `scene` / `context`（または `host`）で渡してください。
