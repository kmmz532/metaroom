# はじめての部屋

約45分で、自分の部屋を1つ作る。椅子に座り、明かりを切り替え、壁の照明の色を選び、扉を開けて、窓から空の見える奥の部屋へ進める。明かり・照明・扉は、招待した人にも同じ状態で表示される。

必要なものは、パソコン、Chrome、文字を編集するアプリ（メモ帳でもよい）だけである。インストールは不要である。作りたい物が決まっている場合は、[作りたい物から探す](#作りたい物から探す)を先に見る。完成した形は [examples/first-room](../examples/first-room/README.md) にある。

| 手順 | 内容 | 目安 |
|---|---|---|
| 1 | 歩ける部屋を表示する | 5分 |
| 2 | 壁・椅子・看板を置く | 7分 |
| 3 | 明かりを操作できるようにする | 8分 |
| 4 | ボタンで色を選べる照明を作る | 10分 |
| 5 | 扉を作る | 5分 |
| 6 | 窓の外に空と地面を作る | 5分 |
| 7 | 置き方を確かめる | 2分 |
| 8 | ほかの人を招待する | 5分 |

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
      const app = Metaroom.createMetaroom({ title: 'はじめての部屋', plugins: [Metaroom.daylightPlugin(), pluginRoom()] });
      const player = Metaroom.createPlayer(app);
      app.start();
    </script>
  </body>
</html>
```

`room.js`：

```js
function pluginRoom() {
  const { THREE, EntityObject, ObjectView, surfaceMesh, Door, DoorView } = Metaroom;

  // 物の種類

  return {
    id: 'first-room',
    setup(context) {
      const { objects, entities } = context;
      objects.addFloor({ size: [8, 12], surface: 'wood' });

      // 置く物
    }
  };
}
```

`index.html` をダブルクリックで開く。`W`・`A`・`S`・`D` キーで歩き、マウスのドラッグで見回す。

表示されない場合は、`F12` キーで開く画面の「Console」に理由が表示される。以降の手順でも同じである。

## 2. 壁・椅子・看板を置く

位置は `[横, 高さ, 奥行き]` で、単位はmとする。最初に立つ場所が `[0, 0, 0]`、正面の奥が奥行きのマイナス側である。箱の位置は中心を表すため、高さ0.7 mのテーブルは、高さ0.35の位置に置くと床に接する。

`room.js` の `// 置く物` の下に追加する。

```js
      // 壁と天井
      objects.addRoom({ size: [8, 12], floor: false, openings: { north: [{ width: 3, height: 1.2, bottom: 0.9 }] } });
      // 奥の部屋との仕切り。中央に幅1.6 mの出入口を空ける
      objects.addWall({ from: [-4, -3], to: [4, -3], openings: [{ width: 1.6, height: 2.1 }] });

      // 椅子とテーブル
      objects.addBox({ size: [0.5, 0.45, 0.5], position: [-2, 0.225, -1], surface: 'wood', color: 0x6b4423, seat: true });
      objects.addBox({ size: [0.9, 0.7, 0.9], position: [2, 0.35, -1], surface: 'wood', color: 0x6b4423 });

      // 看板
      objects.addText('ようこそ', { position: [-2.4, 1.8, -2.88], width: 1.6, height: 0.5, background: '#33475b' });
```

保存してページを再読み込みする。`openings` は壁に空ける穴で、`bottom` を指定すると窓になる。壁は通り抜けられない。椅子に近づいて `X` キーを押すと座り、もう一度押すと立つ。

`surface` は質感の名前である。`'tile'`・`'concrete'`・`'brick'`・`'metal'` などに変えて試す（[質感の一覧](plugin-api.md#質感)）。色も変える場合は `color` を併せて指定する。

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
      this.light.intensity = on ? 6 : 0;
      if (this.on !== undefined && this.on !== on) this.playSound('audio/switch');
      this.on = on;
    }
  }
