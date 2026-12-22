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

## 入口が二重（統一する）

| 項目 | 使用数 | 方針 |
| --- | ---: | --- |
| on / emit（hooks.on/emitと重複） | 10 / 8 | hooks側を正とし、直下は消す |
| app（modal/settings/menu等への二重入口） | 39 | 直下へ一括移行後に削除。無いもの（host・performance・rendering等）は診断用として切り分けるか担当Plugin経由にする |

## 担当Pluginへ移す候補（描画/入力の実体）

| 項目 | 使用数 | 移行先の候補 |
| --- | ---: | --- |
| dialog | 32 | UI Plugin |
| showToast | 28 | UI Plugin |
| player | 23 | player Plugin（視点・移動の契約はCore） |
| camera / renderer / scene / frame | 11 / 10 / 2 / 2 | 描画Plugin（契約はCore） |
| rig / controls | 7 / 2 | 入力・XR Plugin |
| modal | 1 | UI Plugin（app経由17件も同じ） |

## 順番

1. on/emit の直下入口を消す（使用18箇所、一括移行）。
2. context.app のうち直下にあるもの（modal等）を一括移行し、残りを切り分けてから app を削除。使用箇所ゼロをテストで固定する。
3. dialog/showToast/player等は担当PluginのAPIとして切り出し、contextからは消す。V2-10テンプレートがこれらに依存していないことを完了条件にする。
