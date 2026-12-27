// 画面のプラグイン。物に性質 screen を付けると、その物が画面になり、映像（画面共有など）やページ（URL）を映せる。
//   screen: { width, height, offset?: [x, y, z], rotation?: 度, mesh?: 子のメッシュの名前 }
//     mesh を指定すると、物の中のそのメッシュを画面に使う。省略すると offset の位置に板を作る（板の表は +Z）
//
// 映し方は2つある。
//   映像（showVideo）: video 要素をテクスチャとして画面に貼る。写真にも写る
//   ページ（showElement・showUrl）: 別サイトのページは画像として取り出せないため、要素をそのまま 3D の画面の位置へ
//     射影変換してキャンバスの後ろに置き、画面のメッシュは透明な「穴」にして後ろを見せる（手前の物は正しく画面を隠す）。
//     キャンバスの背景は透明にしておく
//
// options
//   camera: 射影に使うカメラ（既定は context.render.camera）/ container: ページの要素を置く場所（既定は document.body）
//   sharedUrls: true にすると、showUrl で開いた URL と、閉じたことを参加者と共有する（物の id は screen.<物の id>）
// 要素を貼れる表示面は surface.js の createScreen（text/button/row/column/
// video/html 等をレイアウトして1枚に貼る）。ホログラムはその派生。
// フック: 通知 screen:url（{ id, url }）ほかの参加者が URL を共有したとき。閉じたときは url が null
import * as THREE from 'three';
import { EntityObject } from '../../world/entity/entity-object.js';
import { createVisibilityCapture } from './visibility.js';
import { maskClipPath, contourClipPath } from './clip-path.js';
import { createScreen } from './surface.js';

export {
  createScreen,
  createScreenSurface,
  hitRect,
  normalizeScreenContent,
  screenLayout,
  wrappedLineCount
} from './surface.js';

const DEG = Math.PI / 180;
const OCCLUDER = new THREE.MeshBasicMaterial({ color: 0x000000 });
const HOLE = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, blending: THREE.NoBlending });

// 要素の4隅（左上・右上・右下・左下）を画面上の4点へ写す射影変換を、CSS の matrix3d で表す
export function quadTransform(w, h, points) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = points;
  const dx3 = x0 - x1 + x2 - x3;
  const dy3 = y0 - y1 + y2 - y3;
  let g = 0;
  let k = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const dx1 = x1 - x2;
    const dx2 = x3 - x2;
    const dy1 = y1 - y2;
    const dy2 = y3 - y2;
    const det = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / det;
    k = (dx1 * dy3 - dx3 * dy1) / det;
  }
  const a = (x1 - x0 + g * x1) / w;
  const b = (x3 - x0 + k * x3) / h;
  const d = (y1 - y0 + g * y1) / w;
  const e = (y3 - y0 + k * y3) / h;
  return `matrix3d(${a},${d},0,${g / w},${b},${e},0,${k / h},0,0,1,0,${x0},${y0},0,1)`;
}

// 左上・右上・右下・左下
const CORNERS = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1]
];
const tmp = {
  q: new THREE.Quaternion(),
  center: new THREE.Vector3(),
  v: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  viewPos: new THREE.Vector3(),
  eye: new THREE.Vector3()
};
const points = CORNERS.map(() => [0, 0]);

