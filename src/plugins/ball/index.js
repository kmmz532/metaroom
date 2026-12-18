import * as THREE from 'three';

export default function ball({ group, area, spawn, bounds, colliders = () => [], radius = 0.23, id = 'ball', label = 'Ball', bounceSound = 'audio/ball-bounce' }) {
  return {
    id,
    requires: ['portal'],
    optional: ['multiplayer', 'audio'],
    setup(context) {
      const portal = context.plugin('portal');
      const actor = context.player.group;
      const mp = context.plugin('multiplayer', { optional: true });
      const key = id + '.' + area;
      let owns = false;
      let busy = false;
      let renewTime = 0;
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#f5b65d';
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
      mesh.position.set(spawn.x, radius, spawn.z);
      const velocity = new THREE.Vector3();
      const remoteTarget = mesh.position.clone();
      let soundClock = 0;
      let received = false;
      let held = false;
      const active = () => portal.area() === area;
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
        read: () => [...mesh.position.toArray(), ...velocity.toArray()],
        validate: v => Array.isArray(v) && v.length === 6 && v.every(Number.isFinite) &&
          v[0] >= bounds.minX && v[0] <= bounds.maxX && v[2] >= bounds.minZ && v[2] <= bounds.maxZ &&
          v[1] >= 0 && v[1] <= 20 && v.slice(3).every(n => Math.abs(n) <= 30),
        apply: v => { remoteTarget.fromArray(v); received = true; if (!owns) velocity.fromArray(v, 3); },
        equal: (a,b) => a?.length === b?.length && a.every((n,i) => Math.abs(n-b[i]) < 0.005)
      });
      function reset() {
        held = false;
        velocity.set(0, 0, 0);
        mesh.position.set(spawn.x, radius, spawn.z);
      }
      context.register('interactable', id, {
        action() {
          if (!active()) return null;
          return {
            target: mesh.position,
            name: label,
            verb: held ? 'Throw' : 'Pick up',
            reach: 1.6,
            async run() {
              if (!(await acquire())) return;
              if (!active()) { await release(); return; }
              if (held) {
                held = false;
                velocity.copy(forward().multiplyScalar(6));
                velocity.y = 3.8;
              } else {
                held = true;
                velocity.set(0, 0, 0);
              }
            }
          };
        }
      });
      context.menu.add('tools', () => [
        { label: 'Kick ' + label, visible: () => active() && !held && actor.position.distanceTo(mesh.position) < 1.8, run: async () => {
          if (!(await acquire())) return;
          if (!active() || actor.position.distanceTo(mesh.position) >= 1.8) { await release(); return; }
          velocity.copy(forward().multiplyScalar(8));
          velocity.y = 1.8;
        }},
        { label: 'Pass ' + label, visible: () => active() && held, run: () => {
          held = false;
          velocity.copy(forward().multiplyScalar(4));
          velocity.y = 1.5;
        }},
        { label: 'Reset ' + label, visible: active, run: async () => { if (await acquire()) { reset(); await release(); } } }
      ]);
      function blocked(x, z) {
        return x < bounds.minX + radius || x > bounds.maxX - radius ||
          z < bounds.minZ + radius || z > bounds.maxZ - radius ||
          colliders().some(c => x + radius > c.minX && x - radius < c.maxX && z + radius > c.minZ && z - radius < c.maxZ);
      }
      context.hooks.on('frame', dt => {
        soundClock = Math.max(0, soundClock - dt);
        if (!active()) {
          if (held || owns) { reset(); if (!busy) { busy = true; void release().finally(() => { busy = false; }); } }
          return;
        }
        if (!allowed()) {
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
        if (held) {
          mesh.position.copy(actor.position).addScaledVector(forward(), 0.65);
          mesh.position.y += 1;
          mesh.position.x = THREE.MathUtils.clamp(mesh.position.x, bounds.minX + radius, bounds.maxX - radius);
          mesh.position.z = THREE.MathUtils.clamp(mesh.position.z, bounds.minZ + radius, bounds.maxZ - radius);
          return;
        }
        const steps = Math.max(1, Math.ceil(Math.min(dt, 0.1) / 0.012));
        const h = Math.min(dt, 0.1) / steps;
        for (let i = 0; i < steps; i++) {
          velocity.y -= 9.81 * h;
          const p = mesh.position;
          if (blocked(p.x + velocity.x * h, p.z)) velocity.x *= -0.65;
          else p.x += velocity.x * h;
          if (blocked(p.x, p.z + velocity.z * h)) velocity.z *= -0.65;
          else p.z += velocity.z * h;
          p.y += velocity.y * h;
          if (p.y <= radius) {
            if (velocity.y < -1.2 && soundClock === 0) {
              context.hooks.emit('ball:bounce', { id, position: p.clone(), speed: -velocity.y });
              context.plugin('audio', { optional: true })?.playSfx(bounceSound, { at: p, gain: Math.min(1, -velocity.y / 6) });
              soundClock = 0.12;
            }
            p.y = radius;
            velocity.y = Math.abs(velocity.y) > 0.6 ? -velocity.y * 0.65 : 0;
            velocity.x *= Math.exp(-2 * h);
            velocity.z *= Math.exp(-2 * h);
          }
          mesh.rotation.x += velocity.z * h / radius;
          mesh.rotation.z -= velocity.x * h / radius;
        }
        if (owns && !busy && mesh.position.y <= radius && velocity.length() < 0.05) {
          velocity.set(0,0,0);
          busy = true;
          void release().finally(() => { busy = false; });
        }
      });
      context.onDispose(() => {
        if (owns) mp.locks.release(key);
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
        texture.dispose();
      });
      return { reset };
    }
  };
}
