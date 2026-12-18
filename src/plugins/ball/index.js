import * as THREE from 'three';

export default function ball({ group, area, spawn, bounds, colliders = () => [], radius = 0.23 }) {
  return {
    id: 'ball',
    requires: ['portal'],
    setup(context) {
      const portal = context.plugin('portal');
      const actor = context.player.group;
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 12), new THREE.MeshStandardMaterial({ color: 0xf1a54b, roughness: 0.65 }));
      group.add(mesh);
      mesh.position.set(spawn.x, radius, spawn.z);
      const velocity = new THREE.Vector3();
      let held = false;
      const active = () => portal.area() === area;
      const forward = () => new THREE.Vector3(Math.sin(actor.rotation.y), 0, Math.cos(actor.rotation.y));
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
            run() {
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
      context.menu.add('tools', () => [{ label: 'Reset ball', visible: active, run: reset }]);
      function blocked(x, z) {
        return x < bounds.minX + radius || x > bounds.maxX - radius ||
          z < bounds.minZ + radius || z > bounds.maxZ - radius ||
          colliders().some(c => x + radius > c.minX && x - radius < c.maxX && z + radius > c.minZ && z - radius < c.maxZ);
      }
      context.hooks.on('frame', dt => {
        if (!active()) {
          if (held) reset();
          return;
        }
        if (held) {
          mesh.position.copy(actor.position).addScaledVector(forward(), 0.65);
          mesh.position.y += 1;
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
      });
      context.onDispose(() => {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
      });
      return { reset };
    }
  };
}
