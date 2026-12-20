# Determinism and Procedural Simulation Research

## Deterministic Lockstep
Gaffer On Gamesの解説では、全Objectの位置・回転・速度を送る代わりに、シミュレーションを制御するInputを送る方式を説明する。帯域をObject数に比例させずに済む可能性がある一方、同じ初期状態・入力順・時間刻み・乱数系列が必要。物理Solver内部の乱数、浮動小数点演算、処理順序の違いが決定性を壊し得る。

MetaRoomへの応用：
- まばたき・呼吸・装飾的な揺らぎ等、表示だけの生成から試す。
- 物理やゲームルール全体をLockstepにするのは難しい。局所的な決定的生成から始める。
- Seedを送れば必ず同じになると仮定しない。

出典：[Gaffer On Games - Deterministic Lockstep](https://gafferongames.com/post/deterministic_lockstep/)

## Rapierの決定性
RapierのJavaScript/WASM版は、同一Version・初期条件・step数等で異なるマシン間でも同じ結果を得られるCross-platform Determinismを説明する。ただし初期化順序、追加・削除順序、全パラメータが一致する必要があり、Math.sin / Math.cos等が異なる環境で同じ結果になるとは限らない。C版資料では標準状態の決定性が同一環境内に限られる場合や固定dtの重要性も説明する。

MetaRoomへの応用：
- JSとGoで同じSeedを使うならPRNGだけでなく値の変換、時刻、数値演算も仕様化する。
- 見た目の動作はビット単位一致を必須にせず、許容誤差を定義する選択肢がある。
- ゲーム結果の再現性と見た目の疑似ランダム処理を分ける。
- Physics Engineの決定性とゲーム全体の決定性を混同しない。

出典：[Rapier JS Determinism](https://rapier.rs/docs/user_guides/javascript/determinism/)、[Rapier C Determinism](https://rapier.rs/docs/user_guides/c/determinism/)、[Integration Parameters](https://rapier.rs/docs/user_guides/c/integration_parameters/)

## Seeded Animation / Procedural Motion
MetaRoomで検討するモデル：
- Avatar / Entity単位のSeed
- Generator IDとVersion
- 開始時刻 / 基準Tick
- 設定値（間隔、振幅、範囲、頻度等）
- 必要なら生成インデックスまたはPRNG内部状態

例：まばたきはAvatarごとのSeedを共有し、両側が同じ規則から時刻と長さを生成する。まばたきごとのEventを送らない。呼吸、待機中の重心移動、視線、表情の揺らぎ、装飾演出にも適用候補がある。

注意：
- 全Avatarに同じSeedを使うと同時にまばたきするため、Entity ID等から個別Seedを導出する。
- PRNGの乱数消費順序が変わると以降の結果もずれる。イベント番号から値を導くCounter-based方式も候補。
- Late Joiner向けに開始時刻と生成位置を復元する。
- Generator Version変更時の互換性を考慮する。
- ゲームプレイ上の報酬・勝敗に使う乱数はAuthorityが確定する。

## 実験案
1. まばたきGeneratorを実装し、Seed固定時の再現性をテスト。
2. 異なるBrowser / OSで同じ結果を確認。
3. JSとGoの参照実装でテストベクトルを共有。
4. 遅れて参加したClientが生成位置を復元できるか確認。
5. Generator Version不一致時の扱いを検証。
6. 通信量、CPU、見た目をEvent同期方式と比較。

未解決：PRNG選定、Seed形式・派生方法、Counter-based RNG、浮動小数点と固定小数点、時刻同期、視覚品質に必要な再現精度。