import * as THREE from 'three';
import { clampHeldAim, heldDirection } from '../../avatar/held.js';
import { KICK_CONTACT, kickReach } from '../../avatar/pose.js';
import { resolveSphere } from '../../physics/collision.js';
import { dampHeading, wrapAngle } from '../../util.js';

const worlds = new WeakMap();

// storage: where the ball is kept, { x, y?, z } (y is the height of its underside). It returns there when put back.
// colliders(): shapes the ball bounces off (physics/collision.js); ones without a height are endless walls.
export default function ball({ group, room, storage, bounds, colliders = () => [], radius = 0.23, id = 'ball', label = 'ボール', bounceSound = 'audio/ball-bounce', restitution = 0.65, friction = 2, color = '#f5b65d' }) {
  return {
    id,
    requires: ['portal'],
    optional: ['multiplayer', 'audio'],
    setup(context) {
      const portal = context.plugin('portal');
      const actor = context.player.group;
      const hands = context.player.handItems;
      const mp = context.plugin('multiplayer', { optional: true });
      const key = id + '.' + room;
      let owns = false;
      let busy = false;
      let renewTime = 0;
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 256;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 512, 256);
      ctx.strokeStyle = '#513b30';
      ctx.lineWidth = 5;
      for (const x of [0, 128, 256, 384, 512]) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.bezierCurveTo(x + 48, 80, x - 48, 176, x, 256);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(0, 128);
      ctx.lineTo(512, 128);
      ctx.stroke();
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 12), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.65 }));
      group.add(mesh);
      const toStorage = () => mesh.position.set(storage.x, radius + (storage.y ?? 0), storage.z);
      toStorage();
      const velocity = new THREE.Vector3();
      const remoteTarget = mesh.position.clone();
      let soundClock = 0;
      let received = false;
      let held = false;
      let holdBlend = 0;
      let throwTime = 0;
      let throwPhase = 0;
      const throwDuration = .62;
      const releasePhase = .56;
      let kick = null; // { yaw, time, hit } from the approach until the leg is back
      let kickPhase = 0;
      const kickDuration = .6;
      let throwSpeed = 0;
      let throwLift = 0;
      const handWorld = new THREE.Vector3();
      const localHand = new THREE.Vector3();
      const aimDirection = new THREE.Vector3();
      const turned = new THREE.Euler(0, 0, 0, 'YXZ');
      context.hooks.filter('player:pose-context', pose => ({ ...pose, heldRight: Math.max(pose.heldRight ?? 0, holdBlend), ballThrow: Math.max(pose.ballThrow ?? 0, throwPhase), ballKick: Math.max(pose.ballKick ?? 0, kickPhase) }));
      context.hooks.filter('multiplayer:action', action => ({ ...action, ballHold: Math.max(action.ballHold ?? 0, holdBlend), ballThrow: Math.max(action.ballThrow ?? 0, throwPhase), ballKick: Math.max(action.ballKick ?? 0, kickPhase) }));
      context.hooks.filter('player:remote-pose-context', (pose, action) => ({ ...pose, heldRight: Math.max(pose.heldRight ?? 0, THREE.MathUtils.clamp(Number(action.ballHold) || 0, 0, 1)), ballThrow: THREE.MathUtils.clamp(Number(action.ballThrow) || 0, 0, 1), ballKick: THREE.MathUtils.clamp(Number(action.ballKick) || 0, 0, 1) }));
      context.hooks.filter('multiplayer:receive-action', (action, raw) => ({
        ...action,
        ballHold: Number.isFinite(raw.ballHold) ? THREE.MathUtils.clamp(raw.ballHold, 0, 1) : 0,
        ballThrow: Number.isFinite(raw.ballThrow) ? THREE.MathUtils.clamp(raw.ballThrow, 0, 1) : 0,
        ballKick: Number.isFinite(raw.ballKick) ? THREE.MathUtils.clamp(raw.ballKick, 0, 1) : 0
      }));
      let stored = true;
      const active = () => portal.room() === room;
      const loose = () => active() && !stored && !held && !kick;
      const peers = worlds.get(group) ?? new Set();
      worlds.set(group, peers);
      const body = { mesh, radius, velocity, movable: () => allowed() && !held && !stored && !busy, claim: () => !held && !stored && !busy && !allowed() ? acquire() : Promise.resolve(false) };
      peers.add(body);
      function collide() {
        if (stored || held) return;
        for (const other of peers) {
          if (other === body) continue;
          const normal = mesh.position.clone().sub(other.mesh.position);
          const distance = normal.length();
          const minimum = radius + other.radius;
          if (distance >= minimum || distance < 0.00001) continue;
          normal.divideScalar(distance);
          const movable = other.movable();
          // Never mutate a body owned by another participant.
          const penetration = minimum - distance;
          mesh.position.addScaledVector(normal, penetration * (movable ? 0.5 : 1));
          mesh.position.x = THREE.MathUtils.clamp(mesh.position.x, bounds.minX + radius, bounds.maxX - radius);
          mesh.position.z = THREE.MathUtils.clamp(mesh.position.z, bounds.minZ + radius, bounds.maxZ - radius);
          if (movable) other.mesh.position.addScaledVector(normal, -penetration * 0.5);
          const speed = velocity.clone().sub(other.velocity).dot(normal);
          if (speed >= 0) continue;
          if (!movable && online()) void other.claim().catch(() => {});
          const impulse = -(1 + restitution) * speed / (movable ? 2 : 1);
          velocity.addScaledVector(normal, impulse);
          if (movable) other.velocity.addScaledVector(normal, -impulse);
        }
      }
      const forward = () => new THREE.Vector3(Math.sin(actor.rotation.y), 0, Math.cos(actor.rotation.y));
      const online = () => mp?.isConnected() === true;
      const allowed = () => !online() || owns;
      async function acquire() {
        if (busy) return false;
        if (allowed()) return true;
        busy = true;
        try { owns = await mp.locks.acquire(key); if (owns && received) mesh.position.copy(remoteTarget); return owns; }
        finally { busy = false; }
      }
      async function release() {
        if (!owns) return;
        try { if (online()) await mp.flush(key); }
        finally { mp.locks.release(key); owns = false; }
      }
      context.shared.value(key, {
        lock: true,
        notifyOnEqual: true,
        get: () => [...mesh.position.toArray(), ...velocity.toArray(), stored ? 1 : 0],
        validate: v => Array.isArray(v) && v.length === 7 && (v[6] === 0 || v[6] === 1) && v.every(Number.isFinite) &&
          v[0] >= bounds.minX && v[0] <= bounds.maxX && v[2] >= bounds.minZ && v[2] <= bounds.maxZ &&
          v[1] >= 0 && v[1] <= 20 && v.slice(3, 6).every(n => Math.abs(n) <= 30),
        onChange: v => { remoteTarget.fromArray(v); received = true; if (!owns) { velocity.fromArray(v, 3); stored = v[6] === 1; } },
        equal: (a,b) => a?.length === b?.length && a.every((n,i) => Math.abs(n-b[i]) < 0.005)
      });
      function reset() {
        held = false;
        hands.release(id);
        throwTime = 0;
        throwPhase = 0;
        kick = null;
        kickPhase = 0;
        stored = true;
        velocity.set(0, 0, 0);
        toStorage();
      }
      function startThrow(speed = 6, lift = 3.8) {
        if (!active() || !held || throwPhase || !allowed()) return;
        throwPhase = .001;
        throwTime = throwDuration * releasePhase;
        throwSpeed = speed;
        throwLift = lift;
      }
      // Where to stand so that the right foot meets the ball.
      const footSide = 0.07;
      // Picked up when close, kicked (walking up to it) from farther away.
      const pickReach = 0.9;
      const kickRange = 3;
      const ballDistance = () => Math.hypot(mesh.position.x - actor.position.x, mesh.position.z - actor.position.z);
      const standDistance = () => kickReach(context.player.hipY?.(), context.player.avatar?.height) + radius * 0.85;
      const footCanReach = () => Math.abs(mesh.position.y - radius - actor.position.y) < 0.3;
      const canKick = () => active() && !held && !kick && footCanReach() && !context.player.sitState?.active &&
        !context.player.movement?.isProne() && !context.player.movement?.jump.active && ballDistance() < kickRange;
      function startKick() {
        const toBall = Math.atan2(mesh.position.x - actor.position.x, mesh.position.z - actor.position.z);
        // Keep the player's aim when the ball is roughly ahead; otherwise turn to the ball.
        const angle = Math.abs(wrapAngle(toBall - actor.rotation.y));
        const ahead = angle < 0.6 && ballDistance() * Math.sin(angle) < 0.6;
        kick = { yaw: ahead ? actor.rotation.y : toBall, time: 0, hit: false };
      }
      function cancelKick() {
        kick = null;
        kickPhase = 0;
        if (stored && !busy) { busy = true; void release().finally(() => { busy = false; }); }
      }
      const standOffset = () => {
        const sin = Math.sin(kick.yaw);
        const cos = Math.cos(kick.yaw);
        const distance = standDistance();
        return {
          x: mesh.position.x - sin * distance + cos * footSide - actor.position.x,
          z: mesh.position.z - cos * distance - sin * footSide - actor.position.z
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
        stored = false;
        velocity.set(Math.sin(kick.yaw) * 8, 1.8, Math.cos(kick.yaw) * 8);
      }
      context.hooks.filter('input:primary-start', (handled, event) => {
        // A touch on the room turns the view; touch players throw with the action button.
        if (handled || event?.pointerType === 'touch' || !active() || !held) return handled;
        startThrow();
        return true;
      });
      async function pickUp() {
        if (!hands.claim(id)) return;
        if (!(await acquire())) { hands.release(id); return; }
        if (!active()) { hands.release(id); await release(); return; }
        stored = false;
        held = true;
        kick = null;
        kickPhase = 0;
        velocity.set(0, 0, 0);
      }
      async function kickBall() {
        if (!canKick() || !(await acquire())) return;
        if (!canKick()) { if (!kick && !held) await release(); return; }
        startKick();
      }
      async function putBack() {
        if (await acquire()) { reset(); await release(); }
      }
      const atStorage = () => Math.hypot(storage.x - actor.position.x, storage.z - actor.position.z) < 1.3;
      // One action at a time, chosen by the situation.
      function currentAction() {
        if (held) return atStorage() ? ['返す', putBack] : ['投げる', () => startThrow()];
        const free = hands.available(id);
        if (canKick() && (!free || ballDistance() >= pickReach)) return ['蹴る', kickBall, kickRange];
        return free ? ['拾う', pickUp] : null;
      }
      context.register('interactable', id, {
        action() {
          const current = active() && !kick ? currentAction() : null;
          if (!current) return null;
          const [verb, run, reach = 1.6] = current;
          return { target: mesh.position, name: label, verb, reach, run };
        }
      });
      let landed = false;
      // Reflect the velocity off a surface. Gentle landings settle instead of bouncing on.
      function hit(nx, ny, nz, h) {
        const into = velocity.x * nx + velocity.y * ny + velocity.z * nz;
        if (into < 0) {
          const settles = ny > 0.7 && into > -0.6;
          const impulse = -(settles ? 1 : 1 + restitution) * into;
          velocity.x += nx * impulse;
          velocity.y += ny * impulse;
          velocity.z += nz * impulse;
          if (into < -1.2 && soundClock === 0) {
            const at = mesh.position.clone();
            context.hooks.emit('ball:bounce', { id, position: at, speed: -into });
            context.plugin('audio', { optional: true })?.playSfx(bounceSound, { at, gain: Math.min(1, -into / 6) });
            soundClock = 0.12;
          }
        }
        if (ny > 0.7) {
          landed = true;
          velocity.x *= Math.exp(-friction * h);
          velocity.z *= Math.exp(-friction * h);
        }
      }
      function touchWorld(h) {
        const p = mesh.position;
        for (const box of colliders()) {
          const normal = resolveSphere(p, radius, box);
          if (normal) hit(normal.x, normal.y, normal.z, h);
        }
        if (p.x < bounds.minX + radius) { p.x = bounds.minX + radius; hit(1, 0, 0, h); }
        if (p.x > bounds.maxX - radius) { p.x = bounds.maxX - radius; hit(-1, 0, 0, h); }
        if (p.z < bounds.minZ + radius) { p.z = bounds.minZ + radius; hit(0, 0, 1, h); }
        if (p.z > bounds.maxZ - radius) { p.z = bounds.maxZ - radius; hit(0, 0, -1, h); }
        if (p.y <= radius) { p.y = radius; hit(0, 1, 0, h); }
      }
      function needsFrame() {
        if (held || owns || busy || kick || kickPhase || throwPhase || throwTime > 0) return true;
        if (!active() || stored) return false;
        if (!allowed()) return Boolean(received && mesh.position.distanceTo(remoteTarget) > 0.01);
        return velocity.lengthSq() > 0.0025 || mesh.position.y > radius + 0.01;
      }
      context.hooks.on('frame', dt => {
        if (throwPhase) { throwPhase += dt / throwDuration; if (throwPhase >= 1) throwPhase = 0; }
        if (kickPhase) { kickPhase += dt / kickDuration; if (kickPhase >= 1) { kickPhase = 0; kick = null; } }
        soundClock = Math.max(0, soundClock - dt);
        const targetBlend = active() && held ? (throwTime > 0 ? .55 : 1) : 0;
        holdBlend = THREE.MathUtils.lerp(holdBlend, targetBlend, 1 - Math.exp(-12 * dt));
        if (!active()) {
          kick = null;
          kickPhase = 0;
          if (held || owns) { reset(); if (!busy) { busy = true; void release().finally(() => { busy = false; }); } }
          return;
        }
        if (!allowed()) {
          if (kick && !kick.hit) { kick = null; kickPhase = 0; }
          if (received) {
            const dx = remoteTarget.x - mesh.position.x;
            const dz = remoteTarget.z - mesh.position.z;
            if (mesh.position.distanceTo(remoteTarget) > 4) mesh.position.copy(remoteTarget);
            else mesh.position.lerp(remoteTarget, 1 - Math.exp(-18 * dt));
            mesh.rotation.x += dz * Math.min(1, dt * 18) / radius;
            mesh.rotation.z -= dx * Math.min(1, dt * 18) / radius;
          }
          return;
        }
        if (owns) {
          renewTime += dt;
          if (renewTime >= 0.8) { renewTime = 0; mp.locks.renew(key); }
        }
        if (kick && !kick.hit && kickPhase >= KICK_CONTACT) hitBall();
        if (stored) return;
        if (held) {
          mesh.position.copy(actor.position).addScaledVector(forward(), 0.65);
          mesh.position.y += 1;
          const pose = context.player.poseContext();
          const heldAim = clampHeldAim(pose?.heldAim);
          const hand = pose?.rig?.rightHand;
          if (hand?.isObject3D) {
            hand.getWorldPosition(handWorld);
            group.worldToLocal(localHand.copy(handWorld));
            mesh.position.copy(localHand);
          }
          mesh.position.addScaledVector(heldDirection(actor.rotation.y, heldAim, aimDirection), radius * .75);
          mesh.quaternion.setFromEuler(turned.set(-heldAim[1], actor.rotation.y + heldAim[0], heldAim[2]));
          mesh.position.y += radius * .65;
          if (throwTime > 0) {
            throwTime = Math.max(0, throwTime - dt);
            if (throwTime === 0) {
              held = false;
              hands.release(id);
              velocity.copy(forward().multiplyScalar(throwSpeed));
              velocity.y = throwLift;
            }
          }
          mesh.position.x = THREE.MathUtils.clamp(mesh.position.x, bounds.minX + radius, bounds.maxX - radius);
          mesh.position.z = THREE.MathUtils.clamp(mesh.position.z, bounds.minZ + radius, bounds.maxZ - radius);
          return;
        }
        const steps = Math.max(1, Math.ceil(Math.min(dt, 0.1) / 0.012));
        const h = Math.min(dt, 0.1) / steps;
        for (let i = 0; i < steps; i++) {
          velocity.y -= 9.81 * h;
          mesh.position.addScaledVector(velocity, h);
          landed = false;
          touchWorld(h);
          collide();
          mesh.rotation.x += velocity.z * h / radius;
          mesh.rotation.z -= velocity.x * h / radius;
        }
        if (owns && !busy && !kick && landed && velocity.length() < 0.05) {
          velocity.set(0,0,0);
          busy = true;
          void release().finally(() => { busy = false; });
        }
      }, { active: needsFrame });
      context.onDispose(() => {
        hands.release(id);
        if (owns) mp.locks.release(key);
        peers.delete(body);
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
        texture.dispose();
      });
      // For characters other than the player (the AI companion): is the ball free, and send it off toward yaw.
      async function strike(yaw, speed, lift = 1.2) {
        if (!loose() || !(await acquire()) || !loose()) return false;
        velocity.set(Math.sin(yaw) * speed, lift, Math.cos(yaw) * speed);
        return true;
      }
      return { reset, radius, position: mesh.position, velocity, loose, strike };
    }
  };
}
