import * as THREE from 'three';
import { clampHeldAim, heldDirection } from '../../avatar/held.js';
import { KICK_CONTACT } from '../../avatar/pose.js';
import { resolveSphere } from '../../player/collision.js';

const worlds = new WeakMap();

// storage: where the ball is kept, { x, y?, z } (y is the height of its underside). It returns there when put back.
// colliders(): shapes the ball bounces off (player/collision.js); ones without a height are endless walls.
export default function ball({ group, area, storage, bounds, colliders = () => [], radius = 0.23, id = 'ball', label = 'ボール', bounceSound = 'audio/ball-bounce', restitution = 0.65, friction = 2, color = '#f5b65d' }) {
  return {
    id,
    requires: ['portal'],
    optional: ['multiplayer', 'audio'],
    setup(context) {
      const portal = context.plugin('portal');
      const actor = context.player.group;
      const hands = context.player.handItems;
      const mp = context.plugin('multiplayer', { optional: true });
      const key = id + '.' + area;
      let owns = false;
      let busy = false;
      let renewTime = 0;
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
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
      let kickTime = 0;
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
      const active = () => portal.area() === area;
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
      context.shared.define(key, {
        lock: true,
        read: () => [...mesh.position.toArray(), ...velocity.toArray(), stored ? 1 : 0],
        validate: v => Array.isArray(v) && v.length === 7 && (v[6] === 0 || v[6] === 1) && v.every(Number.isFinite) &&
          v[0] >= bounds.minX && v[0] <= bounds.maxX && v[2] >= bounds.minZ && v[2] <= bounds.maxZ &&
          v[1] >= 0 && v[1] <= 20 && v.slice(3, 6).every(n => Math.abs(n) <= 30),
        apply: v => { remoteTarget.fromArray(v); received = true; if (!owns) { velocity.fromArray(v, 3); stored = v[6] === 1; } },
        equal: (a,b) => a?.length === b?.length && a.every((n,i) => Math.abs(n-b[i]) < 0.005)
      });
      function reset() {
        held = false;
        hands.release(id);
        throwTime = 0;
        throwPhase = 0;
        kickTime = 0;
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
      context.hooks.filter('input:primary-start', (handled, event) => {
        // A touch on the room turns the view; touch players throw with the action button.
        if (handled || event?.pointerType === 'touch' || !active() || !held) return handled;
        startThrow();
        return true;
      });
      context.register('interactable', id, {
        action() {
          if (!active() || !hands.available(id)) return null;
          return {
            target: mesh.position,
            name: label,
            verb: held ? '投げる' : '拾う',
            reach: 1.6,
            async run() {
              if (!hands.claim(id)) return;
              if (!(await acquire())) { hands.release(id); return; }
              if (!active()) { hands.release(id); await release(); return; }
              if (held) {
                startThrow();
              } else {
                stored = false;
                held = true;
                kickTime = 0;
                kickPhase = 0;
                velocity.set(0, 0, 0);
              }
            }
          };
        }
      });
      context.register('interactable', id + '.controls', { action: () => [
        { label: '蹴る：' + label, visible: () => active() && !held && actor.position.distanceTo(mesh.position) < 1.8, run: async () => {
          if (kickPhase || !(await acquire()) || kickPhase || held) return;
          if (!active() || actor.position.distanceTo(mesh.position) >= 1.8) { await release(); return; }
          // The ball leaves when the foot reaches it.
          kickPhase = .001;
          kickTime = kickDuration * KICK_CONTACT;
        }},
        { label: 'パス：' + label, visible: () => active() && held, run: () => {
          startThrow(4, 1.5);
        }},
        { label: '返す：' + label, visible: active, run: async () => { if (await acquire()) { reset(); await release(); } } }
      ].filter(item => item.visible()).map(item => ({
        target: mesh.position, reach: 1.8, name: label, verb: item.label, run: item.run
      })) });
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
      context.hooks.on('frame', dt => {
        if (throwPhase) { throwPhase += dt / throwDuration; if (throwPhase >= 1) throwPhase = 0; }
        if (kickPhase) { kickPhase += dt / kickDuration; if (kickPhase >= 1) kickPhase = 0; }
        soundClock = Math.max(0, soundClock - dt);
        const targetBlend = active() && held ? (throwTime > 0 ? .55 : 1) : 0;
        holdBlend = THREE.MathUtils.lerp(holdBlend, targetBlend, 1 - Math.exp(-12 * dt));
        if (!active()) {
          kickTime = 0;
          if (held || owns) { reset(); if (!busy) { busy = true; void release().finally(() => { busy = false; }); } }
          return;
        }
        if (!allowed()) {
          kickTime = 0;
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
        if (kickTime > 0) {
          kickTime = Math.max(0, kickTime - dt);
          if (kickTime === 0) {
            stored = false;
            velocity.copy(forward().multiplyScalar(8));
            velocity.y = 1.8;
          }
        }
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
        if (owns && !busy && !kickTime && landed && velocity.length() < 0.05) {
          velocity.set(0,0,0);
          busy = true;
          void release().finally(() => { busy = false; });
        }
      });
      context.onDispose(() => {
        hands.release(id);
        if (owns) mp.locks.release(key);
        peers.delete(body);
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
        texture.dispose();
      });
      return { reset };
    }
  };
}
