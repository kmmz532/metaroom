// トロッコ: ガーデンの線路を往復する2人乗りの小さな乗り物。
// 座席は garden.seats に2つ足し、車体と一緒に動かす。
// 座ったアバターが動く座席に追従するのは sitting 側の仕事。
import * as THREE from 'three';
import { surface, surfaceUV } from '../../rooms/surfaces.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import './style.css';

export const lang = { ja_jp, en_us };

const TRACK_Z = -30;
const TRACK_HALF = 6;
const SPEED = 1.2;
const DRIVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);

export default function trolley({ group }) {
  return {
    id: 'trolley',
    setup(context) {
      const { t } = context;
      const wood = surface(new THREE.MeshStandardMaterial({ color: 0xa9744f, roughness: 0.8 }), 'wood', { gain: 1.2 });
      const darkWood = surface(new THREE.MeshStandardMaterial({ color: 0x79563b, roughness: 0.85 }), 'wood', { gain: 1.2 });
      const metal = new THREE.MeshStandardMaterial({ color: 0x8a8f98, metalness: 0.7, roughness: 0.35 });
      const box = (parent, mat, w, h, d, x, y, z) => {
        const geo = new THREE.BoxGeometry(w, h, d);
        if (mat.userData.surface) surfaceUV(geo, mat);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(x, y, z);
        parent.add(mesh);
        return mesh;
      };
      // 線路: レール2本と枕木
      const track = new THREE.Group();
      track.position.set(0, 0, TRACK_Z);
      for (const dz of [-0.35, 0.35]) box(track, metal, TRACK_HALF * 2 + 1, 0.06, 0.08, 0, 0.09, dz);
      for (let x = -TRACK_HALF - 0.4; x <= TRACK_HALF + 0.4; x += 0.55) box(track, darkWood, 0.28, 0.05, 1.1, x, 0.025, 0);
      group.add(track);
      // 車体: 木の箱、座席板、車輪、取っ手
      const cart = new THREE.Group();
      cart.position.set(-TRACK_HALF, 0, TRACK_Z);
      box(cart, wood, 1.5, 0.1, 1.05, 0, 0.42, 0);
      box(cart, wood, 1.5, 0.45, 0.08, 0, 0.68, -0.5);
      box(cart, wood, 1.5, 0.45, 0.08, 0, 0.68, 0.5);
      box(cart, wood, 0.08, 0.45, 1.05, -0.72, 0.68, 0);
      box(cart, wood, 0.08, 0.45, 1.05, 0.72, 0.68, 0);
      box(cart, darkWood, 0.55, 0.08, 0.95, -0.35, 0.62, 0);
      box(cart, darkWood, 0.08, 0.5, 0.95, -0.62, 0.9, 0);
      for (const [x, z] of [[-0.55, -0.35], [0.55, -0.35], [-0.55, 0.35], [0.55, 0.35]]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.07, 20), metal);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(x, 0.17, z);
        cart.add(wheel);
      }
      group.add(cart);
      // 2人分の座席（横並び、前向き）。車体と一緒に動く
      const cartSeats = [-0.24, 0.24].map((dz, i) => {
        const seat = { area: 'garden', x: cart.position.x - 0.35, wz: TRACK_Z + dz, seatY: 0.66, floorY: 0, faceYaw: Math.PI / 2, approachYaw: Math.PI / 2, approachDistance: 1.1 };
        context.register('seat', `trolley-${i}`, { seat });
        return { seat, dz };
      });
      // 車体の当たり判定（動く箱）
      context.hooks.filter('player:colliders', colliders => [...colliders, {
        minX: cart.position.x - 0.8, maxX: cart.position.x + 0.8,
        minZ: TRACK_Z - 0.55, maxZ: TRACK_Z + 0.55, height: 0.95
      }]);
      let running = false;
      let toggleRunning = false;
      let seatedHere = false;
      let dir = 1;
      const keys = new Set();
      const held = new Set(); // 'forward' | 'back'（画面ボタン）
      let stick = 0; // バーチャルスティックの前後（スマホ）
      const drive = () => {
        const forward = keys.has('KeyW') || keys.has('KeyD') || held.has('forward') || stick > 0;
        const back = keys.has('KeyS') || keys.has('KeyA') || held.has('back') || stick < 0;
        if (forward !== back) dir = forward ? 1 : -1;
        running = toggleRunning || forward !== back;
      };
      // スマホでも運転できるよう、座っている間だけ前後ボタンを出す。
      // 押している間だけ進み、離す・立つ・画面を離れるで止まる。
      const panel = document.createElement('div');
      panel.className = 'trolley-drive';
      panel.hidden = true;
      const buttons = [['back', '◀', 'trolley.back'], ['forward', '▶', 'trolley.forward']].map(([name, glyph, label]) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'trolley-drive-button';
        button.textContent = `${glyph} ${t(label)}`;
        button.setAttribute('aria-label', t(label));
        const press = e => {
          e.preventDefault();
          e.stopPropagation();
          if (!seatedHere) return;
          try { button.setPointerCapture(e.pointerId); } catch { /* captureなしでもup/cancelで止める */ }
          held.add(name);
          button.classList.add('is-held');
          drive();
        };
        const release = e => {
          e.stopPropagation();
          held.delete(name);
          button.classList.remove('is-held');
          drive();
        };
        button.addEventListener('pointerdown', press);
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(type, release);
        button.addEventListener('contextmenu', e => e.preventDefault());
        panel.append(button);
        return button;
      });
      document.body.append(panel);
      const stopDrive = () => {
        keys.clear();
        held.clear();
        stick = 0;
        for (const button of buttons) button.classList.remove('is-held');
        drive();
      };
      context.hooks.on('player:seated', seat => {
        seatedHere = cartSeats.some(({ seat: s }) => s === seat);
        panel.hidden = !seatedHere;
        if (!seatedHere) stopDrive();
      });
      context.hooks.on('player:stood', () => { seatedHere = false; panel.hidden = true; toggleRunning = false; stopDrive(); });
      const onKey = down => e => {
        if (!seatedHere || !DRIVE_KEYS.has(e.code)) return;
        if (down) keys.add(e.code); else keys.delete(e.code);
        drive();
      };
      // 座っている間は移動入力を乗っ取る（Wで立ってしまわないように）。
      // スティックの前後はそのままトロッコの前後として読む。
      context.hooks.filter('input:move', move => {
        if (!seatedHere) return move;
        const next = move.forward > 0.35 ? 1 : move.forward < -0.35 ? -1 : 0;
        if (next !== stick) { stick = next; drive(); }
        return { ...move, forward: 0, right: 0 };
      });
      const keyDown = onKey(true);
      const keyUp = onKey(false);
      addEventListener('keydown', keyDown);
      addEventListener('keyup', keyUp);
      addEventListener('blur', stopDrive);
      document.addEventListener('visibilitychange', () => { if (document.hidden) stopDrive(); });
      context.register('interactable', 'trolley', {
        action: () => ({
          target: cart.position,
          reach: 2.2,
          verb: t(running ? 'trolley.stop' : 'trolley.start'),
          name: t('trolley.name'),
          run: () => { toggleRunning = !toggleRunning; drive(); }
        })
      });
      context.hooks.on('frame', dt => {
        if (!running) return;
        cart.position.x += dir * SPEED * dt;
        if (cart.position.x > TRACK_HALF) { cart.position.x = TRACK_HALF; dir = -1; }
        if (cart.position.x < -TRACK_HALF) { cart.position.x = -TRACK_HALF; dir = 1; }
        for (const { seat, dz } of cartSeats) {
          seat.x = cart.position.x - 0.35;
          seat.wz = TRACK_Z + dz;
          seat.faceYaw = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
        }
        context.invalidate();
      });
      context.onDispose(() => {
        panel.remove();
        removeEventListener('keydown', keyDown);
        removeEventListener('keyup', keyUp);
        removeEventListener('blur', stopDrive);
        group.remove(track, cart);
      });
      context.shared.define('trolley', {
        read: () => ({ running, x: cart.position.x, dir }),
        apply: value => { toggleRunning = value.running; cart.position.x = value.x; dir = value.dir; drive(); },
        validate: v => v && typeof v.running === 'boolean' && Number.isFinite(v.x) && (v.dir === 1 || v.dir === -1)
      });
      return { isRunning: () => running, position: () => cart.position.x };
    }
  };
}
