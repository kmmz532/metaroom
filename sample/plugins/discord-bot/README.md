# Discord Bot

Metaroom Sample のホストブラウザが Discord Gateway に直接接続し、指定したチャンネルのメッセージを Metaroom の参加者へ中継します。専用の常駐サーバーは不要です。

## 使い方

1. Discord Developer Portal で Bot を作成し、対象サーバーへ招待します。
2. Bot の設定で **Message Content Intent** を有効にします。
3. Bot に対象チャンネルの **View Channel** 権限を付けます。
4. Metaroom でマルチプレイのホストになり、設定の「Discord Bot」を開きます。
5. Bot Token と受信したいチャンネルIDを入力して「Botを接続」を押します。

チャットからは `/discord-bot help`・`/discord-bot status`・`/discord-bot connect`・`/discord-bot disconnect` を使えます。

## 動作範囲

- Bot Gateway はホストのブラウザだけが接続します。
- 受信したDiscordメッセージは、既存の `multiplayer:send` / `multiplayer:event` を使ってMetaroomの参加者へ配信します。
- Bot自身の発言とWebhookの発言は取り込みません。
- 受信対象は指定した1つのサーバーチャンネルです。テキスト本文のみを中継します。
- ホストがルームを退出するとBotも切断されます。ページを閉じた場合も接続は終了します。
- Bot Token はメモリ内だけで使用し、localStorage・P2P通信・ログへ保存／送信しません。再読み込み後は再入力が必要です。

Metaroom から Discord への送信は、既存の `discord-link` の Incoming Webhook を使います。そのため、Discord側からの受信者はBot、Metaroom側からの送信者はWebhookになります。Botアカウント自身からのREST送信はブラウザのCORS制約を避けるため、今回のブラウザ専用構成では行いません。

## 注意

Message Content Intent は Discord の Privileged Gateway Intent です。Developer Portal で有効化されていない場合、Gateway が接続を拒否するか、受信メッセージの本文が空になります。Bot Token は秘密情報です。ホスト自身のブラウザでのみ入力し、信頼できないプラグインを同じページで実行しないでください。
