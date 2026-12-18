// A leading slash is local syntax; two slashes escape it into normal chat.
export function parseChatInput(text) {
  if (text.startsWith('//')) return {kind:'chat',text:text.slice(1)};
  if (!text.startsWith('/')) return {kind:'chat',text};
  const match = /^\/([^\s]*)(?:\s+([\s\S]*))?$/.exec(text);
  return {kind:'command',name:(match?.[1]??'').toLowerCase(),args:match?.[2]?.trim()??''};
}
export function matchingChatCommands(text, commands) {
  if (!/^\/[^/\s]*$/.test(text)) return [];
  const prefix = text.slice(1).toLowerCase();
  return commands.filter(cmd=>cmd.id.startsWith(prefix)).slice(0,8);
}
