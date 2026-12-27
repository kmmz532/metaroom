# Rendering・軽量化技術の現状調査

**調査日: 2026-12-21**  
**対象: 現行 `main` のコードと `package.json`（Three.js `^0.168.0`）**  
**位置付け: 現状調査・導入候補。新しい機能の採用決定やv2仕様ではない。**

この文書では、軽量化技術を次の4つに分ける。

- **Metaroom実装済み**: 現行コードに実装が確認できる。
- **Three.js標準**: Three.js本体または公式Addonに機能がある。Metaroomで利用しているとは限らない。
- **未実装を確認**: 調査した範囲でMetaroom側の実装が見つからない。
- **要追加調査**: 現状コードだけでは採用・利用状況を断定しない。

「Three.jsに機能がある」と「Metaroomで有効になっている」は別である。また、未実装は欠陥を意味しない。Worldの規模・端末・計測結果を見て必要性を判断する。

## 1. 現状の要約

| 技術 | Metaroomの現状 | Three.js側 | 判断 |
| --- | --- | --- | --- |
| オンデマンドレンダリング | Scheduler / invalidate / Leaseを接続。既定オンでIdle時はAnimation Loopを停止。映像設定でOFFにすると連続描画 | 描画API・Animation Loopは提供。オンデマンド化はアプリ側の責務 | 実装済み。停止・再開の実機計測とPWA復帰はV2-07 / V2-12で継続 |
| フレーム間引き | 実装済み。Render Pacerで描画頻度を調整 | アプリ側の制御 | 現状維持・実機計測 |
| 動的解像度 | 実装済み。フレーム間隔に応じてPixel Ratioを段階調整 | `WebGLRenderer.setPixelRatio()` | 実装済み |
| Frustum Culling | Three.js標準の仕組みを利用。Avatar用Boundsも設定 | `Object3D.frustumCulled` 等 | 標準機能を利用 |
| Avatar Update LOD | 実装済み。画面占有率・視錐台で更新頻度を調整 | Metaroom独自ロジック | Mesh LODとは別 |
| Mesh LOD | 汎用World Object向けの距離別モデル切替は未確認 | `THREE.LOD` | 必要なアセットから検討 |
| GPU Instancing | Gardenの草花・噴水等で利用 | `THREE.InstancedMesh` | 実装済み・適用範囲は限定 |
| Static Batching | 静的Meshの結合を独自実装 | BufferGeometryUtils等のAddon | 実装済み |
| BatchedMesh | Metaroomでの利用は未確認 | Three.js本体に存在（r168にも含まれる） | Static Batchingとの比較候補 |
| Occlusion Culling | 描画用の遮蔽カリングは未確認 | 一般的な自動Occlusion Cullingは提供されない | 独自方式が必要。優先度は計測後 |
| Progressive Room Build | 部屋構築を時間予算で分割 | アプリ側の責務 | 実装済み |
| Room Warmup | 近隣部屋等のShader/Texture準備を少しずつ実行 | `compileAsync` 等の補助APIはあるが、優先度・段階制御はアプリ側 | 実装済み |
| Asset Streaming / 距離別ロード | Room単位の構築・prepareはある。汎用距離ベースAsset Streamingは未確認 | Loaderは提供するがWorld Streamingはアプリ側 | 部分的 |
| Texture Atlas | 汎用Atlas生成・自動統合は未確認 | UV/Texture機能はあるがAtlas生成は別途 | 必要性を計測 |
| GPU圧縮Texture | KTX2/Basisの利用は未確認 | 公式Addon `KTX2Loader` | 導入候補 |
| Geometry圧縮 | Draco / Meshoptの利用は未確認 | GLTFLoaderと公式Addon/外部Decoderを組み合わせる | 配信量と展開コストを比較 |
| Light Baking | ベイク処理・Lightmap生成工程は未確認 | Lightmapを受けるMaterial機能はある。ベイカーは別途 | 静的空間で実験候補 |
| Web Workers / WASM | この調査では汎用Worker処理基盤を確認できず | Three.jsがWorld処理を自動でWorker化するわけではない | 重いCPU処理が見つかったら検討 |
| Dynamic Resolution | 実装済み | RendererのPixel Ratioを変更可能 | 実装済み |
| Partial Screen Rendering | 汎用的なDirty Rectangle / 部分画面再描画は未実装 | Scissor / Viewport / RenderTargetは提供 | 一般3Dシーンへの一律適用はしない |

