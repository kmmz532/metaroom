# Discord Link

Metaroom Sample と Discord を Discord Incoming Webhook で一方向連携するサンプルプラグインです。

## Commands

チャット欄で実行します。

- `/discord` / `/discord help` — ヘルプ
- `/discord status` — 設定状態
- `/discord set <Webhook URL>` — Webhookを設定（設定すると連携も有効化）
- `/discord remove` — Webhookと保存済み設定を削除
- `/discord enable` / `/discord disable` — 連携の有効・無効
- `/discord test` — テスト通知
- `/discord persistence temporary` / `permanent` — 保存方式
- `/discord chat on|off`
- `/discord lifecycle on|off`
- `/discord join on|off`
- `/discord leave on|off`

保存方式は一時的が既定です。永続を選ぶと、このブラウザの localStorage にWebhook URLを含む設定を保存します。URLは秘密情報として扱い、ステータスやログには表示しません。ブラウザ内の他のスクリプトから秘匿できる保管庫ではないため、信頼できるオリジンで使用してください。

## Notifications

- このブラウザから送信したMetaroomチャット
- ホストとしてマルチプレイを開始・終了したとき（招待URLを含む）
- ホスト側で検知した参加者の参加・退出

チャットは重複を避けるため、各ブラウザのローカル送信とホストが受信した遠隔発言を扱います。参加者の入退室通知とセッション開始・終了通知はホスト側だけが送信します。

## Browser transport limitation

ブラウザからDiscordへ直接送信するため、Webhookのexecute endpointが受け付ける `multipart/form-data` の `payload_json` を使い、CORS preflightを避ける `no-cors` リクエストとして送ります。Discord側のHTTPレスポンスはopaqueとなるため、ブラウザから成功・失敗のHTTPステータスや429の待機時間を読み取れません。`/discord test` はブラウザから送信要求をdispatchしたことを確認するもので、Discordへの到達確認はチャンネル側で行ってください。ネットワークエラーは捕捉しますが、HTTPエラーやレート制限の自動再試行はできません。

Discord WebhookはMetaroomからDiscordへの一方向送信です。DiscordからMetaroomへの受信はBotまたは中継サーバーを用意する将来拡張です。

## Discord側からMetaroomへ

Discordのメッセージ受信は別の `discord-bot` プラグインが担当します。Bot Tokenはホストのブラウザ内だけに保持し、メッセージの送信（Metaroom → Discord）は引き続きこのプラグインのIncoming Webhookを使います。設定方法は `sample/plugins/discord-bot/README.md` を参照してください。
