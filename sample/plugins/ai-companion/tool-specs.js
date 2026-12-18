// 会話モデルに見せる行動ツールの説明と引数。本番（index.js）と評価（eval/）で同じものを使う
import { EMOTES } from './tricks.js';
import { TOOL_INSTRUCTIONS, toolDefinitions } from './agent-tools.js';

const count = { type: 'integer', min: 1, max: 5, default: 1 };
export const TOOL_SPECS = {
  follow: { description: 'Follow the person speaking / ついていく', args: {} },
  wait: { description: 'Stop and wait here / 待つ', args: { seconds: { type: 'integer', min: 1, max: 30, optional: true } } },
  search: { description: 'Search for hotel keys and objectives / 鍵や仕掛けを探す', args: {} },
  open: { description: 'Open the next hotel door / 次の扉を開ける', args: {} },
  hide: { description: 'Hide from danger in the hotel / 隠れる', args: {} },
  circle: { description: 'Walk around the speaker in a circle / 周りを一周する', args: { count } },
  spin: { description: 'Spin in place / その場で回る', args: { count } },
  jump: { description: 'Jump / ジャンプする', args: { count } },
  wander: { description: 'Walk around nearby at random / うろうろする、散歩する', args: { seconds: { type: 'integer', min: 3, max: 30, default: 10 } } },
  emote: { description: 'Play a gesture / 身振りをする', args: { name: { type: 'enum', values: EMOTES } } },
  sit: { description: 'Walk to an available seat near the speaker and sit; use target=bench for a bench / 近くの空席・ベンチに座る', args: { target: { type: 'enum', values: ['any', 'bench'], default: 'any' } } },
  stand: { description: 'Stand up from a chair / 椅子から立つ', args: {} }
};

// 会話モデルへ渡すメッセージと、チャットのテンプレートへ渡すツールの定義。facts は今の状況の文、history は直近のやり取り
// 雑談には言葉で、頼みごとにはツールで答える例。例のツールが今使えるときだけ入れる
export function examples(say) {
  return [
    { user: say('aiCompanion.example.chat'), reply: say('aiCompanion.example.chatReply') },
    { user: say('aiCompanion.example.act'), call: '[emote(name="wave")]', tool: 'emote' },
    { user: say('aiCompanion.example.stay'), call: '[wait()]', tool: 'wait' },
    { user: say('aiCompanion.example.sit'), call: '[sit(target="bench")]', tool: 'sit' }
  ];
}
function exampleTurns(shots, tools) {
  const names = new Set(tools.map((tool) => tool.name));
  return shots
    .filter((shot) => !shot.tool || names.has(shot.tool))
    .flatMap((shot) => [
      { role: 'user', content: shot.user },
      { role: 'assistant', content: shot.call ? `<|tool_call_start|>${shot.call}<|tool_call_end|>` : shot.reply }
    ]);
}

export function buildMessages({ system, now, name, facts, tools, history = [], text, shots = [], autonomous = false }) {
  return {
    messages: [
      { role: 'system', content: `${system}\nYour name: ${JSON.stringify(name)}\n${now}${facts.join('')}\n${TOOL_INSTRUCTIONS}${autonomous ? '\nAutonomous turn: no player has spoken. Choose a useful available action or initiate a natural conversation. Do not answer, quote or explain this internal instruction. Keep reasoning brief.' : ''}` },
      ...(autonomous ? [] : exampleTurns(shots, tools)),
      ...history,
      ...(autonomous ? [{role:'user',content:'[Autonomous turn — no player message]'}] : text == null ? [] : [{ role: 'user', content: text }])
    ],
    tools: toolDefinitions(tools)
  };
}
