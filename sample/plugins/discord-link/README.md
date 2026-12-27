# Discord Link

Metaroom Sample と Discord をつなぐ双方向ブリッジです。Minecraft の DiscordSRV のように、Discord と Metaroom のチャットを相互に中継できます。Webhook送信とBot受信は独立しており、片方だけでも両方でも使用できます。

## 接続パターン

| Metaroom → Discord | Discord → Metaroom | 動作 |
| --- | --- | --- |
| Webhook | 未設定 | Discordへの一方向送信 |
| 未設定 | Bot | Metaroomへの一方向受信 |
| Webhook | Bot | 双方向チャット連携 |
| 未設定 | 未設定 | 連携停止 |

## コマンド

チャット欄で実行します。

- `/discord` / `/discord help` — ヘルプ
- `/discord status` — Webhook・Botそれぞれの状態を表示
- `/discord set <Webhook URL>` — MetaroomからDiscordへのWebhook送信を設定・有効化
- `/discord remove` — Webhook設定だけを削除（Bot接続には影響しません）
- `/discord enable` / `/discord disable` — Webhook送信だけを有効・無効化
- `/discord test` — Webhookのテスト通知
- `/discord connect` — Bot接続設定を開く
- `/discord disconnect` — Bot Gatewayを切断
- `/discord persistence temporary` / `permanent` — Webhook設定の保存方式
- `/discord chat on|off` — Webhookのチャット通知
- `/discord lifecycle on|off` — Webhookのセッション開始・終了通知
- `/discord join on|off` / `/discord leave on|off` — Webhookの参加・退出通知

## Bot受信の設定

1. Discord Developer Portal で Bot を作成し、対象サーバーへ招待します。
2. Bot の設定で **Message Content Intent** を有効にします。
3. Bot に対象チャンネルの **View Channel** 権限を付けます。
4. Metaroom でマルチプレイのホストになり、設定の「Discord連携」を開きます。
5. Bot Token と受信したいチャンネルIDを入力し、「Botを接続」を押します。

Bot Gateway はホストのブラウザだけが接続します。受信メッセージは既存の `multiplayer:send` / `multiplayer:event` を使って参加者へ中継します。Bot自身の発言とWebhookの発言は取り込みません。受信対象は指定した1つのサーバーチャンネルで、テキスト本文のみを中継します。

Bot Token はメモリ内だけで使用し、localStorage・P2P通信・ログへ保存／送信しません。ホストがマルチプレイを離れるか、ページを閉じるとBot接続を終了します。再読み込み後はTokenの再入力が必要です。ブラウザ内で使用するため、ホスト自身のDevTools・拡張機能・同じページで動く信頼できないスクリプトからTokenを完全に秘匿できるわけではありません。

## Webhook送信の制約

Webhookはブラウザから直接送信します。CORS preflightを避けるため、Discordのexecute endpointが受け付ける `multipart/form-data` の `payload_json` を `no-cors` リクエストとして送ります。そのためHTTP応答はopaqueとなり、ブラウザから成功・失敗のHTTPステータスや429の待機時間を読み取れません。`/discord test` は送信要求をdispatchしたことを確認するもので、Discordへの到達確認はチャンネル側で行ってください。

Webhook URLの保存方式は一時的が既定です。永続を選ぶと、このブラウザのlocalStorageにWebhook URLを含む設定を保存します。Bot Tokenは永続保存されません。

## 仕様の範囲

現在はチャット本文の双方向中継と、Webhookによるセッション開始・終了・参加・退出通知に対応します。Bot経由の送信、複数Discordチャンネル、DM・添付ファイル・Embed、アカウント紐付けやロール同期などは対象外です。
