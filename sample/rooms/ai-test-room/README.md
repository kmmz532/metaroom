# AIテストルーム

[新規展示ガイド](../../docs/ai-test-room/NEW-OBJECT.md) / [既存展示一覧](../../docs/ai-test-room/EXISTING-OBJECTS.md)

A〜Lの12室の展示に加え、西側に独立した施設敷地を持つ。入口の `index.js` は部屋・共通ヘルパー・展示の登録順・ポータルを担当し、`network-campus.js` が敷地・広場・動線を管理する。

| ファイル | 担当 |
| --- | --- |
| layout.js | 12室の配置、開口部、壁の衝突判定 |
| common-exhibits.js | 日記、読書灯、植物、中央彫刻、作業台 |
| science-exhibits.js | 光学、振り子（お題の始め方で放して、3つのおもりが同じ側にそろった瞬間にランプを押すと金色のおもりでクリアして周回、周回ごとに判定が厳しくなる。始め方・放した時刻・周回は専用entityで全員共有）、定常波（お題クエスト。横の盤のお題どおりの倍音で、山が最大かまっすぐの瞬間にランプで止めると金色の波でクリアして周回、周回ごとに判定が厳しくなる。倍音・止めた位相・周回は専用entityで全員共有）、ハーモノグラフ（お題の曲線クエスト。横の盤のお題どおりに振動の比と、止めた位相をそろえると金色の線でクリアして周回、周回ごとに位相の刻みが細かくなる。比・位相・停止・周回は専用entityで全員共有）、共鳴の彫刻（お題クエスト。盤のお題どおりの倍音で、周回する玉が門を通過する瞬間にランプを押すと金色の輪でクリアして周回、周回ごとに判定が厳しくなる。倍音は定常波と共有し、周回の基準時刻・周回も同じ専用entityで全員共有）、モアレ、磁場、透視、こま撮りの車輪（お題クエスト。北の盤のお題どおりの見かけの向きで、スポークがお題の傾きになった瞬間にランプを押すと金色の車輪でクリアして周回、周回ごとに判定が厳しくなる。向き・基準時刻・周回は専用entityで全員共有）、セルオートマトン |
| workshop-exhibits.js | モザイク（部屋H・お題パターンクエスト）、石庭（部屋G・お題の砂紋クエスト。盤の俯瞰地図どおりに砂紋の向きと石ごとの波紋数をそろえると金色の砂でクリアして周回、周回ごとに波紋の総数が増える。向き・波紋・周回は専用entityで全員共有）、記憶ゲーム（部屋F・みんなで順番当て。光る順番を全員で覚えて答え、正解で長さが1増えて長さ12で金色のタイルでクリア。順番・入力・ベスト・クリア回数・光るタイミングは専用entityで全員共有）、劇場（部屋E・公演お題クエスト。舞台上の看板どおりに場面・テンポ・照明をそろえると幕が進み、最終幕で金色の幕でクリアして周回、周回ごとに幕数が増える。場面・テンポ・照明・幕・振り付けの位相は専用entityで全員共有）、休憩所 |
| globe-browser.js | 地球儀ブラウザ・世界一周（部屋D。目標の都市と季節に合わせて回転を止めるとスタンプが溜まり、4都市そろうとオーロラでクリアして周回。都市・季節・回転は共有展示、スタンプは専用entityで全員共有、Muse 作） |
| weather-dome.js | 天気ドーム・四季めぐり（部屋C。桜→雨と虹→紅葉と突風→雪の順に天気を作るとスタンプが溜まり、四季そろうとオーロラと金色の粒子でクリアして周回。季節・風・降水は共有展示、スタンプは専用entityで全員共有、Muse 作） |
| shared-exhibits.js | 単純な切り替え展示（天気・水槽のテーマと水流・地球儀・潮汐・読書灯・日記・科学・新年ツリー）の共有状態（`context.entities` で共有する。展示側はbindとcycle/toggleだけ） |
| dream-aquarium.js | 夢の水槽・育成（部屋B。好みの色テーマに合わせて餌をまくと成長し、水流ボーナス／渦巻き不一致の減点、Lvで魚と亀が大きくなり、Lv5を満たすと満潮クリアで金色化して周回。テーマ・水流は共有展示、成長は専用entityで全員共有、Muse 作） |
| meteor-strike.js | 流星ストライク（対戦同期を含む） |
| resonance-nodes.js | Logic & Gravity Sandbox |
| reaction-table.js | 反応拡散のテーブル、波紋、音（部屋E、作成: Claude Haiku 5.5） |
| flock-lantern.js | 群れ灯籠の星集め（部屋H、作成: Claude Haiku 5.5 / Muse。散らして星屑を溜め、広がった状態で集めて収穫。広さとコンボで得点が増え、Lv5を満たすと満天クリアで周回。ホスト権威で得点・レベル・クリア回数を共有） |
| peg-drop.js | ピンボード形式の番制ゲーム。対戦とAIに対応（部屋H、作成: Claude Haiku 5.5） |
| modular-sandbox.js | モジュラー・サンドボックス（部屋D。ブロックを直接選択し、ラベル付き操作で移動・回転・色変更・リセット。作成: plamo-3.1-prime） |
| tidal-orrery.js | 潮汐の天球儀（部屋A、作者プレート: Sakana AI / Fugu Max 1.0） |
| spi-quiz.js | SPI対策クイズ（部屋I中央の開放スペース。言語・非言語10問、ホログラム盤クリック、正解○・不正解×＋解説、ホスト権限同期、Muse 作） |
| new-year-tree.js | あけましてクリスマスツリー（空き部屋J北西。みかん・餅・しめ縄・門松・鏡餅を飾った大ツリー、金のプレゼントを開けるおみくじ（大吉で花火、全種コンプリートで金色化）、除夜の鐘108回、絵馬（表示は最大24枚）、イルミネーション4種と雪は共有状態、Muse 作） |
| study-quiz.js | 勉強クイズ（部屋F北西。hologramプラグインの浮遊盤の選択肢を直接クリックして答える4択、ホスト権限同期・スコア・レベル進行、Muse 作） |
| texture-utils.js | 展示で共有する描画テクスチャ（木目、星空、フェルト） |
| gallery-signs.js | 星のアトラス、案内板、作者名札 |
| npc.js | 空き部屋KのVRM NPC。9m以内だけ表示・更新し、ホログラムで標準アバターを選択。ホストの選択をマルチプレイ同期 |
| grand-piano.js | グランドピアノ（部屋Lロッジア東寄り。標準プラグイン piano / midi を使い、旋律演奏・座ってMIDI/PCキーボード直接演奏・音高共有、Muse 作） |
| mob-control.js | モブアリーナ（西キャンパス南の増築アリーナ。広告のゲームそのまま：アーチをくぐると自動で出撃し、砲台が青い群衆を射出、デッキの左・真ん中・右に立って3レーンから選び、間隔を空けて置かれた左右に滑るゲート（倍率はほぼ×2、大きい倍率は最後の列だけ、大砲+1はたまのご褒美、空きスペースもある）で群衆を増やし、大砲+1・連射UP・足UP・巨大化パネルと3ステージごとの金色ボーナスパネル（コインなし、1回だけ効く）で強化してプレイヤーのレーンを追う敵の大砲から出る赤い群衆と1対1で相打ちしながらHP付きバリケードを体当たりで崩してボス（金の王・紫の角・緑の大男が交代）HPを削る。クリアで次の（難しい）ステージへ自動で進み、拠点を突破されたら再挑戦。コインや強化などのメタ進行はない。ホスト権威で群衆を共有、Muse 作） |
| network-lab.js | 西棟プラザ北西のネットワーク実習棟。LANケーブルでサーバーとL2スイッチを接続する初回ミッション |

