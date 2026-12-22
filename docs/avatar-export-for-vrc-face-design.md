# VRChat 出力の顔制御設計

この文書は、VRM アバターを VRChat 向けに書き出す際の表情・ジェスチャー制御の設計を定める。ここに記載する機能は、実装・Unity 実機検証が完了するまでは **未実装の設計仕様** とする。

## 目的

VRM の表情を VRChat の Expressions Menu と手のジェスチャーから自然に操作できるようにする。手動表情・ジェスチャー・まばたき・リップシンクが同じ BlendShape を奪い合わない構成にする。

## 入力

- VRM 0.x の標準表情（Neutral / Joy / Angry / Sorrow / Fun）を認識する。
- Blink / Blink_L / Blink_R と Look 系、A / I / U / E / O の表情も識別する。
- 標準名以外の表情は、名前を保持したカスタム表情として扱う。
- 表情の BlendShape バインディングは名前だけでなく、対象 Renderer と Mesh を特定できる情報を保持する。同名 BlendShape が複数 Renderer にある場合に誤って一括制御しない。
- VRM 0.x の実データ構造・UniVRM API に合わせて取得する。VRM 1.0 は別途対応範囲を確認し、未対応のまま暗黙に読み込まない。

## 表情の操作

### 手動表情

- Expressions Menu から選択する。
- 手動表情が選択されている間は、ジェスチャー表情より手動表情を優先する。
- 手動表情を解除すると、その時点で有効なジェスチャー表情に戻る。ジェスチャー入力自体は停止・リセットしない。
- 手動表情がなく、ジェスチャーも有効でない場合は Neutral に戻す。

### ジェスチャー表情

- 左右両方の手を対象にする。左右で同じ表情マッピングを使う。
- 左右のジェスチャー入力は独立して評価する。
- 片手が Neutral（またはジェスチャー表情に割り当てられていない状態）なら、もう片方の有効な入力を採用する。
- 両手に異なる有効な表情が割り当てられている場合は、右手を優先する。これは VRChat の規定ではなく、Metaroom 内の競合を決定的に解決するためのルール。
- 両手とも有効な表情入力がない場合は Neutral とする。
- Gesture Layer 自体は置き換えない。FX 側で VRChat の Gesture パラメーターを読み、顔の表情だけを制御する。

## 顔の制御チャンネル

顔の制御を次の論理チャンネルに分ける。

1. **Expression**: 手動表情またはジェスチャー表情。優先順位は「手動 > ジェスチャー > Neutral」。
2. **Blink**: 通常のまばたき、および VRChat の OSC Blink との連携を検討する。
3. **Lip Sync**: VRChat のリップシンク入力。15 Visemes 対応を目標とする。
4. **Eye Look**: VRChat の Eye Look 機能を使う。

同じ BlendShape に複数の Animator Layer が独立して書き込む設計にしない。Expression / Blink / Lip Sync の BlendShape が重複する場合の合成方法を明示し、単純な Layer 順序に依存しない。特に VRM の A/I/U/E/O と VRChat Viseme の対応・重複は実装前に検証する。

## Expressions Menu

- 標準表情は Expressions メニューから選択できるようにする。
- カスタム表情は専用サブメニューにまとめ、ルートメニューを肥大化させない。
- Gesture Settings は表情選択とは分離する。初期実装では左右共通マッピングとし、将来の左右別設定を妨げないデータ構造にする。
- 既存の衣装・部位・色の操作を維持する。
- Menu の1ページあたりの Control 数、階層制限、Expression Parameters の 256-bit 予算を検証する。不要な同期パラメーターを増やさない。

## PC / Quest と互換性

- PC と Quest の Expression Parameters は名前・型・並びを一致させる。既存実装と同じく、プラットフォーム間同期の位置・型の互換性を壊さない。
- Quest は現在、見た目を焼き込むため FX の表情制御は実行できない。Quest で顔制御を提供する場合は、モバイル向け制約と表情の焼き込み・同期仕様を別途設計する。PC の機能をそのまま使えると扱わない。
- Expression Parameters の追加は既存の衣装・部位・色パラメーターを含めて予算計算する。

## 実装前に確定・検証する項目

- UniVRM 0.x の VRMBlendShapeProxy / VRMBlendShapeClip から、プリセット・カスタム表情と BlendShape バインディングを正しく取得する API。
- VRChat SDK の Gesture / GestureWeight、OSC Blink、Viseme の実際のパラメーター・制御方法。
- 手動表情の選択・解除を同期可能なパラメーター構成と、保存状態の扱い。
- 両手入力の Neutral 判定、左右競合、遷移時のちらつき・スムージング。
- Blink / Eye Look / Lip Sync と Expression が同じ BlendShape を参照する場合の合成方法。
- 15 Visemes と VRM A/I/U/E/O の対応、および元アバターの口形状を壊さない方法。
- VRChat Expressions Menu の階層・Control 制限、Animator Layer 数、Expression Parameters 予算。
- PC / Quest 間でのパラメーター互換性。
- VRChat SDK Builder、Build & Test、実機での動作。

## 実装方針

顔制御は既存の衣装・部位・色の `createVrcPlan()` に混在させず、独立した Face Plan と Gesture Plan として構築し、Unity 側で一つの顔制御 Animator に統合する。生成 JSON の version を拡張する場合は version 2 を読み込める後方互換性を維持する。

参考実装の設計・挙動は調査するが、外部プロジェクトのコードやアセットをライセンス確認なしにコピーしない。