## 2. Metaroomに既にある最適化

### 2.1 描画頻度・解像度

- `src/render-quality.js`: `auto` 品質でフレーム間隔を観測し、Pixel Ratioを段階的に下げる。一定時間余裕が続けば徐々に戻す。最低解像度でも改善しない場合はGPU以外が原因とみなし、解像度を戻す。
- `src/frame-loop.js`: Render Pacerでフレームを間引く。FPS設定、品質、アイドル時の設定を尊重する。
- `src/render-scheduler.js`: invalidate要求・時刻指定予約・継続描画Leaseを管理する。
- `src/render-loop.js`: 継続理由がなくなったら `WebGLRenderer.setAnimationLoop(null)` でAnimation Loopを停止し、Schedulerの要求で再開する。
- `app.stop()` は一時停止、`app.dispose()` は予約・Leaseを含む最終破棄。詳細は [rendering.md](rendering.md) と [presentation-lifecycle.md](presentation-lifecycle.md)。

### 2.2 Avatar Update LOD と Frustum Culling

`src/avatar/avatar-lod.js` の `createAvatarLod()` は、カメラの視錐台とAvatarの画面上の大きさから、姿勢・表情・揺れもの等の更新間隔を調整する。

- 大きく表示されるAvatarは高頻度で更新する。
- 小さく表示されるAvatarは更新間隔を延ばす。
- 視界外のAvatarは低頻度で更新する。
- 視界へ戻ったフレームでは古い姿勢が見えないよう更新する。

これは**描画するモデルのポリゴン数を減らすMesh LODではない**。位置・向きの更新と描画の扱いも同一ではない。

同ファイルの `setAvatarBounds()` はSkinnedMesh向けに姿勢を覆うBoundsを設定し、Three.jsのFrustum Cullingが機能するようにする。ボーン子Meshなど、安全なBoundsを設定できない対象は無理にカリングしない。

### 2.3 Instancing

`THREE.InstancedMesh` を使う箇所を確認した。

- `sample/rooms/garden/lawn.js`: 草・花などの反復配置。
- `sample/rooms/garden/fountain.js`: 噴水の水滴。
- `sample/rooms/garden/fountain-effects.js`: 水しぶき等。

同じGeometry / Materialを使う多数の個体をまとめ、Draw Callを抑える用途である。全ての同種オブジェクトが自動でInstancingされるわけではない。更新頻度、インスタンス数、Bounds更新、透明描画のコストも計測する。

### 2.4 Static Batching / Transform更新の削減

`src/static-batch.js` に独自実装がある。

- `freezeStatic()`: 静的Objectの `matrixAutoUpdate` を無効にし、毎フレームのTransform再計算を避ける。動く部品は `userData.moving` で除外する。
- `mergeStaticMeshes()`: 条件を満たす静的Meshを、同じMaterial等の単位でGeometry結合する。
- 他モジュールから参照されるObject、SkinnedMesh、InstancedMesh、透明Material、動くObject等は結合対象から外す。

これは単なるThree.jsのInstancingとは別の、Metaroom側の静的Geometry結合である。結合はDraw Callを減らせる一方、個別カリングの粒度や編集可能性を下げる場合がある。大きな範囲を一つにまとめすぎないこと。

### 2.5 部屋構築・Warmup