新しい展示は専用モジュールの installer として実装し、`index.js` で呼び出す。共通コンテキストの必要な項目だけを引数で受け取る。座標は `roomPoint` によるローカル座標と原点を使用し、操作IDは一意にする。展示の状態は各 installer のクロージャに閉じ込め、フレーム更新には表示状態の確認を入れる（対戦同期などは必要に応じて別扱い）。

テスト: `node --test sample/test/ai-test-room.test.mjs`（展示の操作・表示中のフレーム更新・日英翻訳・入口と登録の回帰）。

## 共有状態の境界

単純な切り替え状態（cycle/toggleで表せる展示）は `shared-exhibits.js` に寄せる。カジノ・ネットワーク・対戦ゲームなど複雑な状態は各自の同期を持ち、この境界を明記した上で混在を許容する。展示を触るとき、単純系はshared方式へ寄せる。モザイク・石庭・劇場・記憶ゲーム・ハーモノグラフ・振り子・定常波・共鳴の彫刻・こま撮りの車輪はクエストとして専用entity（モザイク: タイル・カーソル・周回・クリア回数、石庭: 砂紋の向き・波紋・周回・クリア回数、劇場: 場面・テンポ・照明・幕・周回・クリア回数・振り付けの位相、記憶ゲーム: 順番・入力・ベスト・クリア回数・光るタイミングの基準時刻、ハーモノグラフ: 比・位相・停止・周回・クリア回数・動く位相の基準時刻、振り子: 始め方・放した時刻・周回、定常波と共鳴の彫刻: 倍音・止めた位相・周回の基準時刻・それぞれの周回、こま撮りの車輪: 向き・基準時刻・周回を全員共有）で同期する。

