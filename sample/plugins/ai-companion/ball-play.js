// プレイヤーとのボールの蹴り合い。転がっているボールを追い、相手に向けて蹴り返す。
// 動きは intent（body.js）に重ねる値として返す
import { KICK_CONTACT, kickReach } from 'metaroom/avatar/pose.js';
import { wrapAngle } from 'metaroom/util.js';

const NEAR = 12; // 仲間と相手からこの距離（m）までのボールで遊ぶ
const CHASE_SECONDS = 12; // 追いつけなければやめる
const WAIT_SECONDS = 15; // 蹴った後、相手が蹴るのを待つ時間
const LAUNCH = 1.5; // 速さ（m/s）がこれだけ急に増えたら、誰かが蹴るか投げたとみなす
const FOOT_SIDE = 0.07;
const KICK_SECONDS = 0.6;
const REACH = 0.15; // 経路探索の格子（0.2 m）で必ず届く近さ
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const speedOf = (ball) => Math.hypot(ball.velocity.x, ball.velocity.z);
const low = (ball) => ball.position.y - ball.radius < 0.3;
// 相手の手前で止まるくらいの速さ
export const passSpeed = (distance) => Math.max(2.5, Math.min(8, distance * 1.1));

export function createBallPlay() {
  const speeds = new Map();
  let play = null; // { ball, state: chase | kick | wait, time, phase, struck, yaw }
  let mute = 0; // 自分の蹴りを、相手の蹴りと取り違えない時間

  const start = (ball) => { play = { ball, state: 'chase', time: 0, phase: 0, struck: false, yaw: 0 }; };
  // 相手の方へ蹴るために立つ位置。右足がボールに当たる
  function spot({ ball, yaw }, height) {
    const reach = kickReach(height / 2, height) + ball.radius * 0.85;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    return { x: ball.position.x - sin * reach + cos * FOOT_SIDE, z: ball.position.z - cos * reach - sin * FOOT_SIDE };
  }
  // ボールを踏まないよう、行き先との間にボールがあれば横を回る
  function around(ball, from, goal) {
    const dx = goal.x - from.x, dz = goal.z - from.z;
    const length = Math.hypot(dx, dz);
    const bx = ball.position.x - from.x, bz = ball.position.z - from.z;
    const along = (bx * dx + bz * dz) / length;
    const side = (bx * dz - bz * dx) / length;
    if (along <= 0 || along >= length || Math.abs(side) > ball.radius + 0.15) return goal;
    const out = (side > 0 ? -1 : 1) * (ball.radius + 0.6);
    return { x: ball.position.x + dz / length * out, z: ball.position.z - dx / length * out };
  }
  return {
    active: () => play !== null,
    cancel() { play = null; },
    // 近くに転がっているボールで、自分から遊び始める
    invite(balls, at, friend) {
      const ball = balls.find((b) => b.loose() && low(b) && flat(b.position, at) < NEAR && flat(b.position, friend) < NEAR);
      if (ball) start(ball);
      return Boolean(ball);
    },
    // 重ねる値を返す。遊んでいなければ null。self は { position, heading, height }
    update(dt, { balls, self, friend, enabled = true }) {
      mute = Math.max(0, mute - dt);
      let launched = null;
      for (const ball of balls) {
        const speed = ball.loose() ? speedOf(ball) : 0;
        if (speed - (speeds.get(ball) ?? speed) > LAUNCH && !mute) launched = ball;
        speeds.set(ball, speed);
      }
      if (!enabled) { play = null; return null; }
      if (launched && play?.state !== 'kick' && flat(launched.position, self.position) < NEAR) start(launched);
      if (!play) return null;
      const { ball } = play;
      play.time += dt;
      const still = { goal: null, face: ball.position, run: false, rescue: false };
      if (play.state === 'wait') {
        if (play.time > WAIT_SECONDS || flat(friend, self.position) > NEAR) { play = null; return null; }
        return still;
      }
      if (play.state === 'kick') {
        play.phase += dt / KICK_SECONDS;
        if (!play.struck && play.phase >= KICK_CONTACT) {
          play.struck = true;
          if (ball.loose() && low(ball) && flat(spot(play, self.height), self.position) < 0.3) {
            mute = 0.6;
            void ball.strike(play.yaw, passSpeed(flat(ball.position, friend)));
          }
        }
        const kick = Math.min(1, play.phase);
        if (play.phase >= 1) {
          // 当たらなかったとき、ほかの人がボールを使っていたときは、もう一度追う
          if (speedOf(ball) > 0.5) Object.assign(play, { state: 'wait', time: 0 });
          else start(ball);
        }
        return { ...still, face: null, ballKick: kick >= 1 ? 0 : kick };
      }
      if (!ball.loose() || flat(friend, ball.position) > NEAR * 1.5 || play.time > CHASE_SECONDS) { play = null; return null; }
      // 速く転がっている間と、手の高さにある間は待つ
      if (speedOf(ball) > 3 || !low(ball)) return still;
      play.yaw = Math.atan2(friend.x - ball.position.x, friend.z - ball.position.z);
      const goal = spot(play, self.height);
      const gap = flat(goal, self.position);
      if (gap > REACH + 0.02) return { goal: around(ball, self.position, goal), reach: REACH, run: gap > 2, rescue: false, face: null };
      const rest = wrapAngle(play.yaw - self.heading);
      if (Math.abs(rest) < 0.15 && speedOf(ball) < 0.6) Object.assign(play, { state: 'kick', phase: 0, struck: false });
      return { ...still, face: null, turn: rest * Math.min(1, dt * 10) };
    }
  };
}
