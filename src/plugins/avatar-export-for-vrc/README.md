# Metaroom から VRChat へ書き出す

Unity側のUPMパッケージは `com.metaroom.vrchat-exporter/`（Exporter本体は `com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs` が唯一の正本）。

標準アバター4体（Kernel / Shell / Pixel / Voxel）が対象で、PC 向けと Quest（Android）向けの2種類を書き出せる。MetaRoom で選んだ衣装・目・部位・色を初期状態にする。VRChat の Expressions Menu では上半身、下半身、目、前髪、後ろ髪、左右の結び髪、メガネ、部位の表示を切り替えられ、書き出し時に「色の変更」を有効にした場合は「Colors / 色」から各色の部分の色相をラジアルで回せる（初期位置が MetaRoom の色。PC 版のみ）。各選択は保存・同期される。色のパラメータは 256 ビットの予算内に収め、着ている部分を優先する。ペイントは部分の色に染まる。

1. Metaroom の「アバター → VRChat向けに書き出す」を開き、出力する版（PC・Quest・両方）と、書き出すパーツ（衣装・髪型・アクセサリー・部位）を選んで保存する。「着ているものだけ」「すべて」で一括して選べる。外したパーツは、モデルにもVRChat内の切り替えにも含まれない。着ている衣装と、表情に使う顔・瞳は外せない。画面に、設定に応じた性能ランクの見込みを表示する。両方を保存した場合は、同じリンクIDが付く。
2. ZIPを展開し、付属の `Install-MetaroomVccTemplate.bat` をダブルクリックする。既存のVCC Avatarテンプレートを元に、Metaroom ExporterとUniVRM 0.128.1の依存関係を組み込んだユーザーテンプレートを作成する。
3. VRChat Creator Companionを再起動し、新規プロジェクト作成時に **Metaroom Avatar Project** を選ぶ。VCCがVRChat Avatars SDKを、UnityのプロジェクトマニフェストがUniVRMを導入する。同じプロジェクトを以後のアバターにも使い回せる。Unity 2022.3.22f1を使用する。UniVRMの取得にはGit for Windows（git.exeがPATHに登録済み）が必要。
4. Unity の **MetaRoom → Generate VRChat Avatar** を選び、ZIP内の `.metaroom-vrc.json` を指定する。アバターのPrefabが `Assets/Metaroom/Avatars/<アバター名>/` に生成され、Projectウィンドウで選択される。開いているSceneは変更しない。Prefabを使用するSceneへドラッグして配置する。
5. **MetaRoom → Generate PC + Quest Avatars** を選び、PC版JSONを1回指定する。隣にあるQuest版JSONも自動検出され、両方のPrefabを生成する。生成フォルダ内の `AvatarLink.json` と `Assets/Metaroom/AvatarLinks/` が共通Blueprint IDを管理する。
6. VRChat SDK Control Panelでログインし、Sceneに配置したアバターを選択して **MetaRoom → Upload Selected Avatar (Current Platform)** を実行する。初回のみ正方形のサムネイル画像を選択する。VRChat SDK公開APIでBuild & Uploadし、初回に予約したBlueprint IDをプロジェクト内に保存する。アップロードは明示確認後に開始する。
7. PC版はWindows、Quest版はAndroidにUnityのBuild Targetを切り替え、同じアップロードコマンドを実行する。Quest版は同じBlueprint IDへアップロードされる。Android Build Supportが必要。

既存のVCC Avatarプロジェクトを使う場合は、Unityを閉じてからコマンドプロンプトで次を実行する（またはPowerShellスクリプトを直接実行する）。プロジェクトのmanifestへUniVRM 0.128.1の依存関係を追加し、ExporterをAssets/Editorへ自動配置する。完了後にUnityを再起動する。

```powershell
Install-MetaroomVccTemplate.bat -ProjectPath "C:/path/to/UnityProject"
```

同じVCCプロジェクトは使い回せる。別のアバターを書き出すと、Assets/Metaroom/Avatars以下に別フォルダとして追加される。

書き出し直した内容を既存のアバターへ反映するには、Scene上のアバターまたはPrefabを選択して **MetaRoom → Update Selected Avatar** を実行し、新しいJSONを指定する。形、テクスチャ、メニュー、揺れの設定を置き換える。lilToonなど別のシェーダーに変更したマテリアル、Scene上のアバターに追加した部品と設定、Blueprint IDは維持する。MToonのまま調整したマテリアルは、書き出した内容に戻る。PC版とQuest版は、それぞれのPrefabで実行する。Exporter自体を新しくする場合は、先にインストーラーを `-ProjectPath` 付きで再実行する。

