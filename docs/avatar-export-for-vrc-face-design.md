# VRChat 出力の顔制御設計

この文書は、VRM アバターを VRChat 向けに書き出す際の表情・ジェスチャー制御の設計と検証状況を記録する。コード実装済みであっても、Unity Editor でのコンパイル・SDK Builder・Build & Test が未確認の機能は、Unity 上で動作確認済みとは扱わない。

## 目的と基本方針

VRM の表情を VRChat の Expressions Menu と左右の手のジェスチャーから操作できるようにする。顔の各機能が同じ BlendShape を奪い合わず、PC / Quest のパラメーター互換性を壊さないことを優先する。

設計上の決定:

- 手動表情を最優先する。手動表情を解除した時点で有効なジェスチャー表情へ戻し、ジェスチャー入力自体は止めない。
- 左右どちらの手でも表情を切り替えられる。左右は同じマッピングを使う。
- 片手が Neutral / 未割り当てなら、もう片方の有効な入力を使う。
- 両手が異なる有効な表情を要求した場合は右手を優先する。これは VRChat の仕様ではなく、Metaroom の競合解決ルール。
- 両手に有効な入力がなければ Neutral にする。
- Gesture Playable Layer は置き換えず、FX 側で VRChat の組み込み Gesture パラメーターを読む。
- 表情・まばたき・リップシンク・視線の責務を分離し、同じ BlendShape に複数の Animator Layer が独立して書き込む構成を避ける。

## 入力と VRM 対応範囲

初期対応は現行エクスポーターと同じ **VRM 0.x / Humanoid** とする。VRM 1.0 は API と Expression の差異を確認してから別途対応し、暗黙に VRM 0.x として扱わない。

VRM 0.x の `VRMBlendShapeProxy` / `VRMBlendShapeClip` から以下を取得する。

- 標準表情: Neutral / Joy / Angry / Sorrow / Fun
- まばたき: Blink / Blink_L / Blink_R
- 視線: LookUp / LookDown / LookLeft / LookRight
- 口形状: A / I / U / E / O
- Unknown を含む標準外の表情: カスタム表情として名前を保持

BlendShape の参照は名前だけで識別しない。少なくとも Renderer の階層パス、Mesh、BlendShape 名を組にして保持する。同名 BlendShape が複数 Renderer に存在する場合、VRM のバインディング対象以外まで誤って操作しない。VRM の MaterialValueBinding も表情データに含まれるため、BlendShape だけを取得して完了とみなさない。

## 表情の優先順位

顔の Expression チャンネルは次の順で一つだけ選ぶ。

1. 手動表情
2. ジェスチャー表情
3. Neutral

手動表情が選択されている間も左右の Gesture パラメーターは評価し続ける。手動表情を解除した瞬間に、その時点の左右入力から選ばれるジェスチャー表情へ戻る。ジェスチャーが Neutral / 未割り当てなら Neutral に戻る。

Expressions Menu の手動表情 UI は、複数の表情が同時に選択状態にならないこと、明示的に解除できること、選択解除後にジェスチャーへ戻ることを満たす必要がある。VRChat の Button は値が自動リセットされるため、押した瞬間だけの Button を持続表情の選択に流用しない。Toggle / Parameter Driver 等の具体的な制御方式は、SDK 3.10.7 の Animator 挙動と同期を使った Unity プロトタイプで確認してから決める。

## ジェスチャー表情

VRChat の組み込みパラメーターを使用する。

- `GestureLeft` / `GestureRight`: Int。各手のジェスチャー番号。
- `GestureLeftWeight` / `GestureRightWeight`: Float。各手のアナログトリガー値。

これらは組み込みの読み取り専用パラメーターであり、Expression Parameters に追加しない。ジェスチャー値は左右独立で評価する。GestureWeight はジェスチャー値そのものではなくトリガー量なので、手の種類を判定する値と混同しない。実機で必要性を確認せずに Weight をジェスチャー成立条件へ追加しない。

初期マッピングは VRM Converter for VRChat の公開実装で使われている対応を参考にする。

| VRM 表情 | VRChat Gesture 値 | Gesture |
|---|---:|---|
| Joy | 4 | Victory |
| Angry | 6 | HandGun |
| Sorrow | 7 | ThumbsUp |
| Fun | 5 | RockNRoll |
| Unknown / Custom | 3 | FingerPoint |

VRM Converter for VRChat の `BlendShapeReplacer` で確認できる対応を設計参考として採用する。外部コードをコピーせず、Metaroom のデータ構造と制御方式で実装する。標準表情が VRM に存在しない場合、その Gesture は未割り当てとして扱い、Neutral にフォールバックする。カスタム表情の Gesture 割り当ては初期版では自動で一つに限定し、将来の左右別設定を妨げない構造にする。

