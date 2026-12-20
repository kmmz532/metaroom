# metaroom の設計

metaroom は、ブラウザーで動く3Dの部屋（アバターで歩き回り、ほかの参加者と同じ部屋に入れる空間）を作るための土台である。電研部室ウォークスルー（clubroom-walkthrough）から、部室に固有でない部分を切り出して作る。

## 構成

今後の World Runtime、LocalWorldServer、外部サーバー、言語非依存プロトコルの設計方針は [world-runtime.md](world-runtime.md) を参照。

部屋そのもの（形状・当たり判定・座席）は「ワールド」として、部屋の中の仕掛け（家具の移動、ブラウザーを表示するモニターなど）は「プラグイン」として、利用する側が metaroom に渡す。metaroom 本体は、どの部屋でも共通する処理だけを持つ。

```
アプリ（例: clubroom-walkthrough）
├─ ワールド定義（部屋の形状・当たり判定・座席・出現位置）
├─ プラグインの指定（metaroom プラグイン＋アプリ独自のプラグイン）
└─ metaroom
    ├─ コア（シーン・プレイヤー・視点・入力・UI・プラグイン登録）
    ├─ @metaroom/avatar（アバターの読み込み）
    └─ @metaroom/p2p（参加者どうしの接続と同期）
```

## パッケージ

| パッケージ | リポジトリ | 内容 | 依存 |
| --- | --- | --- | --- |
| `metaroom` | metaroom | コア。シーン、プレイヤー（移動・視点・着席・姿勢）、入力とキー設定、UI（アクションメニュー・設定画面・ダイアログ・トースト）、設定の保存、プラグインの登録。metaroom プラグイン（`plugins/`） | three、@metaroom/avatar、@metaroom/p2p |
| `@metaroom/avatar` | metaroom-avatar | VRM・PMX・FBX・GLB・ZIP・unitypackage の読み込み、材質の変換、ボーンの判定、表情 | three、@pixiv/three-vrm |
| `@metaroom/p2p` | metaroom-p2p | PeerJS によるルームの作成と参加、通信形式、共有状態の同期、ロック、送信回数の制限 | peerjs |

`@metaroom/avatar` と `@metaroom/p2p` は metaroom がなくても使えるようにする。たとえば `@metaroom/avatar` は、three.js のシーンにアバターを読み込むだけの用途にも使用できる。そのため、これらのパッケージは metaroom のコアを import しない。

npm のスコープ（`@metaroom`）は、公開の前に取得する。取得できない場合は名前を変更する。

## コアのモジュール

| モジュール | 内容 |
| --- | --- |
| `player/player.js` | プレイヤーの各部品の組み立てと、毎フレームの更新 |
| `shader-readiness.js` | 表示する物のシェーダーが揃うまで描画を待つ処理と、シェーダーの作成の共通部分 |
| `ui/waiting-notice.js` | 描画の準備を待つ間の「読み込み中」の表示 |
| `world/area-build.js` | エリアの中身の分割した組み立て |
| `world/area-warmup.js` | 未表示のエリアのシェーダーとテクスチャの先行準備 |
| `performance-monitor.js` | エリア・プラグインごとの処理時間と描画量の計測（`?debug=1` のときだけ） |
| `hitch-log.js` | 描画が停止したフレームの記録 |
| `offscreen-image.js` | 場面を画面外で描いて画像にする処理 |
| `player/player-input.js` | キー・右クリック・ピンチ・画面のボタンと操作の接続 |
| `player/player-interaction.js` | 近くの操作の選択と案内の表示 |
| `player/player-menu.js`・`player/player-settings.js` | アクションメニューと設定画面の標準の項目 |
| `player/character.js` | 自分のプレイヤー・ほかの参加者・AIの仲間に共通の1人分の状態と更新。入力（操作・AIの移動・受信した状態）と出力（描画・送信）だけを差し替える |
| `player/movement.js` | 歩行・走行・ジャンプ・しゃがみ・うつ伏せと当たり判定 |
| `player/view-camera.js` | 一人称・二人称・三人称の視点と、ズーム・視野角 |
| `player/sitting.js` | 椅子や床に座る処理と、ほかの参加者が座っている席の判定 |
| `player/photo.js` | 写真モード（カメラの移動と撮影） |
| `avatar/avatar-loader.js` | アバターの読み込み・保存・復元、衣装とパーツの切り替え（@metaroom/avatar を使用する） |
| `avatar/pose.js` | 歩行・着席・エモートの姿勢、頭の向き、手の追跡 |
| `avatar/avatar-controller.js` | アバター1体の姿勢・表情・位置の更新 |
| `avatar/first-person.js` | 一人称視点で自分の腕を表示する処理 |
| `avatar/face-tracking.js` | Webカメラによる表情・頭・手の追跡 |
| `avatar/avatar-lod.js` | ほかの参加者のアバターの更新間隔と、画面外の描画の省略 |
| `multiplayer/playback.js` | 受信した状態を送信時刻の間隔どおりに少し遅らせて再生する処理 |
| `multiplayer/` | 状態の通信形式と送信の判定、ほかの参加者の足音、アバター共有の設定 |
| `render-quality.js` | 描画の解像度（画質）と、負荷に応じた自動調整 |
| `audio.js` | 効果音と足音 |
| `static-batch.js` | 動かないメッシュをマテリアルごとにまとめる処理。素材に `userData.bakeColor = true` を付けると、色の異なる単色の素材も1つにまとめる（後から色を変更しない素材に限る）。 |
| `input/`・`ui/` | キー設定・タッチ操作、アクションメニュー・設定画面・ダイアログ・トースト |

