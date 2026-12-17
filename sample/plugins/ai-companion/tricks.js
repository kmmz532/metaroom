// 頼まれた動き（一周する、回る、跳ねる、エモート）と、プレイヤーのエモートへの返事。
// 動きは intent（body.js）に重ねる値として返す
const TRICKS = [
  ['circle', /(周り|まわり|周囲).{0,8}(一周|1周|１周|二周|[2-5２-５]周|周って|回って|まわって|ぐるぐる|歩いて|走って)|(一|二|三|[1-5１-５])周(し|回|まわ)/],
  ['spin', /(くるっと|くるくる|くるりと|その場で).{0,4}(回|まわ|して)|^(回って|まわって)/],
  ['jump', /(ジャンプ|じゃんぷ)(して|してみて|できる)|(跳んで|とんで|飛んで|跳ねて)(み|[!！]|$)|\bjump\b/i],
  ['wave', /手を?(振って|ふって)|\bwave\b/i],
  ['cheer', /(バンザイ|ばんざい|万歳)(し|[!！]|$)|\bcheer\b/i],
  ['clap', /(拍手|はくしゅ)(し|[!！]|$)|\bclap\b/i]
];
const NOT_ASKED = /(なくて|しないで|やめて|してた|してる|(した|った|てた)[ねよ]?[?？!！。]?$)/;
const NUMBERS = { 二: 2, 三: 3, 2: 2, 3: 3, 4: 4, 5: 5, '２': 2, '３': 3, '４': 4, '５': 5 };
export const EMOTES = ['wave', 'cheer', 'clap'];

// 頼まれた動き { id, count }。なければ null
export function readTrick(text) {
  const plain = text.trim();
  if (NOT_ASKED.test(plain)) return null;
  const id = TRICKS.find(([, pattern]) => pattern.test(plain))?.[0];
  return id ? { id, count: NUMBERS[plain.match(/([二三2-5２-５])(周|回)/)?.[1]] ?? 1 } : null;
}

// プレイヤーのエモートに返すエモート。手を振られたら必ず、ほかはときどき返す
export function answerEmote(id, random = Math.random) {
  if (id === 'wave') return 'wave';
  if (id === 'cheer') return random() < 0.7 ? 'cheer' : null;
  if (id === 'clap') return random() < 0.5 ? 'cheer' : null;
  return null;
}

const RADIUS = 1.3;
const AHEAD = 1; // 円の少し先を目標にし、歩きながら曲がる
const STALLED = 2;
const SPIN_SECONDS = 0.9;
const JUMP_SECONDS = 0.55;
const JUMP_HEIGHT = 0.42;
const turn = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function createTricks({ durationOf }) {
  let move = null; // circle、spin、jump のどれか
  let emote = null;
  let answer = null;
  let cooldown = 0;

  function play(id) {
    const duration = durationOf(id);
    if (duration) emote = { id, left: duration };
    return Boolean(duration);
  }
  function cancel() {
    move = emote = answer = null;
  }
  return {
    active: () => Boolean(move),
    cancel,
    play,
    start({ id, count }) {
      if (EMOTES.includes(id)) return play(id);
      move = { id, count, time: 0, turned: 0, stalled: 0 };
      return true;
    },
    // プレイヤーがエモートを始めたとき。少し間を置いて返す
    notice(id, random) {
      const reply = cooldown ? null : answerEmote(id, random);
      if (!reply) return;
      answer = { id: reply, wait: 0.6 };
      cooldown = 4;
    },
    // intent に重ねる値と、終わったときの発言のキー { patch, say }
    update(dt, at, friend) {
      cooldown = Math.max(0, cooldown - dt);
      if (answer && (answer.wait -= dt) <= 0) {
        play(answer.id);
        answer = null;
      }
      if (emote && (emote.left -= dt) <= 0) emote = null;
      const patch = emote ? { emote: emote.id } : {};
      if (!move) return { patch };
      move.time += dt;
      if (move.id === 'spin') {
        const left = SPIN_SECONDS * move.count - move.time;
        if (left <= 0) move = null;
        return { patch: { ...patch, goal: null, face: null, turn: (Math.PI * 2 * Math.min(dt, dt + left)) / SPIN_SECONDS } };
      }
      if (move.id === 'jump') {
        const done = move.time >= JUMP_SECONDS * move.count;
        const t = (move.time % JUMP_SECONDS) / JUMP_SECONDS;
        if (done) move = null;
        return { patch: { ...patch, goal: null, lift: done ? 0 : 4 * JUMP_HEIGHT * t * (1 - t) } };
      }
      const angle = Math.atan2(at.x - friend.x, at.z - friend.z);
      const step = move.angle === undefined ? 0 : turn(move.angle, angle);
      move.angle = angle;
      move.turned += step;
      move.stalled = step > 1e-3 ? 0 : move.stalled + dt;
      const finished = move.turned >= Math.PI * 2 * move.count - 0.15;
      if (finished || move.stalled > STALLED) {
        move = null;
        return { patch, say: finished ? 'circled' : 'circleBlocked' };
      }
      const next = angle + AHEAD;
      return {
        patch: {
          ...patch,
          goal: { x: friend.x + Math.sin(next) * RADIUS, z: friend.z + Math.cos(next) * RADIUS },
          reach: 0.2,
          run: move.count > 1,
          rescue: false
        }
      };
    }
  };
}
