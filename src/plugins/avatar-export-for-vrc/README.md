# Metaroom から VRChat へ書き出す

Unity側のUPMパッケージは `com.metaroom.vrchat-exporter/`（Exporter本体は `com.metaroom.vrchat-exporter/Editor/MetaroomVrcExporter.cs` が唯一の正本）。

標準アバター4体（Kernel / Shell / Pixel / Voxel）が対象で、PC 向けと Quest（Android）向けの2種類を書き出せる。MetaRoom で選んだ衣装・目・部位・色を初期状態にする。VRChat の Expressions Menu では上半身、下半身、目、前髪、部位の表示を切り替えられ、「Colors / 色」から各色の部分の色相をラジアルで回せる（初期位置が MetaRoom の色）。各選択は保存・同期される。色のパラメータは 256 ビットの予算内に収め、着ている部分を優先する。ペイントは部分の色に染まる。

1. Metaroom の「アバター → VRChat向けに書き出す」から **PC + Quest版をまとめて保存** を選ぶ（両方に同じリンクIDが付く）。
2. ZIPを展開し、付属の `Install-MetaroomVccTemplate.bat` をダブルクリックする。既存のVCC Avatarテンプレートを元に、Metaroom ExporterとUniVRM 0.128.1の依存関係を組み込んだユーザーテンプレートを作成する。
3. VRChat Creator Companionを再起動し、新規プロジェクト作成時に **Metaroom Avatar Project** を選ぶ。VCCがVRChat Avatars SDKを、UnityのプロジェクトマニフェストがUniVRMを導入する。同じプロジェクトを以後のアバターにも使い回せる。Unity 2022.3.22f1を使用する。UniVRMの取得にはGit for Windows（git.exeがPATHに登録済み）が必要。
4. Unity の **MetaRoom → Generate VRChat Avatar** を選び、ZIP内の `.metaroom-vrc.json` を指定する。アバターのPrefabとSceneが `Assets/Metaroom/Avatars/<アバター名>/` に生成され、未保存のSceneがあれば先に保存を促し、既存のSceneを閉じずに生成Sceneを追加で開いてアバターを選択し、VRChat SDK Control Panelも開く。
5. **MetaRoom → Generate PC + Quest Avatars** を選び、PC版JSONを1回指定する。隣にあるQuest版JSONも自動検出され、両方のPrefabとSceneを生成する。生成フォルダ内の `AvatarLink.json` と `Assets/Metaroom/AvatarLinks/` が共通Blueprint IDを管理する。
6. VRChat SDK Control Panelでログインし、アバターを選択して **MetaRoom → Upload Selected Avatar (Current Platform)** を実行する。初回のみ正方形のサムネイル画像を選択する。VRChat SDK公開APIでBuild & Uploadし、初回に予約したBlueprint IDをプロジェクト内に保存する。アップロードは明示確認後に開始する。
7. PC版はWindows、Quest版はAndroidにUnityのBuild Targetを切り替え、同じアップロードコマンドを実行する。Quest版は同じBlueprint IDへアップロードされる。Android Build Supportが必要。

既存のVCC Avatarプロジェクトを使う場合は、Unityを閉じてからコマンドプロンプトで次を実行する（またはPowerShellスクリプトを直接実行する）。プロジェクトのmanifestへUniVRM 0.128.1の依存関係を追加し、ExporterをAssets/Editorへ自動配置する。完了後にUnityを再起動する。

```powershell
Install-MetaroomVccTemplate.bat -ProjectPath "C:/path/to/UnityProject"
```

同じVCCプロジェクトは使い回せる。別のアバターを書き出すと、Assets/Metaroom/Avatars以下に別フォルダとして追加される。

生成処理はVCCプロジェクト内で完結する。VRChatアップロードに不要な中間FBX・unitypackage・Complete ZIPは生成しない。

色の部分を持つマテリアルは、生成時に作るマスク付きシェーダー（MetaRoom/ZoneColor）を使う。MToon の互換性は次のとおり。

| MToon機能 | 現行の扱い |
|---|---|
| Main Texture / Base Color | 維持 |
| Alpha / Cutout / Render Queue / Cull | 近似して維持 |
| Outline companion | UniVRM が分離した別マテリアルを元の MToon shader のまま維持 |
| Shade Texture / Shade Color | 対応（Shade Texture × Shade ColorをToon照明の影側へ適用。MToonのShift / Toony / Shading Grade等は未対応） |
| Normal Map | 対応（テクスチャとBump Scaleを引き継ぐ簡易Tangent-space normal） |
| Rim | 基本対応（Rim Texture / Color、Fresnel Power、Lift、Lighting Mixを発光項として適用） |
| Emission | 対応（Emission Map × Emission Color） |
| Sphere Add / MatCap | 基本対応（視点空間法線による球面UVを使い、Sphere Addテクスチャを加算） |
| UV Animation | 基本対応（Scroll X/Y・1回転/秒単位のRotation・Bチャンネルマスクを主要テクスチャUVへ適用） |

