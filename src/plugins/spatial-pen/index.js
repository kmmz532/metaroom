import * as THREE from 'three';

export default function spatialPen({ group, area, bounds, key = 'spatial-pen' }) {
  return {
    id: key,
    requires: ['portal'],
    setup(context) {
      const portal = context.plugin('portal');
      const actor = context.player.group;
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
      function stop() {
        drawing = false;
        current = null;
      }
      context.shared.define(key, {
        read: () => strokes,
        validate: v => Array.isArray(v) && v.length <= 32 && v.every(s => s && Number.isInteger(s.color) && s.color >= 0 && s.color < colors.length && Array.isArray(s.points) && s.points.length <= 256 && s.points.every(validPoint)),
        apply: v => { stop(); strokes = structuredClone(v); rebuild(); },
        equal: (a, b) => JSON.stringify(a) === JSON.stringify(b)
      });
      context.menu.add('tools', () => [
        { label: drawing ? 'Stop drawing' : 'Start drawing', visible: active, run: () => {
          if (drawing) stop();
          else { drawing = true; current = null; }
        }},
        { label: 'Pen color', visible: active, run: () => { color = (color + 1) % colors.length; current = null; }},
        { label: 'Undo drawing', visible: active, run: () => { stop(); strokes = strokes.slice(0, -1); rebuild(); }},
        { label: 'Clear drawing', visible: active, run: () => { stop(); strokes = []; rebuild(); }}
      ]);
      const tip = new THREE.Vector3();
      context.hooks.on('frame', (_dt, camera) => {
        if (!active()) { stop(); return; }
        if (!drawing || !camera) return;
        camera.getWorldDirection(tip);
        tip.multiplyScalar(0.8).add(actor.position);
        tip.y += 1.35;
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
      context.onDispose(() => { strokes = []; rebuild(); root.removeFromParent(); });
      return { stop };
    }
  };
}
