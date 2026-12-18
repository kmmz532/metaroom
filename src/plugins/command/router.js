// The router has no dependency on chat, the DOM or player state.
export function parseCommand(text) {
  if (text.startsWith('//')) return { kind: 'chat', text: text.slice(1) };
  if (!text.startsWith('/')) return { kind: 'chat', text };
  const match = /^\/([^\s]*)(?:\s+([\s\S]*))?$/.exec(text);
  return { kind: 'command', name: (match?.[1] ?? '').toLowerCase(), args: match?.[2]?.trim() ?? '' };
}

export function createCommandRouter({ list, t, onError = () => {} }) {
  function suggestions(text) {
    if (!text.startsWith('/') || text.startsWith('//')) return [];
    const match = /^\/([^\s]*)(?:\s+(.*))?$/.exec(text);
    if (!match) return [];
    const [, name, args] = match;
    const commands = list();
    if (args === undefined) {
      return commands.filter((cmd) => cmd.id.startsWith(name.toLowerCase())).slice(0, 8).map((cmd) => ({
        id: cmd.id, description: cmd.description, completion: '/' + cmd.id + (cmd.acceptsArgs ? ' ' : '')
      }));
    }
    const cmd = commands.find((item) => item.id === name.toLowerCase());
    return (cmd?.suggest?.() ?? []).filter((item) => item.id.toLowerCase().startsWith(args.toLowerCase())).slice(0, 8)
      .map((item) => ({ ...item, completion: '/' + cmd.id + ' ' + item.id }));
  }

  // Return a message to forward, or null when the command was consumed.
  function execute(text, { reply = () => {} } = {}) {
    const parsed = parseCommand(text);
    if (parsed.kind === 'chat') return parsed.text;
    const { name, args } = parsed;
    const cmd = list().find((item) => item.id === name);
    if (!cmd) {
      reply(t('command.unknown', { name }));
      return null;
    }
    if (args && !cmd.acceptsArgs) {
      reply('/' + name + ' — ' + cmd.description);
      return null;
    }
    const fail = (error) => {
      onError(error);
      reply(t('command.failed'));
    };
    try {
      const result = cmd.run(args, { reply });
      if (result && typeof result.then === 'function') Promise.resolve(result).catch(fail);
    } catch (error) {
      fail(error);
    }
    return null;
  }
  return { execute, suggestions };
}
