// VR の中に、ページの HTML（メニュー・ダイアログ・持ち物欄・案内など）を1枚の透明なパネルとして出し、レーザーで操作する。
// 画面を開いている間は正面に固定し、それ以外は頭の向きへゆるやかに付いてくる。
// 位置はすべて rig（プレイヤーの足もと）を基準にする
import * as THREE from 'three';
import { createDomPainter } from '../ui/dom-painter.js';
import { uiScale } from '../ui/ui-scale.js';
import { controlAt, createVirtualPointer } from '../ui/virtual-pointer.js';

const DISTANCE = 1.5; // 目からパネルまで（m）
const MAX_WIDTH = 1.75;
const MAX_HEIGHT = 1.2;
const MAX_PIXELS = 2048;
const LAYOUT_WIDTH = 1000; // 画面の幅（CSS の px）がこれより広いときは、読める大きさまで部品を拡大する
const DRAW_INTERVAL = 150; // 描き直す間隔の下限（ms）
const LIVE_INTERVAL = 500; // 動画など、変化を知らせない中身がある間の間隔（ms）
const COST_SHARE = 0.08; // 描き直しに使ってよい時間の割合。重い画面では間隔を空ける
const FOLLOW_START = 0.35; // 頭がこの角度（ラジアン）より離れたら、パネルが付いてくる
const RECENTER = 1.2; // 固定したパネルも、この角度より離れたら正面へ置き直す

const yawOf = (quaternion, tmp) => {
  tmp.set(0, 0, -1).applyQuaternion(quaternion);
  return Math.atan2(-tmp.x, -tmp.z);
};
const wrap = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

