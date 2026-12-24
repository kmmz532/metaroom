import * as THREE from 'three';
import { Client, Host } from './core/session.js';
import { ViewLayer } from './core/view.js';
import { TICK } from './core/world.js';
import { QUESTIONS } from './objects/quiz.js';
import { createRoom, HALF } from './room.js';
import { views } from './views/index.js';

const $ = (selector) => document.querySelector(selector);
const element = (tag, className, text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const REASONS = {
  'already-held': 'ほかの人が持っています', 'not-holding': '持っていません', 'too-far': '離れすぎています',
  'in-progress': '出題中です', 'not-accepting': '回答の受付時間外です', 'already-answered': '回答済みです'
};

// 遅れを付けた通信路。順序は保つ
const network = { stalledUntil: 0, bytes: 0 };
function wire(deliver) {
  let last = 0;
  let open = true;
  const queue = [];
  const send = (message) => {
    const text = JSON.stringify(message);
    network.bytes += text.length;
    const delay = Number($('#delay').value) + Math.random() * Number($('#jitter').value);
    last = Math.max(last, performance.now() + delay, network.stalledUntil);
    queue.push(text);
    // どのタイマーが先に来ても、送った順に渡す
    setTimeout(() => {
      const next = queue.shift();
      if (open) deliver(JSON.parse(next));
    }, last - performance.now());
  };
  return { send, close: () => { open = false; } };
}

const keys = new Set();
const CONTROLS = ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
addEventListener('keydown', (event) => {
  if (!CONTROLS.includes(event.code) || event.target.matches('input')) return;
  keys.add(event.code);
  event.preventDefault();
});
addEventListener('keyup', (event) => keys.delete(event.code));
addEventListener('blur', () => keys.clear());

class Screen {
  constructor({ id, title, codes, start }) {
    Object.assign(this, { id, codes, queue: [], buttons: '' });
    this.position = { x: start[0], y: 0, z: start[1] };
    this.yaw = Math.PI;
    const root = element('section', 'screen');
    this.canvas = element('canvas');
    this.quiz = element('p', 'quiz');
    this.actions = element('div', 'actions');
    this.notice = element('p', 'notice');
    root.append(element('h2', '', title), this.canvas, this.quiz, this.actions, this.notice);
    $('#screens').append(root);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 60);
    this.camera.position.set(0, 7.5, 7.5);
    this.camera.lookAt(0, 0, 0.3);
  }

  open(world) {
    this.world = world;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1220);
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(HALF.x * 2, 0.1, HALF.z * 2), new THREE.MeshStandardMaterial({ color: 0x475569 }));
    floor.position.y = -0.05;
    const sun = new THREE.DirectionalLight(0xffffff, 1.5);
    sun.position.set(3, 8, 5);
    this.scene.add(floor, sun, new THREE.HemisphereLight(0xe2e8f0, 0x475569, 1), new THREE.GridHelper(8, 8, 0x64748b, 0x64748b));
    this.layer = new ViewLayer(world, this.scene, views);
    this.people = new Map();
  }

  request(object, name, value) { this.queue.push({ object, name, ...(value !== undefined && { value }) }); }

  input() {
    const [up, down, left, right] = this.codes.map((code) => Number(keys.has(code)));
    const [dx, dz] = [right - left, down - up];
    if (dx || dz) {
      this.yaw = Math.atan2(dx, dz);
      const length = Math.hypot(dx, dz);
      const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));
      this.position.x = clamp(this.position.x + dx / length * 3 * TICK, HALF.x - 0.4);
      this.position.z = clamp(this.position.z + dz / length * 3 * TICK, HALF.z - 0.4);
    }
    const { x, z } = this.position;
    const hand = { x: x + Math.sin(this.yaw) * 0.5, y: 1, z: z + Math.cos(this.yaw) * 0.5 };
    return { pose: { position: { x, y: 0, z }, yaw: this.yaw, points: { rightHand: hand } }, actions: this.queue.splice(0, 8) };
  }

  refused({ code }) {
    this.notice.textContent = REASONS[code] ?? '操作できませんでした';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.notice.textContent = ''; }, 2500);
  }

  updateButtons() {
    const quiz = this.world.object('quiz');
    const { phase, question, answers, scores, endsAt } = quiz.state;
    const current = QUESTIONS[question];
    const score = Object.entries(scores).map(([id, points]) => `${id} ${points}点`).join('、');
    this.quiz.textContent = phase === 'waiting' ? 'クイズ: 奥の板の近くで出題できます'
      : phase === 'question' ? `${current.text} 残り${Math.max(0, Math.ceil(endsAt - this.world.time))}秒`
        : `正解は「${current.choices[current.answer]}」${score && `（${score}）`}`;
    const list = this.world.actionsFor(this.id).flatMap((action) => {
      if (!action.needsValue) return [action];
      if (phase !== 'question' || this.id in answers) return [];
      return current.choices.map((label, value) => ({ ...action, label, value }));
    });
    const signature = JSON.stringify(list);
    if (signature === this.buttons) return;
    this.buttons = signature;
    this.actions.replaceChildren(...list.map(({ object, name, label, value }) => {
      const button = element('button', '', `${object}: ${label}`);
      button.type = 'button';
      button.addEventListener('click', () => this.request(object, name, value));
      return button;
    }));
  }

  render(alpha, dt) {
    this.layer.render(alpha, dt);
    for (const player of this.world.players) {
      if (!this.people.has(player.id)) {
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.9, 6, 16),
          new THREE.MeshStandardMaterial({ color: player.id === 'host' ? 0x38bdf8 : 0xa78bfa }));
        const nose = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.3), body.material);
        nose.position.set(0, 0.4, 0.3);
        body.add(nose);
        body.position.set(player.position.x, 0.7, player.position.z);
        this.scene.add(body);
        this.people.set(player.id, body);
      }
      const body = this.people.get(player.id);
      body.position.lerp(new THREE.Vector3(player.position.x, 0.7, player.position.z), 1 - Math.exp(-dt * 20));
      body.rotation.y = player.pose.yaw;
    }
    for (const [id, body] of this.people)
      if (!this.world.player(id)) { this.scene.remove(body); this.people.delete(id); }
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (this.width !== width || this.height !== height) {
      Object.assign(this, { width, height });
      this.renderer.setSize(width, height, false);
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
    this.renderer.render(this.scene, this.camera);
    this.updateButtons();
  }
}