- `src/world/area-build.js`: Roomの `build()` ジェネレーターを時間予算内で進める。
- `src/world/area-warmup.js`: 表示中部屋の負荷を優先しつつ、別部屋の構築・素材準備・Shader準備を少しずつ進める。Shader生成数と1ステップの時間に上限を設け、準備失敗は完了扱いにせず再試行可能にする。
- 現在地の近隣Roomを優先できる `neighbors()` を持つ。

これは**段階的Room構築と描画準備**であり、汎用の距離ベースAsset Streaming、メモリ上限管理、Texture mip streamingが完成しているという意味ではない。

### 2.6 計測

`src/performance-monitor.js` はCPUフレーム時間、Render時間、GPU Timer Query（対応環境のみ）、Draw Calls、Triangles、Texture / Geometry数、Pluginごとの処理時間等を記録する。まず計測でボトルネックを分類し、技術を選ぶ。

## 3. Three.jsにある機能と、Metaroom側で必要な仕事

### 3.1 標準で利用できる主な機能

| Three.js機能 | 役割 | 注意点 |
| --- | --- | --- |
| Frustum Culling | カメラの視錐台外のObjectを描画対象から外す | Boundsが大きすぎると効果が落ちる。Object単位であり遮蔽判定ではない |
| `InstancedMesh` | 同じGeometry / Materialの大量配置をまとめる | 個体ごとの独立Materialや複雑な階層には不向き |
| `LOD` | 距離等に応じてObjectのLevelを切り替える | モデル作成・切替距離・Hysteresis等はアプリ側で設計 |
| `BatchedMesh` | 異なるGeometryをまとめて描画する用途 | r168での利用可能API、制約、Static Batchingとの比較が必要 |
| `BufferGeometryUtils` | Geometry結合などのAddon | 結合前後のBounds、Material、Shadow、個別操作を確認 |
| `KTX2Loader` | GPU向け圧縮Textureの読み込み | Transcoder配信・端末対応・VRAM消費・画質を検証 |
| `DRACOLoader` / Meshopt Decoder | glTF Geometry圧縮の展開 | ダウンロード量だけでなくCPU展開時間とWorker利用も測る |
| RenderTarget / Scissor / Viewport | 別画面への描画や領域制限 | これだけで3Dシーンの差分描画にはならない |
| `WebGLRenderer.info` | Draw Call / Triangle / Texture等の統計 | GPU時間や電力を直接示すものではない |

Three.jsの標準機能を優先し、Metaroom独自コードは標準機能だけでは足りない制御・ライフサイクル・安全性に限定する。

### 3.2 既存の可視性判定と Occlusion Culling の違い

現行Metaroomには複数の可視性・更新制御があるが、これらは「壁の向こうに隠れているか」を判定するものではない。

| 処理 | 実際に判定・制御していること | 遮蔽物による不可視判定か |
| --- | --- | --- |
| Frustum Culling | カメラの視錐台（画角）の外にあるMeshを描画対象から外す | いいえ |
| Avatar LOD | Avatarの画面占有率・視錐台・距離等に応じて姿勢や表情などの更新頻度を下げる | いいえ |
| Avatar Bounds | Avatar全体を覆うBoundsを設定し、Frustum Cullingが適切に働くようにする | いいえ |
| Room Visibility | 現在のRoomと移動先以外のRoomを非表示にする | いいえ。Room状態による表示制御 |
| **Occlusion Culling** | **壁・床・建物などの遮蔽物の裏に隠れたObjectを判定し、描画を省く** | **はい** |

特に `src/avatar/avatar-lod.js` は、Frustum判定と距離・画面上の大きさに応じたAvatar更新間隔の調整を行う。Avatar BoundsもFrustum CullingのためのBoundsであり、遮蔽物による不可視判定は行わない。

したがって、現在のFrustum CullingやAvatar LODがあることを理由に、Occlusion Cullingも実装済みとは扱わない。両者は解決する問題が異なる。

#### Occlusion Cullingの導入候補