## 顔チャンネルと VRChat SDK

### SDK 標準機能と FX Animator の役割分担

SDK 3.10.7 を基準とし、SDK 3.10.6 で追加された Avatar Descriptor の Face Tracking 機能を顔チャンネルの標準経路として利用する。ただし、VRM 0.x の Joy / Angry / Sorrow / Fun はトラッキング入力ではなく静的な表情なので、これらの選択・優先順位の解決には FX Animator を残す。

責務は次のように分離する。

| 顔チャンネル | 主担当 | 方針 |
|---|---|---|
| 自動まばたき・まぶた | VRChat Face Tracking / Eyelids | VRM Blink / Blink_L / Blink_R を左右の EyeClosed キーへ割り当てられるか検証する。 |
| Eye Look | VRChat Eye Look | 既存の眼球ボーン設定を基本とする。視線 BlendShape を別途 Animator から書かない。 |
| 音声リップシンク | VRChat LipSync | 現状の単一 `a` Jaw Flap を維持する。VRM A/I/U/E/O を15 Visemesとして扱わない。 |
| 将来の Unified Expressions | VRChat Face Tracking | モデルに実在する対応 BlendShape のみを割り当てる。Use All Tracking Keys は完全対応を確認できるまで有効化しない。 |
| Joy / Angry / Sorrow / Fun / Custom | FX Animator | 手動・ジェスチャー入力を一つの Expression に解決し、表情専用の BlendShape と MaterialValueBinding のみを操作する。 |

Face Tracking と FX Animator の両方から同じ BlendShape を書き込まない。SDK の Blendshapes Sets はトラッキング入力に対するマッピングであり、VRM の静的な表情クリップをそのまま置き換える機能ではない。したがって静的表情の FX 制御を残すことは、標準機能の採用と矛盾しない。

VRM の Blink / Look / A-I-U-E-O が表情クリップにも含まれている場合、FX 側の表情クリップからそのチャンネルを除外する。Face Tracking / Eye Look / LipSync の設定が生成できない場合は既存の Eye Look / Jaw Flap 設定へ安全にフォールバックし、同一 BlendShape の二重制御を避ける。設定に失敗したのに Face Tracking 対応と表示してはならない。

VRChat の Blendshapes Sets は複数セットを重ねられるが、同一 BlendShape への寄与は加算ではなく最大値で解決される。Animator state behavior はステート進入時にセットのウェイトを設定する。これらの特性を、静的表情を連続的に加算する仕組みと誤認しない。

PC 版では SDK 3.10.7 の公開 API を使い、`FaceTrackingKey.Max` の長さで Blendshapes Set を作る。`EyeClosedRight` / `EyeClosedLeft` に `blink_r` / `blink_l` を割り当て、無い側は共通 `blink` にフォールバックする。Face Tracking Meshes は対象の顔 Renderer だけを登録し、`Use All Tracking Keys` は false のままにする。Eye Look は Bone Rotation、Lip Sync は既存の Jaw Flap BlendShape を維持する。Quest は従来の Blendshapes eyelid 設定を維持し、ネイティブ Face Tracking を有効にしない。
### Expression

手動表情またはジェスチャー表情を一つの Expression 選択結果に解決してから、対応する Blendshapes Set / 表情クリップへ反映する。各入力元が直接同じ BlendShape を書き換える構成にしない。

### Blink / Eyelids

VRM の Blink / Blink_L / Blink_R を読み取る。VRChat の Eyelids 機能、Face Tracking の EyeClosedLeft / EyeClosedRight、OSC Eye Tracking の入力経路を区別して扱う。

OSC のまぶた入力は `/tracking/eye/EyesClosedAmount`（0〜1）で、現行仕様では左右の目を同時に閉じる単一値である。これは任意のカスタム OSC Expression Parameter ではない。OSC Eye Tracking の受信が途切れると 10 秒後に自動まばたきへ戻る。VRM の左右別 Blink をこの単一値へ無理に同一視しない。

### Lip Sync / Visemes

VRChat の組み込み `Viseme` は 0〜14 の口形状インデックスで、Speech 同期される。15 Viseme BlendShape を利用できる場合は Descriptor の Viseme Blend Shape または Face Tracking の Viseme Blend Shape Face Tracking を使用する。Face Tracking 経由なら個別の `Viseme_*` 入力と Viseme Dampen を利用できる。

VRM の A / I / U / E / O は Oculus 15 Visemes と同じ集合ではない。VRM の口形状をそのまま15個の Viseme として登録しない。必要なら Neutral 差分を基に追加形状を生成する方式を検討するが、元の口形状を壊さないこと、頂点数・法線・タンジェント・複数 Renderer・MaterialValueBinding を含めて検証する。単一 `a` BlendShape の Jaw Flap は現状の簡易互換として残し、15 Visemes 対応と混同しない。

