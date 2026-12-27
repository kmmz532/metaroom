// The router has no dependency on chat, the DOM or player state.
export function parseCommand(text) {
  if (text.startsWith('//')) return { kind: 'chat', text: text.slice(1) };
  if (!text.startsWith('/')) return { kind: 'chat', text };
  const match = /^\/([^\s]*)(?:\s+([\s\S]*))?$/.exec(text);
  return { kind: 'command', name: (match?.[1] ?? '').toLowerCase(), args: match?.[2]?.trim() ?? '' };
}

export const syntax = (cmd) => '/' + cmd.id + (cmd.usage ? ' ' + cmd.usage : '');

export function createCommandRouter({ list, t, onError = () => {} }) {
  function suggestions(text) {
    if (!text.startsWith('/') || text.startsWith('//')) return [];
    const match = /^\/([^\s]*)(?:\s+(.*))?$/.exec(text);
    if (!match) return [];
    const [, name, args] = match;
    const commands = list();
    if (args === undefined) {
      return commands.filter((cmd) => cmd.id.startsWith(name.toLowerCase())).map((cmd) => ({
        id: cmd.id, description: cmd.description, label: syntax(cmd), completion: '/' + cmd.id + (cmd.acceptsArgs ? ' ' : '')
      }));
    }
    const cmd = commands.find((item) => item.id === name.toLowerCase());
    if (!cmd) return [];
    const items = (cmd.suggest?.(args) ?? []).filter((item) => item.id.toLowerCase().startsWith(args.toLowerCase()))
      .map((item) => ({ ...item, label: item.id, completion: '/' + cmd.id + ' ' + item.id }));
    // 引数の候補がないときは、書式だけを表示する（hint は選択も補完もしない）
    if (items.length || !cmd.usage) return items;
    return [{ id: cmd.id, description: cmd.description, label: syntax(cmd), completion: text, hint: true }];
  }

  // Return a message to forward, or null when the command was consumed.
  function execute(text, { reply = () => {} } = {}) {
    const parsed = parseCommand(text);
    if (parsed.kind === 'chat') return parsed.text;
    const { name, args } = parsed;
    const cmd = list().find((item) => item.id === name);
    if (!cmd) {
      reply(t('command.unknown', { name }), { error: true });
      return null;
    }
    if (args && !cmd.acceptsArgs) {
      reply(syntax(cmd) + ' — ' + cmd.description, { error: true });
      return null;
    }
    const fail = (error) => {
      onError(error);
      reply(t('command.failed'), { error: true });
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