Occlusion Cullingは、カメラから見て遮蔽物の後ろに完全に隠れているObjectの描画を省く最適化である。Three.jsには一般的なScene向けOcclusion Cullingを自動で行う機能はないため、Metaroom側で方式を選ぶ必要がある。

- 室内Room/Portal構造を使った可視Room判定
- 静的な遮蔽物を利用するCPU側の簡易判定
- GPU Occlusion QueryやHi-Zによる判定

最初から全Objectを対象にせず、静的な室内・大きな遮蔽物などに範囲を限定して検証する。動く扉、透明物、鏡、遮蔽物自身の描画、カメラが遮蔽物に近い場合などを考慮し、誤って見えるObjectを消さないことを優先する。GPU Queryは結果取得の同期待ちが発生すると逆効果になり得るため、実機でCPU/GPU時間と描画数を比較する。

### 3.3 Room / Portal構造を利用したOcclusion Cullingの適性

現行コードを確認した結果、**MetaroomではRoom / Portalを利用した段階的な可視性判定が有力**。ただし、現在のPortal APIだけで完全なOcclusion Cullingを実現できるわけではない。

#### 既存構造で利用できる情報

- `src/world/areas.js`: RoomごとにThree.js Groupを持てる。既定では現在のRoomと移動先Roomだけを表示し、それ以外を非表示にする。
- `src/plugins/portal/index.js`: Portalが接続するRoomを `rooms: [roomA, roomB]` で保持する。APIから `list()` で接続一覧を取得できる。
- Portal APIは現在地、移動先、Portalの位置（anchor）を扱える。Player側のRoom Warmupもこの接続情報から隣接Roomを優先している。
- `docs/plugin-api.md` のRoom契約では、Roomは部屋・廊下などの歩ける空間として定義される。

したがって、Roomをノード、Portalを接続辺とするグラフは既に存在する。隣接Roomを知るために別のWorld Graphを一から導入する必要はない。

#### 現状の不足

- Portalの `rooms` は接続先を示すが、視覚的に通り抜けられる開口部の形状・幅・高さを表す契約ではない。
- `anchor` は操作・移動の基準位置であり、可視判定用のPortal Aperture（開口面）ではない。
- 現在のRoom Visibilityは現在地と移動先の切り替えであり、カメラからPortalが見えるか、Portal越しにどのRoomが見えるかを判定していない。
- Portal Gateの景色表示はTextureによる案内表示であり、接続先Sceneを実際にPortal越しへ描画する仕組みではない。
- Roomの `bounds` は移動・カメラ範囲の矩形であり、壁面や遮蔽物の正確な形状を表すものではない。

このため、Portalグラフだけで「見えていないRoom」を消すと、壁越しに見えるはずのRoomや、開いた扉の先を誤って消す可能性がある。

#### 推奨方式：Room-level Portal Visibilityから始める

最初のPrototypeでは、Mesh単位のGPU Occlusion Queryではなく、Room単位のCPU可視性判定を検討する。

1. Roomをノード、Portalを接続辺として扱う。既存の `portal.list()` を利用する。
2. Portalに可視判定用の開口面（位置・向き・幅・高さ、または明示的な境界形状）を追加できるようにする。移動用anchorとは責務を分ける。
3. カメラから見えるPortalだけを候補にする。カメラ背面、視錐台外、距離外のPortalを先に除外する。
4. 見えているPortalから接続先Roomへ探索を進める。探索深度・距離・Room数に上限を設ける。
5. 可視と判定されたRoomのGroupだけを表示する。現在Roomは常に表示し、移動中の行き先Roomも遷移を壊さないよう表示を保証する。
6. 不明なPortal形状、開閉状態が不明、動的な開口部などは「見える可能性あり」として保守的に扱う。誤って消すより余分に描画する方を優先する。

この方式はRoom単位の粗いカリングであり、同じRoom内で壁の裏に隠れている家具やAvatarまでは除外しない。Room内の細かな遮蔽判定は別段階とする。

#### 実装時に必要な契約