MToon 表面マテリアルを置換する際は、UV Animation は Scroll X/Y・Rotation とマスクテクスチャBチャンネルを使って主要テクスチャへ適用する。Shade Texture / Shade Color は ZoneColor のToon照明の影側へ基本適用し、Rim は Fresnel と Rim Texture / Color を使った発光項として基本適用する。その他は UniVRM 同梱のシェーダーを参照する。 MToon の輪郭線は UniVRM が分離した `(Outline)` マテリアルを元の `VRM/MToon` のまま保持して描画する。色変更対象の表面マテリアルは現在 `MetaRoom/ZoneColor` に置き換える。Shade Texture / Shade Color は影側への基本適用であり、MToon の Shade Shift / Toony / Shading Grade / Receive Shadow の完全再現ではない。Rim は基本的な Fresnel リムとして再構成するため MToon と完全一致せず、Sphere Add（MatCap）は視点空間法線を用いた簡易球面マッピングとして加算する。MToonのシェーダー実装と完全一致する保証はない。UV Animation は Scroll X/Y・1回転/秒単位のRotation とマスクBチャンネルを使った基本実装。マスク未指定時は白（全域適用）として扱う。UniVRM実装との完全一致はUnity描画で未検証。Normal Map と Emission はZoneColorシェーダーへ基本的なテクスチャ・強度を引き継ぐが、MToonと完全に同じライティング結果を保証しない。これらを含む MToon の完全互換は未対応であり、輪郭線の保持だけを今回改善した。VRM の spring bone（髪・スカート・ネクタイ）は PhysBone に変換する。spring のルートボーンごとに PhysBone を1つ付け、コライダー球もコピーする。力の対応は近似で、stiffiness→Pull、dragForce→Momentum/Stiffness、gravityPower→Gravity、hitRadius→Radius。掴む・ポーズは VRM に無いので無効、衝突は指定コライダーのみ。Voxel/Shell では PhysBone 29個・コライダー37個になるため、PC でも性能ランクは下がる。Quest 向けは「Quest向け生成用データを保存（見た目固定）」から書き出す。Android アバターは SDK 同梱の VRChat/Mobile シェーダーしか使えないため、色のラジアル変更と衣装・部位・前髪の切り替えは無く、書き出し時点の見た目（色・ペイント含む）を焼き込む。パラメータ一覧だけは PC 版と同一の並びで残す（VRChat はプラットフォーム間のパラメータを名前ではなく位置と型で同期するため）。マテリアルは VRChat/Mobile/Toon Lit（半透明は Standard Lite）に置き換え、輪郭線のマテリアル枠を外し、テクスチャは最大512・Android 向け ASTC 圧縮にする。PhysBone は spring グループごとに1つへ統合し（5個）、コライダーを無くし、揺れるボーンを各チェーンの先頭2つまでに減らす（約57 transform）。Quest版の生成フォルダには `QuestAudit.txt` を作成し、三角形・Skinned Mesh Renderer・ボーン・PhysBone・Collider の静的な値と既知上限を記録する。影響 transform 数と衝突チェック数は現在自動計測していないため、レポートにも未計測と明記する。このレポートは SDK の実際の Performance Rank を代替しない。コライダーが無いので髪・スカートが体にめり込むことがある。三角形数（固定した衣装でも約6万）、skinned mesh 数、ボーン数（171）はモバイルの性能ランク上限（Poor でも三角形2万・skinned mesh 2・ボーン150）を大きく超えるため、Quest 版のランクは Very Poor になり、モバイルでは既定で表示されず「Show Avatar」が必要になる。Medium 以下にするにはメッシュ統合・ポリゴン削減・ボーン削減が別途必要で、未実装。Quest 版は PC 版と同じ Blueprint ID で Android 向けにアップロードする。PC/Questの両方をまとめて保存したZIPでは、ペアIDを使って同じBlueprint IDを自動共有する。

目線は VRChat Eye Look の Bone Rotation（シミュレートされた視線移動）で、左右両方の Humanoid Eye ボーンが存在する場合だけ有効にし、回転状態（正面・上下左右）を設定する。片方でも欠ける場合は Eye Look を無効にして警告する。まぶた用 Renderer と口パク用 Renderer は別々に検出し、顔機能が別メッシュに分かれたモデルにも対応する。PC 版のまぶたは SDK 3.10.7 のネイティブ Face Tracking を有効にし、`EyeClosedLeft` / `EyeClosedRight` を VRM の `blink_l` / `blink_r`（無い場合は共通 `blink`）へ割り当てる。`Use All Tracking Keys` は無効のままなので、フルトラッキング対応を表明せず、自動まばたき用の基本キーだけを使う。Quest 版は従来の単一 `blink` BlendShape 設定を維持し、ネイティブ Face Tracking は使わない。左右別 `blink_l` / `blink_r` だけのモデルは旧方式に割り当てられないため警告する。口は別Renderer上も含めて `a` を検索し、単一の `a` ブレンドシェイプによる VRChat Jaw Flap で、15個の viseme ブレンドシェイプは無い。Eye Look の視線は眼球追跡があればそれに従い、無ければシミュレートされる。

## 顔制御の設計と実装状況

### 顔機能の対応範囲（現行）

| 機能 | 現行の出力 | 対応状況 |
|---|---|---|
| 手動表情 / Gesture | FX Animator、手動 Int Toggle、右手優先・左手 fallback | 実装済み・Unityでの生成は確認済み、再生とVRChat上の動作は未検証 |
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

Quest は従来どおり見た目固定で、顔制御は PC のみ。詳細なチャンネル分担と検証条件は [VRChat 出力の顔制御設計](../../../docs/avatar-export-for-vrc-face-design.md) を参照。

## 参照

- [VRChat Expressions Menu](https://creators.vrchat.com/avatars/expression-menu-and-controls/)
- [VRChat FX レイヤー](https://creators.vrchat.com/avatars/playable-layers/)
- [VRChat Avatars（Simulated Eye Movement / Visemes）](https://creators.vrchat.com/avatars)
- [VRChat Face Tracking（Eye Gaze Mode / Eyelids Type）](https://creators.vrchat.com/avatars/face-tracking)
- [VRChat PhysBones](https://creators.vrchat.com/avatars/avatar-dynamics/physbones)
- [VRChat Performance Ranks（モバイル上限）](https://creators.vrchat.com/avatars/avatar-performance-ranking-system)
- [UniVRM 0.x のインストール](https://vrm.dev/en/univrm/install/univrm_install/)