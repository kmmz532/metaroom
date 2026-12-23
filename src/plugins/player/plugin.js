// プレイヤー（アバター・移動・視点・座る）の標準プラグイン。
// 視点はアバターがあって初めて生まれるので、CoreではなくPlugin側に置く。
// Coreはプラグイン0個でもカメラだけで動く。このプラグインを外すと
// context.player は取り下げられ、移動・視点も止まる。
//
// 使い方（optionsは createPlayer と同じ）:
//   import player from 'metaroom/plugins/player';
//   host.use(player(app, { autoUpdate: true }));
//   const me = host.plugins.get('player');
//
// script版など、プラグインとして登録しない場合は従来どおり
// Metaroom.createPlayer(app, options) を直接呼んでもよい（同じ実体）。
export function createPlayerPlugin(create) {
  return function player(app, options = {}) {
    return {
      id: 'player',
      setup(context) {
        if (!app || typeof app.provide !== 'function' || !app.host)
          throw new Error('player プラグインには createMetaroom の app が必要です: player(app, options)');
        if (context.player)
          throw new Error('player はすでに提供されています（createPlayer と player プラグインは併用できません）');
        const me = create(app, options);
        context.onDispose(() => me.dispose());
        return me;
      }
    };
  };
}