- Portalの開口形状は、移動用 `anchor` とは別の任意情報とする。従来Portalは形状未指定でも動作し、未指定時はカリング対象にせず安全側へ倒す。
- ドアなど開閉するPortalは、開口状態が変わったときに可視性キャッシュを無効化する。状態を取得できない間は開いているものとして扱う。
- Room Visibilityの既存Hook `room:visible` との優先順位・合成規則を確認する。Pluginが明示的に表示させたRoomをOcclusion Cullingが勝手に隠さないようにする。
- Portalを持たないRoom、屋外、巨大な一室、透明・半透明の壁、鏡、窓、遠景は別扱いにする。Portal GraphだけをWorld全体へ強制しない。
- 現在Room・移動先Room・カメラが境界をまたぐ遷移中は保守的に表示する。可視性の更新が遅れても一瞬消えないよう、ヒステリシスまたは短い猶予を設ける。
- 可視性判定は描画可否だけを制御し、Simulation・Network・ゲーム進行を止めない。

#### 段階的な検証計画

1. **計測のみ**：Portalグラフから可視候補Roomを求め、実際の `group.visible` は変更せず、候補数・探索時間・現在表示との差を記録する。
2. **固定開口のPrototype**：静的なドア開口を持つ小さな室内Sceneで、Room-level visibilityを有効にする。
3. **動的開口**：開閉扉、移動中、カメラがPortal面に近い場合を試験する。
4. **実機比較**：Draw Calls、Triangles、CPU時間、GPU時間、フレームのHitchを比較する。モバイル端末を含める。
5. **限定採用**：誤カリングがなく、負荷削減が測定できたRoomだけで有効にする。

**結論：既存のRoom / Portal構造を活用する価値は高い。ただし、最初に作るべきものは汎用Occlusion Cullingではなく、開口形状を持つPortalを使った保守的なRoom-level Visibility判定である。** 既存のRoom Visibilityを置き換えず、計測モードから追加するのが安全。

#### 計測専用モードの実装状況

最初の計測段階を実装した。`src/world/area-visibility-diagnostics.js` がPortal接続を深さ2まで探索し、最大64 Roomで打ち切る候補計算を行う。現在Roomと移動先Roomを探索の起点とし、登録済みRoomだけを対象にする。

`?debug=1` のデバッグレポート／JSON詳細に、次の値を出す。

- Portal接続から得た候補Room数と候補ID
- 現在 `group.visible === true` のRoom数とID
- 候補だが現在非表示のRoom、および候補外なのに表示中のRoom
- 探索時間、Portal数、探索上限に達したか

この処理は診断時にだけ実行し、Roomの表示状態やSceneを変更しない。既存の `room:visible` Hookにも介入しない。候補はPortalの接続グラフだけから求めるため、開口部が見えるか、扉が開いているか、壁に遮られているかは判定しない。したがって、候補数をそのまま「実際に見えるRoom数」や「削減可能な描画数」と解釈してはならない。

この段階では計測ロジックの単体テストまで。実際のRoomでの数値確認と、開口形状を使う次段階のPrototypeは未実施。

### 3.4 Three.jsだけでは提供されない、またはアプリ側の責務になるもの

- **Occlusion Culling**: 上記のとおり、汎用の自動遮蔽カリングは提供されない。Portal/Roomグラフ、CPUの簡易遮蔽、GPU Query/Hi-Z等の方式を選び、誤って見える物を消さない仕組みが必要。
- **Texture Atlasの生成・管理**: Atlas画像・UV再配置・Material統合・更新を行うAsset Pipelineは別途必要。
- **Light Baking Pipeline**: LightmapをMaterialに使うことと、シーンの光を事前計算してLightmapを作ることは別。ベイクツール・再ベイク条件・動的ライトとの合成が必要。
- **World Streaming**: どのRoom/Assetをいつロード・解放するか、優先度、キャンセル、キャッシュ、メモリ予算はMetaroom側の責務。
- **Workerへの仕事の分割**: Worker APIはブラウザー機能。Scene Objectをそのまま安全に共有できるわけではないため、データ形式・所有権・キャンセル・転送コストを設計する。
- **オンデマンド実行**: Three.jsのRendererは描画を実行する。何をもって描画が必要と判断し、Loopを止めて再開するかはアプリ側の責務。

