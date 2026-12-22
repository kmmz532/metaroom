# MetaRoom から VRChat へ書き出す

PC 向けの Voxel と Shell が対象。MetaRoom で選んだ衣装・目・部位・色を初期状態にする。VRChat の Expressions Menu では上半身、下半身、目、前髪、部位の表示を切り替えられ、「Colors / 色」から各色の部分の色相をラジアルで回せる（初期位置が MetaRoom の色）。各選択は保存・同期される。色のパラメータは 256 ビットの予算内に収め、着ている部分を優先する。ペイントは部分の色に染まる。

1. MetaRoom の「アバター → VRChat向けに書き出す」から生成用 JSON と Unity Editor ツールを保存する。
2. VRChat Creator Companion の Avatar プロジェクトに UniVRM 0.x を入れる。Editor ツールを `Assets/Editor/MetaroomVrcExporter.cs` として置く。参照環境は Unity 2022.3.22f1、VRChat Avatars SDK 3.10.7、UniVRM 0.128.1。
3. Unity の **MetaRoom → Generate VRChat Avatar Package** を選び、生成用 JSON と出力先を指定する。生成先のフォルダに `Avatar.unity` と `Avatar.prefab` が配置される。
4. 別の VCC Avatar プロジェクトで使う場合は、UniVRM 0.x を入れてから生成した `.unitypackage` を取り込む。シーンを開き、SDK Builder でエラーと警告を確認し、**Build & Test** で服装・目・前髪の切り替え、色の変更、髪・スカートの揺れを確認する。

色の部分を持つマテリアルは、生成時に作るマスク付きシェーダー（MetaRoom/ZoneColor）を使う。その他は UniVRM 同梱のシェーダーを参照する。VRM の spring bone（髪・スカート・ネクタイ）は PhysBone に変換する。spring のルートボーンごとに PhysBone を1つ付け、コライダー球もコピーする。力の対応は近似で、stiffiness→Pull、dragForce→Momentum/Stiffness、gravityPower→Gravity、hitRadius→Radius。掴む・ポーズは VRM に無いので無効、衝突は指定コライダーのみ。Voxel/Shell では PhysBone 29個・コライダー37個になるため、PC でも性能ランクは下がる。Quest 向けの出力は未実装。

## 参照

- [VRChat Expressions Menu](https://creators.vrchat.com/avatars/expression-menu-and-controls/)
- [VRChat FX レイヤー](https://creators.vrchat.com/avatars/playable-layers/)
- [VRChat PhysBones](https://creators.vrchat.com/avatars/avatar-dynamics/physbones)
- [UniVRM 0.x のインストール](https://vrm.dev/en/univrm/install/univrm_install/)
- [Unity AssetDatabase.ExportPackage](https://docs.unity3d.com/2022.3/Documentation/ScriptReference/AssetDatabase.ExportPackage.html)