Code Lab の部屋・ポータル実装は `sample/rooms/code-lab-room/index.js` が担当する。AIテストルーム側には Code Lab のエディターや実行環境を生成しない。

## Code Lab API

Code Lab は AIテストルームから独立した専用ルームに配置し、双方向ポータルで移動する。コードを実行するだけでなく、短いミッションを通じて少しずつJavaScriptを学べる。最初から答えを見せるのではなく、動くコードの一部を変えて結果を確かめる形式にしている。ミッションの進捗はブラウザー内に保存される。

Code Lab の JavaScript から、`avatar`（`walk` / `strafe` / `turn` / `position` / `rotation` / `teleport`）、`input.isKeyDown('Space')` などのキーボード入力API、`objects` を利用できる。オブジェクトは `box` / `sphere` / `cylinder` / `cone` / `torus` で生成し、返されたハンドルの `move` / `rotate` / `scale` / `remove` で操作する（`handle.mesh` が実物）。`wait(seconds)` で演出の間隔を作れる。実験環境なので制約は付けず、コードは本体スレッドで直接実行される。`context` / `host` / `app` / `player` / `THREE` / `scene` / `document` / `window` へもそのまま触れる。個数・座標・時間などの上限もない。

例:

```js
for (let i = 0; i < 8; i++) {
  const angle = i / 8 * Math.PI * 2;
  objects.torus({
    x: Math.cos(angle) * 2,
    y: 0.8,
    z: -3 + Math.sin(angle) * 2,
    color: 0x5de3c1
  });
  await wait(0.1);
}
```

キー入力は `input.isKeyDown('Space')` のように `KeyboardEvent.code` または `key` で照会する。コードエディターにフォーカスがある間は入力状態に含めない。

### UI API

`ui.panel({ title, x, y, z, width, height })` でワールド内に操作パネルを作成できる。座標はCode Labの位置を基準とした相対値。パネルには `await panel.text('スコア: 0')` で文字、`await panel.button('スタート', () => { ... })` でボタンを追加する。ボタンのコールバックも本体スレッドで実行される。`panel.clear()` / `panel.remove()` で内容消去・パネル削除ができる。パネル・要素の数に上限はない。

