import * as THREE from 'three';
import { KICK_CONTACT, kickReach } from '../../avatar/pose.js';
import { dampHeading, wrapAngle } from '../../util.js';
import { Ball } from './ball.js';
import { BallView } from './ball-view.js';

export { Ball, BallView };

const THROW_SECONDS = 0.62;
const RELEASE_PHASE = 0.56; // 投げる動作のうち、手を離す時点
const KICK_SECONDS = 0.6;

// ボールを1つ置く。共有する規則は ball.js、見た目は ball-view.js。ここは自分の操作と体の動きだけを扱う。
// storage: where the ball is kept, { x, y?, z } (y is the height of its underside). It returns there when put back.
// colliders(): shapes the ball bounces off (physics/collision.js); ones without a height are endless walls.
export default function ballPlugin({ group, room, storage, bounds, colliders = () => [], radius = 0.23, id = 'ball', label = 'ボール', bounceSound = 'audio/ball-bounce', restitution = 0.65, friction = 2, color = '#f5b65d' }) {
  return {
    id,
    requires: ['portal'],
    optional: ['multiplayer', 'audio'],
    hooks: ['ball:bounce'],
    setup(context) {
      const { entities } = context;
      const portal = context.plugin('portal');
      const actor = context.player.group;
      const hands = context.player.handItems;
      const rest = { x: storage.x, y: radius + (storage.y ?? 0), z: storage.z };
      const ball = new Ball({ storage: rest, radius, bounce: restitution, friction, colliders, bounds });
      const view = new BallView(ball, {
        color,
        onBounce(position, speed) {
          context.hooks.emit('ball:bounce', { id, position, speed });
          context.plugin('audio', { optional: true })?.playSfx(bounceSound, { at: position, gain: Math.min(1, speed / 6) });
        }
      });
      entities.place(id, ball, { position: rest, view, parent: group, prompts: false });

      const active = () => portal.room() === room;
      const held = () => ball.heldBy === entities.selfId;
      let holdBlend = 0;
      let throwPhase = 0;
      let throwTime = 0;
      let kick = null; // { yaw, time, hit } from the approach until the leg is back
      let kickPhase = 0;
      let busy = false;
      async function perform(name, value) {
        if (busy) return false;
        busy = true;
        try { return (await entities.perform(ball, name, value)).ok; }
        finally { busy = false; }
      }
      context.hooks.filter('player:pose-context', pose => ({ ...pose, heldRight: Math.max(pose.heldRight ?? 0, holdBlend), ballThrow: Math.max(pose.ballThrow ?? 0, throwPhase), ballKick: Math.max(pose.ballKick ?? 0, kickPhase) }));
      context.hooks.filter('multiplayer:action', action => ({ ...action, ballHold: Math.max(action.ballHold ?? 0, holdBlend), ballThrow: Math.max(action.ballThrow ?? 0, throwPhase), ballKick: Math.max(action.ballKick ?? 0, kickPhase) }));
      context.hooks.filter('player:remote-pose-context', (pose, action) => ({ ...pose, heldRight: Math.max(pose.heldRight ?? 0, THREE.MathUtils.clamp(Number(action.ballHold) || 0, 0, 1)), ballThrow: THREE.MathUtils.clamp(Number(action.ballThrow) || 0, 0, 1), ballKick: THREE.MathUtils.clamp(Number(action.ballKick) || 0, 0, 1) }));
      context.hooks.filter('multiplayer:receive-action', (action, raw) => ({
        ...action,
        ballHold: Number.isFinite(raw.ballHold) ? THREE.MathUtils.clamp(raw.ballHold, 0, 1) : 0,
        ballThrow: Number.isFinite(raw.ballThrow) ? THREE.MathUtils.clamp(raw.ballThrow, 0, 1) : 0,
        ballKick: Number.isFinite(raw.ballKick) ? THREE.MathUtils.clamp(raw.ballKick, 0, 1) : 0
      }));
      // Where to stand so that the right foot meets the ball.
      const footSide = 0.07;
      // Picked up when close, kicked (walking up to it) from farther away.
      const pickReach = 0.9;
      const kickRange = 3;
      const ballDistance = () => Math.hypot(view.position.x - actor.position.x, view.position.z - actor.position.z);
      const standDistance = () => kickReach(context.player.hipY?.(), context.player.avatar?.height) + radius * 0.85;
      const footCanReach = () => Math.abs(view.position.y - radius - actor.position.y) < 0.3;
      const canKick = () => active() && !ball.heldBy && !kick && footCanReach() && !context.player.sitState?.active &&
        !context.player.movement?.isProne() && !context.player.movement?.jump.active && ballDistance() < kickRange;
      function startKick() {
        const toBall = Math.atan2(view.position.x - actor.position.x, view.position.z - actor.position.z);
        // Keep the player's aim when the ball is roughly ahead; otherwise turn to the ball.
        const angle = Math.abs(wrapAngle(toBall - actor.rotation.y));
        const ahead = angle < 0.6 && ballDistance() * Math.sin(angle) < 0.6;
        kick = { yaw: ahead ? actor.rotation.y : toBall, time: 0, hit: false };
      }
      function cancelKick() {
        kick = null;
        kickPhase = 0;
      }
      const standOffset = () => {
        const sin = Math.sin(kick.yaw);
        const cos = Math.cos(kick.yaw);
        const distance = standDistance();
        return {
          x: view.position.x - sin * distance + cos * footSide - actor.position.x,
          z: view.position.z - cos * distance - sin * footSide - actor.position.z
        };
      };
      // Walk up to the ball, then stand still while the leg swings.
      context.register('movement', id + '.kick', {
        active: () => kick !== null,
        update(dt) {
          actor.rotation.y = dampHeading(actor.rotation.y, kick.yaw, dt, 14);
          if (kickPhase) return false;
          kick.time += dt;
          const offset = standOffset();
          const distance = Math.hypot(offset.x, offset.z);
          const step = Math.min(distance, 2.6 * dt);
          if (distance > 0.001) {
            actor.position.x += offset.x / distance * step;
            actor.position.z += offset.z / distance * step;
            context.player.movement?.resolveCollisions(actor.position, actor.position.y);
          }
          const left = standOffset();
          if (Math.hypot(left.x, left.z) < 0.05 && Math.abs(wrapAngle(kick.yaw - actor.rotation.y)) < 0.15) {
            kickPhase = .001;
            return false;
          }
          if (kick.time > 2) { cancelKick(); return false; }
          if (distance <= 0.05) return false;
          context.player.gait?.advance(dt, step / dt);
          return true;
        }
      });
      // The ball leaves only if the foot really reaches it; a ball that rolled away is missed.
      function hitBall() {
        kick.hit = true;
        const left = standOffset();
        if (!footCanReach() || Math.hypot(left.x, left.z) > 0.25) return;
        void perform('kick', { yaw: kick.yaw, speed: 8, lift: 1.8 });
      }
      function startThrow() {
        if (!active() || !held() || throwPhase) return;
        throwPhase = 0.001;
        throwTime = THROW_SECONDS * RELEASE_PHASE;
      }
      context.hooks.filter('input:primary-start', (handled, event) => {
        // A touch on the room turns the view; touch players throw with the action button.
        if (handled || event?.pointerType === 'touch' || !active() || !held()) return handled;
        startThrow();
        return true;
      });
      context.hooks.filter('input:hover', (state, at) => (at && state !== 'press' && active() && held() ? 'busy' : state));
      async function pickUp() {
        if (!hands.claim(id)) return;
        cancelKick();
        if (!(await perform('pickUp'))) hands.release(id);
      }
      const reset = () => { cancelKick(); return perform('putBack'); };
      const atStorage = () => Math.hypot(storage.x - actor.position.x, storage.z - actor.position.z) < 1.3;
      // One action at a time, chosen by the situation.
      function currentAction() {
        if (held()) return atStorage() ? ['返す', reset] : ['投げる', startThrow];
        if (ball.heldBy) return null;
        const free = hands.available(id);
        if (canKick() && (!free || ballDistance() >= pickReach)) return ['蹴る', startKick, kickRange];
        return free ? ['拾う', pickUp] : null;
      }
      context.register('interactable', id, {
        action() {
          const current = active() && !kick ? currentAction() : null;
          if (!current) return null;
          const [verb, run, reach = 1.6] = current;
          return { target: view.position, name: label, verb, reach, run };
        }
      });
      context.hooks.on('frame', (dt) => {
        if (throwPhase) { throwPhase += dt / THROW_SECONDS; if (throwPhase >= 1) throwPhase = 0; }
        if (kickPhase) { kickPhase += dt / KICK_SECONDS; if (kickPhase >= 1) cancelKick(); }
        const target = active() && held() ? (throwTime > 0 ? 0.55 : 1) : 0;
        holdBlend = THREE.MathUtils.lerp(holdBlend, target, 1 - Math.exp(-12 * dt));
        if (holdBlend < 0.001) holdBlend = 0;
        // 競合に負けた場合や参加・退出の後も、手の空きを実際の持ち主に合わせる
        if (held()) hands.claim(id);
        else if (!busy) { hands.release(id); throwTime = 0; }
        if (!active()) {
          cancelKick();
          if (held()) void reset();
          return;
        }
        if (kick && !kick.hit && kickPhase >= KICK_CONTACT) hitBall();
        if (throwTime > 0) {
          throwTime = Math.max(0, throwTime - dt);
          if (throwTime === 0) void perform('throw');
        }
      }, { active: () => held() || busy || kick !== null || throwPhase > 0 || holdBlend > 0 });
      context.onDispose(() => hands.release(id));
      // For characters other than the player (the AI companion): is the ball free, and send it off toward yaw.
      const loose = () => active() && !ball.stored && !ball.heldBy && !kick;
      async function strike(yaw, speed, lift = 1.2) {
        return loose() && perform('kick', { yaw, speed, lift });
      }
      return { reset, radius, position: view.position, get velocity() { return ball.velocity; }, loose, strike };
    }
  };
}
