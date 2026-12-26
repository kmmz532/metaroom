import * as THREE from 'three';

export function installShadowRelay({ x, z, group, box, canvasTexture, exhibit, hooks, localPlayer, credit }) {
  const origin = { x: x + 15.6, z: z - 20.1 };
  const pads = [-1.25, 1.25].map(offset => box(origin.x - x, 0.025, origin.z - z + offset,
    0.95, 0.05, 0.95, new THREE.MeshStandardMaterial({ color: 0x345565 })));
  const ghost = new THREE.Group();
  const ghostMaterial = new THREE.MeshBasicMaterial({
    color: 0x76d9ff, transparent: true, opacity: 0.45, depthWrite: false
  });
  const limbGeometry = new THREE.CapsuleGeometry(0.075, 0.30, 4, 8);
  const part = (geometry, px, py, pz) => {
    const mesh = new THREE.Mesh(geometry, ghostMaterial);
    mesh.position.set(px, py, pz);
    ghost.add(mesh);
    return mesh;
  };
  part(new THREE.SphereGeometry(0.15, 12, 8), 0, 0.53, 0);
  part(new THREE.CapsuleGeometry(0.17, 0.26, 4, 8), 0, 0.13, 0);
  const arms = [-1, 1].map(side => part(limbGeometry, side * 0.24, 0.10, 0));
  const legs = [-1, 1].map(side => part(limbGeometry, side * 0.10, -0.38, 0));
  // The forward marker distinguishes facing even when the silhouette is stationary.
  part(new THREE.SphereGeometry(0.045, 8, 6), 0, 0.53, 0.15);
  ghost.visible = false;
  group.add(ghost);
  // A bounded floor trace reveals the recorded route without extra objects per sample.
  const routeGeometry = new THREE.BufferGeometry();
  const routePositions = new Float32Array(256 * 3);
  routeGeometry.setAttribute('position', new THREE.BufferAttribute(routePositions, 3).setUsage(THREE.DynamicDrawUsage));
  routeGeometry.setDrawRange(0, 0);
  const route = new THREE.Line(routeGeometry, new THREE.LineBasicMaterial({
    color: 0x76d9ff, transparent: true, opacity: 0.65, depthWrite: false
  }));
  route.frustumCulled = false;
  group.add(route);
  const updateRoute = samples => {
    const count = Math.min(samples.length, 256);
    for (let i = 0; i < count; i++) {
      routePositions[i * 3] = samples[i].x;
      routePositions[i * 3 + 1] = 0.065 + samples[i].y;
      routePositions[i * 3 + 2] = samples[i].z;
    }
    routeGeometry.attributes.position.needsUpdate = true;
    routeGeometry.setDrawRange(0, count);
  };
  // A moving light on the route makes the replay clock visible in world space.
  const clock = new THREE.Group();
  const clockTrack = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.045, 0.035),
    new THREE.MeshBasicMaterial({ color: 0x345565 }));
  const clockFill = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.045, 0.04),
    new THREE.MeshBasicMaterial({ color: 0x76d9ff }));
  clock.add(clockTrack, clockFill);
  clock.position.set(x + 17.82, 2.08, origin.z);
  clock.rotation.y = -Math.PI / 2;
  clock.visible = false;
  group.add(clock);
  // A completed relay links the two pads with a persistent floor-level light.
  const link = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.035, 2.5),
    new THREE.MeshBasicMaterial({ color: 0x80ffb0 }));
  link.position.set(origin.x, 0.075, origin.z);
  link.visible = false;
  group.add(link);
  // One marker per recorded second makes stationary portions of the route legible.
  const duration = 8;
  const tickGeometry = new THREE.RingGeometry(0.055, 0.085, 12);
  tickGeometry.rotateX(-Math.PI / 2);
  const tickMaterial = new THREE.MeshBasicMaterial({ color: 0xffd28a, side: THREE.DoubleSide });
  const ticks = Array.from({ length: duration }, () => {
    const tick = new THREE.Mesh(tickGeometry, tickMaterial);
    tick.visible = false;
    group.add(tick);
    return tick;
  });
  const updateTicks = samples => {
    let cursor = 0;
    ticks.forEach((tick, i) => {
      const time = i + 1;
      tick.visible = samples.length > 1 && samples[samples.length - 1].t >= time;
      if (!tick.visible) return;
      while (cursor + 1 < samples.length - 1 && samples[cursor + 1].t < time) cursor++;
      const a = samples[cursor], b = samples[cursor + 1];
      const k = Math.max(0, Math.min(1, (time - a.t) / Math.max(0.001, b.t - a.t)));
      tick.position.set(a.x + (b.x - a.x) * k, 0.08 + i * 0.001 + a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
      // Larger concentric rings distinguish successive seconds at the same location.
      tick.scale.setScalar(1 + i * 0.35);
    });
  };
  let phase = 'idle', elapsed = 0, samples = [], cursor = 0, held = 0;
  const rates = [1, 0.5, 1.5];
  let rateIndex = 0;
  const inside = p => p && p.y >= -0.2 && p.y < 2.5 &&
    Math.abs(p.x - origin.x) < 2 && Math.abs(p.z - origin.z) < 2.2;
  const onPad = (p, pad) => p && Math.abs(p.y) < 0.18 && Math.abs(p.x - pad.position.x) < 0.48 &&
    Math.abs(p.z - pad.position.z) < 0.48;
  const reset = () => {
    phase = 'idle'; elapsed = 0; samples = []; cursor = 0; held = 0; ghost.visible = false;
    updateRoute(samples);
    updateTicks(samples);
    clock.visible = false;
    link.visible = false;
    pads.forEach(pad => pad.material.emissive.setHex(0));
  };
  const start = () => {
    const p = localPlayer?.group?.position;
    if (!inside(p)) return;
    reset();
    samples.push({ t: 0, x: p.x, y: p.y, z: p.z, yaw: localPlayer.group.rotation.y });
    phase = 'record';
  };
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.9),
    new THREE.MeshBasicMaterial({ map: canvasTexture(512, 256, (ctx, w, h) => {
      ctx.fillStyle = '#142c40'; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#e1f5ff'; ctx.textAlign = 'center';
      ctx.font = 'bold 48px sans-serif'; ctx.fillText('Shadow Relay', w / 2, 58);
      ctx.font = '28px sans-serif';
      ctx.fillText('片方の床に立ち、8秒間記録', w / 2, 116);
      ctx.fillText('再生中にもう片方の床へ', w / 2, 158);
      ctx.fillText('同時に1秒維持 / 光の線が伸びる', w / 2, 200);
      ctx.font = '22px sans-serif';
      ctx.fillText('金：巻き戻し / 紫：速度', w / 2, 235);
    }) }));
  sign.position.set(x + 17.85, 1.44, origin.z);
  sign.rotation.y = -Math.PI / 2;
  group.add(sign);
  credit?.(17.85, 0.84, -20.1, -Math.PI / 2);
  // Pre-render status faces so the countdown never uploads a canvas every frame.
  const labels = ['READY', 'PAUSED', ...Array.from({ length: 8 }, (_, i) => 'RECORD ' + (i + 1) + 's'), 'REPLAY', 'REPLAY 0.5x', 'REPLAY 1.5x', ...Array.from({ length: 10 }, (_, i) => 'HOLD ' + (i * 10) + '%'), 'SOLVED'];
  const faces = new Map(labels.map(label => [label, canvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#142c40'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = label === 'SOLVED' ? '#80ffb0' : '#e1f5ff';
    ctx.font = 'bold 48px sans-serif'; ctx.textAlign = 'center';
    const display = label.replace('READY', '準備完了').replace('PAUSED', '一時停止').replace('RECORD ', '記録 ').replace('REPLAY', '再生').replace('HOLD ', '維持 ').replace('SOLVED', '成功');
    ctx.fillText(display, w / 2, 82);
  })]));
  const status = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.45),
    new THREE.MeshBasicMaterial({ map: faces.get('READY') }));
  status.position.copy(sign.position);
  status.position.y += 0.72;
  status.rotation.copy(sign.rotation);
  group.add(status);
  const showStatus = label => { status.material.map = faces.get(label); };
  // The link doubles as a continuous progress indicator between the pads.
  const updateLink = () => {
    link.visible = phase === 'won' || (phase === 'replay' && held > 0);
    link.scale.z = phase === 'won' ? 1 : Math.max(0.001, Math.min(1, held));
    link.material.color.setHex(phase === 'won' ? 0x80ffb0 : 0xffd28a);
  };
  exhibit('ai-test-shadow-relay', () => ({
    target: origin, reach: 1.85, name: 'Shadow Relay',
    verb: phase === 'record' ? '記録中：残り ' + Math.ceil(duration - elapsed) + '秒 / 再記録' :
      phase === 'won' ? '成功！もう一度' : phase === 'replay' ? '再記録' : '8秒間記録',
    run: start
  }));
  // Let visitors rehearse the timing without recording the same route again.
  exhibit('ai-test-shadow-relay-rewind', () => {
    if (phase !== 'replay' && phase !== 'won') return null;
    return {
      target: { x: origin.x + 1.5, z: origin.z },
      reach: 0.65, name: 'Shadow Relay / Replay', verb: '分身を巻き戻す',
      run: () => {
        if ((phase !== 'replay' && phase !== 'won') || !inside(localPlayer?.group?.position)) return;
        phase = 'replay'; elapsed = 0; cursor = 0; held = 0;
        ghost.position.set(samples[0].x, 0.72 + samples[0].y, samples[0].z);
        ghost.rotation.y = samples[0].yaw;
        [...arms, ...legs].forEach(limb => { limb.rotation.x = 0; });
        link.visible = false;
      }
    };
  });
  const rewindMarker = box(origin.x - x + 1.5, 0.025, origin.z - z,
    0.48, 0.05, 0.48, new THREE.MeshStandardMaterial({ color: 0xffd28a }));
  rewindMarker.visible = false;
  const speedMarker = box(origin.x - x - 1.5, 0.025, origin.z - z,
    0.48, 0.05, 0.48, new THREE.MeshStandardMaterial({ color: 0xb39ddb }));
  speedMarker.visible = false;
  exhibit('ai-test-shadow-relay-speed', () => {
    if (phase !== 'replay' && phase !== 'won') return null;
    return {
      target: { x: origin.x - 1.5, z: origin.z }, reach: 0.65,
      name: '分身の速度：' + rates[rateIndex] + 'x', verb: '速度変更',
      run: () => {
        if ((phase !== 'replay' && phase !== 'won') || !inside(localPlayer?.group?.position)) return;
        rateIndex = (rateIndex + 1) % rates.length;
      }
    };
  });
  let wasNearby = false;
  let lastPad = -1;
  hooks.on('frame', dt => {
    const p = localPlayer?.group?.position;
    wasNearby = group.visible && Boolean(inside(p));
    lastPad = wasNearby ? pads.findIndex(pad => onPad(p, pad)) : -1;
    if (!wasNearby) {
      // An unfinished recording cannot include positions outside the exhibit.
      // Completed recordings survive a short excursion; replay time is frozen.
      if (phase === 'record') reset();
      held = 0;
      ghost.visible = false;
      rewindMarker.visible = false;
      speedMarker.visible = false;
      clock.visible = false;
      link.visible = false;
      pads.forEach(pad => pad.material.emissive.setHex(0));
      showStatus(phase === 'won' ? 'SOLVED' : phase === 'replay' ? 'PAUSED' : 'READY');
      return;
    }
    ghost.visible = phase === 'replay' || phase === 'won';
    const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    if (phase === 'record') {
      elapsed = Math.min(duration, elapsed + step);
      if (elapsed - samples[samples.length - 1].t >= 0.05 || elapsed === duration) {
        samples.push({ t: elapsed, x: p.x, y: p.y, z: p.z, yaw: localPlayer.group.rotation.y });
        updateRoute(samples);
        updateTicks(samples);
      }
      if (elapsed === duration) {
        phase = 'replay'; elapsed = 0; cursor = 0;
        ghost.position.set(samples[0].x, 0.72 + samples[0].y, samples[0].z);
        ghost.rotation.y = samples[0].yaw;
        [...arms, ...legs].forEach(limb => { limb.rotation.x = 0; });
        ghost.visible = true;
      }
    } else if (phase === 'replay') {
      elapsed += step * rates[rateIndex];
      if (elapsed >= duration) {
        elapsed %= duration; cursor = 0;
        // A stationary echo can hold a pad across the loop boundary.
        // A discontinuous jump between pads must not carry progress.
        const first = samples[0], last = samples[samples.length - 1];
        if (!pads.some(pad => onPad(first, pad) && onPad(last, pad))) held = 0;
      }
      while (cursor + 1 < samples.length - 1 && samples[cursor + 1].t <= elapsed) cursor++;
      const a = samples[cursor], b = samples[cursor + 1];
      const k = Math.max(0, Math.min(1, (elapsed - a.t) / Math.max(0.001, b.t - a.t)));
      ghost.position.set(a.x + (b.x - a.x) * k, 0.72 + a.y + (b.y - a.y) * k, a.z + (b.z - a.z) * k);
      const dx = b.x - a.x, dz = b.z - a.z;
      const speed = Math.hypot(dx, dz) / Math.max(0.001, b.t - a.t) * rates[rateIndex];
      const turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
      ghost.rotation.y = a.yaw + turn * k;
      const swing = Math.sin(elapsed * 12) * Math.min(0.55, speed * 0.25);
      arms.forEach((limb, i) => { limb.rotation.x = i === 0 ? swing : -swing; });
      legs.forEach((limb, i) => { limb.rotation.x = i === 0 ? -swing : swing; });
      const echoFeet = { x: ghost.position.x, y: ghost.position.y - 0.72, z: ghost.position.z };
      const paired = (onPad(p, pads[0]) && onPad(echoFeet, pads[1])) ||
        (onPad(p, pads[1]) && onPad(echoFeet, pads[0]));
      held = paired ? held + step : 0;
      if (held >= 1) {
        phase = 'won';
        [...arms, ...legs].forEach(limb => { limb.rotation.x = 0; });
      }
    }
    rewindMarker.visible = phase === 'replay' || phase === 'won';
    speedMarker.visible = rewindMarker.visible;
    updateLink();
    clock.visible = phase === 'record' || phase === 'replay';
    if (clock.visible) {
      const fraction = elapsed / duration;
      clockFill.scale.x = Math.max(0.001, fraction);
      clockFill.position.x = -0.9 + 0.9 * fraction;
      clockFill.material.color.setHex(phase === 'record' ? 0xffb74d : 0x76d9ff);
    }
    showStatus(phase === 'record' ? 'RECORD ' + Math.max(1, Math.ceil(duration - elapsed)) + 's' :
      phase === 'won' ? 'SOLVED' : phase === 'replay' ? (held > 0 ? 'HOLD ' + Math.min(90, Math.floor(held * 10) * 10) + '%' : rateIndex === 0 ? 'REPLAY' : 'REPLAY ' + rates[rateIndex] + 'x') : 'READY');
    const echoFeet = ghost.visible ? { x: ghost.position.x, y: ghost.position.y - 0.72, z: ghost.position.z } : null;
    pads.forEach(pad => {
      const visitor = onPad(p, pad), echo = onPad(echoFeet, pad);
      pad.material.emissive.setHex(phase === 'won' ? 0x36c878 :
        visitor && echo ? 0xffffff : visitor ? 0xffb74d : echo ? 0x287fbb : 0);
    });
  }, { active: () => {
    const nearby = group.visible && Boolean(inside(localPlayer?.group?.position));
    // Run once on departure to cancel recording or freeze replay, and once
    // on arrival to restore the completed display. Idle exhibits stay asleep.
    return (nearby && (phase === 'record' || phase === 'replay')) ||
      nearby !== wasNearby || (nearby && phase === 'idle' &&
        pads.findIndex(pad => onPad(localPlayer?.group?.position, pad)) !== lastPad) ||
      (nearby && phase === 'won' && !link.visible);
  } });
}