```js
const panel = ui.panel({ title: 'マイゲーム' });
await panel.text('スコア: 0');
await panel.button('スタート', () => console.log('ゲーム開始！'));
```

プログラムが完了しても、パネルが残っている間はボタンを操作できる。次のコードを実行すると前の実行で作ったUIパネルは片付けられる。

オブジェクトハンドルは `color(hex)` / `opacity(0..1)` / `emissive(hex, intensity)` / `visible(boolean)` / `animate(properties, options)` / `stopAnimation()` も提供する。`animate` は `position`（絶対座標）、`rotation`（度）、`scale` を `duration` 秒で補間し、`easing` は `linear` / `easeIn` / `easeOut` / `easeInOut`、`loop` と `yoyo` にも対応する。例えば `const orb = objects.sphere(); await orb.emissive(0x44aaff, 2); await orb.opacity(0.6);` のように、生成した物の見た目を実行中に変更できる。


### Physics API

各オブジェクトは簡易物理シミュレーションに参加する。ハンドルの `physics(options)` で `mass`（0は固定）、`gravity`（重力倍率）、`restitution`（反発 0〜1）、`friction`（摩擦 0〜1）、`enabled` を調整できる。`applyForce(vector)` は継続的な力、`applyImpulse(vector)` は瞬間的な力積、`velocity()` は速度の取得、`velocity(vector)` は速度の設定。`applyForce` は必要に応じて `clearForce()` を呼ぶまで継続する。

```js
const ball = objects.sphere({ x: 0, y: 3, z: -3 });
ball.physics({ mass: 1, restitution: 0.7, friction: 0.3 });
ball.applyImpulse({ x: 1, y: 3, z: 0 });

// 速度を確認・変更
console.log(ball.velocity());
ball.velocity({ x: 0, y: 2, z: 0 });
```

### ミッションで学ぶ

「ミッション」ボタンから、繰り返し・変数と計算などを練習できる。最初のコードはあえて未完成にしてあり、数字や条件を自分で変えて実行する。クリア判定は生成したオブジェクトの数・配置などで行う。「ヒント」ボタンで考え方を確認でき、クリア状況はこのブラウザーに保存される。まずはコードの数字を変えるだけでも大丈夫。実行結果を見ながら少しずつ改造していこう。

### Metaroom本体APIへのアクセス

Code Labには `metaroom` 入口も用意している。`metaroom.plugins.get('プラグインID')` で本体のPlugin APIそのものを取得し、そのメソッドを呼び出せる。Three.jsのMeshや関数もそのまま渡せる。

```js
// 例: portal Pluginのarea APIを呼び出す
const portal = metaroom.plugins.get('portal');
const currentRoom = await portal.room();
console.log('現在の部屋:', currentRoom);

// 同じ呼び出しを汎用形式でも書ける
const area = await metaroom.call('portal', 'area');
```

本体APIの一覧と各メソッドの引数は、各PluginのAPI定義を参照すること。既存の `avatar` / `objects` / `wait` は初心者向けのCode Lab専用APIとして引き続き利用できる。


## Code Lab エディターとDocs

Code Labの横には独立したDocsホログラムを表示し、オブジェクト・アバター・入力・UI・JavaScriptの基本APIを確認できる。エディターは括弧・角括弧・引用符の自動ペア入力、閉じ記号の二重入力防止、対応する閉じ括弧がある場合の複数行ブロック整形、インデント付き改行、Tab / Shift+Tabによるインデント調整に対応する。API補完は `objects.` / `avatar.` / `input.` / `ui.` / `console.` / `Math.` などの入力に応じて候補を表示する。


エディターはJavaScriptの色分け、API補完、引数ヘルプ、自動インデントに対応する。`Ctrl + Space` で補完候補を手動表示し、Docsホログラムの「＋」ボタンからサンプルコードを挿入できる。スマートフォンではコード欄をタップして入力し、上部の「実行」ボタンで動かす。
