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
| オンデマンドレンダリング | Scheduler / invalidate / Leaseを接続中。Animation Loop自体の停止は未完了 | 描画API・Animation Loopは提供。オンデマンド化はアプリ側の責務 | [rendering.md](rendering.md)を正本とする |
| フレーム間引き | 実装済み。Render Pacerで描画頻度を調整 | アプリ側の制御 | 現状維持・実機計測 |
| 動的解像度 | 実装済み。フレーム間隔に応じてPixel Ratioを段階調整 | `WebGLRenderer.setPixelRatio()` | 実装済み |
| Frustum Culling | Three.js標準の仕組みを利用。Avatar用Boundsも設定 | `Object3D.frustumCulled` 等 | 標準機能を利用 |
| Avatar Update LOD | 実装済み。画面占有率・視錐台で更新頻度を調整 | Metaroom独自ロジック | Mesh LODとは別 |
| Mesh LOD | 汎用World Object向けの距離別モデル切替は未確認 | `THREE.LOD` | 必要なアセットから検討 |
| GPU Instancing | Gardenの草花・噴水等で利用 | `THREE.InstancedMesh` | 実装済み・適用範囲は限定 |
| Static Batching | 静的Meshの結合を独自実装 | BufferGeometryUtils等のAddon | 実装済み |
| BatchedMesh | Metaroomでの利用は未確認 | Three.js本体に存在（r168にも含まれる） | Static Batchingとの比較候補 |
| Occlusion Culling | 描画用の遮蔽カリングは未確認 | 一般的な自動Occlusion Cullingは提供されない | 独自方式が必要。優先度は計測後 |
| Progressive Area Build | エリア構築を時間予算で分割 | アプリ側の責務 | 実装済み |
| Area Warmup | 近隣エリア等のShader/Texture準備を少しずつ実行 | `compileAsync` 等の補助APIはあるが、優先度・段階制御はアプリ側 | 実装済み |
| Asset Streaming / 距離別ロード | Area単位の構築・prepareはある。汎用距離ベースAsset Streamingは未確認 | Loaderは提供するがWorld Streamingはアプリ側 | 部分的 |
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
- `src/app.js`: Render Pacerでフレームを間引く。FPS設定、品質、アイドル時の設定を尊重する。
- `src/render-scheduler.js` と `docs/v2/rendering.md`: invalidate要求と継続描画Leaseを管理する。現段階では既存Animation Loopを完全停止するオンデマンド化とは区別する。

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

### 2.5 エリア構築・Warmup

- `src/world/area-build.js`: Areaの `build()` ジェネレーターを時間予算内で進める。
- `src/world/area-warmup.js`: 表示中エリアの負荷を優先しつつ、別エリアの構築・素材準備・Shader準備を少しずつ進める。Shader生成数と1ステップの時間に上限を設ける。
- 現在地の近隣Areaを優先できる `neighbors()` を持つ。

これは**段階的Area構築と描画準備**であり、汎用の距離ベースAsset Streaming、メモリ上限管理、Texture mip streamingが完成しているという意味ではない。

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

### 3.2 Three.jsだけでは提供されない、またはアプリ側の責務になるもの

- **Occlusion Culling**: 壁・建物の裏に隠れたMeshを自動で判定して描画対象から外す汎用機能はない。Portal/Roomグラフ、CPUの簡易遮蔽、GPU Query/Hi-Z等の方式を選び、誤って見える物を消さない仕組みが必要。
- **Texture Atlasの生成・管理**: Atlas画像・UV再配置・Material統合・更新を行うAsset Pipelineは別途必要。
- **Light Baking Pipeline**: LightmapをMaterialに使うことと、シーンの光を事前計算してLightmapを作ることは別。ベイクツール・再ベイク条件・動的ライトとの合成が必要。
- **World Streaming**: どのArea/Assetをいつロード・解放するか、優先度、キャンセル、キャッシュ、メモリ予算はMetaroom側の責務。
- **Workerへの仕事の分割**: Worker APIはブラウザー機能。Scene Objectをそのまま安全に共有できるわけではないため、データ形式・所有権・キャンセル・転送コストを設計する。
- **オンデマンド実行**: Three.jsのRendererは描画を実行する。何をもって描画が必要と判断し、Loopを止めて再開するかはアプリ側の責務。

## 4. 未実装・追加調査候補

優先度は現時点の仮評価であり、採用決定ではない。

| 候補 | 期待できる効果 | コスト・リスク | 優先度 |
| --- | --- | --- | --- |
| Mesh LOD | 遠距離の頂点・Material負荷を減らす | LOD用Assetの用意、切替時の見た目、メモリ増加 | 高・対象Assetを選定 |
| Occlusion Culling | 室内・壁の裏の描画を減らす | 判定コスト、誤カリング、動的扉・鏡・透明物の扱い | 中・Room構造を活用できるか調査 |
| KTX2 / Basis | Texture転送量・GPUメモリを削減 | Transcoder、端末差、圧縮品質、ロード時CPU | 高・実機比較 |
| Draco / Meshopt | モデル転送量を削減 | 展開CPU時間、初回表示遅延、Decoder配信 | 中・モデルサイズを測定 |
| Worker / WASM | Geometry生成・データ変換等のMain Thread負荷を分離 | データ転送、複製、同期、デバッグ複雑化 | ボトルネック確認後 |
| Texture Atlas | Material切替・Draw Call削減の可能性 | UV再生成、Atlas更新、解像度・Mip bleed | 反復Materialが多い場合 |
| Light Baking | 静的空間のLighting負荷を減らす | 動的ライト・影・時間帯・色変更との整合 | 静的Roomで実験 |
| 汎用Asset Streaming | メモリ上限を守りながら大規模Worldを扱う | 所有Scope、Dispose、再入場、競合、キャッシュ | v2設計と合わせて検討 |
| Hi-Z / GPU Occlusion | 多数Objectの遮蔽判定をGPU側でまとめる | GPU/Driver差、同期stall、実装難度 | 低・CPU方式の後 |
| 部分画面再描画 | 画面の一部だけ更新できる可能性 | 3D投影・影・反射・透明・Post Processingで無効化条件が複雑 | 低・用途限定の実験のみ |

## 5. 導入判断のルール

1. まず同じ端末・同じArea・同じカメラ・同じ品質でBaselineを取る。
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
