// チャットの吹き出し（発言した人の頭の上に、一定時間表示する）
// 3D の位置を毎フレーム画面の座標へ変換し、HTML の要素を重ねる
import * as THREE from 'three';

export function createChatBubbles({ config, parent = document.body }) {
  const layer = Object.assign(document.createElement('div'), { className: 'chat-bubble-layer' });
  parent.append(layer);
  const bubbles = new Map(); // key → { el, until, getPosition }
  const tmp = new THREE.Vector3();
  const eye = new THREE.Vector3();

  // getPosition(target) は、頭の上の位置を target に入れて返す。表示しないときは null を返す
  const show = (key, text, getPosition) => {
    let bubble = bubbles.get(key);
    if (!bubble) {
      bubble = { el: Object.assign(document.createElement('div'), { className: 'chat-bubble' }) };
      layer.append(bubble.el);
      bubbles.set(key, bubble);
    }
    bubble.el.textContent = text;
    bubble.el.classList.remove('is-fading');
    bubble.getPosition = getPosition;
    bubble.until = performance.now() + Math.min(config.maxMs, config.baseMs + text.length * config.perCharMs);
  };

  const remove = (key) => {
    bubbles.get(key)?.el.remove();
    bubbles.delete(key);
  };

  const update = (camera) => {
    if (!bubbles.size) return;
    const now = performance.now();
    // VR の間はカメラが rig の子になるため、ワールド座標で比べる
    camera.getWorldPosition(eye);
    for (const [key, bubble] of bubbles) {
      if (now > bubble.until) {
        remove(key);
        continue;
      }
      const position = bubble.getPosition(tmp);
      const distance = position ? position.distanceTo(eye) : 0;
      if (!position || distance < config.minDistance || distance > config.maxDistance) {
        bubble.el.hidden = true;
        continue;
      }
      position.project(camera);
      if (position.z > 1 || Math.abs(position.x) > 1.2 || Math.abs(position.y) > 1.2) {
        bubble.el.hidden = true;
        continue;
      }
      bubble.el.hidden = false;
      const x = ((position.x + 1) / 2) * window.innerWidth;
      const y = ((1 - position.y) / 2) * window.innerHeight;
      const scale = THREE.MathUtils.clamp(2.5 / distance, 0.6, 1);
      bubble.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%) scale(${scale})`;
      bubble.el.classList.toggle('is-fading', bubble.until - now < config.fadeMs);
    }
  };

  return { show, remove, update, dispose: () => layer.remove() };
}
