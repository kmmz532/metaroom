import * as THREE from 'three';

export default function spatialPen({ group, area, bounds, key = 'spatial-pen' }) {
  return {
    id: key,
    requires: ['portal'],
    optional: ['multiplayer'],
    setup(context) {
      const portal = context.plugin('portal');
      const actor = context.player.group;
      const mp = context.plugin('multiplayer', { optional: true });
      let owns = false;
      let busy = false;
      let clock = 0;
      const colors = [0xff635c, 0x4cc9f0, 0xf9d65c, 0xffffff];
      const root = new THREE.Group();
      group.add(root);
      let strokes = [];
      let drawing = false;
      let color = 0;
      let current = null;
      const active = () => portal.area() === area;
      const validPoint = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) &&
        p[0] >= bounds.minX && p[0] <= bounds.maxX && p[2] >= bounds.minZ && p[2] <= bounds.maxZ && p[1] >= 0 && p[1] <= 5;
      function rebuild() {
        for (const line of [...root.children]) {
          root.remove(line);
          line.geometry.dispose();
          line.material.dispose();
        }
        for (const stroke of strokes) {
          const geometry = new THREE.BufferGeometry().setFromPoints(stroke.points.map(p => new THREE.Vector3(...p)));
          root.add(new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: colors[stroke.color] })));
        }
      }
      const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.24, 8), new THREE.MeshBasicMaterial({ color: colors[0] }));
      group.add(pen);
      pen.visible = false;
      async function acquire() {
        if (!mp?.isConnected() || owns) return true;
        if (busy) return false;
        busy = true;
        try { owns = await mp.locks.acquire(key); return owns; }
        finally { busy = false; }
      }
      async function finish() {
        stop();
        if (!owns) return;
        busy = true;
        try { await mp.flush(key); }
        finally { mp.locks.release(key); owns = false; busy = false; }
      }
      function stop() {
        drawing = false;
        current = null;
        pen.visible = false;
      }
      context.shared.define(key, {
        lock: true,
        read: () => strokes,
        validate: v => Array.isArray(v) && v.length <= 32 && v.every(s => s && Number.isInteger(s.color) && s.color >= 0 && s.color < colors.length && Array.isArray(s.points) && s.points.length <= 256 && s.points.every(validPoint)),
        apply: v => { stop(); strokes = structuredClone(v); rebuild(); },
        equal: (a, b) => JSON.stringify(a) === JSON.stringify(b)
      });
      context.menu.add('tools', () => [
        { label: drawing ? 'Stop drawing' : 'Start drawing', visible: active, run: async () => {
          if (drawing) await finish();
          else if (await acquire()) { drawing = true; current = null; }
        }},
        { label: 'Pen color', visible: active, run: () => { color = (color + 1) % colors.length; current = null; }},
        { label: 'Undo drawing', visible: active, run: async () => { if (await acquire()) { strokes = strokes.slice(0, -1); rebuild(); await finish(); } }},
        { label: 'Clear drawing', visible: active, run: async () => { if (await acquire()) { strokes = []; rebuild(); await finish(); } }}
      ]);
      const tip = new THREE.Vector3();
      context.hooks.on('frame', (dt, camera) => {
        if (!active()) { if (drawing) void finish(); return; }
        if (!drawing || !camera) return;
        if (owns) { clock += dt; if (clock >= 0.8) { clock = 0; mp.locks.renew(key); } }
        camera.getWorldDirection(tip);
        pen.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), tip);
        tip.multiplyScalar(0.8).add(actor.position);
        tip.y += 1.35;
        pen.position.copy(tip);
        pen.material.color.setHex(colors[color]);
        pen.visible = true;
        const p = tip.toArray().map(n => Math.round(n * 100) / 100);
        if (!validPoint(p)) return;
        const last = current?.points.at(-1);
        if (last && Math.hypot(p[0]-last[0], p[1]-last[1], p[2]-last[2]) < 0.08) return;
        if (!current || current.points.length >= 256) {
          current = { color, points: [] };
          strokes = [...strokes.slice(-31), current];
        }
        const next = { color: current.color, points: [...current.points, p] };
        strokes = [...strokes.slice(0, -1), next];
        current = next;
        rebuild();
      });
      context.onDispose(() => { strokes = []; rebuild(); root.removeFromParent(); pen.removeFromParent(); pen.geometry.dispose(); pen.material.dispose(); if (owns) mp.locks.release(key); });
      return { stop };
    }
  };
}
