// グランドピアノの造形と鍵の動き。プラグイン配線（操作・入力・共有）は
// index.js が持ち、ここは置くだけで成立する物として返す。
//
//   const piano = createGrandPiano({ position: [2, 0, -3], yaw: Math.PI / 2 });
//   roomGroup.add(piano.group);
//   colliders.push(...piano.colliders);
//   seats.push(piano.seat);
//   // 毎フレーム piano.update(dt)。鍵は pressKey / releaseKey / setPedal、
//   // 旋律は playMelody()。
//
// ローカル座標: 原点は本体中心の床、鍵盤は -z 側、尾は +z 側。
// 奏者は -z 側に座って +z を向き、低音は左手側（+x）、高音は右手側（-x）。
// yaw=0 で奏者は +z を向く。寸法は実物比（幅1.48m・奥行き1.7m・高さ1.0m）。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { staticCanvasTexture } from '../../canvas-texture.js';
import {
  createLivePianoKeys, hasBlackKeyAfter, pianoBlackKeyDips, pianoKeyDips,
  pianoWhiteKeyX, PIANO_MELODY, PIANO_MELODY_SECONDS, PIANO_WHITE_KEYS,
  PIANO_WHITE_KEY_WIDTH
} from './keys.js';

const OPTIONS = new Set(['position', 'yaw', 'melody', 'melodySeconds', 'bench', 'color', 'name']);

function normalizePosition(position) {
  const values = Array.isArray(position)
    ? position
    : [position?.x ?? 0, position?.y ?? 0, position?.z ?? 0];
  if (values.length !== 3 || !values.every(Number.isFinite))
    throw new Error('createGrandPiano: position は [x, y, z] か { x, y, z } の数で指定してください');
  return { x: values[0], y: values[1], z: values[2] };
}

