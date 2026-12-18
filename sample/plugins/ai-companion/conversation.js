import { readOrder } from './orders.js';
import { readTrick } from './tricks.js';
import { readSeatOrder, sequenceRequest } from './seating.js';

// Ordinary conversation gets a short, natural chat prompt. Ambiguous requests and
// requested sequences still go through the model's action tools.
export function wantsAction(text, calm = true) {
  return Boolean(readSeatOrder(text) || readOrder(text, { calm }) || readTrick(text) ||
    sequenceRequest.test(text) || /(?:座(?:ろう|らない)|すわ(?:ろう|らない)|休(?:もう|まない)|歩(?:こう|かない)|散歩し(?:よう|ない)|行こう|行かない|手伝って|お願い|頼む)[。！!？?]*$|(?:して|やって|動いて|行って|来て|見て|やろう|しよう)(?:みて|ほしい|くれる|くれない|ください|ね)?[。！!？?]*$|\b(?:please|could you|can you|let's)\b/i.test(text));
}
export function worldQuestion(text) {
  return /鍵|カギ|かぎ|何をする|なにをする|何する|なにする|次は|見つけ|探し|危険|怪物|ベンチ|椅子|いす|イス|座席|ソファ|噴水|庭|ここ|どこ|近く|場所|部屋|席|\b(?:bench|chair|seat|garden|fountain|room|where|nearby|here|key|danger|what next)\b/i.test(text);
}
export function buildConversationMessages({ system, name, facts = [], history = [], text }) {
  return [
    { role: 'system', content: [system, 'Your name: ' + JSON.stringify(name), ...facts].join('\n') },
    ...history.slice(-4),
    { role: 'user', content: text }
  ];
}

// Preference questions should receive a preference, not a repeated description of the scene.
export function choiceOptions(text) {
  const match = /^\s*(.{1,24}?)(?:と|か|、)(.{1,24}?)(?:なら|では)?(?:どっち|どちら)(?:が|の|に)?(?:いい|好き|食べたい|飲みたい|選ぶ)[^。！？!?]{0,10}[。！？!?]*$/.exec(text);
  return match ? [match[1].trim(), match[2].trim()] : null;
}
export function answersChoice(reply, choices) {
  return !choices || choices.some(choice => reply.includes(choice)) || /どっちも|どちらも|両方/.test(reply);
}