生成処理はVCCプロジェクト内で完結する。VRChatアップロードに不要な中間FBX・unitypackage・Complete ZIPは生成しない。

PC版の材質は、UniVRMのMToonで表示する。生成時に作る写し（MetaRoom/MToon）は、非表示にして体の内側へ畳んだ面を描画しない点だけが元のMToonと異なる。書き出し時に「色の変更」を有効にした場合（既定は無効）に限り、色の部分を持つ材質にマスク付きシェーダー（MetaRoom/ZoneColor）を使用する。テクスチャは元の色のまま保持し、メニューで色を変えたときに、初期の色との差に応じて塗り替える。ZoneColorとMToonの互換性は次のとおり。

| MToon機能 | 現行の扱い |
|---|---|
| Main Texture / Base Color | 維持 |
| Alpha / Cutout / Render Queue / Cull | 近似して維持 |
| Outline companion | UniVRM が分離した別マテリアルを元の MToon shader のまま維持 |
| Shade Texture / Shade Color | 対応（影側をShade Texture × Shade Colorで描画。MToonのShift / Toony / Shading Grade等は未対応） |
| Normal Map | 対応（テクスチャとBump Scaleを引き継ぐ簡易Tangent-space normal） |
| Rim | 基本対応（Rim Texture / Color、Fresnel Power、Lift、Lighting Mixを発光項として適用） |
| Emission | 対応（Emission Map × Emission Color） |
| Sphere Add / MatCap | 基本対応（視点空間法線による球面UVを使い、Sphere Addテクスチャを加算） |
| UV Animation | 基本対応（Scroll X/Y・1回転/秒単位のRotation・Bチャンネルマスクを主要テクスチャUVへ適用） |

MToon 表面マテリアルを置換する際は、UV Animation は Scroll X/Y・Rotation とマスクテクスチャBチャンネルを使って主要テクスチャへ適用する。Shade Texture / Shade Color は ZoneColor のToon照明の影側へ基本適用し、Rim は Fresnel と Rim Texture / Color を使った発光項として基本適用する。その他は UniVRM 同梱のシェーダーを参照する。 MToon の輪郭線は UniVRM が分離した `(Outline)` マテリアルを元の `VRM/MToon` のまま保持して描画する。色変更対象の表面マテリアルは現在 `MetaRoom/ZoneColor` に置き換える。Shade Texture / Shade Color は影側への基本適用であり、MToon の Shade Shift / Toony / Shading Grade / Receive Shadow の完全再現ではない。Rim は基本的な Fresnel リムとして再構成するため MToon と完全一致せず、Sphere Add（MatCap）は視点空間法線を用いた簡易球面マッピングとして加算する。MToonのシェーダー実装と完全一致する保証はない。UV Animation は Scroll X/Y・1回転/秒単位のRotation とマスクBチャンネルを使った基本実装。マスク未指定時は白（全域適用）として扱う。UniVRM実装との完全一致はUnity描画で未検証。Normal Map と Emission はZoneColorシェーダーへ基本的なテクスチャ・強度を引き継ぐが、MToonと完全に同じライティング結果を保証しない。これらを含む MToon の完全互換は未対応であり、輪郭線の保持だけを今回改善した。VRM の spring bone（髪・スカート・ネクタイ）は PhysBone に変換する。spring グループごとに PhysBone を1つ付け、並んだコライダー球は1本のカプセルにまとめる。力の対応は近似で、stiffiness→Pull、dragForce→Momentum/Stiffness、gravityPower→Gravity、hitRadius→Radius。歩行中に髪が大きくなびかないよう、移動の影響はImmobile（World）で8割抑える。掴む・ポーズは VRM に無いので無効、衝突は指定コライダーのみ。PC 版は性能ランク Good の上限に収まる形へ作り直す（`pc-model.js`）。追加の髪型と丸メガネを両方含めると、マテリアルが10個となり Medium になる。使わない衣装を除き、メッシュを表情を持つ `Face` とそれ以外の `Body` の2つにまとめ、三角形が 70,000 を超える場合だけ減らす。揺れる関節は、影響 transform の上限（64）に収まる数へ間引く。衣装・部位の切り替えは、体の内側へ畳むブレンドシェイプ（`Hide …`）で行い、ZoneColor シェーダーは畳んだ面を描画しない。生成フォルダの `PerformanceAudit.txt` に、SDK が計算した性能ランクを記録する。Android アバターは SDK 同梱の VRChat/Mobile シェーダーしか使えないため、色のラジアル変更は無く、書き出し時点の色とペイントを焼き込む。衣装・目・髪型・メガネ・部位の切り替えと表情・ジェスチャーは、PC 版と同じブレンドシェイプで行う。パラメータ一覧は、使わない色の分も含めて PC 版と同一の並びにする（VRChat はプラットフォーム間のパラメータを名前ではなく位置と型で同期するため）。モバイルでは性能ランク Medium 未満のアバターが既定で表示されないため、Quest 版は Medium の上限に収まる形へ作り直す（`quest-model.js`）。外せない部品の下の見えない面を除いたうえで三角形を 15,000 以下に減らし（含める衣装が多いほど形が粗くなる）、メッシュを1つ、マテリアルを2つ（不透明・半透明）、テクスチャを 2048 px の1枚にまとめる。面の削減には meshoptimizer（MIT）を使用する。不透明は VRChat/Mobile/Toon Standard（髪と服は両面表示）、半透明は VRChat/Mobile/Particles/Alpha Blended（光の影響を受けない）に置き換え、輪郭線は描画しない。PhysBone は束ごとに根元の1関節だけを揺らし、影響 transform の上限（32）を超える短い束（ネクタイなど）は揺らさない。コライダーが無いので髪・スカートが体にめり込むことがある。生成フォルダの `QuestAudit.txt` に、SDK が計算したモバイルの性能ランクと各値を記録する。標準アバター4体は初期の服装で Medium となる（SDK 3.10.7）。Quest 版は PC 版と同じ Blueprint ID で Android 向けにアップロードする。PC/Questの両方をまとめて保存したZIPでは、ペアIDを使って同じBlueprint IDを自動共有する。

