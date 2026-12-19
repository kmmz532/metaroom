// A deliberately small inline Markdown subset. Never interpret user input as HTML.
const pattern = /\\([*~`\\])|(`)([^`\n]+)`|(\*\*\*|\*\*|\*|~~)([^*~\n]+?)\4(?![*~])/g;

export function appendChatMarkdown(parent, text) {
  const doc = parent.ownerDocument;
  let offset = 0;
  for (const match of String(text).matchAll(pattern)) {
    if (match.index > offset) parent.append(doc.createTextNode(text.slice(offset, match.index)));
    if (match[1]) parent.append(doc.createTextNode(match[1]));
    else {
      const marker = match[2] || match[4];
      const value = match[3] ?? match[5];
      if (!value.trim() || (marker !== '`' && value.trim() !== value)) {
        parent.append(doc.createTextNode(match[0]));
      } else {
        const node = doc.createElement(marker === '`' ? 'code' : marker === '~~' ? 's' : marker === '*' ? 'em' : 'strong');
        if (marker === '***') {
          const em = doc.createElement('em');
          em.textContent = value;
          node.append(em);
        } else node.textContent = value;
        parent.append(node);
      }
    }
    offset = match.index + match[0].length;
  }
  if (offset < text.length) parent.append(doc.createTextNode(text.slice(offset)));
}
