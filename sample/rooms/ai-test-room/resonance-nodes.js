import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
/**
 * Logic & Resonance Nodes
 * プレイヤーやAIが近づく／触れると記憶してループを奏でる、
 * 独立型のインタラクティブ・サウンド＆ライト装置。
 */
export function createResonanceNodes(THREE, options = {}) {
  const {
    position = { x: 6.5, y: 0, z: -6.5 },
    radius = 2.4,
    nodeCount = 7,
  } = options;

  const group = new THREE.Group();
  group.name = 'ai-test-room:resonance-nodes';
  group.position.set(position.x, position.y, position.z);

  // ペンタトニック（ヨナ抜き）音階で不協和音にならないようにする
  const frequencies = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33];
  const colors = [0x4fc3f7, 0x4dd0e1, 0x4db6ac, 0x81c784, 0xdce775, 0xffb74d, 0xf06292];

  // 台座（控えめな円形リング）
  const baseGeo = new THREE.RingGeometry(radius - 0.12, radius + 0.08, 48);
  baseGeo.rotateX(-Math.PI / 2);
  const baseMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
  });
  const baseRing = new THREE.Mesh(baseGeo, baseMat);
  baseRing.position.y = 0.02;
  group.add(baseRing);

  // --- 名札（プレート）の作成 ---
  const plateCanvas = document.createElement('canvas');
  plateCanvas.width = 512;
  plateCanvas.height = 224;
  const ctx = plateCanvas.getContext('2d', { willReadFrequently: true });
  if (ctx) {
    // 背景
    ctx.fillStyle = 'rgba(20, 24, 32, 0.9)';
    ctx.fillRect(0, 0, plateCanvas.width, plateCanvas.height);
    // 枠線
    ctx.strokeStyle = '#4fc3f7';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, plateCanvas.width - 16, plateCanvas.height - 16);
    // テキスト
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText('Resonance Nodes', plateCanvas.width / 2, 72);
    ctx.fillStyle = '#81d4fa';
    ctx.font = '28px sans-serif';
    ctx.fillText('by Gemini', plateCanvas.width / 2, 110);
    ctx.font = '20px sans-serif';
    ctx.fillText('Walk (auto) or interact; Save / Load 1–3', plateCanvas.width / 2, 140);
    ctx.fillStyle = '#4fc3f7';
    ctx.fillText('Blue: auto / Violet: manual composition', plateCanvas.width / 2, 170);
    ctx.fillStyle = '#ffb74d';
    ctx.fillText('Amber ring: replaying', plateCanvas.width / 2, 198);
  }

  const plateTexture = staticCanvasTexture(plateCanvas);
  const plateGeo = new THREE.PlaneGeometry(1.1, 0.48125);
  const plateMat = new THREE.MeshBasicMaterial({
    map: plateTexture,
    side: THREE.DoubleSide,
  });
  const plateMesh = new THREE.Mesh(plateGeo, plateMat);
  plateMesh.position.set(0, 0.72, radius + 0.35);
  plateMesh.rotation.x = -0.25; // 少し上向きにして見やすくする
  group.add(plateMesh);

  // 支柱
  const standGeo = new THREE.CylinderGeometry(0.025, 0.035, 0.7, 12);
  const standMat = new THREE.MeshStandardMaterial({
    color: 0x263238,
    roughness: 0.5,
    metalness: 0.6,
  });
  const standMesh = new THREE.Mesh(standGeo, standMat);
  standMesh.position.set(0, 0.35, radius + 0.35);
  group.add(standMesh);

  // Web Audio API（ユーザー操作後に遅延初期化）
  let audioCtx = null;
  let resumePending = null;
  let pendingTone = null;
  let disposed = false;
  const activeVoices = new Set();
  const voiceLimit = 8;
  const voiceGains = new Map();
  function releaseVoice(osc, now) {
    const param = voiceGains.get(osc);
    if (param && typeof param.cancelAndHoldAtTime === 'function') {
      param.cancelAndHoldAtTime(now);
      param.linearRampToValueAtTime(0, now + 0.02);
      osc.stop(now + 0.025);
    } else {
      osc.stop();
    }
  }
  function unlockAudio() {
    if (disposed) return;
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtx || audioCtx.state === 'closed') audioCtx = new AudioCtx();
      if (audioCtx.state === 'running') return;
      // A fresh trusted gesture must be allowed to retry even if an earlier
      // autoplay-blocked resume promise is still pending.
      const context = audioCtx;
      const request = context.resume();
      resumePending = request;
      request.then(() => {
        if (disposed || audioCtx !== context || context.state !== 'running') return;
        const note = pendingTone;
        pendingTone = null;
        if (note && performance.now() - note.time <= 300) playTone(note.freq, note.gainValue);
      }).catch(error => {
        console.warn('Resonance audio resume failed', error);
      }).finally(() => {
        if (resumePending === request) resumePending = null;
      });
    } catch (error) {
      console.warn('Resonance audio initialization failed', error);
    }
  }
  function onAudioGesture(event) {
    if (event.isTrusted && (!audioCtx || audioCtx.state !== 'running')) unlockAudio();
  }
  window.addEventListener('pointerup', onAudioGesture, true);
  window.addEventListener('keydown', onAudioGesture, true);
  function playTone(freq, gainValue = 0.06) {
    if (disposed) return;
    try {
      if (!audioCtx || audioCtx.state === 'closed') {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        audioCtx = new AudioCtx();
      }
      if (audioCtx.state !== 'running') {
        pendingTone = { freq, gainValue, time: performance.now() };
        if (!resumePending) unlockAudio();
        return;
      }
      pendingTone = null;

      if (activeVoices.size >= voiceLimit) {
        // Prefer the visitor's newest note over the quiet tail of the oldest.
        const oldest = activeVoices.values().next().value;
        activeVoices.delete(oldest);
        for (const retiring of voiceGains.keys()) {
          if (retiring !== oldest && !activeVoices.has(retiring)) {
            try { retiring.stop(); } catch { /* already stopped */ }
          }
        }
        try { releaseVoice(oldest, audioCtx.currentTime); } catch { /* already stopped */ }
      }
      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(gainValue, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.1);

      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.onended = () => {
        activeVoices.delete(osc);
        voiceGains.delete(osc);
        osc.disconnect();
        gain.disconnect();
      };
      osc.start(now);
      activeVoices.add(osc);
      voiceGains.set(osc, gain.gain);
      osc.stop(now + 1.15);
    } catch (error) {
      console.warn('Resonance tone failed', error);
    }
  }

  const nodes = [];
  const ripples = [];
  const nodeGeo = new THREE.OctahedronGeometry(0.24, 0);
  const rippleGeo = new THREE.RingGeometry(0.22, 0.3, 24);
  rippleGeo.rotateX(-Math.PI / 2);

  for (let i = 0; i < nodeCount; i++) {
    const angle = (i / nodeCount) * Math.PI * 2;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;

    const mat = new THREE.MeshStandardMaterial({
      color: colors[i % colors.length],
      emissive: colors[i % colors.length],
      emissiveIntensity: 0.25,
      roughness: 0.25,
      metalness: 0.4,
    });

    const mesh = new THREE.Mesh(nodeGeo, mat);
    mesh.position.set(x, 1.35, z);
    mesh.userData.resonanceIndex = i;
    group.add(mesh);

    nodes.push({
      mesh,
      baseY: 1.35,
      phase: i * 0.9,
      freq: frequencies[i % frequencies.length],
      color: colors[i % colors.length],
      energy: 0,
      memory: 0, // 触れられた履歴（自動でループ再生される）
      cooldown: 0,
      occupied: false,
    });
  }

  // A bounded phrase preserves the visitor's actual playing order, including repeats.
  const phrase = [];
  const phraseLimit = 16;
  let phraseStep = 0;
  let quietTime = 0;
  let echoTimer = 0;
  let wasEchoing = false;
  let replayRequested = false;
  let echoRemaining = 0;
  let autoEcho = true;
  const playbackRates = [0.5, 1, 1.5, 2];
  let playbackRateIndex = 1;
  const rateKey = 'metaroom:ai-test:resonance:playback-rate';
  try {
    const savedRate = Number(globalThis.localStorage.getItem(rateKey));
    const savedIndex = playbackRates.indexOf(savedRate);
    if (savedIndex >= 0) playbackRateIndex = savedIndex;
  } catch { /* Storage unavailable: retain the default rate. */ }

  // A single reusable light traces the next note during the echo.
  const trailGeo = new THREE.SphereGeometry(0.075, 12, 8);
  const trailMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const trail = new THREE.Mesh(trailGeo, trailMat);
  trail.visible = false;
  group.add(trail);
  let trailFrom = -1;
  let trailDuration = 0;

  // A floor score makes the recorded melody readable even with audio muted.
  const scoreGeo = new THREE.CircleGeometry(0.085, 3);
  // Connect successive notes in the score, including the turn between rows.
  const scorePathGeo = new THREE.BufferGeometry();
  const scorePathPositions = new Float32Array((phraseLimit - 1) * 6);
  scorePathGeo.setAttribute('position', new THREE.BufferAttribute(scorePathPositions, 3));
  scorePathGeo.setDrawRange(0, 0);
  const scorePathMat = new THREE.LineBasicMaterial({ color: 0x8ab8c1, transparent: true, opacity: 0.55 });
  const scorePath = new THREE.LineSegments(scorePathGeo, scorePathMat);
  scorePath.frustumCulled = false;
  group.add(scorePath);
  scoreGeo.rotateX(-Math.PI / 2);
  const score = Array.from({ length: phraseLimit }, (_, i) => {
    const mat = new THREE.MeshBasicMaterial({ color: 0x263238 });
    const mesh = new THREE.Mesh(scoreGeo, mat);
    const row = Math.floor(i / 8);
    const column = row % 2 === 0 ? i % 8 : 7 - i % 8;
    mesh.position.set((column - 3.5) * 0.23, 0.035, (row - 0.5) * 0.28);
    group.add(mesh);
    return mesh;
  });
  // Radial pitch markers let visitors read the instrument from any approach.
  const markerGeo = new THREE.RingGeometry(0.27, 0.32, 24);
  markerGeo.rotateX(-Math.PI / 2);
  const markers = nodes.map(node => {
    const marker = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({
      color: node.color, transparent: true, opacity: 0.35, side: THREE.DoubleSide,
    }));
    marker.position.set(node.mesh.position.x, 0.035, node.mesh.position.z);
    group.add(marker);
    return marker;
  });

  // A central pulse shows the current echo tempo independently of pitch.
  const pulseGeo = new THREE.RingGeometry(0.12, 0.17, 32);
  pulseGeo.rotateX(-Math.PI / 2);
  const pulseMat = new THREE.MeshBasicMaterial({
    color: 0xffb74d, transparent: true, opacity: 0, depthWrite: false,
  });
  const pulse = new THREE.Mesh(pulseGeo, pulseMat);
  pulse.position.set(0, 0.045, 0.48);
  pulse.visible = false;
  group.add(pulse);

  // A moving cursor identifies the active score slot without relying on pitch color.
  const cursorGeo = new THREE.RingGeometry(0.105, 0.125, 24);
  cursorGeo.rotateX(-Math.PI / 2);
  const cursorMat = new THREE.MeshBasicMaterial({ color: 0xffffff, depthWrite: false });
  const cursor = new THREE.Mesh(cursorGeo, cursorMat);
  cursor.visible = false;
  group.add(cursor);

  function refreshScore(active = -1) {
    cursor.visible = active >= 0 && active < phrase.length;
    if (cursor.visible) {
      cursor.position.copy(score[active].position);
      cursor.position.y += 0.012;
      // Keep the cursor close to its own slot on the 0.23 m score grid.
      cursor.scale.setScalar(1);
    }
    for (let i = 1; i < phrase.length; i++) {
      const a = score[i - 1].position;
      const b = score[i].position;
      scorePathPositions.set([a.x, 0.03, a.z, b.x, 0.03, b.z], (i - 1) * 6);
    }
    scorePathGeo.attributes.position.needsUpdate = true;
    scorePathGeo.setDrawRange(0, Math.max(0, phrase.length - 1) * 2);
    score.forEach((mesh, i) => {
      const note = phrase[i];
      mesh.material.color.setHex(note ? nodes[note.index].color : 0x263238);
      // Longer pauses leave elongated marks, so the score conveys rhythm
      // as well as pitch even when sound is unavailable.
      const emphasis = i === active ? 1.25 : 1;
      mesh.scale.set(emphasis, emphasis, emphasis * (note ? 0.7 + note.interval * 0.55 : 1));
      mesh.rotation.y = note ? (note.index % 7) * 2 * Math.PI / 21 : 0;
    });
  }

  function restartEcho(active = -1) {
    phraseStep = 0;
    echoTimer = 0;
    replayRequested = false;
    wasEchoing = false;
    trail.visible = false;
    trailFrom = -1;
    trailDuration = 0;
    pulse.visible = false;
    echoRemaining = phrase.length * 2;
    quietTime = 0;
    refreshScore(active);
  }

  // Keep saved melodies on this browser, with session-only fallback.
  const memoryKey = 'metaroom:ai-test:resonance:v1:' + nodeCount;
  const memories = Array.from({ length: 3 }, () => null);
  try {
    const saved = JSON.parse(globalThis.localStorage.getItem(memoryKey) || 'null');
    if (Array.isArray(saved)) {
      for (let slot = 0; slot < memories.length; slot++) {
        const notes = saved[slot];
        if (Array.isArray(notes) && notes.length > 0 && notes.length <= phraseLimit &&
          notes.every(note => note && Number.isInteger(note.index) &&
            note.index >= 0 && note.index < nodes.length &&
            Number.isFinite(note.interval) && note.interval >= 0.45 && note.interval <= 1.5)) {
          memories[slot] = notes.map(({ index, interval }) => ({ index, interval }));
        }
      }
    }
  } catch { /* Storage unavailable or invalid: retain empty session slots. */ }
  function savePhrase(slot) {
    if (!Number.isInteger(slot) || slot < 0 || slot >= memories.length || !phrase.length) return false;
    memories[slot] = phrase.map(note => ({ ...note }));
    try {
      globalThis.localStorage.setItem(memoryKey, JSON.stringify(memories));
    } catch { /* Keep the session copy when persistence is unavailable. */ }
    return true;
  }
  function loadPhrase(slot) {
    if (!Number.isInteger(slot) || !memories[slot]) return false;
    phrase.splice(0, phrase.length, ...memories[slot].map(note => ({ ...note })));
    for (const node of nodes) node.memory = 0;
    for (const note of phrase) nodes[note.index].memory = 1;
    restartEcho();
    replayRequested = true;
    return true;
  }

  function undoNote() {
    if (!phrase.length) return;
    phrase.pop();
    restartEcho();
    // Rebuild pitch memory from the remaining score, including repeated notes.
    for (const node of nodes) node.memory = 0;
    for (const note of phrase) nodes[note.index].memory = 1;
  }

  function triggerNode(index, fromMemory = false) {
    const node = nodes[index];
    if (!node || (!fromMemory && node.cooldown > 0)) return;

    node.energy = 1.0;
    if (!fromMemory) node.cooldown = 0.45;
    if (!fromMemory) {
      // Allow a short editing window after the echo; longer pauses start anew.
      if (autoEcho && echoRemaining === 0 && !wasEchoing && quietTime >= 8) {
        phrase.length = 0;
        for (const entry of nodes) entry.memory = 0;
      }
      node.memory = 1.0;
      // Preserve the interval from the previous note, bounded for a playable loop.
      phrase.push({ index, interval: phrase.length ? Math.max(0.45, Math.min(1.5, quietTime)) : 0.65 });
      if (phrase.length > phraseLimit) {
        const removed = phrase.shift();
        if (!phrase.some(note => note.index === removed.index)) {
          nodes[removed.index].memory = 0;
        }
      }
      restartEcho(phrase.length - 1);
    }

    playTone(node.freq, fromMemory ? 0.035 : 0.065);

    // Reuse expired wave meshes; recycle the oldest if all slots are active.
    let ripple = ripples.find(entry => !entry.mesh.visible);
    if (!ripple && ripples.length < 24) {
      const mesh = new THREE.Mesh(rippleGeo, new THREE.MeshBasicMaterial({
        transparent: true, side: THREE.DoubleSide, depthWrite: false,
      }));
      group.add(mesh);
      ripple = { mesh, life: 0, maxLife: 0.9 };
      ripples.push(ripple);
    }
    if (!ripple) ripple = ripples.reduce((a, b) => a.life >= b.life ? a : b);
    ripple.life = 0;
    ripple.mesh.position.copy(node.mesh.position);
    ripple.mesh.scale.setScalar(1);
    ripple.mesh.material.color.setHex(node.color);
    ripple.mesh.material.opacity = 0.7;
    ripple.mesh.visible = true;
  }

  let clockTime = 0;
  const worldPos = new THREE.Vector3();

  /**
   * 毎フレーム呼び出す更新関数
   * @param {number} dt 経過時間（秒）
   * @param {THREE.Vector3[]} actorPositions プレイヤーやAIのワールド座標配列
   */
  function update(dt, actorPositions = []) {
    const elapsed = Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.25));
    const clampedDt = Math.min(elapsed, 0.05);
    clockTime += clampedDt;
    quietTime += elapsed;

    // ノードごとのアニメーションと接近判定
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (node.cooldown > 0) node.cooldown -= elapsed;
      if (node.energy > 0) node.energy = Math.max(0, node.energy - clampedDt * 1.4);
      if (node.memory > 0) node.memory = Math.max(0, node.memory - clampedDt * 0.06);

      node.mesh.position.y = node.baseY + Math.sin(clockTime * 1.8 + node.phase) * 0.14 + node.energy * 0.28;
      node.mesh.rotation.y += clampedDt * (0.6 + node.energy * 3.0);
      node.mesh.rotation.x = Math.sin(clockTime * 0.9 + node.phase) * 0.25;

      const scale = 1.0 + node.energy * 0.45 + node.memory * 0.12;
      node.mesh.scale.setScalar(scale);
      node.mesh.material.emissiveIntensity = 0.2 + node.energy * 1.6 + node.memory * 0.4;
      markers[i].material.opacity = 0.35 + node.energy * 0.6;
      markers[i].scale.setScalar(1 + node.energy * 0.35);

      // プレイヤー・AIの接近でトリガー
      node.mesh.getWorldPosition(worldPos);
      const proximityRadius = node.occupied ? 1.3 : 1.15;
      const occupied = actorPositions.some(pos => {
        if (!pos) return false;
        const dx = pos.x - worldPos.x;
        const dz = pos.z - worldPos.z;
        return dx * dx + dz * dz < proximityRadius * proximityRadius;
      });
      if (!autoEcho) {
        // Track occupancy without recording accidental notes in manual mode.
        node.occupied = occupied;
      } else if (!occupied) {
        node.occupied = false;
      } else if (!node.occupied) {
        // Keep a quick re-entry pending only while the visitor remains nearby.
        // Once played, holding position must not repeat the note.
        if (node.cooldown <= 0) {
          node.occupied = true;
          triggerNode(i, false);
        }
      }
    }

    // Echo both the order and rhythm of the visitor's phrase.
    if ((replayRequested || wasEchoing || (autoEcho && quietTime >= 1.2)) && echoRemaining > 0 && phrase.length) {
      if (!wasEchoing) {
        wasEchoing = true;
        replayRequested = false;
        echoTimer = 0;
      }
      echoTimer -= elapsed;
      if (echoTimer <= 0) {
        refreshScore(phraseStep);
        trailFrom = phrase[phraseStep].index;
        triggerNode(trailFrom, true);
        echoRemaining--;
        phraseStep = (phraseStep + 1) % phrase.length;
        trailDuration = (phraseStep === 0 ? 0.65 : phrase[phraseStep].interval) / playbackRates[playbackRateIndex];
        echoTimer += trailDuration;
      }
    } else if (wasEchoing && (echoTimer -= elapsed) <= 0) {
      wasEchoing = false;
      quietTime = 0;
      refreshScore();
    }

    trail.visible = wasEchoing && echoRemaining > 0 && trailFrom >= 0;
    if (trail.visible) {
      const next = nodes[phrase[phraseStep].index];
      const progress = Math.max(0, Math.min(1, 1 - echoTimer / trailDuration));
      trail.position.copy(nodes[trailFrom].mesh.position).lerp(next.mesh.position, progress);
      trail.position.y += Math.sin(progress * Math.PI) * 0.45;
      trailMat.color.setHex(next.color);
    }

    // Expand once per beat, then hide when the phrase is no longer playing.
    pulse.visible = wasEchoing && trailDuration > 0;
    if (pulse.visible) {
      const beat = Math.max(0, Math.min(1, 1 - echoTimer / trailDuration));
      pulse.scale.setScalar(1 + beat * 2.4);
      pulseMat.opacity = 0.8 * (1 - beat);
    }

    // The existing floor ring communicates the phrase lifecycle without audio.
    // Blue fades through the eight-second editing window; amber marks playback.
    if (wasEchoing) {
      baseMat.color.setHex(0xffb74d);
      baseMat.opacity = 0.45 + 0.15 * Math.sin(clockTime * 5);
    } else if (!autoEcho) {
      baseMat.color.setHex(0xb39ddb);
      baseMat.opacity = 0.45;
    } else if (phrase.length && (echoRemaining > 0 || quietTime < 8)) {
      baseMat.color.setHex(0x4fc3f7);
      baseMat.opacity = 0.18 + 0.42 * (echoRemaining > 0 ? 1 : Math.max(0, 1 - quietTime / 8));
    } else {
      baseMat.color.setHex(0xffffff);
      baseMat.opacity = 0.18;
    }

    // 波紋の拡大・フェードアウト
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      if (!r.mesh.visible) continue;
      r.life += clampedDt;
      const t = r.life / r.maxLife;
      if (t >= 1) {
        r.mesh.visible = false;
      } else {
        const s = 1 + t * 3.2;
        r.mesh.scale.set(s, s, s);
        r.mesh.material.opacity = (1 - t) * 0.65;
      }
    }
  }

  return {
    group,
    update,
    triggerNode,
    undoNote,
    toggleAutoEcho() {
      autoEcho = !autoEcho;
      if (!autoEcho) restartEcho();
      return autoEcho;
    },
    isAutoEcho: () => autoEcho,
    getPlaybackRate: () => playbackRates[playbackRateIndex],
    cyclePlaybackRate() {
      const previous = playbackRates[playbackRateIndex];
      playbackRateIndex = (playbackRateIndex + 1) % playbackRates.length;
      try {
        globalThis.localStorage.setItem(rateKey, String(playbackRates[playbackRateIndex]));
      } catch { /* Retain the session setting. */ }
      const rate = playbackRates[playbackRateIndex];
      // Preserve beat progress when changing speed during playback.
      echoTimer *= previous / rate;
      trailDuration *= previous / rate;
      return rate;
    },
    savePhrase,
    loadPhrase,
    hasMemory: slot => Number.isInteger(slot) && Boolean(memories[slot]),
    clearPhrase() {
      pendingTone = null;
      phrase.length = 0;
      restartEcho();
      for (const node of nodes) {
        node.memory = 0;
        node.energy = 0;
      }
      for (const ripple of ripples) ripple.mesh.visible = false;
      for (const voice of voiceGains.keys()) {
        try { releaseVoice(voice, audioCtx.currentTime); } catch { /* already stopped */ }
      }
      activeVoices.clear();
    },
    replayPhrase() {
      if (!phrase.length) return;
      restartEcho();
      // Explicit replay should start on the next frame, not after the idle delay.
      replayRequested = true;
    },
    getInteractionPoints() {
      return nodes.map((node, index) => ({
        index,
        target: {
          x: group.position.x + node.mesh.position.x,
          z: group.position.z + node.mesh.position.z,
        },
      }));
    },
    dispose() {
      disposed = true;
      window.removeEventListener('pointerup', onAudioGesture, true);
      window.removeEventListener('keydown', onAudioGesture, true);
      pendingTone = null;
      baseGeo.dispose();
      baseMat.dispose();
      nodeGeo.dispose();
      rippleGeo.dispose();
      plateTexture.dispose();
      plateGeo.dispose();
      plateMat.dispose();
      standGeo.dispose();
      standMat.dispose();
      trailGeo.dispose();
      trailMat.dispose();
      cursorGeo.dispose();
      cursorMat.dispose();
      scoreGeo.dispose();
      scorePathGeo.dispose();
      scorePathMat.dispose();
      markerGeo.dispose();
      pulseGeo.dispose();
      pulseMat.dispose();
      for (const marker of markers) marker.material.dispose();
      for (const mesh of score) mesh.material.dispose();

      for (const n of nodes) n.mesh.material.dispose();
      for (const r of ripples) r.mesh.material.dispose();
      for (const voice of voiceGains.keys()) {
        try { voice.stop(); } catch { /* already stopped */ }
      }
      activeVoices.clear();
      if (audioCtx) audioCtx.close().catch(() => {});
    },
  };
}
