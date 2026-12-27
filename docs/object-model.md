# オブジェクトの階層

階層は**確定**であり、実装済みである。新しい土台のクラスは作らず、必ずこの階層のいずれかに置く。

```text
WorldObject
├── StaticObject
└── EntityObject
    └── AvatarEntity
```

実装は、`StaticObject` が `src/world/world-object.js`、`EntityObject` と `Component` が `src/world/entity/`、`AvatarEntity` が `src/player/avatar-entity.js` にある。使用方法は[プラグインAPI](plugin-api.md#共有する物)、物のまとまり（ObjectGroup）と保存の設計は [v2 の Object Model](v2/object-model.md) を参照する。

## WorldObject

基底。ID、Type ID、所属 Room、座席、当たり判定、ライフサイクル（placing → active → disposed）だけを持つ。

## StaticObject

原則固定配置の物。壁、床、家具、看板、明かり、スクリーン／ホログラムの表示面がここ。制作者APIの `BoxObject` 等と、部屋定義で置く物はこの枝。

分類軸は原則固定かどうかであり、共有するかどうかではない。StaticObject は「絶対に動かない」という意味でもない。例外的に表示内容などを共有しても分類は変わらない。座標が動く・共有される部分は Entity 的であり、家具移動プラグインなどで動かせる・座標を共有するようになった時点で StaticObject から EntityObject へ昇格しうる。

スクリーン／ホログラムは表示面であり StaticObject である。内容の共有（開いているURL等。現行は `SharedPage extends EntityObject` が別に持つ）では再分類しない。表示面の座標が動く・共有されるようになれば、その部分は Entity 的で昇格の対象になる。

## EntityObject

個体として状態・位置を管理する物。状態と操作は参加者で共有する。持ち運べる椅子やケーブルなど、座標が動く・共有される家具もここ。StaticObject だった物が家具移動プラグインなどでそうなった時点で、こちらへ昇格しうる。

## AvatarEntity

身体。プレイヤー・NPC・遠隔参加者は別クラスにしない。身体は同じ AvatarEntity で、違いは制御入力だけ（ローカル入力／AI／ネットワーク受信）。参加者（Participant）は接続の識別で身体とは別。プレイヤーは「参加者が操作する AvatarEntity」、NPCは「参加者のいない AvatarEntity」、遠隔は「相手の参加者を映す AvatarEntity」。

階層と同期経路は別である。AvatarEntity が EntityObject の子でも、プレイヤーと遠隔は共有Entity（EntityWorld）には登録しない。姿勢は参加者と同じ経路で共有し、共有Entityとして二重に権威化しない。実装もこの形である：プレイヤー（`src/player/player.js`）、遠隔参加者（`src/plugins/multiplayer/multiplayer.js`、`participantId` で識別）、ai-companion の仲間（`extrapack/src/plugins/ai-companion/body.js`、参加者のいないNPC）の身体はすべて AvatarEntity で、ネットワーク受信は `entity.receive(state)` / `entity.follow(dt)` を通る。

AIやNPCが表示するアバターの読み込み・差し替え・破棄は、`metaroom/player/character-avatar.js` の `createCharacterAvatar` が行う。座る高さなどに使用する体の寸法は、`entity.place(avatar.ref)` で渡したアバターから自動で求める。

```js
const avatar = createCharacterAvatar({ models, parent: scene, renderer, player });
await avatar.show('pixel');       // 準備が終わるまで前の姿を保つ。null は箱型のアバター
avatar.object.visible = true;
entity.place(avatar.ref);         // 以下は毎フレーム
entity.render(avatar.ref, dt);
avatar.update(dt);
```

## 当たり判定の設計（確定）

当たり判定は枝ごとに設計が決まっている。例外の土台を作らない。

| 枝 | 当たり判定 |
|---|---|
| `StaticObject` | 硬い（`hard`）が原則。完全に塞ぎ、上面には乗れる。`collider: false` で無しにもできる |
| `EntityObject` | 物ごとに設計する。`static collider` で `'soft'`（柔らかい）・`'hard'`（硬い）・`'none'`（なし、既定）を宣言し、`{ mode, radius, height, softness, top, size }` で形も決める。置く側の `entities.place` / `define` の `collider` で個体ごとに上書きできる。状態で変わる物は、状態から決める関数（`static collider = (door) => (door.state.open ? 'none' : 'hard')`）にする |
| `AvatarEntity` | 柔らかい（`soft`）が既定。押し合ってすり抜けられ、動ける身体（NPC・仲間）は押されて動く。遠隔参加者は相手の権威なので押されない。個体で `collider: 'none'` / `false` / `'hard'` / `{ mode, radius, height, softness }` と切る・変えることができ、部屋ごとの既定は部屋定義の `avatarCollision: 'soft' \| 'hard' \| 'none' \| false`（個体の指定が勝つ）。自分の身体（プレイヤー）は登録しない |

柔らかい判定は、めり込みの押し戻しの一部だけを受け持つ（`softness` 0〜1、既定 0.5。大きいほど柔らかい）。残りは重なったままになるので、押し続ければすり抜けられる。相手が動ける身体なら残りの分だけ反対へ押される。柔らかい判定の上には乗れず、操作も遮らない。硬い判定はめり込みを全部押し戻す。

```js
class Cushion extends EntityObject {
  static collider = { mode: 'soft', radius: 0.5, softness: 0.8 };
}
class Door extends EntityObject {
  static collider = { mode: 'hard', size: [1, 0.2], height: 2, top: false };
}
const ghost = new AvatarEntity({ name: '幽霊', collider: false }); // すり抜けるNPC
```

## 新しい抽象化の判断

通常のクラスや関数で十分な場合は、それを使用する。次の条件を満たす実例がある場合だけ、仕組みを追加する。

| 仕組み | 採用する条件 |
| --- | --- |
| 継承 | 安定した分類と共通の動作がある。機能の再利用だけを目的に階層を深くしない |
| 差し替え可能な契約 | 異なる実装を同じ境界で扱う必要がある |
| `Component` | 独立した状態や設定を持ち、複数の型で組み合わせる |
| Registry | 実行時に拡張を登録し、参照する必要がある |
