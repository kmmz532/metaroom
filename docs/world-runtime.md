# World Runtime

論理Worldを画面なしで実行する方法を説明する。ブラウザー内と別サーバーで同じ規則を実行する将来の構成は [v2 のアーキテクチャ](v2/architecture.md) を参照する。

## 公開入口（metaroom/world）

論理World層はThree.jsとDOMに依存せず、Nodeでも使用できる。公開入口は `metaroom/world` とし、内部のファイルパスを直接importしない。リポジトリ外のプロジェクトを始める場合は、[雛形](../examples/minimal-world/README.md)をコピーする。

```js
import { EntityObject, EntityWorld } from 'metaroom/world';

class Counter extends EntityObject {
  static state = { count: 0 };
  static actions = { increment: {} };
  increment() {
    if (this.state.count >= 10) return this.refuse('上限です');
    this.state.count++;
  }
}

// 画面なしで規則を実行する（テスト等）
const world = new EntityWorld();
const counter = world.add('counter', new Counter());
world.join('player', { position: { x: 0, y: 0, z: 0 }, yaw: 0, points: {} });
world.perform('player', { id: 'counter', name: 'increment' }); // { ok: true } または { ok: false, reason }
```

- アプリとプラグインでは `EntityWorld` を直接使用せず、`context.entities` に置く。共有、案内、表示、保存を含む契約は[プラグインAPI](plugin-api.md#共有する物)に記載する。
- 拒否の `reason` は `refuse()` に渡した値か、`object.unavailable`（対象・操作・値が不正）、`object.too-far`、`object.failed`（規則の例外）、`object.too-many`（追加の上限）とする。
- EntityWorldの規則（操作メソッド・`tick()`・`playerLeft()`・`restored()`・`reveal()`）と検証関数（`accepts`・`canSpawn`・`canRemove`）は同期処理に限定する。非同期I/Oをコールバック内で待つと、楽観実行・巻き戻し・再実行の境界を壊すため、I/Oは外側で完了させ、その結果を新しい操作として反映する。
- 登録はObjectとComponentの関連付けを一括で行う。途中で失敗した場合は、成功済みの関連付けを戻し、Worldに半端な個体を残さない。同じComponentインスタンスを複数箇所へ登録することもできない。
- 保存する文字列への変換は `src/world/world-snapshot.js`、IndexedDBへの保存は `src/platform/world-snapshot-store.js` が担当する。

## 参加者との共有

アプリでは `context.entities` に物を置くと、マルチプレイの参加者と自動で共有する（[プラグインAPI](plugin-api.md#共有する物)）。Hostが規則を実行して状態を確定し、参加者は結果を先に表示する。Three.jsの表示物を状態の正本にしない。

この方式は、Hostを信頼できる少人数の協力型の用途に適する。HostのブラウザーがすべてのWorldの状態を持つため、`secret` もHost本人には秘匿できず、Hostの改変を参加者は検出できない。参加者の利害が対立するゲーム、多人数、Hostの退出後も継続するWorldには、信頼できる第三者が確定を担うサーバー（v2のRemoteWorldServer、未実装）が必要である。

手札のように参加者同士で隠す内容があり、サーバーを用意できない場合は、対戦に参加しない人がHostとなり、別の部屋で待機する。`context.entities` の規則はHostの居場所に関係なく進行するため、参加者だけで対戦できる。Hostは内容を確認できる立場にあるため、信頼できる人が担当する。Hostのタブを閉じると `secret` は失われる。
