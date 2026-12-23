# Plugin context 棚卸し（V2-09、2026-12-22）

Pluginに渡す `context` の項目を、役割と安定性で分類する。
役割は「登録・購読・他Plugin取得・描画/入力の契約」のどれか。
どれにも当たらない項目は、担当PluginのAPIへの移行先を決める。

使用数は src+sample の `context.<名前>` 出現数（2026-12-22計測）。

## Coreに残す（契約）

| 項目 | 使用数 | 役割 | 安定性 |
| --- | ---: | --- | --- |
| hooks（on/emit/filter/applyFilters/guard/check） | 60 | 購読 | Stable候補 |
| register / registry / defineRegistry | 54 / 14 / 8 | 登録 | Stable候補 |
| plugin（他Plugin取得） | 32 | 他Plugin取得 | Stable候補 |
| onDispose / use | 21 / - | ライフサイクル | Stable候補 |
| shared | 13 | 登録（共有状態の入口） | Experimental |
| menu.add / settings.addSection | 12 / 8 | 登録 | Stable候補 |
| t / addLang | 17 / - | 言語の契約 | Stable候補 |
| keepRendering / invalidate / scheduleAt / scheduleIn | 2 / 7 / 1 / - | 描画・時間の契約 | Experimental |
| assets / shaders | 3 / 3 | 素材の契約 | Experimental |

## 入口の統一（実施済み）

`context.on/emit/app` の直下入口は廃止し、`context.hooks` が正。旧入口の使用ゼロは `test/plugins.test.mjs` で固定する（2026-12-23にchatプラグインの取り残しを発見・修正）。

## 担当Pluginへ移す候補（描画/入力の実体）

| 項目 | 使用数 | 移行先の候補 |
| --- | ---: | --- |
| ui.dialog / ui.showToast / ui.modal | 移行済み | UI担当API（context.ui） |
| player | 23 | player Plugin（視点・移動の契約はCore） |
| camera / renderer / scene / frame | 11 / 10 / 2 / 2 | 描画Plugin（契約はCore） |
| rig / controls | 7 / 2 | 入力・XR Plugin |

## 順番

1. ~~on/emit の直下入口を消す~~（実施済み）
2. ~~context.app を削除し使用ゼロをテストで固定~~（実施済み）
3. ~~dialog/showToast/modalをcontext.uiへまとめる~~（実施済み、旧入口ゼロをテストで固定）。player等は担当PluginのAPIとして切り出し、contextからは消す。V2-10テンプレートがこれらに依存していないことを完了条件にする。
