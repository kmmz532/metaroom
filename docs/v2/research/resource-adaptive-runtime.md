# CPU・メモリ・GPU・帯域の資源適応調査

## 1. 問題設定

端末やサーバーによって、余裕のある資源は異なる。CPUが弱くメモリに余裕のある環境、CPUに余裕がありメモリが少ない環境、GPUや通信帯域が制約となる環境がある。

したがってMetaRoomは「常にキャッシュする」「常に再計算する」「常に高品質アセットを保持する」といった単一方針に固定しない方がよい。資源適応は実測値・予算・品質目標に基づいて選択する。

## 2. CPUとメモリのトレードオフ

### CPUに余裕がなく、メモリに余裕がある場合

候補：
- 頻繁に使う計算結果をキャッシュする。
- 高価な解析・変換結果を再利用する。
- Assetの事前展開・事前計算を行う。
- 同じSpatial Queryや静的衝突情報を繰り返し構築しない。

注意：
- キャッシュの検索・管理自体にもCPUコストがある。
- キャッシュのための参照・割り当てが増えるとGCやメモリアクセスが悪化する場合がある。
- キャッシュ対象の更新・無効化が複雑になる可能性がある。

### CPUに余裕があり、メモリが少ない場合

候補：
- キャッシュの上限を小さくする。
- 圧縮して保持し、必要なときに展開する。
- 遠方・非表示・非アクティブ領域のAssetを解放する。
- 必要なデータを遅延ロードする。
- 一部の値は保存せず、必要時に再計算する。

注意：
- 圧縮・展開に必要なCPU時間とレイテンシを測る。
- 再計算が高価なら、圧縮キャッシュの方が有利な場合がある。
- 展開後に一時的なメモリピークが発生する。
- メモリ不足時の頻繁なロード・解放はI/OやGCの負荷を増やす。

### CPU・メモリともに余裕がある場合

候補：
- 高品質Asset、LOD、先読み、豊富なキャッシュを利用する。
- 複数の品質表現を保持し、表示距離に応じて切り替える。
- より詳細な物理・アニメーション表現を有効にする。

注意：
- 余裕があることを理由に無制限に資源を消費しない。
- 発熱、電力、バックグラウンド負荷、同時起動アプリも考慮する。

### CPU・メモリともに厳しい場合

候補：
- 同時ロードAsset数、描画距離、更新頻度、物理対象数を減らす。
- 遠方Objectは簡易表現に置き換える。
- 低優先度のPluginや機能を停止できるようにする。
- 不要なRoom / RegionをUnloadする。

注意：
- 品質を落としても、操作・衝突・Authority・保存の正しさは維持する。
- 重要な状態更新を単純に低頻度化して破綻させない。

## 3. 参考論文

### Dual-Density: Trading Cycles for Memory in the Buffer Pool

- 論文: https://www.vldb.org/pvldb/vol20/p748-laspias.pdf
- 著者: Christos Laspias, Andrew Pavlo, Jignesh M. Patel
- 分野: Database Systems / Buffer Pool / Compression
- 概要: データベースのBuffer Poolで圧縮を利用して実効メモリ容量を増やし、CPUサイクルとメモリ容量をトレードオフする考え方を扱う。
- MetaRoomへの応用候補: Assetメタデータ、静的ワールドデータ、キャッシュ、Snapshot等で、圧縮保持と再計算・再取得のコストを比較する。
- 注意: データベース向け研究であり、3Dアセットやリアルタイム描画へ直接適用できるとは限らない。展開遅延、GPU転送、ランダムアクセス特性を別途測る。

### A Unified Compressed Memory Hierarchy

- 論文情報: https://doi.org/10.1109/HPCA.2005.4
- 著者: E. G. Hallnor, S. K. Reinhardt
- 分野: Computer Architecture / Memory Hierarchy
- 概要: 圧縮を利用してキャッシュ・メモリ階層の実効容量や帯域を改善する考え方を扱う。
- MetaRoomへの応用候補: CPUメモリとGPUメモリ、圧縮Asset、キャッシュ階層を考える際の背景資料。
- 注意: 2005年の研究であり、現代ブラウザーやGPUの具体的な最適値を示すものではない。

## 4. RobloxのStreamingと端末資源への適応

資料：
- Instance Streaming: https://create.roblox.com/docs/workspace/streaming
- Performance Optimization: https://create.roblox.com/docs/performance-optimization/improve
- SLIM: https://about.roblox.com/newsroom/2025/12/introducing-roblox-slim-scalable-lightweight-interactive-models

Robloxは必要なWorkspace領域を段階的にロード・アンロードする。Streaming範囲やPersistent設定はメモリとサーバー帯域に影響する。SLIMの紹介ではCPU、GPU、メモリ、ネットワーク状況に応じたInstance / Assetの品質調整を説明している。

**MetaRoomへの応用候補**
- Resource BudgetをClientごとに持つ。
- AssetのLOD、Texture解像度、Streaming距離、先読み量を調整する。
- メモリ圧迫時に、優先度の低いキャッシュ・遠方データを解放する。
- Pluginにもメモリ・CPU・更新頻度などの計測値を持たせることを検討する。

## 5. MetaRoomで計測したい値

- Plugin別の初期化時間、常時CPU時間、メモリ使用量、イベント購読数
- Room / Region別のロード時間、Assetサイズ、実体化数、解放時間
- Asset別の圧縮前後サイズ、展開時間、一時メモリピーク
- Cache Hit Rate、Miss Rate、Eviction数、再取得・再計算コスト
- CPU p50 / p95 / p99、フレーム時間、GC時間
- GPUメモリ、Draw Call、Texture / Geometry使用量
- ネットワーク帯域、Snapshotサイズ、同期頻度、遅延
- メモリ圧迫時の操作遅延、クラッシュ率、再ロード回数

## 6. MetaRoom向け暫定仮説

- 固定の「低スペック設定」だけでなく、Resource Budgetに応じた段階調整を検討する。
- キャッシュは用途ごとに上限、優先度、失効条件、再生成コストを定義する。
- Assetのカタログ情報、圧縮データ、展開済みCPUデータ、GPUリソースを別々に扱う。
- Resource Managerを巨大な万能クラスにしない。必要な範囲から計測・制御を導入する。
- Pluginの有効・無効と、Plugin内の高負荷機能の有効・無効を分ける可能性を検討する。
- CPU節約、メモリ節約、帯域節約のどれを優先するかは、端末とワールドの利用状況に応じて変えられるようにする。

関連：[../vision.md](../vision.md)、[../content-and-distribution.md](../content-and-distribution.md)、[../migration.md](../migration.md)。