目線は VRChat Eye Look の Bone Rotation（シミュレートされた視線移動）で、左右両方の Humanoid Eye ボーンが存在する場合だけ有効にし、回転状態（正面・上下左右）を設定する。片方でも欠ける場合は Eye Look を無効にして警告する。まぶた用 Renderer と口パク用 Renderer は別々に検出し、顔機能が別メッシュに分かれたモデルにも対応する。PC 版のまぶたは SDK 3.10.7 のネイティブ Face Tracking を有効にし、`EyeClosedLeft` / `EyeClosedRight` を VRM の `blink_l` / `blink_r`（無い場合は共通 `blink`）へ割り当てる。`Use All Tracking Keys` は無効のままなので、フルトラッキング対応を表明せず、自動まばたき用の基本キーだけを使う。Quest 版は従来の単一 `blink` BlendShape 設定を維持し、ネイティブ Face Tracking は使わない。左右別 `blink_l` / `blink_r` だけのモデルは旧方式に割り当てられないため警告する。口は別Renderer上も含めて `a` を検索し、単一の `a` ブレンドシェイプによる VRChat Jaw Flap で、15個の viseme ブレンドシェイプは無い。Eye Look の視線は眼球追跡があればそれに従い、無ければシミュレートされる。

## 顔制御の設計と実装状況

### 顔機能の対応範囲（現行）

