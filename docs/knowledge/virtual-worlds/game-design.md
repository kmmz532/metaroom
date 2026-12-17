# ゲームデザイン・探索型ホラー

## 研究

| ID | 資料・確認範囲 | 適用仮説 |
|---|---|---|
| G01 | Garner, Grimshaw, Abdel Nabi (2010), [A preliminary experiment to assess the fear value of preselected sound parameters in a survival horror game](https://doi.org/10.1145/1859799.1859809), Audio Mostly、[公開概要](https://ub-ir.bolton.ac.uk/esploro/outputs/conferencePaper/A-preliminary-experiment-to-assess-the/999417908841) | 音響パラメータと恐怖反応の予備実験。方向性のある足音・環境音・予兆の比較に利用。最適な音量や発生頻度は特定していない。 |
| G02 | [Impact of Visual and Sound Orchestration on Physiological Arousal and Tension in a Horror Game](https://ieeexplore.ieee.org/document/9130167) (2020)、書誌・概要 | 光、音、イベントによる緊張の研究。視認性と雰囲気の比較に利用。特定のゲームを用いた研究である。 |
| G03 | [From Atmospheric Tension to Embodied Regulation](https://www.mdpi.com/2414-4088/10/8/83) (2026)、公開概要・限界 | VR/非VRの恐怖経験を扱う。小規模参加者、順序効果等の限界を踏まえる。 |
| G04 | Togeliusほか (2011), [Search-based Procedural Content Generation: A Taxonomy and Survey](https://gpbib.pmacs.upenn.edu/gp-html/Togelius_2011_TCIAIG.html)、書誌・概要 | 手続き生成の評価・探索の枠組み。現在のseed付き部屋生成を評価する参考。検索ベースの生成を採用すること自体は目的としない。 |

## 探索型ゲームへの適用

- 恐怖演出は暗さだけに頼らず、遠方の足音、光の変化、視線の遮蔽、静けさと休息の対比を試す。脅威を識別できる予兆と回避手段を保持する。
- 進行・探索・脅威・休憩を区別し、同じ刺激の連発を避ける。音だけに頼らない予兆や点滅軽減、音量調整を検討する。
- 生成結果はseedごとに鍵の到達性、ドア・家具の衝突、回避・隠れる場所、チェックポイント、マルチの進行を検証。生成成功と面白さは別評価。
- UIは操作に必要な情報を優先。危険・進行中のヒントは常時隠さない。画面占有率、操作ミス、読解性、ゲーム内の装飾との調和を比較。
- 同一seed・条件で変更前後の探索時間、死亡/失敗率、詰まり、誤操作、主観的緊張を記録。PC/スマホ別、初見/経験者別に評価。音声や心拍の収集は必須ではなく、行う場合は明示的同意を得る。

Night Hotelそのものの論文・実験結果ではなく、関連分野から導いた適用仮説である。

## 実装への適用記録 (2026-12-17)

- G01/G02: 低い障害物の前にテキスト・金色の目印、偽扉には開かない音と通知。演出を情報伝達にも使用する。研究がこれらの具体値の有効性を証明するわけではない。
- G04: 分岐は既存のseed生成と独立した乱数、正解扉と次室の入口を同一座標に設定。通常の一部のレイアウトで8%抽選、追跡32で確定。31/33の低い障害物と回避レーンを組み合わせる。誤選択は即死ではなく時間損失。レア度・難易度は初期仮説。
- 身体性/リターゲティング: 鍵穴・実際のアイテムの座標へのreach、接触後の状態変更、手持ち小物で動作と結果を合わせる。モデル別の接触誤差、遠隔側表示、しゃがみの見た目は試遊で確認する。
- 描画: 素材を役割で分け、壁の占有領域を除外したカーペット配置。実機比較と性能測定は未実施。

- 隠れる場所の実在性を維持するためクローゼットをカットアウェイ対象から除外し、内部からの視点へ切り替える。開錠時は手と鍵の握り位置、鍵穴の法線を揃える。没入感とアバターごとの接触精度は未評価。

- 驚きから警戒への表情変化と、対応眼ボーンの間欠的な視線移動を追加。角度・時間は演出上の暫定値であり、心理学研究から導いた測定値ではない。減少モーション設定と元の表情の復元を考慮。

## Spatial room chain

DOORS community documentation describes L/T/cross rooms, variable chase exit directions and repeatable seeds ([Hotel](https://wikiwiki.jp/doors_jp/The%20Hotel), [Grand Hallway](https://doors-game.fandom.com/wiki/The_Grand_Hallway), [Seeds](https://doors.aeywoo.com/index.php/Seeds)). These describe observable behavior, not the original internal generator. Night Hotel retains a numbered chain and separates unfolded progress from X/Z placement. Candidate quarter-turn layouts are rejected if room footprints overlap. World transforms and perimeter collision must be integrated together; this is an implementation design, not evidence of improved playability.

- Room furnishing is now constraint-based: optional furniture is only placed after the mandatory interaction geometry, and central routes and approaches take priority. Distinct non-chase silhouettes reinforce the existing sound and visual warnings. Ambient sounds use actual connected room ports; lighting varies by room function. These are artistic choices informed by the [GDC level design roundtable](https://www.gamedeveloper.com/design/gdc-2018-level-design-workshop-an-expert-roundtable-q-a) (lighting, materials and geometry as orientation cues), [Xbox Accessibility Guideline 103](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/103) and [Game Accessibility Guidelines](https://gameaccessibilityguidelines.com/ensure-no-essential-information-is-conveyed-by-sounds-alone/). No measured improvement in fear or navigation is claimed. Creature geometry is allocated lazily and freed with rooms, consistent with [three.js resource disposal](https://threejs.org/manual/pages/how-to-dispose-of-objects.html).
