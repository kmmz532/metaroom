import * as THREE from 'three';

export default function ball({ group, area, spawn, bounds, colliders = () => [], radius = 0.23 }) {
  return {
    id: 'ball',
    requires: ['portal'],
    optional: ['multiplayer'],
    setup(context) {
      const portal = context.plugin('portal');
      const actor = context.player.group;
      const mp = context.plugin('multiplayer', { optional: true });
      const key = 'ball.' + area;
      let owns = false;
      let busy = false;
      let renewTime = 0;
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 12), new THREE.MeshStandardMaterial({ color: 0xf1a54b, roughness: 0.65 }));
      group.add(mesh);
      mesh.position.set(spawn.x, radius, spawn.z);
      const velocity = new THREE.Vector3();
      let held = false;
      const active = () => portal.area() === area;
      const forward = () => new THREE.Vector3(Math.sin(actor.rotation.y), 0, Math.cos(actor.rotation.y));
      const online = () => mp?.isConnected() === true;
      const allowed = () => !online() || owns;
      async function acquire() {
        if (allowed()) return true;
        if (busy) return false;
        busy = true;
        try { owns = await mp.locks.acquire(key); return owns; }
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
        apply: v => { mesh.position.fromArray(v); velocity.fromArray(v, 3); },
        equal: (a,b) => a?.length === b?.length && a.every((n,i) => Math.abs(n-b[i]) < 0.005)
      });
      function reset() {
        held = false;
        velocity.set(0, 0, 0);
        mesh.position.set(spawn.x, radius, spawn.z);
      }
      context.register('interactable', 'ball', {
        action() {
          if (!active()) return null;
          return {
            target: mesh.position,
            name: 'Ball',
            verb: held ? 'Throw' : 'Pick up',
            reach: 1.6,
            async run() {
              if (!(await acquire()) || !active()) return;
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
      context.menu.add('tools', () => [{ label: 'Reset ball', visible: active, run: async () => { if (await acquire()) { reset(); await release(); } } }]);
      function blocked(x, z) {
        return x < bounds.minX + radius || x > bounds.maxX - radius ||
          z < bounds.minZ + radius || z > bounds.maxZ - radius ||
          colliders().some(c => x + radius > c.minX && x - radius < c.maxX && z + radius > c.minZ && z - radius < c.maxZ);
      }
      context.hooks.on('frame', dt => {
        if (!active()) {
          if (held) { reset(); void release(); }
          return;
        }
        if (!allowed()) return;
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
      });
      return { reset };
    }
  };
}
