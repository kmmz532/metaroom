# はじめての部屋

約30分で、自分の部屋を1つ作る。椅子に座り、明かりを切り替え、扉を開けて奥の部屋へ進める。明かりと扉は、招待した人にも同じ状態で表示される。

必要なものは、パソコン、Chrome、文字を編集するアプリ（メモ帳でもよい）だけである。インストールは不要である。完成した形は [examples/first-room](../examples/first-room/README.md) にある。

| 手順 | 内容 | 目安 |
|---|---|---|
| 1 | 歩ける部屋を表示する | 5分 |
| 2 | 壁・椅子・看板を置く | 7分 |
| 3 | 明かりを操作できるようにする | 8分 |
| 4 | 扉を作る | 5分 |
| 5 | ほかの人を招待する | 5分 |

## 1. 歩ける部屋を表示する

フォルダーを1つ作り、次の2つのファイルを保存する。文字コードはUTF-8とする。

`index.html`：

```html
<!DOCTYPE HTML>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>はじめての部屋</title>
    <link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css" />
  </head>
  <body>
    <script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
    <script src="room.js"></script>
    <script>
      const app = Metaroom.createMetaroom({ title: 'はじめての部屋', plugins: [pluginRoom()] });
      const player = Metaroom.createPlayer(app);
      app.start();
    </script>
  </body>
</html>
```

`room.js`：

```js
function pluginRoom() {
  const { THREE, EntityObject, ObjectView } = Metaroom;

  // 物の種類

  return {
    id: 'first-room',
    setup(context) {
      const { objects, entities } = context;
      objects.addFloor({ size: [8, 12], color: 0x9a7350 });

      // 置く物
    }
  };
}
```

`index.html` をダブルクリックで開く。`W`・`A`・`S`・`D` キーで歩き、マウスのドラッグで見回す。

表示されない場合は、`F12` キーで開く画面の「Console」に理由が表示される。以降の手順でも同じである。

## 2. 壁・椅子・看板を置く

位置は `[横, 高さ, 奥行き]` で、単位はmとする。最初に立つ場所が `[0, 0, 0]`、正面の奥が奥行きのマイナス側である。位置は物の中心を表すため、高さ2.6 mの壁は、高さ1.3の位置に置くと床に接する。

`room.js` の `// 置く物` の下に追加する。

```js
      // 壁
      const wall = { color: 0xf2e8d5 };
      objects.addBox({ ...wall, size: [8, 2.6, 0.2], position: [0, 1.3, 6] });
      objects.addBox({ ...wall, size: [8, 2.6, 0.2], position: [0, 1.3, -6] });
      objects.addBox({ ...wall, size: [0.2, 2.6, 12], position: [-4, 1.3, 0] });
      objects.addBox({ ...wall, size: [0.2, 2.6, 12], position: [4, 1.3, 0] });
      // 奥の部屋との仕切り。中央の1.6 mを空ける
      objects.addBox({ ...wall, size: [3.2, 2.6, 0.2], position: [-2.4, 1.3, -3] });
      objects.addBox({ ...wall, size: [3.2, 2.6, 0.2], position: [2.4, 1.3, -3] });

      // 椅子とテーブル
      objects.addBox({ size: [0.5, 0.45, 0.5], position: [-2, 0.225, -1], color: 0x6b4423, seat: true });
      objects.addBox({ size: [0.9, 0.7, 0.9], position: [2, 0.35, -1], color: 0x6b4423 });

      // 看板
      objects.addText('ようこそ', { position: [-2.4, 1.8, -2.88], width: 1.6, height: 0.5, background: '#33475b' });
```

保存してページを再読み込みする。壁は通り抜けられない。椅子に近づいて `X` キーを押すと座り、もう一度押すと立つ。

色や位置の数字を変えて、置き方を試す。

## 3. 明かりを操作できるようにする

状態が変わり、全員で共有する物は、規則と見た目を分けて書く。

- `EntityObject`：状態（`state`）と、できる操作（`actions`）
- `ObjectView`：状態に合わせた見た目

`// 物の種類` の下に追加する。

```js
  class Lamp extends EntityObject {
    static state = { on: true };
    static actions = { toggle: { label: '切り替える' } };
    toggle() { this.state.on = !this.state.on; }
  }
  class LampView extends ObjectView {
    constructor(lamp) {
      super(lamp);
      this.bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15), new THREE.MeshBasicMaterial());
      this.light = new THREE.PointLight(0xffd9a0, 6, 6);
      this.add(this.bulb, this.light);
    }
    update() {
      const { on } = this.object.state;
      this.bulb.material.color.set(on ? 0xffe9b0 : 0x555555);
      this.light.visible = on;
    }
  }
```

`setup` の最後（看板の下）に追加する。

```js
      // 明かり
      const lamp = new Lamp();
      entities.place('lamp', lamp, { position: [2, 0.85, -1], view: new LampView(lamp), label: '明かり' });
```

再読み込みして、テーブルに近づく。「切り替える 明かり」と表示されたら、`E` キーを押す。

操作を増やす場合は、`actions` に名前を追加し、同じ名前のメソッドを書く。状態を変更できるのは、このメソッドの中だけである。

## 4. 扉を作る

閉じている間だけ通れない扉を、仕切りの中央に置く。`collider` は当たり判定で、開閉の状態から決める。

`LampView` の下に追加する。

```js
  class Door extends EntityObject {
    static state = { open: false };
    static actions = { toggle: { label: '開閉する' } };
    static collider = (door) => (door.state.open ? 'none' : { mode: 'hard', size: [1.6, 0.2], height: 2.6, top: false });
    toggle() { this.state.open = !this.state.open; }
  }
  class DoorView extends ObjectView {
    constructor(door) {
      super(door);
      this.panel = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.6, 0.1), new THREE.MeshLambertMaterial({ color: 0x8a5a2b }));
      this.panel.position.y = 1.3;
      this.add(this.panel);
    }
    update() { this.panel.position.x = this.object.state.open ? 1.6 : 0; }
  }
```

`setup` の最後に追加する。

```js
      // 扉
      const door = new Door();
      entities.place('door', door, { position: [0, 0, -3], view: new DoorView(door), label: '扉' });
```

再読み込みして、扉の前まで歩く。閉じている間は止まり、`E` キーで開けると奥へ進める。

## 5. ほかの人を招待する

1. 画面上部の「マルチ」を開き、部屋を作成する。
2. 表示された招待コードを相手に伝える。
3. 相手が同じページを開き、「マルチ」から招待コードで参加する。

手元で試す場合は、同じページを2つの画面で開く。片方で明かりや扉を操作すると、もう片方でも変わる。通信のコードを書く必要はない。

離れた人と使用するには、2つのファイルをWebサイトとして公開する。[GitHub Pages](https://docs.github.com/ja/pages/quickstart) などの、ファイルを置くだけのサービスで動作する。

## 次に試すこと

| したいこと | 文書 |
|---|---|
| 持てる物を置く | [部品を付ける](plugin-api.md#部品を付ける) |
| 離れた部屋をつなぐ | [部屋間の移動](plugin-api.md#部屋間の移動portal) |
| アバターを変える、画面の部品を減らす | [scriptタグ版](script-tag.md) |
| ファイルを分けて大きく作る（npm版） | [examples/minimal-world](../examples/minimal-world/README.md) |