### Eye Look

VRChat の Eye Look を基本とし、VRM の視線設定・眼球ボーンを対応づける。Eye Look 用の BlendShape を Animator から別途書き込む場合は、Face Tracking の EyeLook* キーとの二重制御を避ける。追跡入力がない場合のシミュレート動作も Build & Test で確認する。

## Expressions Menu とパラメーター予算

- 標準表情とカスタム表情を分け、カスタム表情はサブメニューにまとめる。
- 1 メニューあたり最大 8 Controls。必要に応じてサブメニュー化し、既存の衣装・部位・色メニューを維持する。
- GestureLeft / GestureRight / GestureWeight / Viseme 等の組み込みパラメーターは Expression Parameters に追加しない。
- 手動表情に必要なカスタムパラメーターだけを追加し、同期ビット数を計算する。同期パラメーターの上限は 256 bits。Bool は 1 bit、Int / Float は既定 8 bits（SDK の詳細設定で縮小可能）。
- 既存の衣装・部位・色パラメーターと合わせて予算を検証する。メニュー表示用の制御値と Animator 内部の状態値を無条件にすべて同期しない。

## PC / Quest

- PC と Quest の Expression Parameters は、既存設計どおり同じ名前・型・順序にする。VRChat はクロスプラットフォームの同期でパラメーターの位置と型を使用するため、片方だけ項目を削除しない。
- 現行 Quest 出力は外見を焼き込み、FX レイヤーを持たない。したがって本設計の手動表情・ジェスチャー顔制御は初期段階では PC のみとし、Quest で利用できると案内しない。
- Quest へ顔制御を追加する場合は、モバイル SDK の Face Tracking 対応、性能、PC との同期互換性を別途確認する。

## 対応範囲の明示

現行の生成 JSON は `faceCapabilities` に次の制約を記録する。

- VRM A/I/U/E/O は母音プリセットの一覧として扱う。15 Visemesの割り当て数には加算しない。
- 現在の Lip Sync は `a` BlendShape 1個の Jaw Flap。15 Visemes の個別割り当ては0/15。
- `Use All Tracking Keys` は false。OSC Face Tracking / 全 Unified Expressions を有効にしたアバターとして扱わない。
- Face Tracking Blendshapes Set は左右まぶたの基本キーを候補として設定する。実際に割り当てられるBlendShape名はUnity側で読み込んだMeshから決まる。
- Eye Look は Humanoid LeftEye / RightEye の両方が必要な Bone Rotation。
- Quest は手動表情と Gesture を提供し、色の変更とまぶたの Face Tracking を提供しない。

OSC対応は「外部アプリが送信できる」ことだけでは完了としない。SDK設定、Blendshapes Set、Use All Tracking Keys、必要キー、Build & Test、実機の受信を一通り検証する。15 Visemes対応も、VRMの5母音を単純に重複割当てするのではなく、モデル側の15形状または品質を検証した生成形状が揃った場合に限る。

## 実装構成

既存の衣装・部位・色の `createVrcPlan()` に顔制御を混在させない。

- `createVrcFacePlan()`: VRM の表情クリップと Renderer / Mesh / BlendShape バインディング、Blink、Viseme、Eye Look 情報を抽出する。
- `createVrcGesturePlan()`: 左右共通マッピング、未割り当て判定、右手優先の競合規則を定義する。
- `createVrcInput()`: 既存 Appearance Plan / Spring Plan と Face Plan / Gesture Plan を統合する。
- Unity 側: VRM 0.x のデータを読み、SDK の Face Tracking / Blendshapes Sets を使えるか検証したうえで Descriptor、Animator、Menu を生成する。

生成 JSON の version を拡張する場合は version 1 / 2 の既存データを引き続き読み込めるようにする。PC / Quest のパラメーター配列は共通の生成元から作る。

## 実装前後の検証項目

1. VRM 0.x の実データで標準表情・Unknown・左右 Blink・Look・A/I/U/E/O・MaterialValueBinding を取得できる。
2. 同じ BlendShape 名が複数 Renderer にあるモデルでも、正しい対象だけを制御する。
3. 左右どちらか一方、両手同じ表情、両手異なる表情、片手 Neutral、両手 Neutral の全ケースで決定規則どおりになる。
4. 手動表情がジェスチャーに勝ち、解除後に現在のジェスチャーへ戻る。複数手動表情の同時選択・保存・同期も検証する。
5. Gesture の遷移中、トラッキング方式変更中、ジェスチャー値が連続変化する状況でちらつきや状態の残留がない。
6. Blink / OSC Eyelids / Viseme / Eye Look が Expression と競合しない。OSC 入力停止後の自動復帰も確認する。
7. Viseme 15形状の生成・割り当てを行う場合、無音・全 Viseme・VRM A/I/U/E/O の組み合わせを確認する。
8. Menu の階層と各ページ8 Controls、Expression Parameters の256-bit予算、PC / Quest の配列一致を検証する。
9. SDK Builder の警告・エラー、Build & Test、PC / Quest 実機で確認する。Unity Editor / VRChat SDK が必要な検証を Node テストだけで完了扱いにしない。