// 画面のメッシュ（中心が原点、表が +Z、大きさ size = [幅, 高さ] m）の4隅を、画面座標へ写す。
// 裏側から見ているときと、一部がカメラの後ろにあるときは null を返す
export function projectQuad(mesh, size, camera, viewport = { width: window.innerWidth, height: window.innerHeight }) {
  const [w, h] = size;
  mesh.getWorldPosition(tmp.center);
  mesh.getWorldQuaternion(tmp.q);
  tmp.normal.set(0, 0, 1).applyQuaternion(tmp.q);
  // VR ではカメラが rig の子になるため、ワールド座標で比べる
  tmp.eye.setFromMatrixPosition(camera.matrixWorld);
  if (tmp.v.copy(tmp.eye).sub(tmp.center).dot(tmp.normal) <= 0) return null;
  for (let i = 0; i < 4; i++) {
    const [cx, cy] = CORNERS[i];
    const v = tmp.v
      .set((cx * w) / 2, (cy * h) / 2, 0)
      .applyQuaternion(tmp.q)
      .add(tmp.center);
    if (tmp.viewPos.copy(v).applyMatrix4(camera.matrixWorldInverse).z > -camera.near) return null;
    v.project(camera);
    points[i][0] = ((v.x + 1) / 2) * viewport.width;
    points[i][1] = ((1 - v.y) / 2) * viewport.height;
  }
  return points;
}

export function safeUrl(value) {
  try {
    if (typeof value !== 'string' || value.length > 2048) return null;
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) return null;
    return u.href;
  } catch {
    return null;
  }
}

function isVisible(mesh) {
  for (let node = mesh; node; node = node.parent) if (!node.visible) return false;
  return true;
}

