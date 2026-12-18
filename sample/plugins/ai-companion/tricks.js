// 頼まれた動き（一周する、回る、跳ねる、エモート）と、プレイヤーのエモートへの返事。
// 動きは intent（body.js）に重ねる値として返す
import { JUMP_SECONDS } from 'metaroom/player/movement.js';
import { clearLine, isFree } from './path.js';
const TRICKS = [
  ['wander', /うろうろ|ウロウロ|ぶらぶら|ブラブラ|(適当|てきとう|テキトー|テキトウ|自由|好き)に.{0,6}(歩|ある|動|うご)|\b(wander|roam)\b/i],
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
const HOP_SECONDS = JUMP_SECONDS + 0.15; // 着地してから次に跳ぶまで少し空ける
const turn = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export function createTricks({ durationOf, random = Math.random }) {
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
    roaming: () => Boolean(move?.quiet),
    busy: () => Boolean(move||emote),
    cancel,
    play,
    // quiet は自分から歩き回るとき。終わっても発言しない。origin は歩き回る中心
    start({ id, count=1, seconds=10, quiet=false, origin=null, radius=2.8 }) {
      if (EMOTES.includes(id)) return play(id);
      if(!['circle','spin','jump','wander'].includes(id))return false;
      move = { id, count, seconds:Math.max(3,Math.min(30,seconds)), time: 0, turned: 0, stalled: 0, quiet, radius, origin: origin && { x: origin.x, z: origin.z } };
      return true;
    },
    // プレイヤーがエモートを始めたとき。少し間を置いて返す
    notice(id, random) {
      const reply = cooldown || move || emote ? null : answerEmote(id, random);
      if (!reply) return false;
      answer = { id: reply, wait: 0.6 };
      cooldown = 4;
      return true;
    },
    // intent に重ねる値と、終わったときの発言のキー { patch, say }
    update(dt, at, friend, world=null) {
      cooldown = Math.max(0, cooldown - dt);
      if (answer && (answer.wait -= dt) <= 0) {
        play(answer.id);
        answer = null;
      }
      if (emote && (emote.left -= dt) <= 0) emote = null;
      const patch = emote ? { emote: emote.id } : {};
      if (!move) return { patch };
      move.time += dt;
      if(move.id==='wander'){
        const end=say=>{const quiet=move.quiet;move=null;return {patch:{...patch,goal:null},say:quiet?null:say};};
        if(move.time>=move.seconds)return end('wanderDone');
        if(!world)return end('wanderBlocked');
        move.origin??={x:at.x,z:at.z};
        const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
        // 着いたら少し立ち止まってから次へ向かう
        if(move.goal&&dist(at,move.goal)<.3&&move.rest===undefined)move.rest=.6+random()*1.6;
        if(move.rest!==undefined&&(move.rest-=dt)>0)return {patch:{...patch,goal:null,face:null}};
        if(!move.goal||move.rest!==undefined||move.time-move.chosen>3.5){
          move.rest=undefined;
          const boxes=world.boxes(),bounds=world.bounds;
          move.goal=null;move.chosen=move.time;
          for(let i=0;i<16;i++){
            const angle=random()*Math.PI*2,r=1+random()*(move.radius-1);
            // 範囲を決めないときは、エリアの中から行き先を選ぶ
            const goal=Number.isFinite(move.radius)?{x:move.origin.x+Math.sin(angle)*r,z:move.origin.z+Math.cos(angle)*r}:{x:bounds.minX+.25+random()*(bounds.maxX-bounds.minX-.5),z:bounds.minZ+.25+random()*(bounds.maxZ-bounds.minZ-.5)};
            if(dist(at,goal)<.7||goal.x<bounds.minX+.25||goal.x>bounds.maxX-.25||goal.z<bounds.minZ+.25||goal.z>bounds.maxZ-.25||dist(goal,friend)<.65)continue;
            if(isFree(goal,boxes,.25)&&(!(move.radius<=3)||clearLine(at,goal,boxes,.22))){move.goal=goal;break;}
          }
          if(!move.goal)return end('wanderBlocked');
        }
        return {patch:{...patch,goal:move.goal,reach:.22,run:false,rescue:false,face:null}};
      }
      if (move.id === 'spin') {
        const left = SPIN_SECONDS * move.count - move.time;
        if (left <= 0) move = null;
        return { patch: { ...patch, goal: null, face: null, turn: (Math.PI * 2 * Math.min(dt, dt + left)) / SPIN_SECONDS } };
      }
      if (move.id === 'jump') {
        // 跳ぶ動きそのものは、プレイヤーと同じ createMovement が行う
        const hops = Math.floor(move.time / HOP_SECONDS);
        const jump = hops < move.count && hops !== move.hops;
        move.hops = hops;
        if (hops >= move.count) move = null;
        return { patch: { ...patch, goal: null, jump } };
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