### 3.5 Static Batching と BatchedMesh の置き換え評価

現行コードを呼び出し元・テストまで追った結果、**一括置き換えはしない。現行Static Batchingを基本として維持し、BatchedMeshは別用途で比較する**のが妥当。

#### 現行Static Batchingの実際

`src/static-batch.js` は、単に同じGeometryをInstancingしているわけではない。

1. `freezeStatic()` で静的Objectの行列自動更新を止める。
2. Plugin/Roomモジュールのexportから参照されるObject3Dを収集し、外部から使われるObjectを結合対象から除外する。
3. 参照Groupや動くGroupを境界（scope）にする。動くGroupの中は、そのGroup内で独立して結合する。
4. 静的MeshをMaterial・Shadow設定・Geometry attribute構成などでbucket分けする。
5. 各Geometryをscope座標系へ変換してから結合し、元Meshを親から外す。
6. `userData.bakeColor` が付いた対象Materialは色を頂点カラーへ焼き込み、異なる単色Materialも同一Batchへまとめる。

このため、現行実装は**静的なMeshを実際に一つのBufferGeometryへ統合する方式**。変換後は個々のMeshのTransformや表示を独立して変更できないので、参照Object・動くObject・表示切替対象などを慎重に除外している。

利用箇所はGarden、Lobby、Which Shoji。テストは色の焼き込み、Shader拡張Materialの除外、動くGroup内での結合を確認している（`test/static-batch.test.mjs`）。

#### BatchedMeshとの違い

| 観点 | 現行Static Batching | THREE.BatchedMesh |
| --- | --- | --- |
| Geometry | BufferGeometryを実際に結合 | 複数GeometryをBatch内に保持 |
| Transform | 頂点をscope座標へ変換して焼き込む | GeometryごとのTransformを保持・更新 |
| 同一MaterialのDraw Call | 結合Meshとして描画 | Multi-draw対応時にまとめて描画 |
| 個別表示・Transform | 結合後は不可 | 個別Geometry単位の操作が可能 |
| Geometryの再利用 | 結合時にGeometryを複製・統合 | 同じBatch内でGeometryを登録・管理 |
| 異なるMaterial | bucketを分ける。BakeColor対象は色を頂点へ焼ける | 基本的にBatchごとにMaterialが必要 |
| 管理コスト | 事前結合処理と参照除外 | Geometry ID、行列、可視状態、容量管理 |
| 主な適性 | 完全に静的な建築・家具 | 同じMaterialで異なるGeometryをまとめ、個別操作も残したい対象 |

BatchedMeshは、個別Geometryの変換や表示切替を残したまま描画をまとめたい場合に有力。一方、完全に静的なものでは、現行方式のように頂点を一つのGeometryへ結合した方が単純で、Multi-draw機能への依存もない。

また、BatchedMeshを使っても、Materialの違いを越えて自由に一つのBatchにできるわけではない。現行の `bakeColor` のような色の統合をそのまま置き換えられるとも限らない。

#### Metaroomコードで確認できたこと

- `src/shader-warmup.js` は `mesh.isBatchedMesh` をShaderキーに含めており、BatchedMeshが存在する場合の影Shader準備を考慮している。
- ただし、これはBatchedMeshを実際に生成・利用している証拠ではない。現行の利用箇所は検索範囲で確認できなかった。
- `src/static-batch.js` の結合処理は、個別Objectの参照・操作・アニメーションを守るための独自ルールを含む。BatchedMeshへ変更する場合、単純なAPI置換ではなく、これらの契約を再設計する必要がある。

#### 推奨する次の検証