```

`setup` の最後（看板の下）に追加する。

```js
      // 明かり
      const lamp = new Lamp();
      entities.place('lamp', lamp, { position: [2, 0.85, -1], view: new LampView(lamp), label: '明かり' });
```

明かりは、強さ（`intensity`）を0にして消す。`visible` で消すと、切り替えの際に表示が一時的に止まる。

再読み込みして、テーブルに近づく。「切り替える 明かり」と表示されたら、`E` キーを押す。音が鳴って明かりが切り替わる。

`playSound` は、物の位置から音を鳴らす。内蔵の音は `'audio/switch'`・`'audio/success'`・`'audio/error'`・`'audio/unlock'`・`'audio/door'`・`'audio/chime'`・`'audio/click'` で、音声ファイルのURLも指定できる。

操作を増やす場合は、`actions` に名前を追加し、同じ名前のメソッドを書く。状態を変更できるのは、このメソッドの中だけである。

## 4. ボタンで色を選べる照明を作る

1つの物の決まった場所を押せるようにするには、`button(部品, 操作名, 値)` で、見た目の部品と操作を結び付ける。壁に取り付ける照明に、色を選ぶボタンを3つ付ける。

`LampView` の下に追加する。

```js
  const COLORS = [0xffb46b, 0x7fd4ff, 0xff8fb8];
  class WallLight extends EntityObject {
    static state = { color: 0 };
    static actions = { choose: { label: '選ぶ', accepts: (n) => Number.isInteger(n) && n >= 0 && n < COLORS.length } };
    choose(player, n) { this.state.color = n; }
  }
  class WallLightView extends ObjectView {
    constructor(wallLight) {
      super(wallLight);
      const frame = surfaceMesh(new THREE.BoxGeometry(0.8, 0.7, 0.05), 'wood');
      this.panel = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.4, 0.03), new THREE.MeshBasicMaterial());
      this.panel.position.set(0, 0.1, 0.03);
      this.light = new THREE.PointLight(0xffffff, 3, 5);
      this.light.position.z = 0.6;
      this.add(frame, this.panel, this.light);
      COLORS.forEach((color, n) => {
        const key = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.04), new THREE.MeshStandardMaterial({ color }));
        key.position.set((n - 1) * 0.22, -0.22, 0.04);
        this.add(key);
        this.button(key, 'choose', n);
      });
    }
    update() {
      const color = COLORS[this.object.state.color];
      this.panel.material.color.set(color);
      this.light.color.set(color);
    }
  }
```

`setup` の最後に追加する。

```js
      // 壁の照明
      const wallLight = new WallLight();
      entities.place('wall-light', wallLight, { position: [2.4, 1.4, -2.87], view: new WallLightView(wallLight), label: '照明の色' });
```

再読み込みして、仕切りの右側の照明に近づく。マウスで狙ったボタンが明るくなり、クリックすると音が鳴って色が変わる。

値を受け取る操作では、1つ目に操作した参加者、2つ目に値を受け取る。`accepts` は、受け取ってよい値かを検査する。

## 5. 扉を作る

よく使用する物は、規則と見た目が用意されている。扉は `Door` と `DoorView` で、仕切りの出入口に置く。

`setup` の最後に追加する。

```js
      // 扉
      const door = new Door({ width: 1.6 });
      entities.place('door', door, { position: [0, 0, -3], view: new DoorView(door, { style: 'double', window: true }), label: '扉' });
```

再読み込みして、扉の前まで歩く。閉じている間は止まり、`E` キーで開けると奥へ進める。`style` は `'swing'`（開き戸）・`'slide'`（引き戸）・`'double'`（両開き）から選ぶ。

番号盤や鍵で開く扉も、同じ部品で作る（[扉と番号盤](plugin-api.md#扉と番号盤)）。

## 6. 窓の外に空と地面を作る

`setup` の最後に追加する。

```js
      // 窓の外
      context.render.scene.add(context.plugin('daylight').createSky({ radius: 110 }));
      objects.addFloor({ size: [80, 80], position: [0, -0.1, 0], surface: 'earth' });
