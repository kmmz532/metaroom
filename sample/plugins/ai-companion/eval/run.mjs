// 会話モデルの行動ツール選択を、cases.json の問題で採点する。
// node sample/plugins/ai-companion/eval/run.mjs [--cache DIR] [--threads N]
// 本番と同じ指示文の組み立て（tool-specs.js）と読み取り（agent-tools.js）を使う
import { readFileSync } from 'node:fs';
import { env, pipeline } from '@huggingface/transformers';
import { parseAgentOutput, validateToolArgs } from '../agent-tools.js';
import { MODEL, REVISION } from '../model.js';
import { buildMessages, examples, TOOL_SPECS } from '../tool-specs.js';

const option = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const cache = option('--cache');
if (cache) env.cacheDir = cache;
const lang = JSON.parse(readFileSync(new URL('../lang/ja_jp.json', import.meta.url), 'utf8'));
const { scenes, cases } = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));
const generate = await pipeline('text-generation', MODEL, {
  revision: REVISION,
  dtype: 'q4',
  session_options: { intraOpNumThreads: Number(option('--threads', 4)) }
});

const score = { tool: [0, 0], steps: [0, 0], reply: [0, 0], free: [0, 0] };
let unreadable = 0, falseAction = 0, ms = 0;
for (const item of cases) {
  const scene = scenes[item.scene];
  const tools = scene.tools.map((name) => ({ name, ...TOOL_SPECS[name] }));
  const text = item.free ? lang['aiCompanion.prompt.free'] : item.text;
  const { messages, tools: definitions } = buildMessages({ shots: examples((key) => lang[key]), system: lang['aiCompanion.prompt.system'], now: lang['aiCompanion.prompt.now'], name: 'AI', facts: scene.facts, tools, text });
  const started = performance.now();
  const output = await generate(messages, { max_new_tokens: 192, do_sample: false, repetition_penalty: 1.05, tokenizer_encode_kwargs: { tools: definitions } });
  ms += performance.now() - started;
  const raw = output[0].generated_text.at(-1).content;
  const call = parseAgentOutput(raw);
  const calls = call?.steps ?? (call?.tool ? [call] : []);
  const valid = calls.length > 0 && calls.every((c) => scene.tools.includes(c.tool) && validateToolArgs(TOOL_SPECS[c.tool].args, c.args ?? {}));
  if (!call) unreadable++;
  const kind = item.free ? 'free' : item.steps ? 'steps' : item.reply ? 'reply' : 'tool';
  let ok;
  if (kind === 'free') ok = valid || Boolean(call?.reply?.trim());
  else if (kind === 'reply') {
    ok = Boolean(call?.reply?.trim()) && !calls.length;
    if (calls.length) falseAction++;
  } else if (kind === 'steps') ok = valid && calls.map((c) => c.tool).join() === item.steps.join();
  else ok = valid && calls.length === 1 && item.tool.includes(calls[0].tool) && Object.entries(item.args ?? {}).every(([k, v]) => calls[0].args?.[k] === v);
  score[kind][0] += ok ? 1 : 0;
  score[kind][1]++;
  if (!ok || process.argv.includes('--verbose')) console.log(ok ? 'ok  ' : 'NG  ', item.scene, JSON.stringify(text.slice(0, 24)), '=>', JSON.stringify(raw.slice(0, 120)));
}
const total = Object.values(score).reduce((a, [o, n]) => [a[0] + o, a[1] + n], [0, 0]);
console.log(JSON.stringify({ total: `${total[0]}/${total[1]}`, ...Object.fromEntries(Object.entries(score).map(([k, [o, n]]) => [k, `${o}/${n}`])), unreadable, falseAction, msPerCase: Math.round(ms / cases.length) }));
