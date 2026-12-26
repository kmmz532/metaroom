// 共有する物のテストで使う、画面と通信の模擬
import * as THREE from 'three';
import { createHooks, createRegistries } from '../../src/plugins.js';
import { createEntityService } from '../../src/world/entity/entity-service.js';
import { TICK } from '../../src/world/entity/entity-world.js';

// 1つの画面。本体と同じサービスを、描画なしで動かす
export function createScreen(fill = () => {}) {
  const hooks = createHooks(), registries = createRegistries(hooks), group = new THREE.Group(), notices = [];
  const service = createEntityService({ hooks, registries, scene: new THREE.Group(), player: () => ({ group, rooms: { currentId: () => one.room } }), notify: (text) => notices.push(text) });
  const one = {
    room: null, // 今いる部屋の id
    service, group, notices, registries, hooks, objects: () => service.save().objects,
    state: (id) => service.get(id).state, frame: (dt = 1 / 60) => hooks.emit('frame', dt),
    tick: () => hooks.emit('simulation:tick', TICK)
  };
  fill(service.place, one);
  return one;
}

// 遅れのある通信でつないだ部屋。delay は片道の刻み数、jitter はそれに足す揺れ。順序は保つ
// fill(place, screen) は、画面ごとに同じ物を置く
export function createRoom(fill, { guests = ['a'], delay = 3, jitter = 0 } = {}) {
  let now = 0, noise = 1, stalledUntil = 0;
  const wires = [], stats = { messages: 0, bytes: 0 }, sent = {}, members = new Set();
  const wire = (deliver, to) => {
    const queue = [];
    let last = 0;
    wires.push(() => { while (queue[0]?.at <= now) deliver(queue.shift().message); });
    return (message) => {
      noise = (noise * 48271) % 2147483647;
      last = Math.max(last, Math.max(now, stalledUntil) + delay + (noise % (jitter + 1)));
      const text = JSON.stringify(message);
      queue.push({ at: last, message: JSON.parse(text) });
      stats.messages++;
      stats.bytes += text.length;
      (sent[to] ??= []).push(text);
    };
  };
  const host = createScreen(fill), screens = { host }, toGuest = {};
  const hostEnd = host.service.connect({
    isConnected: () => true, isHost: () => true, selfId: () => 'host', hostId: () => 'host',
    members: () => [...members], send: (to, message) => toGuest[to]?.(message)
  });
  const join = (id) => {
    const guest = createScreen(fill);
    members.add(id);
    const toHost = wire((message) => members.has(id) && hostEnd.receive(id, message), 'host');
    const end = guest.service.connect({
      isConnected: () => members.has(id), isHost: () => false, selfId: () => id, hostId: () => 'host',
      members: () => ['host'], send: (_to, message) => toHost(message)
    });
    toGuest[id] = wire((message) => members.has(id) && end.receive('host', message), id);
    screens[id] = guest;
    return guest;
  };
  for (const id of guests) join(id);
  const run = (ticks) => {
    for (let i = 0; i < ticks; i++) {
      now++;
      for (const deliver of wires) deliver();
      for (const one of Object.values(screens)) one.tick();
    }
  };
  run(30);
  // sent: 宛先ごとの、送った内容の文字列
  return { host, screens, join, run, stats, sent, leave: (id) => members.delete(id), stop: (ticks) => { stalledUntil = now + ticks; } };
}