## 負荷の軽減

| 対象 | 方法 | 参考文献 |
| --- | --- | --- |
| 状態の送信 | 前回送信した値との差がしきい値を超えた場合にのみ送信する。変化がない間は毎秒2回とする。既定値と同じ項目は省略する | Kenny et al., ISSC 2006 |
| 参加者のアバターの更新 | 画面に写る大きさの2乗に反比例する間隔で更新する。画面外では毎秒4回とする。位置と向きは毎フレーム更新する | de Heras Ciechomski et al., VSMM 2005 |
| 参加者のアバターの描画 | 体を覆う球が画面外にある場合は描画しない | — |
| 描画の解像度 | 画質が「自動」の場合、フレームの間隔の中央値が 20 ms を超えると解像度を下げ、負荷が下がると戻す。最低まで下げても改善しない場合は元に戻す | — |
| FBX・MMDの読み込み処理 | 該当する形式のファイルを開くときに取得する | — |

プラグインがフック `multiplayer:action` で加える項目は、値が変わるたびに送信される。経過時間など受信側で求められる値は、毎回変わる形で加えない。

## サーバー（設計段階）

P2P のほかに、サーバーを経由して接続する方式も用意する。P2P は残し、部屋ごとにどちらの方式で接続するかを選べるようにする。サーバーは Go で実装し、同じソースから次の2つを作る。

- コマンドラインで動くサーバー（`metaroom-server`）。部室のPCや常設のサーバーで起動する。
- WASM 版。ブラウザーのタブなど、Go の実行環境がない場所でサーバーを動かすために使う。

リポジトリは `metaroom-server` とする。

### 役割

現在の P2P では、ルームを作成した参加者（ホスト）が次の処理を担っている。サーバー方式では、これをサーバーが担う。

- 参加者の受け付けと、参加・退出の通知
- 共有状態（家具の位置、ドアの開閉など）の保持と配信
- ロック（家具を持つなど、同時に1人しか操作できない処理）の管理
- 送信回数の制限

アバターの姿勢や音声など、参加者どうしで直接送れば足りるものは、サーバーで中継するか P2P で送るかを選べるようにする。

### クライアント側の構成

`@metaroom/p2p` のうち、通信路に依存しない部分（`StateSync`、`SharedLocks`、通信形式）は、サーバー方式でもそのまま使う。通信路は次の形のオブジェクトとして差し替えられるようにする。

```js
const transport = {
  connect(roomId) {}, // ルームに参加する
  send(message, { to } = {}) {}, // to を省略すると全員に送る
  onMessage(handler) {}, // handler(message, from)
  onPeer(handler) {}, // 参加・退出の通知 handler({ id, joined })
  isHost() {}, // サーバー方式では常に false（ホストの役割はサーバーが担う）
  close() {}
};
```

P2P 用には PeerJS を使う `createPeerTransport()` を、サーバー用には WebSocket を使う `createServerTransport(url)` を用意する。

### 通信形式

メッセージの形式は P2P とサーバーで共通にし、Go 側でも同じ形式を扱えるよう、JSON の形式を `docs/protocol.md` に定義する。サーバーは、内容を解釈する必要のあるメッセージ（共有状態とロック）だけを処理し、それ以外は中継する。

### 決めること

- 認証（誰でも入れるルームと、招待コードが必要なルーム）
- サーバーを再起動したときに共有状態を保存するか
- WASM 版を動かす場所と、ほかの参加者からの接続方法

## ワールド

ワールドは、部屋の形状と、プレイヤーが動ける範囲を metaroom に渡すオブジェクトである。

```js
const world = {
  root, // THREE.Object3D。シーンに追加する
  spawn: { x, z, yaw }, // 出現位置
  // プレイヤーの位置を、動ける範囲に収める（壁・廊下・隣の部屋など）
  constrain(position, radius) {},
  colliders: [], // 当たり判定の箱 { minX, maxX, minZ, maxZ, top }
  cameraSurfaces: [], // 3人称のカメラがめり込まないようにする面
  ceilingHeight(position) {},
  seats: [], // 座れる場所
  update(dt) {} // 毎フレームの処理（扇風機の回転など）
};
```

## プラグイン

