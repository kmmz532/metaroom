import { syntax } from './router.js';

// Built-ins delegate to the same operations as the keyboard, settings and menus.
export function registerBuiltins(context, add, list) {
  const t = context.t;
  const plugin = (id) => context.plugin(id, { optional: true });
  const unavailable = (reply) => reply(t('command.unavailable'), { error: true });
  const options = (ids) => ids.map((id) => ({ id, description: '' }));
  const allow = (id) => context.hooks.applyFilters('input:command', true, id) !== false;
  const runControl = (id, reply) => {
    if (!allow(id) || !context.input.controls?.run(id)) unavailable(reply);
  };
  const register = (id, run, extra = {}) => add(id, { description: t('command.' + id), run, ...extra });

  register('help', (args, { reply }) => {
    const commands = args ? list().filter((cmd) => cmd.id === args.replace(/^\//, '').toLowerCase()) : list();
    if (!commands.length) return reply(t('command.unknown', { name: args }));
    for (const cmd of commands) reply(syntax(cmd) + ' — ' + cmd.description, { open: true });
  }, { acceptsArgs: true, usage: t('command.arg.help'), suggest: () => list() });

  const views = new Map([['first', 'firstView'], ['second', 'secondView'], ['third', 'thirdView'],
    ['1', 'firstView'], ['2', 'secondView'], ['3', 'thirdView']]);
  register('view', (args, { reply }) => {
    const action = args ? views.get(args.toLowerCase()) : 'cycleView';
    if (!action) return reply(t('command.usage.view'));
    runControl(action, reply);
  }, { acceptsArgs: true, usage: '[first|second|third]', suggest: () => options(['first', 'second', 'third']) });

  for (const [id, action] of [
    ['photo', 'photo'], ['jump', 'jump'], ['sit', 'sit'], ['crouch', 'crouch'], ['prone', 'prone'],
    ['fullscreen', 'fullscreen'], ['menu', 'menu'], ['controls', 'help'], ['interact', 'interact']
  ]) register(id, (_args, { reply }) => runControl(action, reply));

  const emotes = () => context.registry('emote');
  const emoteOptions = () => Array.from(emotes().entries()).map(([id, def]) => ({ id, description: def.label ?? '' }));
  const play = (id, reply) => {
    const def = emotes().get(id);
    if (!def || !context.player?.playEmote || !allow('emote')) return unavailable(reply);
    context.player.playEmote(id, def);
  };
  register('emote', (args, { reply }) => {
    if (!args) {
      const choices = emoteOptions();
      if (!choices.length) return unavailable(reply);
      for (const item of choices) reply('/emote ' + item.id + ' — ' + item.description, { open: true });
      return;
    }
    play(args, reply);
  }, { acceptsArgs: true, usage: '[ID]', suggest: emoteOptions });
  for (const id of ['wave', 'cheer', 'clap', 'point']) register(id, (_args, { reply }) => play(id, reply));

  const speedOptions = () => (context.player?.movement?.SPEED_LEVELS ?? [])
    .map((level, i) => ({ id: String(i + 1), description: level.label }));
  register('speed', (args, { reply }) => {
    const movement = context.player?.movement;
    if (!movement) return unavailable(reply);
    if (args) {
      const level = speedOptions().find((item) => item.id === args);
      if (!level) return reply(t('command.usage.speed'));
      if (!allow('speed') || !context.hooks.applyFilters('player:speed-selection-enabled', true)) return unavailable(reply);
      movement.setSpeedLevel(Number(level.id) - 1);
    }
    reply(t('command.speedValue', { value: movement.SPEED_LEVELS[movement.state.speedLevel].label }));
  }, { acceptsArgs: true, usage: '[1-5]', suggest: speedOptions });
  register('topbar', (args, { reply }) => {
    const frame = context.ui.frame;
    if (!frame?.topBarMode) return unavailable(reply);
    const mode = args.toLowerCase();
    if (mode) {
      if (!['auto', 'always', 'hidden'].includes(mode)) return reply(t('command.usage.topbar'));
      frame.setTopBarMode(mode);
    }
    reply('/topbar: ' + frame.topBarMode());
  }, { acceptsArgs: true, usage: '[auto|always|hidden]', suggest: () => options(['auto', 'always', 'hidden']) });

  register('where', (_args, { reply }) => {
    const position = context.player?.group?.position;
    if (!position) return unavailable(reply);
    const room = plugin('portal')?.room() ?? '—';
    reply(t('command.position', { room, x: position.x.toFixed(2), y: position.y.toFixed(2), z: position.z.toFixed(2) }));
  });
  const portalOptions = () => {
    const portal = plugin('portal');
    return (portal?.list() ?? []).filter((item) => item.rooms.includes(portal.room()))
      .map((item) => ({ id: item.id, description: '' }));
  };
  register('portal', (args, { reply }) => {
    const portal = plugin('portal');
    if (!portal || !allow('interact') || !portal.use(args || undefined)) unavailable(reply);
  }, { acceptsArgs: true, usage: '[ID]', suggest: portalOptions });

  register('players', (_args, { reply }) => {
    const mp = plugin('multiplayer');
    if (!mp?.isConnected()) return reply(t('command.offline'), { error: true });
    const self = mp.selfId();
    const ids = new Set([self, ...mp.members()].filter(Boolean));
    reply(t('command.playerList', { count: ids.size, names: [...ids].map((id) => mp.memberLabel(id)).join(', ') }));
  });
  register('host', (_args, { reply }) => {
    const mp = plugin('multiplayer');
    if (!mp) return unavailable(reply);
    if (mp.inviteUrl()) return reply(t('command.alreadyOpen'), { error: true });
    mp.host();
    reply(t('command.hosting'));
  });
  register('join', (args, { reply }) => {
    const mp = plugin('multiplayer');
    if (!mp) return unavailable(reply);
    if (!args) return reply(t('command.usage.join'), { error: true });
    const error = mp.join(args);
    if (error) return reply(t('command.join.' + error), { error: true });
    reply(t('command.joining'));
  }, { acceptsArgs: true, usage: t('command.arg.join') });
  register('leave', (_args, { reply }) => {
    const mp = plugin('multiplayer');
    if (!mp) return unavailable(reply);
    mp.leave();
    reply(t('command.left'));
  });
  register('invite', async (_args, { reply }) => {
    const url = plugin('multiplayer')?.inviteUrl();
    if (!url) return reply(t('command.notHost'), { error: true });
    try {
      await navigator.clipboard.writeText(url);
      reply(t('command.invite.copied', { url }), { open: true });
    } catch {
      reply(url, { open: true });
    }
  });
  register('volume', (args, { reply }) => {
    const audio = plugin('audio');
    if (!audio) return unavailable(reply);
    if (args) {
      if (!/^\d{1,3}$/.test(args) || Number(args) > 100) return reply(t('command.usage.volume'));
      audio.setVolume(Number(args) / 100);
    }
    reply(t('command.volumeValue', { value: Math.round(audio.volume() * 100) }));
  }, { acceptsArgs: true, usage: '[0-100]', suggest: () => options(['0', '25', '50', '75', '100']) });

  register('clear', (_args, { reply }) => {
    const overlay = plugin('chat')?.overlay;
    if (!overlay?.clear) return unavailable(reply);
    overlay.clear();
  });
  for (const [id, pref] of [['names', 'names'], ['bubbles', 'bubbles']]) {
    register(id, (args, { reply }) => {
      const display = plugin('chat')?.display;
      if (!display) return unavailable(reply);
      const current = display.get(pref);
      const mode = args.toLowerCase();
      if (mode && !['on', 'off', 'toggle'].includes(mode)) return reply(t('command.usage.toggle', { name: id }));
      if (mode) display.set(pref, mode === 'toggle' ? !current : mode === 'on');
      reply('/' + id + ': ' + (display.get(pref) ? 'on' : 'off'));
    }, { acceptsArgs: true, usage: '[on|off|toggle]', suggest: () => options(['on', 'off', 'toggle']) });
  }
}