const hostScreen = new Screen({ id: 'host', title: '参加者1（Host）: WASDで移動', codes: ['KeyW', 'KeyS', 'KeyA', 'KeyD'], start: [-1, 2] });
const guestScreen = new Screen({ id: 'guest', title: '参加者2（Guest）: 矢印キーで移動', codes: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], start: [1, 2] });
hostScreen.open(createRoom());
const host = new Host(hostScreen.world, { onRefused: (refusal) => hostScreen.refused(refusal) });

let client;
let wires = [];
let correction = 0;
function join() {
  for (const { close } of wires) close();
  host.disconnect('guest');
  guestScreen.open(createRoom());
  correction = 0;
  const toHost = wire((message) => host.receive('guest', message));
  const joined = new Client(guestScreen.world, {
    id: 'guest', send: toHost.send, onRefused: (refusal) => guestScreen.refused(refusal),
    onCorrected: (differences) => {
      guestScreen.layer.corrected(differences);
      for (const { x, y, z } of Object.values(differences)) correction = Math.max(correction, Math.hypot(x, y, z));
    }
  });
  const toGuest = wire((message) => joined.receive(message));
  wires = [toHost, toGuest];
  client = joined;
  host.connect('guest', toGuest.send);
}
join();

$('#stall').addEventListener('click', () => { network.stalledUntil = performance.now() + 500; });
$('#rejoin').addEventListener('click', join);
const showSettings = () => {
  for (const id of ['delay', 'jitter']) $(`#${id}-value`).textContent = `${$(`#${id}`).value} ms`;
};
addEventListener('input', showSettings);
showSettings();

let last = performance.now();
let waiting = 0;
let statsAt = last;
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  waiting += dt;
  while (waiting >= TICK) {
    waiting -= TICK;
    host.step(hostScreen.input());
    client.step(guestScreen.input());
    hostScreen.layer.stepped();
    guestScreen.layer.stepped();
  }
  hostScreen.render(waiting / TICK, dt);
  guestScreen.render(waiting / TICK, dt);
  if (now - statsAt > 500) {
    const same = JSON.stringify(host.world.save().objects) === JSON.stringify(client.world.save().objects);
    $('#stats').textContent = [
      `両画面の物の状態: ${same ? '一致' : '反映中'}`,
      `Guestの未確定の入力: ${client.pending}刻み（${Math.round(client.pending * TICK * 1000)} ms）`,
      `Guestで生じた補正の最大値: ${(correction * 100).toFixed(1)} cm`,
      `通信量: ${(network.bytes / 1024 / ((now - statsAt) / 1000)).toFixed(1)} KB/s`
    ].join('\n');
    network.bytes = 0;
    statsAt = now;
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
