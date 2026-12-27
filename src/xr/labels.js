// 頭上の名札と吹き出しなど、3D の位置に付く HTML の要素を、VR の中では板に写して置く
import * as THREE from 'three';
import { createDomPainter } from '../ui/dom-painter.js';

const METERS_PER_PIXEL = 0.0032;
const NEAR = 2.5; // この距離（m）より遠いときは、読める大きさを保つために拡大する
const MAX_SCALE = 4;
const PIXELS = 2; // CSS の 1 px あたりの画素

export function createVrLabels({ scene }) {
  const labels = new Map(); // 要素 → 板
  let tick = 0;
  let version = 0; // 画像が届いたら上げ、描き直す
  const painter = createDomPainter({ onLoad: () => { version++; } });

  function draw(label, element) {
    const r = element.getBoundingClientRect();
    const [width, height] = [Math.ceil(r.width), Math.ceil(r.height)];
    if (!width || !height) return false;
    const { canvas, sprite } = label;
    if (canvas.width !== width * PIXELS || canvas.height !== height * PIXELS) {
      canvas.width = width * PIXELS;
      canvas.height = height * PIXELS;
      sprite.material.map?.dispose();
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      sprite.material.map = texture;
      sprite.material.needsUpdate = true;
    }
    const context = canvas.getContext('2d');
    context.setTransform(PIXELS, 0, 0, PIXELS, -r.left * PIXELS, -r.top * PIXELS);
    painter.paint(context, element, { left: r.left, top: r.top, width, height });
    sprite.material.map.needsUpdate = true;
    Object.assign(label, { width, height });
    return true;
  }
  function remove(element, { sprite }) {
    sprite.removeFromParent();
    sprite.material.map?.dispose();
    sprite.material.dispose();
    labels.delete(element);
  }
  return {
    // 要素を世界座標の position（要素の下端の中央）に置く。毎フレーム呼ぶ
    place(element, position, distance) {
      let label = labels.get(element);
      if (!label) {
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, toneMapped: false, fog: false }));
        sprite.center.set(0.5, 0);
        sprite.renderOrder = 9000;
        sprite.raycast = () => {};
        label = { sprite, canvas: document.createElement('canvas'), content: null, version: 0, width: 0, height: 0, seen: 0 };
        labels.set(element, label);
        scene.add(sprite);
      }
      const content = element.innerHTML;
      if (content !== label.content || version !== label.version) {
        element.style.transform = ''; // 画面に置いていたときの位置と拡大を消す
        if (draw(label, element)) Object.assign(label, { content, version });
      }
      label.seen = tick;
      label.sprite.visible = label.width > 0;
      label.sprite.position.copy(position);
      const scale = METERS_PER_PIXEL * Math.min(MAX_SCALE, Math.max(1, distance / NEAR));
      label.sprite.scale.set(label.width * scale, label.height * scale, 1);
    },
    // 毎フレーム1回呼ぶ。置かれなくなった板を隠し、なくなった要素の板を消す
    update() {
      tick++;
      for (const [element, label] of labels) {
        if (!element.isConnected) remove(element, label);
        else if (label.seen < tick - 2) label.sprite.visible = false;
      }
    },
    clear() {
      for (const [element, label] of labels) remove(element, label);
    },
    sprites: () => [...labels.values()].map(({ sprite }) => sprite)
  };
}
