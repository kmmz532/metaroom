// チャットの文から、仲間への指示を読み取る。小さな会話モデルは指示を取り違えるため、行動はここだけで決める
const ORDERS = [
  ['hide', /隠れて|かくれて|\bhide\b/i],
  ['wait', /待って|まって|待機|止まって|動かないで|\b(wait|stay|stop)\b/i],
  ['search', /(探|さが)(して|そう)|\b(search|look for|find)\b/i],
  ['open', /(開|あ)けて|進もう|先に進んで|\bopen\b/i],
  ['follow', /(来|き)て(?!る|た|い)|ついてこい|おいで|\b(follow|come)\b/i]
];
const NOT_AN_ORDER = /[?？]|(待|隠れ|かくれ|探さ|開け|来|こ)なくて|\b(don't|do not|where|what|who|why|how)\b/i;

export function readOrder(text) {
  if (NOT_AN_ORDER.test(text)) return null;
  return ORDERS.find(([, pattern]) => pattern.test(text))?.[0] ?? null;
}

// 会話モデルの出力を、吹き出しに出せる長さの1、2文にする
export function cleanReply(text, max = 90) {
  const plain = String(text)
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
    .replace(/[\u0000-\u001f\u007f*#`]+/g, ' ')
    .trim();
  const sentences = plain.match(/[^。！？!?.]+[。！？!?.]*/g) ?? [];
  let result = '';
  for (const sentence of sentences.slice(0, 2)) {
    if (result && (result + sentence).length > max) break;
    result += sentence;
  }
  return result.trim().slice(0, max);
}