export function createPagePanel({ rig, camera, renderer, page = document.body }) {
  // 頭上の名札と吹き出しは、3D の位置に置く（labels.js）
  const exclude = (element) => element === renderer.domElement || element.classList.contains('chat-bubble-layer');
  let dirty = true;
  const touch = () => { dirty = true; };
  const painter = createDomPainter({ exclude, onLoad: touch });
  const pointer = createVirtualPointer({ exclude });
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  let texture = null;
  const overlay = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false };
  const material = new THREE.MeshBasicMaterial(overlay);
  const panel = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  panel.renderOrder = 10000;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.004, 1).translate(0, 0, -0.5),
    new THREE.MeshBasicMaterial({ ...overlay, color: 0x93c5fd, opacity: 0.75 }));
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.009, 20), new THREE.MeshBasicMaterial({ ...overlay, color: 0xffffff }));
  const mark = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ ...overlay, color: 0x93c5fd, opacity: 0.22 }));
  beam.renderOrder = 10002;
  dot.renderOrder = 10003;
  mark.renderOrder = 10001;
  const group = new THREE.Group();
  group.name = 'vr-page';
  group.add(panel, mark, dot, beam);
  for (const object of [panel, mark, dot, beam]) {
    object.frustumCulled = false;
    object.raycast = () => {}; // 部屋の物を調べる光線を遮らない
  }

  const size = { width: 0, height: 0, w: 1, h: 1 };
  const observer = new MutationObserver(touch);
  const stats = { draws: 0, cost: 0, elements: 0 };
  let active = false, drawnAt = 0, live = false, yaw = 0, following = false, wasOpen = false, placed = false;
  const tmp = new THREE.Vector3();
  const origin = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const start = new THREE.Vector3();
  const inverse = new THREE.Matrix4();

  function resize() {
    const { innerWidth: width, innerHeight: height } = window;
    if (width === size.width && height === size.height) return;
    uiScale.magnify(Math.max(1, width / LAYOUT_WIDTH));
    const w = Math.min(MAX_WIDTH, (MAX_HEIGHT * width) / height);
    Object.assign(size, { width, height, w, h: (w * height) / width });
    const zoom = Math.min(2, MAX_PIXELS / Math.max(width, height));
    canvas.width = Math.round(width * zoom);
    canvas.height = Math.round(height * zoom);
    // 大きさが変わると、GPU 側の領域も作り直す
    texture?.dispose();
    texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.min(4, renderer.capabilities?.getMaxAnisotropy?.() ?? 1);
    material.map = texture;
    material.needsUpdate = true;
    panel.scale.set(size.w, size.h, 1);
    dirty = true;
  }
  function draw(now, open) {
    const interval = Math.max(DRAW_INTERVAL, stats.cost / COST_SHARE);
    if (now - drawnAt < interval || !(dirty || ((live || open) && now - drawnAt >= LIVE_INTERVAL))) return;
    dirty = false;
    drawnAt = now;
    const zoom = canvas.width / size.width;
    context.setTransform(zoom, 0, 0, zoom, 0, 0);
    stats.elements = painter.paint(context, page, size);
    live = [...page.querySelectorAll('canvas, video')].some((element) => !exclude(element) && element.offsetWidth > 0);
    texture.needsUpdate = true;
    stats.draws++;
    stats.cost = performance.now() - now;
  }
  function place(dt, open) {
    const head = yawOf(camera.quaternion, tmp);
    const away = Math.abs(wrap(head - yaw));
    if (!placed || (open && (!wasOpen || away > RECENTER))) {
      yaw = head;
      origin.copy(camera.position);
      following = false;
      placed = true;
    } else if (!open) {
      if (away > FOLLOW_START) following = true;
      if (following) {
        const k = 1 - Math.exp(-5 * dt);
        yaw += wrap(head - yaw) * k;
        if (away < 0.03) following = false;
      }
      origin.lerp(camera.position, 1 - Math.exp(-8 * dt));
    }
    wasOpen = open;
    group.position.set(origin.x - Math.sin(yaw) * DISTANCE, origin.y - 0.05, origin.z - Math.cos(yaw) * DISTANCE);
    group.rotation.y = yaw;
  }
  // rig を基準にした光線が当たる所を、ページの座標で返す
  function hit(ray) {
    group.updateMatrix();
    inverse.copy(group.matrix).invert();
    start.copy(ray.origin).applyMatrix4(inverse);
    direction.copy(ray.direction).transformDirection(inverse);
    if (direction.z > -1e-4 || start.z <= 0) return null;
    const distance = -start.z / direction.z;
    const x = start.x + direction.x * distance, y = start.y + direction.y * distance;
    if (Math.abs(x) > size.w / 2 || Math.abs(y) > size.h / 2) return null;
    return { x, y, distance, clientX: (x / size.w + 0.5) * size.width, clientY: (0.5 - y / size.h) * size.height };
  }
  function showBeam(at) {
    beam.visible = dot.visible = Boolean(at);
    if (!at) return;
    dot.position.set(at.x, at.y, 0);
    beam.position.copy(start);
    beam.scale.z = at.distance;
    beam.quaternion.setFromUnitVectors(tmp.set(0, 0, -1), direction);
  }
  function showMark(element) {
    mark.visible = Boolean(element);
    if (!element) return;
    const r = element.getBoundingClientRect();
    mark.position.set(((r.left + r.width / 2) / size.width - 0.5) * size.w, (0.5 - (r.top + r.height / 2) / size.height) * size.h, 0);
    mark.scale.set((r.width / size.width) * size.w, (r.height / size.height) * size.h, 1);
  }

  return {
    group,
    pointer,
    stats,
    canvas,
    start() {
      if (active) return;
      active = true;
      placed = wasOpen = false;
      dirty = true;
      rig.add(group);
      pointer.install();
      observer.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
      for (const type of ['input', 'change', 'scroll', 'load', 'focusin', 'focusout']) document.addEventListener(type, touch, true);
      document.fonts?.addEventListener?.('loadingdone', touch);
    },
    // open: 画面（メニュー・ダイアログ）を開いているか / ray: 指している光線（rig 基準。なければ null）
    // steer: ほかの操作（スティック）で選んでいて、レーザーを効かせないか。戻り値は、押せる物を指しているか
    update(dt, { open, ray, steer = false }) {
      if (!active) return false;
      resize();
      place(dt, open);
      const at = ray && !steer ? hit(ray) : null;
      let usable = false;
      if (at) {
        const element = pointer.move(at.clientX, at.clientY);
        const control = controlAt(element);
        usable = pointer.pressing() || Boolean(control) || (open && Boolean(element) && element !== page);
        showMark(control && !control.disabled && !pointer.pressing() ? control : null);
      } else {
        if (!steer) pointer.leave();
        showMark(null);
      }
      showBeam(at && (usable || open) ? at : null);
      draw(performance.now(), open);
      return usable;
    },
    // パネルではなく、3D の物を指しているときの光線。distance は当たった所まで（m）
    pointWorld(ray, distance) {
      group.updateMatrix();
      inverse.copy(group.matrix).invert();
      start.copy(ray.origin).applyMatrix4(inverse);
      direction.copy(ray.direction).transformDirection(inverse);
      beam.visible = dot.visible = true;
      beam.position.copy(start);
      beam.scale.z = distance;
      beam.quaternion.setFromUnitVectors(tmp.set(0, 0, -1), direction);
      dot.position.copy(start).addScaledVector(direction, distance);
    },
    redraw: touch,
    stop() {
      if (!active) return;
      active = false;
      pointer.cancel();
      pointer.uninstall();
      uiScale.magnify(1);
      size.width = 0; // 次に始めるときに、倍率を合わせ直す
      observer.disconnect();
      for (const type of ['input', 'change', 'scroll', 'load', 'focusin', 'focusout']) document.removeEventListener(type, touch, true);
      document.fonts?.removeEventListener?.('loadingdone', touch);
      group.removeFromParent();
    },
    dispose() {
      this.stop();
      texture?.dispose();
      for (const object of [panel, beam, dot, mark]) {
        object.geometry.dispose();
        object.material.dispose();
      }
    }
  };
}