1. 現行Static BatchingをBaselineとして、同じRoom・同じカメラ・同じ端末で測る。
2. 静的でないが同一Materialを共有する小物群など、個別表示・Transformを残したい候補を一つ選ぶ。
3. その候補だけBatchedMeshにした実験ブランチを作り、Draw Calls、CPUフレーム時間、GPU時間、メモリ、初回構築時間を比較する。
4. Multi-draw対応の有無が異なる端末・Browserでも比較する。
5. 効果が明確な用途だけ採用し、現行Static Batchingは残す。

現時点の判断は、**Static Batchingの置き換えではなく、BatchedMeshの適用対象を追加できるかを小さく実験する**こと。

### 3.6 実際のSample Portalを使った適用可否の確認

SampleのPortal実装も確認した。sample/plugins/portal-gate/index.js は、楕円状のSurfaceに行き先の景色Textureを表示する演出であり、接続先RoomのSceneを開口部越しに描画するものではない。したがって、Gateの幅・高さ・向きをそのまま「接続先Roomが見える開口部」として扱うのは誤りになる。

また、各Roomの `portals.js` のPortal定義は `rooms` と移動用 anchor を持つが、視覚的な開口面・開口状態・遮蔽物との関係は定義していない。Portal Gateは現在のRoom Group内に配置され、別RoomのGroupをGate越しに描画する機能はない。

この確認により、Sampleの既存Portalへ aperture 情報を付けてそのまま可視Room探索に使う案は採用しない。見た目上のGateを通して別Roomが見えると誤認し、誤カリングにつながるためである。

#### 次の実験の進め方

- 既存SampleのPortal Gateは移動案内・演出として維持し、Occlusion Cullingの入力には使わない。
- apertureを実際に持つ小さな室内Fixtureを別途用意する。壁に実際の開口を設け、隣室が開口越しに見える構成とする。
- Fixtureでは最初に固定開口だけを扱い、カメラ位置・向き・Projectionから開口の視認候補を計算する。開口越しのRoomを「候補」とするだけで、壁やドアの状態を根拠に描画を止めない。
- 開閉扉、カメラが開口面に接近した場合、開口が画面外の場合、複数Portalを連続して見る場合をテストする。
- 計測値と実際の描画結果が一致することを確認できてから、限定的なRoom Visibility Prototypeを検討する。

現段階では、既存Sampleに対するカリング実装は行わない。次のコード作業は、専用Fixtureと可視Portal候補の計測に限定する。

#### 独立Fixtureの実装状況

既存Sampleとは分離した `experiments/portal-visibility/` を追加した。実開口を持つ室内と、その先に連なるRoomを描画し、親Portalの開口面で切り詰めた視錐台を使って多段Portal候補を計測する。

- `visibility.js` は開口面をワールド空間のポリゴンとして扱い、カメラ視錐台と祖先Portalの開口面・側面でクリップする。
- 現在RoomからPortalを再帰探索し、各開口部の平面と側面で子の視錐台を切り詰める。探索深度・Portal traversal数・候補Room数に上限を設ける。
- 開口情報が欠けている場合は未知として別カウントし、候補Roomには保守的に含める。未知Portalの先は親開口による追加制限なしで探索するため、候補が増える方向に倒れる。
- Room Groupの `visible` は一切変更しない。候補の枠線色だけを診断表示する。
- 自動テストは `test/portal-visibility.test.mjs` に追加した。単一開口、部分交差、背面・画角外、親開口の外にある子Portal、親開口越しに見える子Portal、未知形状、循環接続、深度上限を確認する。実行は `node --test test/portal-visibility.test.mjs`。
- 起動は `npm run portal:visibility`。

この計測値が示すのは「Portal開口がカメラの視錐台と交差するか」であり、「遮蔽されず実際に見えるか」ではない。室内の壁、家具、ドア、Portalより先の開口による遮蔽は判定していない。したがって、このFixtureもOcclusion Cullingの実装完了を意味しない。