Unity Exporter は `-batchmode -executeMethod MetaRoom.VrcExporter.GenerateFromCommandLine` で実行できる。CI に組み込むには、Unity 2022.3、VCC Avatar プロジェクト、対応 SDK / UniVRM、Unity ライセンスを持つ専用 runner が必要。本リポジトリの Node CI だけでは C# コンパイルや SDK Builder を検証できないため、Unity 専用 runner がない段階では自動検証済みと表示しない。

## 参照

- [VRChat Animator Parameters](https://creators.vrchat.com/avatars/animator-parameters/)
- [VRChat Expressions Menu and Controls](https://creators.vrchat.com/avatars/expression-menu-and-controls/)
- [VRChat Face Tracking](https://creators.vrchat.com/avatars/face-tracking/)
- [VRChat OSC Eye Tracking](https://docs.vrchat.com/docs/osc-eye-tracking)
- [VRChat Playable Layers](https://creators.vrchat.com/avatars/playable-layers/)
- [VRM Converter for VRChat - BlendShapeReplacer.cs](https://github.com/esperecyan/VRMConverterForVRChat/blob/master/Editor/Components/BlendShapeReplacer.cs)
- [UniVRM 0.x のインストール](https://vrm.dev/en/univrm/install/univrm_install/)

VRM Converter for VRChat の公開コードは挙動・設計の参照に限る。コードやアセットをコピーする場合は当該ファイルと依存物のライセンスを個別に確認する。


## 実装進捗

- [x] VRM 0.x の BlendShapeMaster から標準表情・Unknown 表情の一覧を抽出する純粋関数。
- [x] Joy / Angry / Sorrow / Fun の Gesture 対応を、VRM に存在するプリセットだけに限定する。
- [x] 左右同一マッピング、右手優先、片手 Neutral／未割り当て時の反対側フォールバックを決定的に解決する。
- [x] 表情一覧と Gesture 計画を生成用 JSON に追加（version 2 の既存形式は維持）。
- [x] カスタム表情を FingerPoint に割り当てる場合、対象を明示指定し、複数 Unknown 表情から勝手に選ばない。
- [x] Unity 側で追加メタデータを読み取り、VRMBlendShapeClip の Renderer / BlendShape バインディングをアニメーションクリップへ変換する。
- [x] 手動表情メニュー、Gesture FX Animator、手動解除時の Gesture 復帰を生成する。
- [x] MaterialValueBinding の Color / Vector / Float / Range を FX AnimationClip へ変換する処理を実装する。
- [ ] MaterialValueBinding の Unity Animation binding path と実際の再生結果を Unity Editor / Build & Test で検証する。
- [x] SDK 3.10.7 の公開 API と Blendshapes Set の配列形式を確認する。
- [x] ネイティブ Face Tracking に `EyeClosedLeft` / `EyeClosedRight` を登録し、`Use All Tracking Keys` は無効のままにする。
- [x] Eye Look は Bone Rotation、Lip Sync は既存の Jaw Flap とし、FX 側では Blink / Eye Look / LipSync のシェイプを除外する。
- [ ] Unity SDK Builder と Build & Test で、まばたき・視線・口パクの実動作と二重制御がないことを確認する。
- [ ] Lip Sync / Eye Look / Blink の合成、SDK Builder、PC Build & Test を検証する。Node CI は Unity C# コンパイルを実行しない。

手動表情は 8-bit の Int パラメーター 1 個で管理し、Expressions Menu の Toggle を同じパラメーターへ割り当てる。選択中の項目を再度 Toggle すると 0 に戻り、手動優先が解除されて現在の Gesture 表情へ復帰する。FX Animator は VRM の表情専用 BlendShape と MaterialValueBinding を扱い、Blink・Eye Look・LipSync の担当シェイプを操作しない。MaterialValueBinding は Color / Vector / Float / Range の AnimationClip 曲線生成に対応し、UniVRM の `_ST_S` / `_ST_T` を Unity の `_Texture_ST` ベクトルへ統合して Texture Scale / Offset を反映する。複数マテリアルスロットの Unity binding path も公式仕様に合わせている。ただし Editor 上のカーブ解決・再生結果は未検証である。ネイティブ Face Tracking はまぶたの基本キーのみ設定し、フルトラッキング対応を示す `Use All Tracking Keys` は有効にしない。Unity SDK Builder と Build & Test は未検証であり、Node CI の成功を Unity compile / 実機成功とみなさない。
