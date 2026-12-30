# AI向け制作ガイド

Metaroomで3Dの部屋やゲームを作るAIに渡す文書である。この1枚で、空のフォルダーから、複数人で遊べる作品の完成と確認まで進められる。人が初めて作る場合は[はじめての部屋](https://github.com/kmmz532/metaroom/blob/main/docs/getting-started.md)を参照する。

作品の内容（題材・筋・部屋・謎・禁止事項）は、この文書には含まない。作品のリポジトリの `AGENTS.md` などに書く。

## 1. 必ず守ること

1. 状態が変わる物は `EntityObject`、見た目は `ObjectView` に分けて書く。通信のコードは書かない。全員の画面で自動的に一致する。
2. 状態と位置を変えるのは、`EntityObject` の操作（`actions` に書いたメソッド）と `tick` の中だけとする。
3. 規則の中で `Math.random()`・`Date`・`setTimeout`・THREE・DOMを使用しない。`this.world.random()` と `this.world.time`（秒）を使用する。
4. 操作・読み物・表示は、部屋の中の物で作る。ダイアログと独自のCSSは、部屋の中の物で表しにくい場合に限る。
5. 壁に付ける物は、壁の内側の面より手前に置く。壁の中に入った物は見えない。
6. 自作の前に、[5](#5-本体にある機能)の表にあるかを確かめる。
7. 作った物は画面で見る。「できた」と報告するのは、画面と操作の両方で確かめたものに限る。

## 2. 最小の構成

ビルドもインストールも不要である。次の2つのファイルを同じフォルダーに置き、`index.html` をダブルクリックで開く。

`index.html`：

```html
<!DOCTYPE html>
<html lang="ja">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>作業室</title>
    <link rel="stylesheet" href="https://kmmz.jp/metaroom/metaroom.min.css" />
  </head>
  <body>
    <script src="https://kmmz.jp/metaroom/metaroom.min.js"></script>
    <script src="game.js?v=1"></script>
    <script>
      const app = Metaroom.createMetaroom({ title: '作業室', lighting: 0.5, plugins: [pluginGame()] });
      const player = Metaroom.createPlayer(app);
      app.start();
    </script>
  </body>
</html>
```

- `lighting` は全体の明るさの倍率とする。暗い場面でも `0.12` 程度を残す。
- 描くのはカメラから30 m先までとする。屋外など遠くまで見せる場合は、`viewDistance: 120` のように距離（m）を加える。
- `app` と `player` は `<script>` の直下に書く。確認の道具が使用する。
- 参加者を人の姿で表示する場合は、標準アバターの一覧を読み込み、`createPlayer` へ渡す。読み込むだけでは反映されず、青い筒の形のままになる。`id` は `pixel`・`voxel`・`kernel`・`shell` で、先頭が初期のアバターになる。

  ```html
  <script src="https://kmmz.jp/metaroom/metaroom-default-avatars.min.js"></script>
  ```

  ```js
  const models = MetaroomDefaultAvatars.DEFAULT_AVATAR_MODELS.filter(({ id }) => id === 'pixel' || id === 'voxel');
  const player = Metaroom.createPlayer(app, { avatar: { defaultModels: models } });
  ```
- 普通の `<script>` では、全ファイルが名前を共有する。クラスと定数は関数の中に書くか、作品に固有の接頭辞を付ける。

`game.js`。鍵を取って扉を開け、奥のレバーで明かりを点ける。この文書の基本の書き方をすべて含む。

```js
function pluginGame() {
  const { THREE, EntityObject, ObjectView, Holdable, Door, DoorView, TextObject, surfaceMesh } = Metaroom;

  // 手に持てる物。持つ・置くは Holdable が受け持つ
  class Key extends EntityObject {
    components = { holdable: new Holdable() };
  }
  class KeyView extends ObjectView {
    constructor(key) {
      super(key);
      const brass = new THREE.MeshStandardMaterial({ color: 0xc9a54a, metalness: 0.6, roughness: 0.35 });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.008, 8, 20), brass);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.12, 0.01), brass);
      const bit = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.03, 0.01), brass);
      ring.position.y = 0.17;
      bar.position.y = 0.08;
      bit.position.set(0.02, 0.035, 0);
      this.add(ring, bar, bit);
    }
  }
  const holds = (world, id) => Boolean(world.object(id)?.component(Holdable)?.state.heldBy);

  // 押す部品のある物。答えは左と右を上げ、中央を下げる
  const LEVERS = [{ id: 'left', name: '左' }, { id: 'middle', name: '中央' }, { id: 'right', name: '右' }];
  class Panel extends EntityObject {
    static state = { left: false, middle: false, right: false, power: false };
    static actions = {
      pull: { label: '切り替える', reach: 2.4, accepts: (id) => LEVERS.some((lever) => lever.id === id) }
    };
    pull(player, id) {
      if (this.state.power) return this.refuse('送電中は動かせません');
      this.state[id] = !this.state[id];
      if (this.state.left && this.state.right && !this.state.middle) this.state.power = true;
    }
  }
  class PanelView extends ObjectView {
    constructor(panel, light) {
      super(panel);
      this.light = light;
      const board = surfaceMesh(new THREE.BoxGeometry(1.4, 0.8, 0.06), 'steel', { color: 0x9aa3a8 });
      board.position.z = 0.03; // 原点を盤の背面にする
      this.add(board);
      this.arms = LEVERS.map((lever, i) => {
        const root = new THREE.Group();
        root.position.set((i - 1) * 0.4, 0, 0.06);
        const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.4, 0.02), new THREE.MeshStandardMaterial({ color: 0x33383d }));
        const arm = new THREE.Group();
        const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.18, 12), new THREE.MeshStandardMaterial({ color: 0xc4c9ce, metalness: 0.6, roughness: 0.35 }));
        rod.rotation.x = Math.PI / 2;
        rod.position.z = 0.09;
        const grip = new THREE.Mesh(new THREE.SphereGeometry(0.04, 18, 12), new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.4 }));
        grip.position.z = 0.18;
        arm.add(rod, grip);
        root.add(plate, arm);
        // 部品の名前は、部屋の中でも読めるように札で示す（label は案内に出る名前）
        const tag = new TextObject(lever.name, { position: [0, 0.27, 0.006], width: 0.2, height: 0.08, fontSize: 280, color: '#1d2226', background: '#f1efe6' });
        root.add(tag.mesh);
        this.add(root);
        this.button(root, 'pull', lever.id, { label: lever.name, sound: 'audio/switch' });
        return arm;
      });
    }
    update() {
      const { state } = this.object;
      LEVERS.forEach((lever, i) => { this.arms[i].rotation.x = state[lever.id] ? -0.7 : 0.7; });
      this.light.intensity = state.power ? 9 : 0.6;
      if (this.power === false && state.power) this.playSound('audio/success');
      this.power = state.power;
    }
  }

  return {
    id: 'game',
    setup(context) {
      const { objects, entities } = context;

      // 部屋。隣の部屋は beside で並べる
      const hall = objects.addRoom({
        size: [6, 6], height: 2.8, floor: 'wood', wall: 'plaster', ceiling: 'ceiling',
        openings: { north: [{ at: 0, width: 1.2, height: 2.2 }] }
      });
      const store = objects.addRoom({ size: [6, 5], height: 2.8, floor: 'concrete', wall: 'tile', ceiling: 'ceiling', beside: { room: hall, side: 'north', at: 0 } });
      objects.addLight({ position: [0, 2.5, 0], color: 0xffe2b8, intensity: 9, distance: 10 });
      const light = objects.addLight({ position: [store.position[0], 2.5, store.position[2]], color: 0xfff1d6, intensity: 0.6, distance: 10 });

      // 動かない物。箱の position は中心のため、床に置く箱の高さは半分にする
      objects.addBox({ size: [1.2, 0.7, 0.6], position: [-1.8, 0.35, -1.5], surface: 'wood', color: 0x7a4f2c });
      objects.addBox({ size: [0.45, 0.45, 0.45], position: [-1.8, 0.225, -0.7], surface: 'wood', color: 0x5b3a20, seat: true });

      // 壁の内側の面は「部屋の中心 ± 大きさの半分」
      const hallNorth = hall.position[2] - hall.size[1] / 2;
      const storeNorth = store.position[2] - store.size[1] / 2;
      objects.addText('奥の明かりは、両端だけを上げると点く', { position: [1.8, 1.6, hallNorth + 0.01], width: 1.4, height: 0.4, color: '#2d2a24', background: '#f4efdf' });

      const key = new Key();
      entities.place('key', key, { position: [-1.8, 0.7, -1.5], view: new KeyView(key), label: '鍵' });

      // 扉。doorways を使用すると、開口部と位置・寸法が一致する
      const [entry] = hall.doorways.north;
      const door = new Door({ width: entry.width, height: entry.height, locked: (world) => (holds(world, 'key') ? null : '鍵がかかっています。机の上を探してください') });
      entities.place('door', door, { position: entry.position, yaw: entry.yaw, view: new DoorView(door, { style: 'swing', surface: 'wood' }), label: '扉' });

      const panel = new Panel();
      entities.place('panel', panel, { position: [0, 1.4, storeNorth], view: new PanelView(panel, light), label: '分電盤' });
    }
  };
}
```

## 3. 座標と寸法

- 単位はm。位置は `[横, 高さ, 奥行き]`。開始位置は `[0, 0, 0]`、最初の正面は北（-Z）。東が +X。
- `addBox`・`addCylinder` の `position` は中心、`addModel` は底面の中央、`Door` は開口部の床の中央である。
- `entities.place` の `position` は、見た目の原点の世界座標である。見た目の部品は、その原点からの相対位置で書く。
- 操作できる距離は、体から押す部品までで判定する。`button()` の部品がない物は、物の `position` までとする。既定は1.6 m で、`actions` の `reach` で変える。`Keypad` など既製の物は、`place` の `reach` で指定する。
- 目の高さは約1.5 m。操作する物は高さ0.8〜1.7 m、読ませる文字は1.2〜2 mに置く。2 m離れて読む文字は、高さ4 cm以上とする。
- 面を重ねるときは5 mm以上離す。同じ位置に2つの面があると、ちらつく。
- 向きは `yaw`（ラジアン）。正面は +Z で、東の壁に付けて西へ向ける場合は `-Math.PI / 2` とする。

## 4. 共有する物の書き方

| 書くこと | 書き方 |
|---|---|
| 状態 | `static state = { open: false }`。JSONにできる値だけを入れる |
| 操作 | `static actions = { toggle: { label: '開ける' } }` と、同じ名前のメソッド `toggle(player)` |
| 値を受け取る操作 | `press: { label: '押す', accepts: (n) => … }` と `press(player, n)`。`accepts` は必須 |
| 断る | `return this.refuse('短い理由')`。次に何を見ればよいかを伝える |
| ほかの物を読む | `this.world.object('id')?.state.…` |
| 時間で変わる規則 | `tick(dt)`。動いている間だけ `awake()` で `true` を返す |
| 案内を出す条件 | 操作の `when: (part, player) => …`、または `place` の `prompts: () => …` |
| 部品を押せるようにする | 見た目の中で `this.button(部品, '操作名', 値, { label })`。値がない操作は `null` を渡す |
| つまみなどを、見ながらホイールで選べるようにする | `this.button(部品, 'turn', null, { label, wheel: 'turnBy' })`。`turnBy` は `accepts` を付け、`1` か `-1` を受け取る。押したときと同じ操作でよければ `wheel: true` |
| 状態に見た目を合わせる | `update(dt)`。状態が変わったときに呼ばれる |
| 動く見た目 | `update(dt)` で少しずつ動かす。部品が変化している間は、自動で毎フレーム呼ばれる。見た目の外の物（部屋の光源など）だけを動かす場合、間を置いて動かす場合、`loopSound` を使用する場合は、その間 `animating()` で `true` を返す |
| 人が近づくと始まる規則 | `tick()` で `this.world.players.some(({ position }) => position && 条件)`。待つ間は `awake()` で `true` を返す |
| 音 | `update()` で変化を見つけて `this.playSound('audio/success')`。どこでも聞こえる音は `{ range: Infinity }`。走行音など鳴り続ける音は、`animating()` が true の間に `this.loopSound('audio/rumble', { volume, rate })` を毎回呼び、`volume: 0` で止める |

- `id` は全員の画面で同じ値にする。`state`・`position`・`parent`・`world` は、メソッドや欄の名前に使用できない。
- 音は状態が**変わったとき**だけ鳴らす。最初の `update()` で鳴らすと、途中から参加した人にも鳴る（見本の `this.power === false` を参照）。
- 拾って消える物は、状態に `taken` を持たせ、`update()` で部品を `visible = false` にする。隠れた部品の案内は自動で消える。
- 引き出しの中など、まだ使えない物は `prompts` で案内を止める。床など別の場所に退避させない。
- 明かりは `intensity` を0にして消す。`visible` で切り替えると、表示が一時的に止まる。
- 扉やボタンを操作すると、アバターが自動で手を伸ばす。
- 操作する部品の手前や上に、当たり判定のある箱を重ねない。見通しを遮ると、近くにいても操作できない。同じ物の部品どうしも遮る。回る部品に付ける場合は、どの向きでも人が立つ側から見えるかを確かめる。
- 手に持つ物は、握る所が見た目の原点に来るように作る。1人称の画像で、拳に隠れる場合と手から離れる場合だけ、`new Holdable({ offset: { up: 0.05 } })` のように位置を調整する。持つ間だけ向きを変える場合は `turn: [x, y, z]`（ラジアン）を指定する。鍵は `turn: [0, 0, Math.PI]` で先が上を向く。
- 部品の文字は `new TextObject('文字', { position, width, height, background })` の `mesh` を見た目に加える。`setText()` で書き換える。小さい札は `fontSize` で字を大きくする（札の幅を1024とした大きさ）。
- 見た目（`ObjectView`）の中では、DOMの `canvas` を使用できる。
- 台・棚・操作盤のように通り抜けられない部品は、見た目の中で `this.add(this.solid(部品))` と書く。物と一緒に動き、その物の操作への見通しを遮らない。取っ手やボタンの付いた台は、`addBox` で別に置かず、この方法で物の一部にする。
- 全体が1つの柱や箱で足りる物は、クラスに `static collider = { mode: 'hard', radius: 0.4, height: 1 }` を書く。

## 5. 本体にある機能

| 作りたい物 | 使用するもの |
|---|---|
| 床・壁・天井のある部屋 | `objects.addRoom({ size, height, openings, wall, floor, ceiling, beside })`。戻り値は `position`・`size`・`doorways`・`onWall` |
| 壁に付ける物 | `...room.onWall('east', { at, y })`。壁の表面の `position` と、部屋の内側を向く `yaw` を返す。`entities.place` や `addBox`・`addText`・`addModel` の指定にそのまま加える。手で計算しない |
| 仕切り | `objects.addWall({ from: [x, z], to: [x, z], openings })` |
| 窓 | `openings` の項目に `bottom`（床からの高さ）を付ける |
| 扉 | `Door`・`DoorView`。`style` は `'swing'`（開き戸）・`'slide'`（引き戸）・`'double'`（両開きの引き戸）・`'shutter'`。場所に合わせて選ぶ |
| 番号盤 | `Keypad`・`KeypadView` |
| 持ち運べる物 | `Holdable` |
| 上に置いた物を一緒に運ぶ物（電車・台車・盆） | `components = { cargo: new Carrier({ size: [幅, 高さ, 奥行き] }) }` |
| 人が乗れる物（電車・昇降機・回る台） | 見た目の床を `this.add(this.solid(床))` とし、`tick(dt)` で `position` か `yaw` を変える。上に立つ人は自動で一緒に動く。囲いも `solid` で作る。屋根と壁のある乗り物は、`this.interior({ size: [幅, 高さ, 奥行き], at: [0, 床の高さ, 0] })` でカメラを中に収める。座席は `this.add(this.seat(this.solid(椅子), { yaw }))`。乗っている参加者は、規則の中で `this.riders` から得る |
| 座れる物 | `seat: true`（`addBox`・`addModel`） |
| 看板・紙 | `objects.addText`。`paper: true` で紙、`wall: true` で近くの壁に付く |
| 手に取って読む物・調べる物 | `interact: { verb: '読む', name: '手紙', examine: true }` |
| 絵・表・文字盤 | `THREE.CanvasTexture`。`colorSpace = THREE.SRGBColorSpace` を必ず指定する |
| 配布されているモデル | `objects.addModel('./chair.glb', { height: 0.9, position })`。`file://` では素材の変換が必要 |
| モデルの扉・蓋を動かす | `Metaroom.detachParts(model, (center, size) => 名前か null)`。`await model.ready` の後に呼ぶ |
| 質感 | `surface` か `surfaceMesh(geometry, 名前, { color })`。`wall`・`tile`・`brick`・`plaster`・`panel`・`ceiling`・`floorTile`・`concrete`・`asphalt`・`gravel`・`metal`・`steel`・`rust`・`brass`・`wood`・`cloth`・`velvet`・`paper` など |
| 音 | `'audio/click'`・`'audio/switch'`・`'audio/success'`・`'audio/error'`・`'audio/unlock'`・`'audio/door'`・`'audio/chime'`・`'audio/clack'`・`'audio/hiss'`。鳴り続ける音は `'audio/rumble'`・`'audio/motor:9'`。旋律は `'audio/notes:C4 E4 - G4'`、速さを変える場合は `'audio/notes@0.2:G5 E5'`（間隔の秒） |
| 描画が重い | `plugins` に `Metaroom.lightweightPlugin()` を加える（点光源の数の制限と、まとめ描き）。原因ごとの対応は [描画の負荷を抑える作り方](plugin-api.md#描画の負荷を抑える作り方) に記載する |
| 屋外・空 | `Metaroom.daylightPlugin()` と `context.plugin('daylight').createSky()` |
| 影・画面の効果 | `Metaroom.shadersPlugin()` を `plugins` に加える。設定画面で「シンプル」「リッチ」などを選べる |
| 保存と再開 | `entities.save()`・`entities.load(data)` |
| 複数人での参加 | 画面上部の「マルチ」。実装は不要 |

詳しい指定が必要なときだけ、次の文書を見出しや単語で検索する。全文は長いため、通して読まない。

- 物・部屋・モデル・素材: `https://raw.githubusercontent.com/kmmz532/metaroom/main/docs/script-tag.md`
- 共有する物・扉・音・プラグイン: `https://raw.githubusercontent.com/kmmz532/metaroom/main/docs/plugin-api.md`

## 6. 見た目の質

- 無地の箱を1つ置いて済ませない。枠・取っ手・継ぎ目・厚み・脚などの部品に分け、2 m離れて何か分かる形にする。
- 操作する物は、レバー・つまみ・ボタンなど、使い方が形から分かるようにする。ボタンが2つ以上ある場合は、それぞれに文字か記号の札を付ける。`label` は近づくまで見えない。
- 題材を表す形を、家具より先に作る。天文台はドームと開いた屋根、駅は線路とホームのように、文字がなくても場所が分かるようにする。
- 部屋の内側に、壁や出入口を覆う形をかぶせない。屋根の形を変える場合は `addRoom` に `ceiling: false` を指定し、壁の上端より上に載せる。空を見せる場合は `daylightPlugin()` を使用する。
- 部品が台や枠からはみ出していないか、開いた後の引き出しや扉がどこへ動くかを、画像で確かめる。
- 光源は1部屋に1〜2個、全体で16個までとする。照明器具は `emissive` で光って見せる。
- 部屋ごとに、その場所と分かる物を3種類以上置く。椅子は座れるようにし、背もたれを壁に向ける。
- 隙間から黒い空間が見えないようにする。
- 外部の素材は、CC0・CC BYなど再配布できるものに限り、名称・作者・URL・ライセンスを `CREDITS.md` に書く。

## 7. ゲームにする場合

- 目的が、開始位置から見て分かるようにする。
- 手掛かりは、答えを知らない人が立つ位置から見えて読めるようにする。色や音だけに頼らず、文字か形でも伝える。
- 謎は解き方を変える（順番・道具・観察・組み合わせ・音）。番号の入力だけを続けない。
- 答えをそのまま書いた紙を置かない。2つ以上の手掛かりを合わせるか、部屋の中を観察して分かるようにする。
- 終わりは、文字だけでなく、部屋の中の変化（見える物・光・音）で示す。
- 複数の入力がある謎では、全部そろうまで正誤を示さない。1つずつ反応すると、総当たりで解ける。
- 間違えても詰まないようにする。取り出せる、やり直せる、道具をなくさないことを確かめる。
- 1人が進めた結果は全員に反映する。全員がそろわないと進めない仕掛けは、1人で遊べる作品には使用しない。

## 8. 進め方と確認

一度に作るのは、部屋1つか仕掛け1つとする。作る、画面で見る、コミットする、の順に繰り返す。

次の3つのファイルを `tools/` に置くと、画面の撮影と、歩いて操作する確認を自動で行える。Node.js 22以降とChromeを使用し、インストールは不要である。

```sh
mkdir -p tools
for f in play-world.mjs chrome.mjs local-broker.js; do
  curl -o tools/$f https://raw.githubusercontent.com/kmmz532/metaroom/main/scripts/$f
done
node tools/play-world.mjs index.html @play.txt
```

`play.txt`（見本を最後まで進める手順）：

```text
go:-1,-1.3
use:鍵
go:0,-2
use:扉
go:0,-5
go:0,-7
press:panel/左
press:panel/右
expect:app.entities.get('panel').state.power
around:room.png
eval:app.objects.inspect()
```

- 手順は `go:x,z`（歩く）、`use:名前`（物を操作する）、`press:id/部品`（`button()` の部品を押す）、`refuse:id/部品`（断られることを確かめる）、`expect:式`、`shot:a.png`、`around:a.png`（4方向の画像）、`gaps:a.png`（壁や床の隙間を桃色で示す）、`save:a.json`・`load:a.json`（途中から始める）などがある。一覧は `play-world.mjs` の先頭にある。
- 部屋ごとに `around:` で4方向を撮影し、置いた物と出入口がすべて見えること、文字が欠けていないことを自分の目で確かめる。部屋の隅と部屋どうしの継ぎ目では `gaps:` を実行し、「隙間なし」になることを確かめる。
- `app.objects.inspect()` は、ちらつく面・浮いた物・床に埋まった物・ふさがれた扉・開口部に合わない扉・覆われた出入口・隠れた札・壁や箱に埋まって見えない物を返す。`[]` になるまで直す。壁や天井の端の重なりが報告された場合は、壁を短くせず、一方を相手の中へ2 cm入れる。短くすると隙間ができる。一部だけが埋まった物は報告されないため、画像でも確かめる。手に持っている物は `float` として報告されるが、問題ではない。
- 完成の確認は、最初から最後までを `at:`・`load:` なしで通す。間違えた場合の手順も1つ作る。複数人で遊ぶ作品は `--people 2` でも通す。`who:2` と書くと、次の手順から2人目が行う。両方が操作する手順にし、1人目は先に通り道から離す。例: `use:扉`、`go:2,-1`、`who:2`、`go:0,-2;0,-7`、`press:panel/左`。
- `src` や `game.js` を変更して公開するときは、`index.html` の `?v=` の番号を上げる。ブラウザーが古いファイルを最大4時間使用するためである。

報告には、確かめたこと、確かめていないこと、残っている問題を分けて書く。

## 9. うまくいかないとき

| 症状 | 確かめること |
|---|---|
| 何も表示されない | Console（F12）の最初のエラー。指定の間違いは、使用できる名前とともに表示される |
| 置いた物が見えない | `app.objects.inspect()` の `buried`・`sunk`。`position` が中心か底面か |
| 操作の案内が出ない | 距離（`reach`）、`when`・`prompts`、`actions` の名前とメソッド名の一致、`accepts` のある操作に `button` を付けたか |
| 「離れすぎています」と出る | 押す部品（ない場合は `place` の `position`）が人の届く場所にあるか。`reach` を広げる |
| 状態を変えるとエラーになる | 操作か `tick` の外で変えていないか |
| 見た目が動かない・途中で止まる | `update()` が状態から見た目を決めているか。書いた `animating()` が早く `false` を返していないか |
| 針や扉の回る中心がずれる | 形状を `geometry.translate()` でずらし、回す中心を原点に合わせる |
| 金属が黒い | 環境光（`addLight({ type: 'ambient' })`）があるか |
| 直したのに古いまま | `?v=` を上げたか |