```

再読み込みして奥の部屋へ進むと、窓から空と地面が見える。空の色は、端末の時刻に合わせて変わる。時刻を固定する方法は[daylightプラグイン](plugin-api.md#daylight-プラグイン)に示す。

## 7. 置き方を確かめる

「Console」に `app.objects.inspect()` と入力する。重なってちらつく面、遮られた看板、宙に浮いた物、半分が床に埋まった物、ふさがれた扉、開口部に合わない扉、覆われた出入口があると、種類と位置が表示される。空の配列 `[]` であれば問題はない。物を追加するたびに確かめる。

## 8. ほかの人を招待する

1. 画面上部の「マルチ」を開き、部屋を作成する。
2. 表示された招待コードを相手に伝える。
3. 相手が同じページを開き、「マルチ」から招待コードで参加する。

手元で試す場合は、同じページを2つの画面で開く。片方で明かりや扉を操作すると、もう片方でも変わる。通信のコードを書く必要はない。

離れた人と使用するには、2つのファイルをWebサイトとして公開する。[GitHub Pages](https://docs.github.com/ja/pages/quickstart) などの、ファイルを置くだけのサービスで動作する。

## 作りたい物から探す

操作と表示は、できるだけ部屋の中の物で作る。画面に重ねるダイアログは、設定や名前の入力など、部屋の中の物では表せない場合に使用する。

| 作りたい物 | 使用するもの |
|---|---|
| ボタン・スイッチ・レバーの付いた物 | [見た目の部品を押す](plugin-api.md#見た目の部品を押す) |
| 文字・動画・ボタンを並べた画面 | [スクリーン](script-tag.md#スクリーンホログラム) |
| 部屋・壁・出入口・窓 | [部屋と壁](script-tag.md#部屋と壁) |
| 扉・番号盤・鍵で開く仕掛け | [扉と番号盤](plugin-api.md#扉と番号盤) |
| 椅子・ベンチ（座れる物） | `seat: true`（上の手順2）。[配布されているモデル](script-tag.md#モデルと画像を置く)でも同じ |
| メモ・手紙、手に取って見る物 | [手に取って見る・文章を読ませる](script-tag.md#手に取って見る文章を読ませる) |
| 看板・ポスター・説明文 | `objects.addText`（上の手順2） |
| 壁に掛ける物・台に置く物、置き間違いの確認 | [位置を合わせる](script-tag.md#位置を合わせる置き間違いを調べる) |
| 配布されているモデル・画像・音声 | [モデルと画像を置く](script-tag.md#モデルと画像を置く) |
| 段差・ホームと線路・掘り下げた床 | [高さの違う床](script-tag.md#高さの違う床) |
| 動き続ける物（列車・羽根・点滅） | [動き続ける物](plugin-api.md#動き続ける物) |
| 持ち運べる物 | [部品を付ける](plugin-api.md#部品を付ける) |
| 条件がそろうまで断る操作、ほかの物と連動する物 | [共有する物](plugin-api.md#共有する物)の `refuse` と `this.world` |
| 木・タイル・布・金属などの質感 | [質感](plugin-api.md#質感) |
| 短い知らせ・画面の端のボタン・入力画面 | [画面の部品](plugin-api.md#画面の部品) |
| 音（内蔵の効果音・音声ファイル） | [audioプラグイン](plugin-api.md#audio-プラグイン) |
| 空・昼夜・屋外 | [daylightプラグイン](plugin-api.md#daylight-プラグイン) |
| 階段 | [stairsプラグイン](plugin-api.md#stairs-プラグイン) |
| 池・水面 | [waterプラグイン](plugin-api.md#water-プラグイン) |
| 離れた部屋をつなぐ | [部屋間の移動](plugin-api.md#部屋間の移動portal) |
| アバターを変える、画面の部品を減らす | [scriptタグ版](script-tag.md) |
| ファイルを分けて大きく作る（npm版） | [examples/minimal-world](../examples/minimal-world/README.md) |
