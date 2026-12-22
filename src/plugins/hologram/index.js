// ホログラム表示プラグイン。浮かぶ半透明パネルに文字と選択肢を描き、
// パネル上の選択肢を直接クリック／タップして選べる。
//
// 簡単な使い方（題・本文・選択肢を渡すだけ）:
//   const hologram = createHologram({ group, position: [0, 1.6, -3], hooks });
//   hologram.setContent({ title: '問題', body: '…', choices: ['A', 'B', 'C', 'D'] });
//   hologram.onSelect = (index, choice) => { … };
//
// 自分で描く使い方（クイズのように状態で色を変える等）:
//   hologram.redraw((ctx, w, h) => { … });
//   const button = hologram.addButton({ x, y, w, h, onClick });
//   button.redraw((ctx, w, h) => { … });
//
// クリックは input:primary-start フックで受ける。マウス・タッチ・
// ポインターロック中の画面中心が同じ経路になる。DOMへ直接リスナーを
// 張らないので、メニュー表示中などの入力の扱いは既存の仕組みに従う。
// 内容の共有（マルチプレイ）は使う側の責務。setContent を共有状態の
// apply から呼ぶ。
import * as THREE from 'three';

// 選択肢の矩形（UV座標、v は上から）。描画と当たり判定で同じ配置を使う。
export function choiceRects(count) {
  if (!Number.isInteger(count) || count < 0)
    throw new Error(`hologram: choices count must be a non-negative integer, got ${count}`);
  const rects = [];
  const top = 0.42;
  const gap = 0.02;
  const height = count ? Math.min(0.12, (0.96 - top - gap * (count - 1)) / count) : 0;
  for (let i = 0; i < count; i++)
    rects.push({ x: 0.06, y: top + i * (height + gap), width: 0.88, height });
  return rects;
}

// UV（u: 左→右、v: 上→下）から選択肢の番号を返す。外れたら -1。
export function hitChoice(rects, u, v) {
  return rects.findIndex((r) => u >= r.x && u <= r.x + r.width && v >= r.y && v <= r.y + r.height);
}

const toVector3 = (position) => {
  const v = Array.isArray(position)
    ? new THREE.Vector3(position[0], position[1], position[2])
    : position?.clone?.();
  if (!v || ![v.x, v.y, v.z].every(Number.isFinite))
    throw new Error('hologram: position must be [x, y, z] or a Vector3 with finite values');
  return v;
};

