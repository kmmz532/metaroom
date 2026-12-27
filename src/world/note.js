// 手に取って読む紙（メモ・手紙・張り紙）。操作すると目の前へ持ち上がり、もう一度操作するか、離れると元の場所へ戻る。
// 内容は紙に書いてあり、ダイアログは開かない。読んでいる間も歩いて見回せる。
import * as THREE from 'three';

const DISTANCE = 0.45; // 目から紙まで（m）
const FILL = 0.78; // 画面の高さ・幅のうち、紙が占める割合の上限
const LEAVE = 1.2; // 読み始めた場所からこれだけ離れると戻す（m）
const MARGIN = 0.09; // 紙の幅に対する余白

// 幅に収まるように改行する。英単語は途中で分けない
export function wrapLines(text, width, measure) {
  const lines = [];
  for (const paragraph of String(text).split('\n')) {
    let line = '';
    for (const part of paragraph.match(/[!-~]+|[^!-~]/g) ?? []) {
      // 紙の幅より長い語は、文字ごとに分ける
      for (const piece of measure(part) > width ? [...part] : [part]) {
        // 行の先頭に置かない文字は、幅を超えても前の行に続ける
        if (line && measure(line + piece) > width && !/^[、。，．」』）】！？ー…]/.test(piece)) {
          lines.push(line);
          line = piece.trimStart();
        } else line += piece;
      }
    }
    lines.push(line);
  }
  return lines;
}

function drawNote(canvas, { title, text, paper, ink }) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const margin = width * MARGIN;
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, height);
  // 紙の色むらと、縁の焼け
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(70,45,15,0.035)';
    const [x, y] = [(i * 7919) % width, (i * 104729) % height];
    ctx.fillRect(x, y, 4 + (i % 23), 1 + (i % 3));
  }
  const edge = ctx.createRadialGradient(width / 2, height / 2, Math.min(width, height) * 0.4, width / 2, height / 2, Math.hypot(width, height) / 2);
  edge.addColorStop(0, 'rgba(90,60,20,0)');
  edge.addColorStop(1, 'rgba(90,60,20,0.2)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'top';
  const inner = width - margin * 2;
  let top = margin;
  if (title) {
    let size = width * 0.075;
    ctx.font = `bold ${size}px sans-serif`;
    size *= Math.min(1, inner / ctx.measureText(title).width);
    ctx.font = `bold ${size}px sans-serif`;
    ctx.fillText(title, margin, top);
    top += size * 1.35;
    ctx.fillRect(margin, top, inner, Math.max(2, width * 0.003));
    top += size * 0.6;
  }
  // 長い文章は、紙に収まるまで文字を小さくする
  let size = width * 0.06;
  let lines;
  for (;;) {
    ctx.font = `${size}px sans-serif`;
    lines = wrapLines(text, inner, (part) => ctx.measureText(part).width);
    if (lines.length * size * 1.6 <= height - margin - top || size < 12) break;
    size *= 0.94;
  }
  lines.forEach((line, index) => ctx.fillText(line, margin, top + index * size * 1.6));
}

// 置く紙と、読む間だけ目の前に出す紙を作る。object を部屋に置き、toggle() で読む・戻す。
export function createNote(text, { title = '', width = 0.21, height = 0.297, wall = false, paper = '#efe6d0', ink = '#2a241c', scene, camera, hooks, avatar = () => null, invalidate = () => {} }) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.max(64, Math.round((1024 * height) / width));
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  const geometry = new THREE.PlaneGeometry(width, height);
  const sheet = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ map, roughness: 0.95, side: THREE.DoubleSide }));
  sheet.receiveShadow = true;
  const object = new THREE.Group();
  if (!wall) {
    sheet.rotation.x = -Math.PI / 2;
    sheet.position.y = 0.004;
  }
  object.add(sheet);
  // 暗い部屋でも読め、壁や物に隠れない
  const held = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, color: 0xe4e0d8, depthTest: false, depthWrite: false, toneMapped: false, transparent: true }));
  Object.assign(held, { renderOrder: 1000, frustumCulled: false, visible: false, name: 'reading-note' });
  held.userData.floating = true;

  const target = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), scale: new THREE.Vector3() };
  const from = new THREE.Vector3();
  let stopFrame = null;
  let body = null;

  const draw = () => {
    drawNote(canvas, { title: String(title ?? ''), text: String(text ?? ''), paper, ink });
    map.needsUpdate = true;
    invalidate();
  };

  function follow(dt) {
    const player = avatar();
    if (player && body && player.position.distanceTo(body) > LEAVE) return putBack();
    camera.updateWorldMatrix(true, false);
    camera.matrixWorld.decompose(target.position, target.quaternion, target.scale);
    const view = 2 * DISTANCE * Math.tan(THREE.MathUtils.degToRad(camera.fov ?? 60) / 2);
    const size = Math.min((view * FILL) / height, (view * (camera.aspect || 1) * FILL) / width);
    target.position.add(from.set(0, 0, -DISTANCE).applyQuaternion(target.quaternion));
    const rate = 1 - Math.exp(-(Number.isFinite(dt) ? Math.min(dt, 0.1) : 0.016) * 16);
    const moved = held.position.distanceTo(target.position) > 1e-4 || held.quaternion.angleTo(target.quaternion) > 1e-3 || Math.abs(held.scale.x - size) > 1e-3;
    if (!moved) return;
    held.position.lerp(target.position, rate);
    held.quaternion.slerp(target.quaternion, rate);
    held.scale.setScalar(THREE.MathUtils.lerp(held.scale.x, size, rate));
    invalidate();
  }

  function read() {
    if (stopFrame) return;
    body = avatar()?.position.clone() ?? null;
    sheet.updateWorldMatrix(true, false);
    sheet.matrixWorld.decompose(held.position, held.quaternion, held.scale);
    scene.add(held);
    held.visible = true;
    sheet.visible = false;
    stopFrame = hooks.on('frame', follow);
    invalidate();
  }

  function putBack() {
    if (!stopFrame) return;
    stopFrame();
    stopFrame = null;
    held.removeFromParent();
    held.visible = false;
    sheet.visible = true;
    invalidate();
  }

  draw();
  return {
    object,
    get reading() { return stopFrame !== null; },
    read,
    putBack,
    toggle: () => (stopFrame ? putBack() : read()),
    setText(value) {
      text = value;
      draw();
    },
    dispose() {
      putBack();
      object.removeFromParent();
      for (const item of [geometry, sheet.material, held.material, map]) item.dispose();
      invalidate();
    }
  };
}
