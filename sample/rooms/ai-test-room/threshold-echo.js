import * as THREE from 'three';

export function installThresholdEcho({ group, hooks, localPlayer, box, x, z }) {
  // Threshold echoes: walking through the learning wing leaves a fading light
  // in the architectural lintels. Local artwork, not shared gameplay state.
  const echoLamps = [];
  for (const dx of [24]) {
    for (const dz of [-6, -18, -30]) {
      // Mount the luminous ribbon below the solid lintel, not inside it.
      const lamp = box(dx, 2.68, dz, 3.8, 0.035, 0.24,
        new THREE.MeshBasicMaterial({ color: 0x526a72 }));
      echoLamps.push({ lamp, energy: 0, waveHue: new THREE.Color(0xffd28a) });
    }
  }
  // A second ribbon in the floor sill makes the artwork visible in first-person
  // view without adding a collision surface or an actual light source.
  for (const echo of echoLamps) {
    const p = echo.lamp.position;
    echo.floor = box(p.x - x, 0.027, p.z - z, 3.8, 0.006, 0.09,
      new THREE.MeshBasicMaterial({ color: 0x526a72 }));
  }
  // A row of light beads carries the threshold echo outward from its centre.
  // The beads sit under the lintel and remain purely decorative.
  for (const echo of echoLamps) {
    const p = echo.lamp.position;
    echo.beads = [];
    for (let i = -3; i <= 3; i++) {
      const bead = box(p.x - x + i * 0.48, 2.645, p.z - z, 0.19, 0.025, 0.16,
        new THREE.MeshBasicMaterial({ color: 0x526a72 }));
      echo.beads.push({ bead, distance: Math.abs(i) });
    }
  }
  const restingColor = new THREE.Color(0x526a72);
  const echoColor = new THREE.Color(0xffd28a);
  const afterglowColor = new THREE.Color(0x65cce8);
  // Crossing direction changes the hue of the lingering trace.
  let previousEchoZ = null;
  let previousEchoX = null;
  let previousEchoY = null;
  const northEchoColor = new THREE.Color(0x9abaff);
  // Observe visibility even while the artwork is inactive, so a new visit
  // cannot inherit a previous visit's direction or afterglow.
  let wasVisible = false;
  let activeThreshold = null;
  const pulses = [];
  // Replay a short, bounded history of crossings as a quieter canon.
  const replayDelay = 3;
  const maxPulses = 48;
  const enqueue = pulse => {
    if (pulses.length >= maxPulses) pulses.shift();
    pulses.push(pulse);
  };
  hooks.on('frame', dt => {
    if (!group.visible) {
      if (wasVisible) {
        previousEchoX = previousEchoY = previousEchoZ = null;
        activeThreshold = null;
        pulses.length = 0;
        for (const echo of echoLamps) {
          echo.energy = 0;
          echo.waveHue.copy(echoColor);
          delete echo.northbound;
          delete echo.pace;
          echo.lamp.material.color.copy(restingColor);
          echo.floor.material.color.copy(restingColor);
          for (const { bead } of echo.beads) bead.material.color.copy(restingColor);
        }
      }
      wasVisible = false;
      return;
    }
    wasVisible = true;
    const position = localPlayer?.group?.position;
    const deltaZ = position && previousEchoZ !== null ? position.z - previousEchoZ : 0;
    const deltaX = position && previousEchoX !== null ? position.x - previousEchoX : 0;
    const startY = previousEchoY;
    const previousSampleValid = previousEchoX !== null && previousEchoZ !== null &&
      Number.isFinite(previousEchoX) && Number.isFinite(previousEchoZ);
    previousEchoY = position?.y ?? null;
    previousEchoZ = position?.z ?? null;
    previousEchoX = position?.x ?? null;
    const moving = position && startY !== null && Number.isFinite(startY) &&
      Number.isFinite(position.y) && previousSampleValid && dt > 0 && dt <= 0.5 && Math.hypot(deltaX, deltaZ) <= 4 &&
      Math.hypot(deltaX, deltaZ) / dt < 15;
    const speed = moving ? Math.abs(deltaZ) / dt : 0;
    const elapsed = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.25)) : 0;
    const current = echoLamps.find(({ lamp }) => position &&
      Math.abs(position.y) < 1.8 && Math.abs(position.x - lamp.position.x) < 2.3 &&
      Math.abs(position.z - lamp.position.z) < 0.8);
    for (let i = pulses.length - 1; i >= 0; i--) {
      pulses[i].age += elapsed;
      if (pulses[i].age > pulses[i].delay + 0.65) pulses.splice(i, 1);
    }
    const crossed = speed > 0.15 && startY !== null ? echoLamps.find(({ lamp }) => {
      const p = lamp.position;
      const t = (p.z - (position.z - deltaZ)) / deltaZ;
      return t > 0 && t <= 1 &&
        Math.abs(position.x - deltaX * (1 - t) - p.x) < 2.3 &&
        Math.abs(startY + (position.y - startY) * t) < 1.8;
    }) : null;
    const triggered = current ?? crossed;
    if (triggered && triggered !== activeThreshold && speed > 0.15) {
      for (const echo of echoLamps) {
        const distance = echo.lamp.position.z - triggered.lamp.position.z;
        if (distance * deltaZ <= 0) continue;
        // Faster crossings send a faster wave down the corridor.
        enqueue({ echo, age: 0, delay: Math.abs(distance) / (18 + speed * 4),
          northbound: deltaZ < 0, amplitude: 0.55 });
      }
      enqueue({ echo: triggered, age: 0, delay: replayDelay,
        northbound: deltaZ < 0, amplitude: 0.35 });
    }
    // A stationary arrival must not consume the next genuine crossing.
    if (!current || current === activeThreshold || speed > 0.15) {
      activeThreshold = current ?? crossed;
    }
    for (const echo of echoLamps) {
      const p = echo.lamp.position;
      const nearby = position && Math.abs(position.y) < 1.8 &&
        Math.abs(position.x - p.x) < 2.3 && Math.abs(position.z - p.z) < 0.8;
      // Capture crossing speed in world units per second; ignore discontinuities.
      if ((nearby || crossed === echo) && speed > 0.15 && speed < 15) {
        echo.northbound = deltaZ < 0;
        echo.pace = Math.min(1, speed / 5);
      }
      const pace = echo.pace ?? 0.4;
      // Counter-propagating waves mix their colours instead of hiding one another.
      let north = 0, south = 0;
      for (const pulse of pulses) {
        if (pulse.echo !== echo || pulse.age < pulse.delay) continue;
        const strength = pulse.amplitude * Math.sin(Math.PI * (pulse.age - pulse.delay) / 0.65);
        if (pulse.northbound) north += strength;
        else south += strength;
      }
      const wave = north + south;
      if (nearby || crossed === echo || wave > 0) {
        // The visitor supplies a live note; delayed notes remain visible even
        // while standing under the lintel. Keep walking direction independent.
        const live = nearby || crossed === echo;
        const liveNorth = live && echo.northbound ? 1 : 0;
        const total = wave + (live ? 1 : 0);
        echo.waveHue.copy(echoColor).lerp(northEchoColor, (north + liveNorth) / total);
      }
      const hue = echo.waveHue;
      // Screen-style composition keeps overlapping echoes bright without hard clipping.
      const target = nearby || crossed === echo ? 1 : -Math.expm1(-wave);
      const rate = nearby || crossed === echo || wave > 0 ? 5 + pace * 10 : 0.45 + pace * 1.1;
      echo.energy += (target - echo.energy) * (1 - Math.exp(-rate * elapsed));
      echo.lamp.material.color.copy(restingColor).lerp(hue, echo.energy);
      echo.floor.material.color.copy(echo.lamp.material.color);
      // A cool afterglow distinguishes a recently crossed threshold from an active one.
      if (!nearby) echo.floor.material.color.lerp(afterglowColor, echo.energy * 0.85);
      for (const { bead, distance } of echo.beads) {
        const strength = Math.max(0, Math.min(1, echo.energy * 1.6 - distance * 0.2));
        bead.material.color.copy(restingColor).lerp(hue, strength);
      }
    }
  // 部屋を出た直後の1回（wasVisible のリセット）まで描画を続ける
  }, { active: () => group.visible || wasVisible });
}
