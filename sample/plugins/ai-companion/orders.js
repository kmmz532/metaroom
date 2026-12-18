// チャットの文から、仲間への指示を読み取る。小さな会話モデルは指示を取り違えるため、行動はここだけで決める
const ORDERS = [
  ['hide', /隠れて|かくれて|\bhide\b/i],
  ['wait', /待って|まって|待機|止まって|動かないで|\b(wait|stay|stop)\b/i],
  ['search', /(探|さが)(して|そう)|\b(search|look for|find)\b/i],
  ['open', /(開|あ)けて|進もう|先に進んで|\bopen\b/i],
  ['wander', /歩き(回|まわ)って|散歩してて|\b(walk|wander) around\b/i],
  ['auto', /おまかせ|お任せ|好きにして|自由にして|\b(do your (own )?thing|up to you)\b/i],
  ['follow', /(来|き)て(?!る|た|い)|ついてこい|おいで|\b(follow|come)\b/i]
];
const NOT_AN_ORDER = /[?？]|(待|隠れ|かくれ|探さ|開け|来|こ)なくて|\b(don't|do not|where|what|who|why|how)\b/i;

// 遠回しな頼み方。会話の途中で出やすい言葉のため、危険のないときだけ指示とみなす
const ASK = '(て|で)(い|お)?(て)?(ほしい|欲しい|くれ|ください|もらえ|ちょうだい|ね|よ|$)|お願い|おねがい|頼む|頼んだ|手伝って';
const HINTS = [
  ['hide', /(身を隠|クローゼット(に|へ)(入|はい))(?!った|ってた|ってる)/],
  ['wait', new RegExp(`(そこ|ここ|その場)(で|に)?.{0,4}(い|見張っ|休ん)(${ASK})|動かずに|休憩してて|留守番`)],
  ['search', new RegExp(`(鍵|カギ|かぎ|引き出し|部屋|周り|まわり).{0,12}(調べ|見てき|見つけ|見|探すの|さがすの|頼|お願い|おねがい|手伝)(${ASK}|よう|$)|(鍵|カギ|かぎ).{0,4}(お願い|おねがい|頼)`)],
  ['open', /(次|先|隣|となり)(の部屋)?(に|へ|を)?.{0,4}(行こ|いこ|進も|すすも|行きたい|進みたい)|次行こ|(扉|ドア|とびら).{0,3}(お願い|おねがい|頼)|\b(let's go on|next room)\b/i],
  ['follow', /一緒に(来|行こ|いこ|歩こ)|(そば|側|近く|隣|となり|横)に(い|居)て|(置いて|おいて)(い)?かないで|(離れ|はなれ)ないで|(ひとり|一人|1人)にしないで|こっち(こっち|だよ|おいで)|\b(with me|stay close)\b/i]
];
const NOT_A_HINT = /[?？]$|(よかった|良かった|だった|でした|ました|たね|たよ|らしい)[。！!]*$/;
const REQUEST = /(くれる|くれない|もらえる|もらえない|いこう|行こう|進もう)[?？]$/;

export function readOrder(text, { calm = false } = {}) {
  const plain = text.trim();
  const direct = !NOT_AN_ORDER.test(plain) && ORDERS.find(([, pattern]) => pattern.test(plain))?.[0];
  if (direct) return direct;
  if (!calm || (NOT_A_HINT.test(plain) && !REQUEST.test(plain)) || /なくて/.test(plain)) return null;
  return HINTS.find(([, pattern]) => pattern.test(plain))?.[0] ?? null;
}

// 会話モデルの出力を、吹き出しに出せる長さの1、2文にする
export function cleanReply(text, max = 90) {
  const plain = String(text)
    .replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
    .replace(/[\u0000-\u001f\u007f*#`]+/g, ' ')
    .replace(/[（(](?:笑顔|微笑|笑い|笑う|うなずく|頷く|困り顔|驚き)[）)]/g, '')
    .trim();
  const sentences = plain.match(/[^。！？!?.]+[。！？!?.]*/g) ?? [];
  let result = '';
  for (const sentence of sentences.slice(0, 2)) {
    if (result && (result + sentence).length > max) break;
    result += sentence;
  }
  return result.trim().slice(0, max);
}
