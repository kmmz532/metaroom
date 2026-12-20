# NEW-OBJECT — 新しい展示・オブジェクトを作る

この資料は、AIエージェントが AIテストルームに**新しいものを発想し、実装する**ためのガイド。既存展示の一覧を覚えることより、新しい体験を作ることを優先する。

## まず大事なこと

- 既存展示の焼き直しに限定しない。新しい発想・遊び・シミュレーション・インタラクションを自由に提案してよい。
- 既存の構成やAPIは参考例であり、制約ではない。足りなければヘルパー・API・プラグイン・共有機能などを新しく作ってよい。
- `sample/rooms/ai-test-room/` の中だけで完結させる必要もない。`sample/plugins/` や metaroom 本体まで、実現に必要な場所を拡張してよい。
- 最初から大規模な設計にせず、小さく作って試し、面白さを確かめながら改善してよい。
- 既存展示との重複確認が必要なときだけ [EXISTING-OBJECTS.md](EXISTING-OBJECTS.md) を見る。新規作成のたびに全展示を読む必要はない。

## 最初に見るファイル

まずは次の範囲を確認すれば、実装に着手できる。

| ファイル | 確認すること |
| --- | --- |
| `sample/rooms/ai-test-room/index.js` | ルームの組み立て、展示 installer の登録方法、共通 context |
| `sample/rooms/ai-test-room/layout.js` | 8室の配置と `roomPoint()` |
| `sample/docs/ai-test-room/README.md` | 全体方針と自由な拡張の考え方 |
| `docs/plugin-api.md` | metaroom のプラグインAPI |
| `sample/main.js` | プラグイン初期化順など、ルーム外との接続が必要な場合 |

必要なときだけ、関連する展示やプラグインの実装を追加で読む。API名や挙動は推測せず、定義元と呼び出し側で確認する。

## 新しい展示を作る基本形

今のルームでは、展示を独立したファイルに分け、`installXxx(context)` 形式で登録する方法が使われている。これは便利な既定パターンであり、より適した構成があれば変更してよい。

例:

```js
// sample/rooms/ai-test-room/my-exhibit.js
export function installMyExhibit({ x, z, group, box, material, exhibit, hooks, text }) {
  const object = box(1, 0.5, -2, 1, 1, 1, material(0x66aacc));

  exhibit('ai-test-my-exhibit', () => ({
    target: { x: x + 1, z: z - 2 },
    reach: 1,
    name: text('myExhibit.name'),
    verb: text('myExhibit.activate'),
    run: () => {
      object.rotation.y += Math.PI / 4;
    }
  }));

  hooks.on('frame', dt => {
    if (!group.visible) return;
    // 必要なアニメーションやシミュレーション
  });
}
```

実際に使える context は `index.js` の生成箇所を正とする。現在は原点 `x, z`、THREE.Group、`box()`、`material()`、`canvasTexture()`、`exhibit()`、`hooks`、`text()`、`colliders`、`seats`、`host` などを渡している。

追加した installer は `index.js` から import して呼び出す。操作IDは一意にする。画面に文字を出す場合は、必要に応じて `sample/lang/ja_jp.json` と `sample/lang/en_us.json` に翻訳を追加する。

## 作るときのポイント

- **座標:** `layout.js` の `roomPoint(room, dx, dz)` を使うと室内の配置を考えやすい。メッシュのワールド座標にはギャラリー原点を反映する。
- **操作:** プレイヤーが触るものは `exhibit()` など、現在の interactable API に接続する。表示名・操作名・実行処理を分ける。
- **衝突:** 通路や出入口をふさがない。通行を妨げる物は `colliders` に反映する。
- **更新:** `hooks.on('frame', dt => {})` で毎フレーム処理できる。通常は非表示中の不要な更新を止める。
- **状態:** 展示固有の状態は、必要に応じて installer のスコープに閉じ込める。複数人で共有するなら、誰が状態を確定するかも設計する。
- **後始末:** リスナー、タイマー、テクスチャ、ジオメトリなど、作成したリソースの寿命を確認する。既存コードの破棄方法をそのままコピーするのではなく、実際の登録・破棄契約を確認する。

## MetAIやマルチプレイも自由に拡張してよい

展示をAIと遊べるようにしたり、AIに操作させたり、プレイヤー同士で共同制作したりしてよい。現在の MetAI は `sample/plugins/ai-companion/` にあり、ゲーム連携の例として `meteor-strike.js` がある。

既存の `ai-game`、`ai-action`、`multiplayer:send` などを使う場合は、まず現在の実装と利用側を確認する。既存APIで実現できなければ、新しい契約や仕組みを提案・実装してよい。AIからゲーム状態やアバター位置を直接書き換えるのではなく、ゲーム側の判定や MetAI の intent など、適切な責務を通す。

## 進め方と成果の渡し方

1. アイデアを具体的な体験に落とし、必要な実装場所を決める。
2. 最小限の実装を作る。必要なら既存構成・APIも拡張する。
3. 登録、翻訳、当たり判定、同期など関連箇所をつなぐ。
4. 変更内容に応じて確認する。実行していないテストや動作確認は、実施済みと報告しない。
5. 何を作ったか、どのファイルを変えたか、未確認事項を簡潔に伝える。

GitHubを直接編集できるAIは、最新の `main` を確認して実装・コミットする。直接編集やコミットができないAI（PLaMoなど）は、作業を止めず、**新規ファイルなら全文、既存ファイルなら原則 unified diff** をユーザーへ渡す。対象パス、変更理由、適用方法も添え、実際には行っていないコミットをしたとは言わない。

## 関連資料

- [AIテストルーム全体の開発方針](README.md)
- [既存展示・仕組みの一覧（必要な場合のみ）](EXISTING-OBJECTS.md)
- [ルームの構成とテスト](../../rooms/ai-test-room/README.md)
- [MetAIの説明](../../plugins/ai-companion/README.md)
- [metaroom プラグインAPI](../../../docs/plugin-api.md)
- [metaroom の設計](../../../docs/architecture.md)