## 4. 未実装・追加調査候補

優先度は現時点の仮評価であり、採用決定ではない。

| 候補 | 期待できる効果 | コスト・リスク | 優先度 |
| --- | --- | --- | --- |
| Mesh LOD | 遠距離の頂点・Material負荷を減らす | LOD用Assetの用意、切替時の見た目、メモリ増加 | 高・対象Assetを選定 |
| Occlusion Culling | 室内・壁の裏の描画を減らす | 判定コスト、誤カリング、動的扉・鏡・透明物の扱い | 採用しない（[計測](baseline.md#遮蔽カリングと部分更新の評価v2-12)） |
| KTX2 / Basis | Texture転送量・GPUメモリを削減 | Transcoder、端末差、圧縮品質、ロード時CPU | 高・実機比較 |
| Draco / Meshopt | モデル転送量を削減 | 展開CPU時間、初回表示遅延、Decoder配信 | 中・モデルサイズを測定 |
| Worker / WASM | Geometry生成・データ変換等のMain Thread負荷を分離 | データ転送、複製、同期、デバッグ複雑化 | ボトルネック確認後 |
| Texture Atlas | Material切替・Draw Call削減の可能性 | UV再生成、Atlas更新、解像度・Mip bleed | 反復Materialが多い場合 |
| Light Baking | 静的空間のLighting負荷を減らす | 動的ライト・影・時間帯・色変更との整合 | 静的Roomで実験 |
| 汎用Asset Streaming | メモリ上限を守りながら大規模Worldを扱う | 所有Scope、Dispose、再入場、競合、キャッシュ | v2設計と合わせて検討 |
| Hi-Z / GPU Occlusion | 多数Objectの遮蔽判定をGPU側でまとめる | GPU/Driver差、同期stall、実装難度 | 低・CPU方式の後 |
| 部分画面再描画 | 画面の一部だけ更新できる可能性 | 3D投影・影・反射・透明・Post Processingで無効化条件が複雑 | 採用しない（同上） |

## 5. 導入判断のルール

1. まず同じ端末・同じRoom・同じカメラ・同じ品質でBaselineを取る。
2. CPU、GPU、Draw Calls、Triangles、Texture/Geometry数、JS Heap、ロード時間、最大Hitchを分けて記録する。
3. 技術ごとに一つずつ有効/無効を切り替え、画質・操作性・メモリ・初回表示も比較する。
4. 効果が出ない端末やSceneでは、複雑な最適化を維持しない。
5. 標準機能がある場合はまずThree.js標準を使う。独自実装は必要性と保守コストを説明できる場合に限る。
6. 計測不能なGPU機能を「高速化した」と断定しない。端末・Browser・GPUごとの結果を残す。
7. Plugin/Roomが個別に最適化を実装する場合も、Coreの描画・リソース所有・Unload契約を壊さない。

## 6. 関連資料

- [オンデマンド描画と部分更新](rendering.md)
- [開発容易性・保守性・性能](maintainability.md)
- [Resource Adaptive Runtime](research/resource-adaptive-runtime.md)
- [性能デバッグ](../performance-debugging.md)
- [Three.js API Documentation](https://threejs.org/docs/)
- [Three.js InstancedMesh](https://threejs.org/docs/#api/en/objects/InstancedMesh)
- [Three.js LOD](https://threejs.org/docs/#api/en/objects/LOD)
- [Three.js BatchedMesh](https://threejs.org/docs/#api/en/objects/BatchedMesh)
- [Three.js KTX2Loader](https://threejs.org/docs/#examples/en/loaders/KTX2Loader)
- [Three.js GLTFLoader](https://threejs.org/docs/#examples/en/loaders/GLTFLoader)

Three.jsのオンラインAPI資料は現行版の内容を含む。Metaroomは現在 `^0.168.0` を指定しているため、現行版にあるAPIをそのまま使えると判断せず、r168の実装・型定義・Addonを確認すること。