export function createScreens({ camera, container = document.body, hooks }) {
  const screens = new Map(); // 物の id → { id, mesh, size, original, video, element, url }

  // 映像が流れている間は、操作がなくても滑らかに見える頻度で描画する
  hooks?.filter('render:rate', (rate) => {
    for (const { video, element } of screens.values()) if (element || (video && !video.element.paused)) return Math.max(rate, 30);
    return rate;
  });

  function add(id, { mesh, size }) {
    const screen = { id, mesh, size, original: mesh.material, originalOrder: mesh.renderOrder, video: null, element: null, url: null };
    screens.set(id, screen);
    return () => {
      clear(id);
      screens.delete(id);
    };
  }

  function clear(id) {
    const screen = screens.get(id);
    if (!screen) return;
    if (screen.video) {
      const { element, texture, material, owned } = screen.video;
      texture.dispose();
      material.dispose();
      // 渡された video 要素は利用する側のものなので、そのままにする
      if (owned) {
        element.pause();
        element.srcObject = null;
      }
      screen.video = null;
    }
    if (screen.element) {
      (screen.element.clipWrapper ?? screen.element.wrapper).remove();
      screen.element = null;
    }
    screen.url = null;
    screen.mesh.material = screen.original;
    screen.mesh.renderOrder = screen.originalOrder;
  }

  // 映像を画面に貼る。video は video 要素か MediaStream
  function showVideo(id, video) {
    const screen = screens.get(id);
    if (!screen) return null;
    clear(id);
    let element = video;
    const owned = !(video instanceof HTMLVideoElement);
    if (owned) {
      element = document.createElement('video');
      element.muted = true;
      element.playsInline = true;
      element.srcObject = video;
      element.play().catch(() => {});
    }
    const texture = new THREE.VideoTexture(element);
    texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
    screen.video = { element, texture, material, owned };
    screen.mesh.material = material;
    return element;
  }

  // ページの要素を画面の位置へ重ねる。pixelWidth は要素の横の解像度（縦は画面の縦横比から決める）
  function showElement(id, element, { pixelWidth = 1280, interactive = false } = {}) {
    const screen = screens.get(id);
    if (!screen) return null;
    clear(id);
    const [w, h] = screen.size;
    const pixels = [pixelWidth, Math.round((pixelWidth * h) / w)];
    const wrapper = document.createElement('div');
    wrapper.className = 'metaroom-screen';
    Object.assign(wrapper.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: `${pixels[0]}px`,
      height: `${pixels[1]}px`,
      transformOrigin: '0 0',
      pointerEvents: 'none',
      zIndex: '-1'
    });
    wrapper.append(element);
    const clipWrapper = document.createElement('div');
    Object.assign(clipWrapper.style, {
      position: 'fixed', inset: '0', pointerEvents: 'none', display: 'contents'
    });
    clipWrapper.append(wrapper);
    container.append(clipWrapper);
    screen.element = { wrapper, clipWrapper, pixels, interactive };
    screen.mesh.material = HOLE;
    // Clear the visible screen pixels after opaque scenery, retaining depth occlusion.
    screen.mesh.renderOrder = 10000;
    project(screen);
    return wrapper;
  }

  function showUrl(id, url) {
    const safe = safeUrl(url);
    if (!safe) return null;
    const frame = document.createElement('iframe');
    frame.src = safe;
    Object.assign(frame.style, { width: '100%', height: '100%', border: '0', background: '#fff' });
    frame.setAttribute('allow', 'fullscreen');
    const wrapper = showElement(id, frame);
    if (wrapper) {
      screens.get(id).url = safe;
      hooks?.emit('screen:show-url', { id, url: safe });
    }
    return wrapper;
  }

  // Keep the iframe mounted while switching to viewport-space clipping.
  function setOperationClip(id, clipPath) {
    const element = screens.get(id)?.element;
    if (!element) return;
    if (element.operationClip === clipPath) return;
    element.operationClip = clipPath;
    element.clipWrapper.style.display = clipPath == null ? 'contents' : 'block';
    element.clipWrapper.style.clipPath = clipPath ?? 'none';
    element.clipWrapper.style.zIndex = clipPath == null ? 'auto' : '1';
  }

  function project(screen) {
    const { element } = screen;
    if (!element) return;
    const quad = screen.mesh.visible && screen.mesh.parent && isVisible(screen.mesh) ? projectQuad(screen.mesh, screen.size, camera) : null;
    element.wrapper.style.visibility = quad ? 'visible' : 'hidden';
    if (quad) element.wrapper.style.transform = quadTransform(element.pixels[0], element.pixels[1], quad);
    // DOM content must remain behind WebGL during ordinary viewing.
    // Explicit fullscreen operation is handled by the video player.
    if (element.interactive) element.wrapper.classList.remove('screen-interactive');
  }

  // PNG の保存などで WebGL だけを描くときは、ページを映した画面に元の見た目を描く
  function renderWithOriginal(render) {
    const holes = [...screens.values()].filter((s) => s.element);
    for (const s of holes) s.mesh.material = s.original;
    try {
      return render();
    } finally {
      for (const s of holes) s.mesh.material = HOLE;
    }
  }

  return {
    add,
    clear,
    showVideo,
    showElement,
    showUrl,
    // 毎フレーム呼ぶ。ページを映した画面の位置を合わせる
    update: () => {
      for (const screen of screens.values()) project(screen);
    },
    renderWithOriginal,
    setOperationClip,
    operatingScreen: () => [...screens.values()].find(s => s.element?.wrapper.classList.contains('display-operating')),
    get: (id) => screens.get(id),
    ids: () => [...screens.keys()],
    // 位置 position（x・z）に最も近い画面の id
    nearest(position) {
      let best = null;
      let bestDistance = Number.POSITIVE_INFINITY;
      for (const screen of screens.values()) {
        screen.mesh.getWorldPosition(tmp.center);
        const d = Math.hypot(tmp.center.x - position.x, tmp.center.z - (position.wz ?? position.z));
        if (d < bestDistance) {
          bestDistance = d;
          best = screen.id;
        }
      }
      return best;
    }
  };
}

// 物の性質 screen から、画面のメッシュを用意する
function screenMesh(object, value) {
  if (value.mesh) {
    const mesh = object.getObjectByName(value.mesh);
    if (!mesh) throw new Error(`画面のメッシュ ${value.mesh} がありません`);
    return mesh;
  }
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(value.width, value.height),
    new THREE.MeshBasicMaterial({ color: 0x0f172a })
  );
  const [x = 0, y = 0, z = 0] = value.offset ?? [];
  mesh.position.set(x, y, z);
  mesh.rotation.y = (value.rotation ?? 0) * DEG;
  object.add(mesh);
  return mesh;
}

