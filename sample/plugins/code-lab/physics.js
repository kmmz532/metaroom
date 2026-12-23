// Code Lab の軽量な簡易物理。描画・Worker の制御から分離する。
export function createCodeLabPhysics({ clampNumber, invalidate }) {
  // 簡易物理: 重力・床・物の上に乗る・中心が外れたら滑って崩れる。
  const bodies = new Map(); // mesh -> {kind, half, vx, vy, vz, spin, sleeping}
  const halfOf = (mesh) => 0.325 * mesh.scale.x * (bodies.get(mesh)?.kind === 'sphere' ? 1.08 : 1);
  const vectorValue = (value = {}, label = 'vector') => ({
    x: clampNumber(value.x ?? 0, -1000, 1000, label + '.x'),
    y: clampNumber(value.y ?? 0, -1000, 1000, label + '.y'),
    z: clampNumber(value.z ?? 0, -1000, 1000, label + '.z')
  });
  const hasActiveBodies = () => {
    for (const body of bodies.values()) {
      if (body.enabled && body.mass !== 0 && !body.sleeping) return true;
    }
    return false;
  };
  const stepPhysics = (dt) => {
    const step = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.05) : 0;
    // すべての物体が静止している間は、配列確保や衝突候補の準備を行わない。
    if (!step || !hasActiveBodies()) return;
    let moved = false;
    // 1フレーム内で変化しない形状情報を先にまとめ、衝突候補の走査中に
    // Map の再検索や iterator の生成を繰り返さない。
    const entries = Array.from(bodies, ([mesh, body]) => ({
      mesh, body, half: 0.325 * mesh.scale.x * (body.kind === 'sphere' ? 1.08 : 1)
    }));
    for (const { mesh, body, half } of entries) {
      if (!body.enabled || body.mass === 0 || body.sleeping) continue;
      moved = true;
      body.vx += body.force.x / body.mass * step;
      body.vy += (body.force.y / body.mass - 9.8 * body.gravity) * step;
      body.vz += body.force.z / body.mass * step;
      mesh.position.x += body.vx * step;
      mesh.position.y += body.vy * step;
      mesh.position.z += body.vz * step;
      mesh.rotation.z += body.spin * step;
      // 支え: 真下で重なる一番高い面（床 or 他の物の上面）
      let supportTop = 0, support = null, supportHalf = 0;
      for (const entry of entries) {
        const other = entry.mesh;
        if (other === mesh) continue;
        const oh = entry.half;
        const overlapX = half + oh - Math.abs(mesh.position.x - other.position.x);
        const overlapZ = half + oh - Math.abs(mesh.position.z - other.position.z);
        const top = other.position.y + oh;
        if (overlapX > 0.05 && overlapZ > 0.05 && top <= mesh.position.y - half + 0.25 && top > supportTop) {
          supportTop = top; support = other; supportHalf = oh;
        }
      }
      if (mesh.position.y - half <= supportTop) {
        mesh.position.y = supportTop + half;
        // 中心が支えの footprint から外れていたら滑って崩れる
        if (support) {
          const oh = supportHalf;
          const dx = mesh.position.x - support.position.x;
          const dz = mesh.position.z - support.position.z;
          if (Math.abs(dx) > oh * 0.85 || Math.abs(dz) > oh * 0.85) {
            body.vx += Math.sign(dx || 1) * 2.2 * step * 10;
            body.vz += Math.sign(dz) * 2.2 * step * 10;
            body.spin += Math.sign(dx || 1) * 3 * step;
            body.vy = 0;
            continue;
          }
        }
        body.vy = Math.abs(body.vy) > 1.2 ? -body.vy * body.restitution : 0;
        const drag = Math.max(0, 1 - body.friction * step * 8);
        body.vx *= drag; body.vz *= drag; body.spin *= drag;
        if (body.vy === 0 && Math.hypot(body.vx, body.vz) < 0.05) {
          body.vx = body.vz = body.spin = 0;
          body.sleeping = true;
          mesh.rotation.z = Math.round(mesh.rotation.z / (Math.PI / 2)) * (Math.PI / 2);
        }
      }
      mesh.position.x = Math.max(-5.5, Math.min(5.5, mesh.position.x));
      mesh.position.z = Math.max(-8.5, Math.min(2.5, mesh.position.z));
    }
    if (moved) invalidate();
  };
  return { bodies, halfOf, vectorValue, stepPhysics, hasActiveBodies };
}
