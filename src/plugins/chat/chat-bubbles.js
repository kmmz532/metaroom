// アバターの頭上に表示名と、発言中だけ吹き出しを重ねる。
// 3D の位置を毎フレーム画面の座標へ変換し、HTML の要素を重ねる。
// place(要素, 世界座標, 距離) が true を返すと、その要素は画面には置かない（VR で3Dの板に写すとき）
import * as THREE from 'three';

export function createChatBubbles({ config, parent = document.body, renderMessage = (parent, text) => parent.append(parent.ownerDocument.createTextNode(text)), onChange = () => {}, place = () => false }) {
  const layer = Object.assign(document.createElement('div'), { className: 'chat-bubble-layer' });
  parent.append(layer);
  const entries = new Map();
  const tmp = new THREE.Vector3();
  const eye = new THREE.Vector3();
  let showNames = true;
  let showBubbles = true;

  function entryFor(key, getPosition) {
    let entry = entries.get(key);
    if (!entry) {
      const el = Object.assign(document.createElement('div'), { className: 'chat-avatar-label', hidden: true });
      const bubble = Object.assign(document.createElement('div'), { className: 'chat-bubble', hidden: true });
      const name = Object.assign(document.createElement('div'), { className: 'chat-avatar-name', hidden: true });
      el.append(bubble, name);
      layer.append(el);
      entry = { el, bubble, name, until: 0 };
      entries.set(key, entry);
    }
    entry.getPosition = getPosition;
    return entry;
  }

  const show = (key, text, getPosition) => {
    const entry = entryFor(key, getPosition);
    entry.bubble.replaceChildren();
    renderMessage(entry.bubble, text);
    entry.bubble.classList.remove('is-fading');
    entry.until = performance.now() + Math.min(config.maxMs, config.baseMs + text.length * config.perCharMs);
    onChange();
  };

  const remove = (key) => {
    entries.get(key)?.el.remove();
    entries.delete(key);
  };

  const setName = (key, text, getPosition) => {
    if (!text && !entries.has(key)) return;
    const entry = entryFor(key, getPosition);
    if (entry.name.textContent !== (text || '')) {
      entry.name.textContent = text || '';
      onChange();
    }
    if (!text && entry.until <= performance.now()) remove(key);
  };

  const update = (camera) => {
    if (!entries.size) return;
    const now = performance.now();
    // VR の間はカメラが rig の子になるため、ワールド座標で比べる
    camera.getWorldPosition(eye);
    for (const [key, entry] of entries) {
      const active = now < entry.until;
      if (!active) entry.until = 0;
      const named = Boolean(entry.name.textContent);
      if (!active && !named) {
        remove(key);
        continue;
      }
      const shown = active && showBubbles;
      if (!shown && !showNames) {
        entry.el.hidden = true;
        continue;
      }
      const position = entry.getPosition(tmp);
      const distance = position ? position.distanceTo(eye) : 0;
      if (!position || distance < config.minDistance || distance > config.maxDistance) {
        entry.el.hidden = true;
        continue;
      }
      entry.name.hidden = !showNames || !named;
      entry.bubble.hidden = !shown;
      entry.bubble.classList.toggle('is-fading', shown && entry.until - now < config.fadeMs);
      entry.el.hidden = false; // 大きさを測れるように、先に出しておく
      if (place(entry.el, position, distance)) continue;
      position.project(camera);
      if (!(Math.abs(position.z) <= 1 && Math.abs(position.x) <= 1.2 && Math.abs(position.y) <= 1.2)) {
        entry.el.hidden = true;
        continue;
      }
      const x = ((position.x + 1) / 2) * window.innerWidth;
      const y = ((1 - position.y) / 2) * window.innerHeight;
      const scale = THREE.MathUtils.clamp(2.5 / distance, 0.75, 1);
      entry.el.style.transform = `translate(${x}px, ${y - 8}px) translate(-50%, -100%) scale(${scale})`;
    }
  };

  return { show, setName, showNames: (value) => (showNames = value),
    showBubbles: (value) => (showBubbles = value),
    // 発言の表示中（消すフレームを含む）は、画面が動いていなくても描き続ける
    speaking: () => [...entries.values()].some((entry) => entry.until > 0),
    remove, update, dispose: () => layer.remove() };
}