// 画面が映すページの URL
class SharedPage extends EntityObject {
  static state = { url: null };
  static actions = {
    show: { accepts: (url) => url === null || (typeof url === 'string' && url.length <= 2048 && safeUrl(url) === url), reach: Infinity }
  };
  show(_player, url) { this.state.url = url; }
}

export default function screen(options = {}) {
  return {
    id: 'screen',
    hooks: ['screen:show-url', 'screen:url'],
    setup(context) {
      const screens = createScreens({ camera: context.render.camera, hooks: context.hooks, ...options });
      const pages = new Map(); // 画面の id → SharedPage
      const currentUrl = (id) => screens.get(id)?.url ?? null;
      // 画面の内容を替えたら、URL の変化を共有する
      const sharing = (change) => (id, ...args) => {
        const before = currentUrl(id);
        const result = change(id, ...args);
        const url = currentUrl(id);
        if (pages.has(id) && url !== before) void context.entities.perform(pages.get(id), 'show', url);
        return result;
      };
      const api = { ...screens };
      for (const name of ['showUrl', 'showVideo', 'showElement', 'clear']) api[name] = sharing(screens[name]);
      // 要素を貼れる表示面（空中・物体表面どちらでも）。ホログラムはこの派生。
      api.createSurface = (surfaceOptions = {}) => createScreen({
        hooks: context.hooks, camera: context.render.camera ?? null, ...surfaceOptions
      });
      context.register('object-trait', 'screen', {
        apply({ id, value, object }) {
          const mesh = screenMesh(object, value);
          const off = api.add(id, { mesh, size: [value.width, value.height] });
          if (!options.sharedUrls) return off;
          // 開いた URL と、閉じたことを参加者と共有する
          const page = new SharedPage();
          const remove = context.entities.place(`screen.${id}`, page, {
            onChange: () => {
              const { url } = page.state;
              // 自分が開いた画面は、すでに表示されている
              if (url === currentUrl(id)) return;
              if (url) screens.showUrl(id, url);
              else screens.clear(id);
              context.hooks.emit('screen:url', { id, url });
            }
          });
          pages.set(id, page);
          return () => {
            pages.delete(id);
            remove();
            off();
          };
        }
      });
      let capture;
      let active;
      let generation = 0;
      let lastCapture = -Infinity;
      let captureSize = '';
      let projectionKey;
      let captureLatency = 0;
      let maskLimit = 640;
      let lastResolutionChange = -Infinity;
      let lastMaskStats = null;
      api.visibilityStats = () => lastMaskStats ? { ...lastMaskStats, pending: capture?.pending ?? false } : null;
      context.hooks.filter('render:frame', (draw) => () => {
        const screen = api.operatingScreen();
        if (active !== screen) {
          if (active) api.setOperationClip(active.id, null);
          active = screen;
          projectionKey = undefined;
          generation++;
          lastCapture = -Infinity;
          captureLatency = 0;
          lastMaskStats = null;
          maskLimit = 640;
          lastResolutionChange = -Infinity;
          if (screen) api.setOperationClip(screen.id, 'inset(100%)');
        }
        if (!screen || !context.render.renderer || context.render.renderer.getContext().isContextLost()) {
          if (screen) api.setOperationClip(screen.id, 'inset(100%)');
          generation++;
          capture?.dispose();
          capture = undefined;
          captureSize = '';
          return draw();
        }
        // Other holes are safe only when their projected bounds do not overlap.
        const bounds = (entry) => entry.element.wrapper.getBoundingClientRect();
        const a = bounds(screen);
        const key = [screen.element.wrapper.style.transform, window.innerWidth, window.innerHeight, screen.element.wrapper.style.visibility].join('|');
        if (projectionKey !== key) {
          projectionKey = key;
          generation++;
          lastCapture = -Infinity;
          api.setOperationClip(screen.id, 'inset(100%)');
        }
        if (screen.element.wrapper.style.visibility === 'hidden') return draw();
        const overlap = api.ids().some(id => {
          const other = api.get(id);
          if (other === screen || !other?.element || other.element.wrapper.style.visibility === 'hidden') return false;
          const b = bounds(other);
          return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
        });
        const viewportWidth = Math.max(1, window.innerWidth);
        const viewportHeight = Math.max(1, window.innerHeight);
        const scale = Math.min(1, maskLimit / Math.max(viewportWidth, viewportHeight));
        const maskWidth = Math.max(1, Math.round(viewportWidth * scale));
        const maskHeight = Math.max(1, Math.round(viewportHeight * scale));
        const sizeKey = maskWidth + ':' + maskHeight;
        if (captureSize !== sizeKey && !capture?.pending) {
          capture?.dispose();
          capture = createVisibilityCapture(context.render.renderer, maskWidth, maskHeight);
          captureSize = sizeKey;
        }
        if (!capture) return draw();
        let result;
        let drawn = false;
        const now = performance.now();
        const interval = Math.max(overlap ? 100 : 50, Math.min(250, captureLatency * 2));
        if (!capture.pending && now - lastCapture >= interval) {
          lastCapture = now;
          const version = generation;
          const element = screen.element;
          const transform = element.wrapper.style.transform;
          const width = window.innerWidth;
          const height = window.innerHeight;
          let reading;
          if (overlap) {
            const others = api.ids().map(id => api.get(id)).filter(other => other !== screen && other.element);
            const materials = others.map(other => other.mesh.material);
            try {
              for (const other of others) other.mesh.material = OCCLUDER;
              draw();
              reading = capture.capture(a, width, height);
            } finally {
              others.forEach((other, i) => { other.mesh.material = materials[i]; });
              result = draw();
              drawn = true;
            }
          } else {
            result = draw();
            drawn = true;
            reading = capture.capture(a, width, height);
          }
          void reading.then(mask => {
            if (version === generation && api.operatingScreen() === screen && mask) {
              const elapsed = performance.now() - now;
              captureLatency = captureLatency ? captureLatency * 0.8 + elapsed * 0.2 : elapsed;
              if (now - lastResolutionChange >= 2000) {
                const nextLimit = captureLatency > 80 ? Math.max(320, maskLimit - 160) : captureLatency < 25 ? Math.min(640, maskLimit + 160) : maskLimit;
                if (nextLimit !== maskLimit) {
                  maskLimit = nextLimit;
                  lastResolutionChange = now;
                }
              }
            }
            if (!mask && version === generation && api.operatingScreen() === screen) api.setOperationClip(screen.id, 'inset(100%)');
            if (!mask || version !== generation || api.operatingScreen() !== screen || screen.element !== element) return;
            if (element.wrapper.style.transform !== transform || width !== window.innerWidth || height !== window.innerHeight) {
              api.setOperationClip(screen.id, 'inset(100%)');
              lastCapture = -Infinity;
              return;
            }
            const clip = CSS.supports('clip-path', 'path(evenodd, "M0 0L1 0L1 1Z")')
              ? contourClipPath(mask.pixels, mask.width, mask.height, mask.viewportWidth, mask.viewportHeight, mask.left, mask.top)
              : maskClipPath(mask.pixels, mask.width, mask.height, mask.viewportWidth, mask.viewportHeight, undefined, mask.left, mask.top);
            lastMaskStats = { width: mask.width, height: mask.height, bytes: mask.pixels.byteLength, latencyMs: captureLatency, intervalMs: interval, rectangles: clip.rectangles, contours: clip.contours ?? 0, overlap };
            api.setOperationClip(screen.id, clip.clipPath);
          }).catch(() => {
            if (version === generation && api.operatingScreen() === screen) api.setOperationClip(screen.id, 'inset(100%)');
          });
        }
        return drawn ? result : draw();
      });
      // Project DOM-backed screens before the main render; keep the legacy
      // post-frame callback for custom app loops that do not use createPlayer.
      context.hooks.on('player:render', api.update, { active: () => false });
      context.hooks.on('frame', api.update, { active: () => false });
      return api;
    }
  };
}