// 描き込みテクスチャ。document が無い環境（Node のテスト）では作らず、
// 呼び出し側が単色素材に落とす。
function paintedTexture(paint) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  paint(canvas.getContext('2d', { willReadFrequently: true }));
  const texture = staticCanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export function createGrandPiano(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options))
    throw new Error('createGrandPiano: オプションはオブジェクトで指定してください');
  const unknown = Object.keys(options).filter((key) => !OPTIONS.has(key));
  if (unknown.length)
    throw new Error(`createGrandPiano: 知らないオプション ${unknown.join('・')}（使えるのは ${[...OPTIONS].join('・')}）`);
  const {
    position = [0, 0, 0], yaw = 0, melody = PIANO_MELODY, melodySeconds,
    bench = true, color = 0x2a2530, name = 'grand-piano'
  } = options;
  if (!Number.isFinite(yaw)) throw new Error('createGrandPiano: yaw は数（ラジアン）で指定してください');
  if (!Array.isArray(melody) || !melody.length)
    throw new Error('createGrandPiano: melody は { midi, at, gain } の配列で指定してください');
  const pos = normalizePosition(position);
  const playSeconds = melodySeconds ??
    (melody === PIANO_MELODY ? PIANO_MELODY_SECONDS : Math.max(...melody.map((n) => n.at)) + 0.6);

  const group = new THREE.Group();
  group.name = name;
  group.position.set(pos.x, pos.y, pos.z);
  group.rotation.y = yaw;

  const material = (matColor, opts = {}) =>
    new THREE.MeshStandardMaterial({ color: matColor, roughness: 0.75, ...opts });
  const body = new THREE.MeshPhysicalMaterial({
    color, roughness: 0.2, metalness: 0.05, clearcoat: 0.9, clearcoatRoughness: 0.12
  });
  const bronze = material(0xb9975c, { roughness: 0.35, metalness: 0.75 });
  const dark = material(0x1c1a20, { roughness: 0.5 });
  const walnut = material(0x5a4230, { roughness: 0.6 });

  const add = (geometry, x, y, z, mat, parent = group) => {
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const box = (x, y, z, w, h, d, mat, parent = group) =>
    add(new THREE.BoxGeometry(w, h, d), x, y, z, mat, parent);
  const rod = (x, y, z, radiusTop, radiusBottom, height, mat, segments = 12, parent = group) =>
    add(new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments), x, y, z, mat, parent);
  const rodBetween = (parent, from, to, radius, mat) => {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const length = a.distanceTo(b);
    const mesh = add(new THREE.CylinderGeometry(radius, radius, length, 10), 0, 0, 0, mat, parent);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(
      new THREE.Vector3(0, 1, 0), b.sub(a).normalize()
    );
    return mesh;
  };

  // 輪郭（直線の背・曲線のベントサイド・尾）から押出成形し、開いた大屋根の
  // 下に金色の響板と弦・フレームを見せる。背と低音は +x 側、ベントサイドと
  // 高音は -x 側（逆だと両手が交差する）。
  const hw = 0.74, front = 0.85, tail = -0.85;
  // 平面形。shape の y は南（鍵盤側）を正とし、押出後に z=-y になる。
  const outline = (scale = 1) => {
    const shape = new THREE.Shape();
    shape.moveTo(hw * scale, front * scale);
    shape.lineTo(-hw * scale, front * scale);
    shape.lineTo(-hw * scale, 0.32 * scale);
    shape.bezierCurveTo(-hw * scale, -0.28 * scale, -0.42 * scale, tail * scale, 0.02 * scale, tail * scale);
    shape.quadraticCurveTo(0.52 * scale, tail * scale, hw * scale, -0.52 * scale);
    shape.closePath();
    return shape;
  };
  const extrude = (shape, depth, bevel = 0.012) => {
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
      bevelSegments: 2, curveSegments: 28
    });
    geometry.rotateX(-Math.PI / 2);
    return geometry;
  };
  // 本体と上縁のリム。リムは響板を覆わないよう内側をくり抜く。
  add(extrude(outline(), 0.3), 0, 0.68, 0, body);
  const rimShape = outline(1.012);
  rimShape.holes.push(outline(0.94));
  add(extrude(rimShape, 0.028, 0.006), 0, 0.975, 0, body);
  // 響板（金色の板に弦の扇とフレームを描き込む）。
  const seeded = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const soundboardTex = paintedTexture((ctx) => {
    const board = ctx.createLinearGradient(0, 0, 512, 512);
    board.addColorStop(0, '#c79a4e');
    board.addColorStop(0.55, '#a87c38');
    board.addColorStop(1, '#8a6228');
    ctx.fillStyle = board; ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(90,60,20,0.35)'; ctx.lineWidth = 1;
    for (let x = 0; x < 512; x += 7) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 26, 512); ctx.stroke();
    }
    // 弦: 鍵盤側（下）から尾（上）へ扇状に張る。
    ctx.strokeStyle = 'rgba(240,226,180,0.75)'; ctx.lineWidth = 1.1;
    for (let i = 0; i < 42; i++) {
      const x0 = 36 + i * 10.6;
      ctx.beginPath(); ctx.moveTo(x0, 500);
      ctx.lineTo(256 + (x0 - 256) * 0.42, 26 + Math.abs(i - 21) * 3.4); ctx.stroke();
    }
    // 鋳鉄フレームの支柱。
    ctx.strokeStyle = '#6e5326'; ctx.lineWidth = 17; ctx.lineCap = 'round';
    for (const [x0, x1] of [[70, 150], [190, 238], [322, 330], [442, 392]]) {
      ctx.beginPath(); ctx.moveTo(x0, 492); ctx.lineTo(x1, 44); ctx.stroke();
    }
    ctx.fillStyle = '#2a2118'; ctx.fillRect(0, 462, 512, 50);
  });
  let soundboardMat;
  if (soundboardTex) {
    soundboardTex.repeat.set(1 / (hw * 2), 1 / 1.7);
    soundboardTex.offset.set(0.5, 0.5);
    soundboardMat = material(0xffffff, { map: soundboardTex, roughness: 0.42, metalness: 0.35 });
  } else {
    soundboardMat = material(0xa87c38, { roughness: 0.42, metalness: 0.35 });
  }
  add(extrude(outline(0.93), 0.018, 0), 0, 0.986, 0, soundboardMat);
  // 大屋根。背（+x 側）の蝶番で開き、突き上げ棒で支える。
  const lidHolder = new THREE.Group();
  lidHolder.position.set(hw, 1.01, 0);
  lidHolder.rotation.z = -0.55;
  group.add(lidHolder);
  const lid = add(extrude(outline(), 0.03), -hw, 0, 0, body, lidHolder);
  // 蓋の裏側は少し暖かい黒にして、真っ黒に潰れず面が読めるようにする。
  add(extrude(outline(0.97), 0.006, 0), -hw, -0.008, 0,
    material(0x3a2e28, { roughness: 0.45 }), lidHolder);
  lid.name = 'grand-piano-lid';
  box(-hw, 0.045, -0.52, 1.4, 0.008, 0.02, dark, lidHolder);
  for (const hz of [-0.55, 0, 0.55]) {
    rod(hw - 0.01, 1.01, hz, 0.016, 0.016, 0.16, bronze, 10).rotation.x = Math.PI / 2;
  }
  const lidPoint = new THREE.Vector3(-1.18, 0, 0.12)
    .applyAxisAngle(new THREE.Vector3(0, 0, 1), -0.55).add(new THREE.Vector3(hw, 1.01, 0));
  rodBetween(group, [-0.52, 0.99, 0.12], lidPoint.toArray(), 0.013, walnut);
  // 鍵盤まわり: 鍵盤台・頬木・鍵盤蓋・譜面台と楽譜。
  box(0, 0.685, -0.79, 1.36, 0.09, 0.42, body);
  box(0, 0.63, -0.97, 1.36, 0.05, 0.05, body);
  for (const side of [-1, 1]) {
    box(side * 0.645, 0.74, -0.8, 0.07, 0.17, 0.38, body);
  }
  const fallboard = box(0, 0.86, -0.6, 1.24, 0.3, 0.035, body);
  fallboard.rotation.x = -0.42;
  const plate = box(0, 0.9, -0.655, 0.34, 0.045, 0.012, bronze);
  plate.rotation.x = -0.42;
  const sheetTex = paintedTexture((ctx) => {
    ctx.fillStyle = '#f2ead8'; ctx.fillRect(0, 0, 512, 512);
    ctx.strokeStyle = '#8a8172'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(256, 24); ctx.lineTo(256, 488); ctx.stroke();
    const rnd = seeded(419);
    for (const pageX of [36, 292]) {
      for (let staff = 0; staff < 4; staff++) {
        const top = 66 + staff * 112;
        ctx.strokeStyle = '#4a4238'; ctx.lineWidth = 1.6;
        for (let line = 0; line < 5; line++) {
          ctx.beginPath(); ctx.moveTo(pageX, top + line * 9);
          ctx.lineTo(pageX + 184, top + line * 9); ctx.stroke();
        }
        ctx.fillStyle = '#2e241e';
        for (let note = 0; note < 9; note++) {
          const nx = pageX + 14 + note * 20, ny = top + rnd() * 34;
          ctx.beginPath(); ctx.ellipse(nx, ny, 5.5, 4, -0.4, 0, Math.PI * 2); ctx.fill();
          ctx.fillRect(nx + 4.6, ny - 26, 1.8, 26);
        }
      }
    }
  });
  const deskPanel = box(0, 1.04, -0.52, 0.72, 0.46, 0.02,
    sheetTex
      ? material(0xffffff, { map: sheetTex, roughness: 0.9 })
      : material(0xf2ead8, { roughness: 0.9 }));
  deskPanel.rotation.x = -0.3;
  box(0, 0.83, -0.575, 0.76, 0.03, 0.06, body);
  // 白鍵36鍵と、2-3の組の黒鍵。演奏で沈む。
  const ivory = material(0xf6f0e2, { roughness: 0.32 });
  const ebony = material(0x141216, { roughness: 0.28 });
  const whiteKeys = [];
  const blackKeys = new Map();
  for (let i = 0; i < PIANO_WHITE_KEYS; i++) {
    const x = pianoWhiteKeyX(i);
    const key = box(x, 0.724, -0.895, PIANO_WHITE_KEY_WIDTH - 0.0016, 0.022, 0.15, ivory);
    key.name = 'grand-piano-key';
    key.userData.moving = true;
    whiteKeys.push({ mesh: key, baseY: 0.724 });
    if (hasBlackKeyAfter(i) && i < PIANO_WHITE_KEYS - 1) {
      const black = box(x - PIANO_WHITE_KEY_WIDTH / 2, 0.747, -0.862, 0.019, 0.03, 0.095, ebony);
      black.name = 'grand-piano-key';
      black.userData.moving = true;
      blackKeys.set(i, { mesh: black, baseY: 0.747 });
    }
  }
  // 脚3本（角柱のテーパー＋真鍮キャスター）とペダル柱・ペダル3つ。
  for (const [lx, lz] of [[0.6, -0.6], [-0.6, -0.6], [0.28, 0.6]]) {
    const leg = add(new THREE.CylinderGeometry(0.052, 0.07, 0.62, 4), lx, 0.37, lz, body);
    leg.rotation.y = Math.PI / 4;
    rod(lx, 0.045, lz, 0.045, 0.055, 0.05, bronze, 14);
    const wheel = add(new THREE.TorusGeometry(0.032, 0.013, 8, 18), lx, 0.032, lz, dark);
    wheel.rotation.y = Math.PI / 2;
  }
  for (const side of [-1, 1]) {
    box(side * 0.09, 0.36, -0.42, 0.035, 0.52, 0.035, body);
  }
  box(0, 0.1, -0.42, 0.3, 0.07, 0.1, body);
  for (const px of [-0.07, 0, 0.07]) {
    const pedal = box(px, 0.075, -0.5, 0.032, 0.016, 0.11, bronze);
    pedal.rotation.x = 0.16;
  }
  // ピアノ椅子（座面天端 0.48）。席として座れる。
  if (bench) {
    const cushion = add(new RoundedBoxGeometry(0.92, 0.07, 0.34, 2, 0.025),
      0, 0.445, -1.22, material(0x4a3b4f, { roughness: 0.85 }));
    cushion.name = 'grand-piano-bench';
    box(0, 0.39, -1.22, 0.86, 0.05, 0.3, body);
    for (const dx of [-0.38, 0.38]) for (const dz of [-0.11, 0.11]) {
      box(dx, 0.185, -1.22 + dz, 0.045, 0.37, 0.045, body);
    }
  }

  // ローカル座標をワールド座標へ（yaw 回転）。
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const toWorld = (lx, ly, lz) => ({
    x: pos.x + lx * cos + lz * sin,
    y: pos.y + ly,
    z: pos.z - lx * sin + lz * cos
  });
  // ローカルの矩形をワールドの AABB コライダーへ。
  const colliderOf = (minX, maxX, minZ, maxZ, topY, id) => {
    const corners = [[minX, minZ], [minX, maxZ], [maxX, minZ], [maxX, maxZ]]
      .map(([lx, lz]) => toWorld(lx, 0, lz));
    return {
      id,
      minX: Math.min(...corners.map((c) => c.x)),
      maxX: Math.max(...corners.map((c) => c.x)),
      minZ: Math.min(...corners.map((c) => c.z)),
      maxZ: Math.max(...corners.map((c) => c.z)),
      topY: pos.y + topY
    };
  };
  const colliders = [colliderOf(-hw, hw, -1.0, 0.85, 1.0, 'grand-piano')];
  if (bench) colliders.push(colliderOf(-0.46, 0.46, -1.39, -1.05, 0.48, 'grand-piano-bench'));
  const seatPoint = toWorld(0, 0, -1.22);
  const seat = bench ? {
    x: seatPoint.x, wz: seatPoint.z, seatY: pos.y + 0.48,
    faceYaw: yaw, approachYaw: yaw + Math.PI, approachDistance: 0.5,
    kind: 'piano-bench'
  } : null;

  const liveKeys = createLivePianoKeys();
  let melodyElapsed = Number.POSITIVE_INFINITY;
  let keysDipped = false;
  const applyDips = () => {
    const live = liveKeys.dips();
    const playing = melodyElapsed < playSeconds;
    if (!playing && !live.white.size && !live.black.size && !keysDipped) return;
    const whiteDips = playing ? pianoKeyDips(melody, melodyElapsed) : new Map();
    const blackDips = playing ? pianoBlackKeyDips(melody, melodyElapsed) : new Map();
    whiteKeys.forEach((key, index) => {
      const depth = Math.max(whiteDips.get(index) ?? 0, live.white.get(index) ?? 0);
      key.mesh.position.y = key.baseY - depth * 0.012;
    });
    for (const [index, key] of blackKeys) {
      const depth = Math.max(blackDips.get(index) ?? 0, live.black.get(index) ?? 0);
      key.mesh.position.y = key.baseY - depth * 0.01;
    }
    keysDipped = whiteDips.size > 0 || blackDips.size > 0 ||
      live.white.size > 0 || live.black.size > 0;
  };

  let disposed = false;
  return {
    group,
    colliders,
    seat,
    position: { ...pos },
    yaw,
    melody,
    melodySeconds: playSeconds,
    // 鍵盤中心と操作対象（ワールド座標）。
    keysCenter: toWorld(0, 0.75, -0.88),
    target: toWorld(0, 0.78, -0.9),
    toWorld,
    update(dt) {
      if (melodyElapsed < playSeconds) melodyElapsed += Math.max(0, dt || 0);
      applyDips();
    },
    // 旋律を始める。演奏中なら false（重ねて始めない）。
    playMelody() {
      if (melodyElapsed < playSeconds) return false;
      melodyElapsed = 0;
      applyDips();
      return true;
    },
    // 旋律を途中で止める（鍵の沈みも戻す）。演奏中でなければ false。
    stopMelody() {
      if (melodyElapsed >= playSeconds) return false;
      melodyElapsed = Number.POSITIVE_INFINITY;
      applyDips();
      return true;
    },
    isPlayingMelody: () => melodyElapsed < playSeconds,
    melodyElapsed: () => melodyElapsed,
    pressKey(midi, velocity = 100) {
      liveKeys.press(midi, velocity);
      applyDips();
    },
    releaseKey(midi) {
      liveKeys.release(midi);
      applyDips();
    },
    setPedal(down) {
      const result = liveKeys.setPedal(down);
      applyDips();
      return result;
    },
    pedalDown: () => liveKeys.pedalDown(),
    liveMidis: () => liveKeys.activeMidis(),
    clearLiveKeys() {
      liveKeys.clear();
      applyDips();
    },
    isAnimating: () => melodyElapsed < playSeconds || liveKeys.activeMidis().length > 0,
    dispose() {
      if (disposed) return;
      disposed = true;
      group.removeFromParent();
      const geometries = new Set();
      const materials = new Set();
      group.traverse((object) => {
        if (object.geometry) geometries.add(object.geometry);
        for (const mat of [].concat(object.material ?? [])) materials.add(mat);
      });
      for (const geometry of geometries) geometry.dispose();
      for (const mat of materials) {
        mat.map?.dispose();
        mat.dispose();
      }
    }
  };
}