プラグインは `id` と `setup(context)` を持つオブジェクトである。`setup` の中で、context を通して metaroom の機能に処理を登録する。ほかのプラグインの API は `context.plugin(id)` で使用する。必須の場合は `requires`、任意の場合は `optional` に id を書く。ほかのプラグインのモジュールを import してもよい。

```js
export default {
  id: 'lamp',
  setup(context) {
    context.on('frame', (dt) => {});
    context.register('interactable', 'lamp', { action: () => null }); // 近くで実行できる操作（右クリック）
    context.menu.add('tools', { label: 'ランプ', icon: 'lightbulb', run() {} });
    context.settings.addSection({ id: 'lamp', label: 'ランプ', items: [] });
    context.colliders.add(() => []); // 当たり判定を追加する
    context.blockers.add('movement', () => false); // 移動などを止める条件
    context.shared.define('lamp', { read() {}, apply(value) {}, validate(value) {} });
  }
};
```

context の主な項目は次のとおり。

| 項目 | 内容 |
| --- | --- |
| `on(event, listener)` | `frame`（毎フレーム）などの通知を受け取る |
| `scene`・`camera`・`player` | three.js のシーン、カメラ、プレイヤーのオブジェクト |
| `register('interactable', …)` | 近くで実行できる操作（調べる・座る・持つなど）を登録する |
| `menu` | アクションメニューに項目を追加する |
| `settings` | 設定画面に項目を追加する |
| `dialog` | 共通のダイアログを開く |
| `colliders` | 当たり判定を追加する（持ち運べる家具など） |
| `blockers` | 移動・姿勢の変更・ダイアログを止める条件を登録する |
| `shared` | マルチプレイで共有する状態を定義する |
| `prefs` | 設定をブラウザーに保存する |

## metaroom プラグイン

コアに必須ではないが、多くの部屋で使える機能は「metaroom プラグイン」として提供する。コアはプラグインがなくても、部屋を歩き回り、ほかの参加者と同じ部屋に入れる状態で動く。利用する側は、使うプラグインを選んで渡す。

```js
import { createMetaroom } from 'metaroom';
import objectMove from 'metaroom/plugins/object-move';
import monitor from 'metaroom/plugins/monitor';

createMetaroom({ container, world, plugins: [objectMove({ objects }), monitor({ sites })] });
```

| プラグイン | 内容 |
| --- | --- |
| `object-move` | 物を持ち運ぶ・数値で配置する |
| `screen` | 物に付けた画面（性質 `screen`）に、画面共有などの映像や URL のページを映す。URL は参加者と共有できる |
| `monitor` | モニターの設定と URL の扱い（画面の操作は利用する側にある） |
| `multiplayer` | ルームの作成と参加、参加者の表示、アバター共有、共有状態とロック、マルチプレイのパネル |
| `paint` | 物に貼った絵を描いて編集する（ホワイトボードなど） |
| `photo` | 写真モード |
| `face-tracking` | Webカメラによる顔と手の追跡 |
| `chat` | チャットと吹き出し |
| `emotes` | エモート（手を振るなど） |
| `avatar-customize` | 標準アバターの色・着せ替え・部位の表示の変更 |
| `expression-customize` | 表情の調節 |
| `emote-customize` | エモートの作成とプリセットの登録 |
| `shaders` | 見た目の切り替え（影、画面全体の効果、入力した GLSL） |
| `mirror` | 周りの物とアバターを映す鏡。設定画面の「画質」に鏡の画質を加える |
| `world-link` | ほかのサーバー（別の URL の metaroom）へ移る出入口。設定と標準アバターを引き継げる |
| `portal` | エリアの管理と、出入口を通って別のエリアへ移る動き（ドアの開け閉めは利用する側が行う） |

プラグインは metaroom リポジトリの `src/plugins/` に置き、`metaroom/plugins/<名前>` で読み込めるようにする。

冷蔵庫や扇風機など、部室に固有の仕掛けは clubroom-walkthrough 側のプラグインとして残す。

利用する側のリポジトリは、次のように配置する。

```text
plugins/<id>/     そのアプリに固有のプラグイン（構成は metaroom のプラグインと同じ）
config/<id>.json  プラグインの設定の上書き
```

プラグインの context・登録先・フックの一覧は [plugin-api.md](plugin-api.md) に記載する。

### 設定と言語ファイル

プラグインは次の構成とする。

```text
src/plugins/<id>/
  index.js
  config.json      既定の設定
  lang/
    ja_jp.json
    en_us.json
```

利用する側は、既定の設定を上書きする値を `config/<id>.json` に置く。プラグインに渡す設定は、`config.json` に `config/<id>.json` を重ねたものとする。

言語ファイルは、キーと文字列を対応させた平坦なJSONとする。キーは `<id>.<項目>` の形式にする（例: `chat.send`）。コアの文字列は `metaroom.` で始め、コアの `src/lang/` に置く。表示する言語は `navigator.language` から選択し、該当するファイルがなければ `ja_jp` を使用する。
