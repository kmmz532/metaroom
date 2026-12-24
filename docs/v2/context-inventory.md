# Plugin context 棚卸し（V2-09、2026-12-23再計測）

Pluginに渡す `context` の項目を、役割と安定性で分類する。
役割は「登録・購読・他Plugin取得・描画/入力の契約」のどれか。
どれにも当たらない項目は、担当APIへまとめる。

使用数は src+sample の `context.<名前>` 出現数（2026-12-23計測。分割代入は含まない）。

## Coreに残す（契約）

| 項目 | 使用数 | 役割 | 安定性 |
| --- | ---: | --- | --- |
| hooks（on/emit/filter/applyFilters/guard/check/wrap） | 88 | 購読 | Stable候補 |
| register / registry / defineRegistry | 58 / 15 / 8 | 登録 | Stable候補 |
| plugin（他Plugin取得） | 34 | 他Plugin取得 | Stable候補 |
| onDispose / use | 23 / 2 | ライフサイクル | Stable候補 |
| entities | 13 | 登録（共有する物の入口） | Experimental |
| menu / settings | 14 / 13 | 登録 | Stable候補 |
| t / addLang | 17 / 0 | 言語の契約 | Stable候補 |
| keepRendering / invalidate / scheduleAt / scheduleIn | 2 / 9 / 1 / 0 | 描画・時間の契約 | Experimental |
| assets / shaders / version | 3 / 3 / 0 | 素材・版の契約 | Experimental |

## 担当APIへまとめた実体（実施済み）

| 項目 | 使用数 | 置き場所 |
| --- | ---: | --- |
| ui（dialog / showToast / modal / frame） | 80 | UI担当API（`context.ui`） |
| render（scene / camera / renderer / lights / performance / rendering） | 25 | 描画担当API（`context.render`） |
| input（controls） | 3 | 入力担当API（`context.input`） |
| debug（setActive） | 1 | デバッグ担当API（`context.debug`） |
| player | 24 | player-control標準プラグイン（`src/plugins/player-control/`、Sampleは移行済み）が提供する担当API（`context.player`）。script版向けに `createPlayer` 直接呼び出しも同じ実体として残す |

旧直下入口（`context.on/emit/app/dialog/showToast/modal/frame/scene/camera/renderer/controls/rendering/host/performance/setDebugActive`）は廃止した。
使用ゼロは分割代入（`setup({ dialog })` や `const { scene } = context`）も含めて `test/plugins.test.mjs` で固定する。
内部項目（`measure`・`settingsUi`・`menuUi`）はcontextへ出さない。
`provide(name, value)` は既存項目を黙って上書きせず、`null` で取り下げる。

## 順番

1. ~~on/emit の直下入口を消す~~（実施済み）
2. ~~context.app を削除し使用ゼロをテストで固定~~（実施済み）
3. ~~dialog/showToast/modal/frameをcontext.uiへ、scene/camera/renderer等をcontext.renderへ、controlsをcontext.inputへまとめる~~（実施済み）
4. ~~playerの担当Plugin切り出し~~（実施済み。視点・移動はPlugin側、Coreはプラグイン0個でもカメラだけで動く）。