export function createHologram({
  group,
  position = [0, 1.6, 0],
  rotationY = 0,
  width = 2.4,
  height = 1.5,
  hooks = null,
  camera = null,
  reach = 4.5,
  canClick = () => true,
  accent = '#39d5ff'
} = {}) {
  if (!group?.add) throw new Error('hologram: group is required');
  if (!(width > 0) || !(height > 0))
    throw new Error(`hologram: width and height must be positive, got ${width} x ${height}`);
  if (!(reach > 0)) throw new Error(`hologram: reach must be positive, got ${reach}`);
  const origin = toVector3(position);

  const root = new THREE.Group();
  root.position.copy(origin);
  root.rotation.y = rotationY;
  group.add(root);

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = Math.round((1024 * height) / width);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const panel = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  root.add(panel);
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(width + 0.12, height + 0.12),
    new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  glow.position.z = -0.02;
  root.add(glow);
  // 投影台座。浮いている表示だと分かるように、パネルの下に置く。
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.45, 0.18, 24),
    new THREE.MeshStandardMaterial({ color: 0x22384a, roughness: 0.5, metalness: 0.4 })
  );
  base.position.y = -height / 2 - 0.55;
  root.add(base);
  const beam = new THREE.Mesh(
    new THREE.ConeGeometry(width * 0.42, 0.55, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  beam.position.y = -height / 2 - 0.28;
  root.add(beam);

  const buttons = [];
  const addButton = ({ x: bx, y: by, w, h, onClick }) => {
    if (![bx, by, w, h].every(Number.isFinite) || !(w > 0) || !(h > 0))
      throw new Error(`hologram: button needs finite x/y and positive w/h, got ${bx}, ${by}, ${w}, ${h}`);
    if (typeof onClick !== 'function') throw new Error('hologram: button onClick must be a function');
    const btnCanvas = document.createElement('canvas');
    btnCanvas.width = 512;
    btnCanvas.height = Math.max(64, Math.round((512 * h) / w));
    const btnCtx = btnCanvas.getContext('2d', { willReadFrequently: true });
    const btnTex = new THREE.CanvasTexture(btnCanvas);
    btnTex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ map: btnTex, transparent: true, depthWrite: false })
    );
    mesh.position.set(bx, by, 0.02);
    root.add(mesh);
    const button = {
      mesh,
      canvas: btnCanvas,
      ctx: btnCtx,
      texture: btnTex,
      onClick,
      redraw(draw) {
        draw(btnCtx, btnCanvas.width, btnCanvas.height);
        btnTex.needsUpdate = true;
      }
    };
    buttons.push(button);
    return button;
  };

  let content = { title: '', body: '', choices: [] };
  let currentCamera = camera;
  let disposed = false;
  let elapsed = 0;
  const offs = [];

  // パネルの表側（+Z側）から見ているときだけ選べる。裏側は文字が
  // 鏡像で読めないので、クリックを受け付けない。
  const facingCamera = (cam) => {
    if (!cam) return false;
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
    const toCamera = cam.getWorldPosition(new THREE.Vector3()).sub(root.getWorldPosition(new THREE.Vector3()));
    return normal.dot(toCamera) > 0;
  };

  const ray = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  // NDC（-1..1）から選択肢番号を返す。外れたら -1。テストや VR 入力からも使える。
  const pick = (ndc, cam = currentCamera) => {
    if (!cam || !content.choices.length || !facingCamera(cam)) return -1;
    ray.setFromCamera(new THREE.Vector2(ndc.x, ndc.y), cam);
    const hit = ray.intersectObject(panel, false)[0];
    if (!hit?.uv || hit.distance > reach) return -1;
    return hitChoice(choiceRects(content.choices.length), hit.uv.x, 1 - hit.uv.y);
  };

  const wrap = (text, maxWidth, font) => {
    ctx.font = font;
    const lines = [];
    for (const paragraph of String(text).split('\n')) {
      let line = '';
      for (const ch of paragraph) {
        if (ctx.measureText(line + ch).width > maxWidth && line) {
          lines.push(line);
          line = ch;
        } else line += ch;
      }
      lines.push(line);
    }
    return lines;
  };

  const drawContent = () => {
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(8, 32, 48, 0.72)';
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.roundRect(6, 6, w - 12, h - 12, 28);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#eaf9ff';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    let y = h * 0.05;
    for (const line of wrap(content.title, w * 0.88, `bold ${Math.round(h * 0.075)}px sans-serif`)) {
      ctx.font = `bold ${Math.round(h * 0.075)}px sans-serif`;
      ctx.fillText(line, w * 0.06, y);
      y += h * 0.09;
    }
    ctx.fillStyle = '#bfe9ff';
    for (const line of wrap(content.body, w * 0.88, `${Math.round(h * 0.055)}px sans-serif`)) {
      if (y > h * 0.38) break;
      ctx.font = `${Math.round(h * 0.055)}px sans-serif`;
      ctx.fillText(line, w * 0.06, y);
      y += h * 0.07;
    }
    const rects = choiceRects(content.choices.length);
    content.choices.forEach((choice, i) => {
      const r = rects[i];
      ctx.fillStyle = 'rgba(57, 213, 255, 0.16)';
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(r.x * w, r.y * h, r.width * w, r.height * h, 16);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = `${Math.round(r.height * h * 0.52)}px sans-serif`;
      ctx.fillText(String(choice), (r.x + 0.03) * w, r.y * h + r.height * h * 0.24, r.width * w * 0.94);
    });
    texture.needsUpdate = true;
  };

  const api = {
    root,
    panel,
    canvas,
    ctx,
    texture,
    onSelect: null,
    addButton,
    pick,
    redraw(draw) {
      draw(ctx, canvas.width, canvas.height);
      texture.needsUpdate = true;
    },
    setContent(next = {}) {
      const merged = { title: '', body: '', choices: [], ...next };
      if (!Array.isArray(merged.choices)) throw new Error('hologram: choices must be an array');
      content = merged;
      drawContent();
    },
    getContent: () => ({ ...content, choices: [...content.choices] }),
    update(dt) {
      elapsed += dt;
      root.position.y = origin.y + Math.sin(elapsed * 1.4) * 0.045;
      root.rotation.y = rotationY + Math.sin(elapsed * 0.5) * 0.03;
      glow.material.opacity = 0.13 + Math.sin(elapsed * 2.2) * 0.04;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const off of offs.splice(0)) off?.();
      group.remove(root);
      root.traverse((obj) => {
        obj.geometry?.dispose?.();
        const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const material of materials) {
          material?.map?.dispose?.();
          material?.dispose?.();
        }
      });
    }
  };

  if (hooks?.on) {
    const off = hooks.on('frame', (dt, frameCamera) => {
      if (frameCamera) currentCamera = frameCamera;
    });
    if (typeof off === 'function') offs.push(off);
  }
  if (hooks?.filter) {
    const off = hooks.filter('input:primary-start', (handled, event) => {
      if (handled || disposed || !currentCamera || !group.visible || !canClick()) return handled;
      if (!facingCamera(currentCamera)) return handled;
      if (typeof document !== 'undefined' && document.pointerLockElement) pointer.set(0, 0);
      else {
        const rect = event?.target?.getBoundingClientRect?.();
        if (!rect?.width || !rect?.height) return handled;
        pointer.set(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          1 - ((event.clientY - rect.top) / rect.height) * 2
        );
      }
      ray.setFromCamera(pointer, currentCamera);
      // 自分で描くボタンが手前にあるので、そちらを先に当てる。
      const buttonHit = ray.intersectObjects(
        buttons.map((b) => b.mesh),
        false
      )[0];
      if (buttonHit && buttonHit.distance <= reach) {
        const button = buttons.find((b) => b.mesh === buttonHit.object);
        if (button) {
          button.onClick();
          return true;
        }
      }
      const index = pick(pointer, currentCamera);
      if (index < 0) return handled;
      api.onSelect?.(index, content.choices[index]);
      return true;
    });
    if (typeof off === 'function') offs.push(off);
  }
  drawContent();
  return api;
}

export default function hologram(options = {}) {
  const { id = 'hologram', ...rest } = options;
  return {
    id,
    setup(context) {
      const api = createHologram({ hooks: context.hooks, camera: context.camera ?? null, ...rest });
      context.onDispose?.(() => api.dispose());
      return api;
    }
  };
}
