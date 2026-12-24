// player-control（自分のアバター・移動・視点・座るを操作する）の標準プラグイン。
// 名前が player だけだと再生機と誤解されるため player-control とする。
// 視点はアバターがあって初めて生まれるので、CoreではなくPlugin側に置く。
// Coreはプラグイン0個でもカメラだけで動く。このプラグインを外すと
// context.player は取り下げられ、移動・視点も止まる。
//
// 使い方（optionsは createPlayer と同じ）:
//   import playerControl from 'metaroom/plugins/player-control';
//   host.use(playerControl(app)); // タッチ操作と毎フレーム更新は既定オン
//   const me = host.plugins.get('player-control');
//
// script版など、プラグインとして登録しない場合は従来どおり
// Metaroom.createPlayer(app, options) を直接呼んでもよい（同じ実体）。
export function createPlayerControlPlugin(create) {
  return function playerControl(app, options = {}) {
    return {
      id: 'player-control',
      setup(context) {
        if (!app || typeof app.provide !== 'function' || !app.host)
          throw new Error('player-control プラグインには createMetaroom の app が必要です: playerControl(app, options)');
        if (context.player)
          throw new Error('player はすでに提供されています（createPlayer と player-control プラグインは併用できません）');
        const me = create(app, options);
        context.onDispose(() => me.dispose());
        return me;
      }
    };
  };
}

