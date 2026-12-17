# AI Companion

AIの仲間と部屋を歩き、Night Hotelを一緒に進めるサンプル用プラグイン。

## 設定
設定画面の「試験的機能」で切り替える。

| 項目 | 既定 | 内容 |
| --- | --- | --- |
| AIの仲間 | オフ | 仲間を表示する。マルチプレイ中は利用できない |
| AIのアバター | — | 標準アバター、またはVRMファイルを選択する |
| AIが自分から先へ進める | オフ | 指示がなくても、鍵を探して次の部屋の扉を開ける |
| AIの表情 | オン | 場面や会話に合わせて表情と視線を変える |
| AIとの会話 | オフ | 会話モデルを端末内で動かす。オフにするとメモリから解放する |
| 会話モデルの削除 | — | 会話をオフにし、ブラウザーに保存したモデルを削除する |

## 指示
チャットまたはメニューから、「ついてきて」「待って」「鍵を探して」「扉を開けて」「隠れて」を指示する。指示の読み取りとゲーム内の行動はルールで決定し、会話モデルは使用しない。

Night Hotelでプレイヤーが脱落した場合、設定にかかわらず、AIは次のチェックポイントまで単独で進む。

AIが参加した結果は、ソロおよび協力プレイの最高スコアと比較しない。

## 会話モデル
WebGPUに対応したブラウザーが必要。初回にHugging Faceからモデルを取得し、ブラウザーに保存する。取得量はGPUが `shader-f16` に対応する場合は約744 MB、対応しない場合は約834 MB。会話の内容は端末の外に送信しない。

| 名称 | ライセンス |
| --- | --- |
| [LFM2.5-1.2B-JP-202606-ONNX](https://huggingface.co/LiquidAI/LFM2.5-1.2B-JP-202606-ONNX)（Liquid AI） | LFM Open License v1.0 |
| [Transformers.js](https://github.com/huggingface/transformers.js) 4.3.2 | Apache-2.0 |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | MIT |

モデルは本リポジトリに含まない。LFM Open License v1.0では、年間売上が1,000万米ドル以上の法人による商用利用は許諾の対象外となる。

## ゲームの対応
ゲームは登録先 `ai-game` に処理を登録する。契約は [index.js](index.js) の先頭、実装例は [companion-game.js](../night-hotel/companion-game.js) を参照。