| 機能 | 現行の出力 | 対応状況 |
|---|---|---|
| エモート | VRChat標準の立ち姿8種類と、MetaRoomのエモート（自作したものを含む）を1つのメニューに表示。パラメーターは `VRCEmote` で、標準は1〜8、MetaRoomは17以降。MetaRoomの動きは `emotes.js` が骨の回転に変換し、Unityが人型アニメーションとしてSDK標準のAction Layerの複製に追加する。同じ項目を再び選択するまで繰り返す | Unityでの再生は確認済み（Kernel、SDK 3.10.7）。VRChat上の動作は未検証 |
| 手動表情 / Gesture | FX Animator。全体の表情は手動 Int Toggle、目・眉・口・効果は部位ごとの Radial Puppet（冷や汗は Toggle）で、同時に使用できる。赤面は5段階、青ざめは3段階で、Quest 版では入・切のみ。色の変更と併用して256ビットに収まらない場合は、効果を優先して残りを全体の表情の一覧に置く。右手優先・左手 fallback。Gestureはグー＝ふくれっ面、パー＝驚き、指さし＝ジト目、ピース＝喜び、ロック＝楽しみ、指鉄砲＝怒り、サムズアップ＝悲しみ | 実装済み。Unityでの生成と、Quest 版（Kernel・全衣装）の衣装・部位・表情・Gesture の再生は確認済み（2026-12-24、SDK 3.10.7）。VRChat上の動作は未検証 |
| 驚き | 目の見開き、困り眉、口の震え、視線の揺れを8.2秒の繰り返しとして再生する（`surprise.js`）。FX Layerは目の骨を動かせないため、視線は瞳を動かすブレンドシェイプで表す | Unityでの表示は確認済み（Kernel、PC・Quest）。VRChat上の動作は未検証 |
| Blink | PC は Face Tracking の EyeClosedLeft/Right、Quest は共通 `blink` のみ | 部分対応 |
| Eye Look | Humanoid の左右 Eye ボーンによる Bone Rotation | 両ボーンがある場合のみ |
| Lip Sync | `a` 1形状の Jaw Flap | 簡易対応 |
| VRM A/I/U/E/O | VRM側の母音プリセットとして保持 | 15 Visemesへの変換には未使用 |
| VRChat 15 Visemes | 15個の個別 BlendShape と Face Tracking Viseme mapping | 未対応（現在0/15） |
| OSC Face Tracking | Use All Tracking Keys を無効化 | 未対応。フルトラッキング対応を表明しない |
| Unified Expressions | まぶたの EyeClosedLeft/Right のみを登録 | 部分対応。全キー対応ではない |

生成 JSON にも `faceCapabilities` を含め、現行エクスポーターが設定する範囲を明示する。VRM の A/I/U/E/O は15 Visemesと同一ではないため、母音5個を15個に複製して対応済みとは扱わない。OSC Face Tracking を追加する場合は、Use All Tracking Keys を有効にすることによるアバター表示上の意味、対応キーの実在、Build & Test を先に検証する。


顔制御は VRChat 標準機能と FX Animator のハイブリッド方式にする。自動まばたき・まぶた・Eye Look・Lip Sync は VRChat 標準機能を優先し、Joy / Angry / Sorrow / Fun などの静的な表情選択とジェスチャー競合解決は FX Animator が担当する。両者が同じ BlendShape を同時に操作しないよう、VRM のバインディングをチャンネル別に分類する。

現行コードには手動表情・左右 Gesture を扱う FX Animator の生成処理があり、SDK 3.10.7 のネイティブ Face Tracking にはまぶた用の基本キーを設定する。VRM 表情の MaterialValueBinding（Color / Vector / Float / Range / テクスチャ UV の Scale・Offset）も FX AnimationClip へ変換する処理を実装している。テクスチャ UV は UniVRM の `_ST_S` / `_ST_T` を統合し、Unity の `material._Texture.scale/offset` カーブへ変換する。対応する数値プロパティ以外、またはマテリアル／プロパティを解決できない MaterialValueBinding が含まれる場合は、表情効果を黙って欠落させないよう書き出しをエラーで停止する。ただし、これらの Unity C# 実装は Unity Editor でのコンパイル、SDK Builder、Build & Test をまだ通していないため、Unity 上での動作確認済みとは扱わない。

Quest は色だけを固定し、手動表情と Gesture は PC と同じ FX Animator で行う。まぶたの Face Tracking は PC のみ。詳細なチャンネル分担と検証条件は [VRChat 出力の顔制御設計](../../../docs/avatar-export-for-vrc-face-design.md) を参照。

## 参照

- [VRChat Expressions Menu](https://creators.vrchat.com/avatars/expression-menu-and-controls/)
- [VRChat FX レイヤー](https://creators.vrchat.com/avatars/playable-layers/)
- [VRChat Avatars（Simulated Eye Movement / Visemes）](https://creators.vrchat.com/avatars)
- [VRChat Face Tracking（Eye Gaze Mode / Eyelids Type）](https://creators.vrchat.com/avatars/face-tracking)
- [VRChat PhysBones](https://creators.vrchat.com/avatars/avatar-dynamics/physbones)
- [VRChat Performance Ranks（モバイル上限）](https://creators.vrchat.com/avatars/avatar-performance-ranking-system)
- [UniVRM 0.x のインストール](https://vrm.dev/en/univrm/install/univrm_install/)