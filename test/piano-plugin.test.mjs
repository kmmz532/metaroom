import assert from 'node:assert/strict';
import test from 'node:test';
import pianoPlugin, {
  createGrandPiano, createPianoVoices, midiToHz, pianoHandOffsets,
  pianoKeyboardNote, pianoKeyPositionForMidi, pianoMelodyHandOffsets,
  pianoNoteUrl, pianoVelocityVolume, whiteKeyIndexForMidi, PIANO_MELODY
} from '../src/plugins/piano/index.js';
import midiPlugin from '../src/plugins/midi/index.js';
import { createPluginHost } from '../src/plugins.js';

test('両手は交差せず、左手は低音側・右手は高音側を受け持つ', () => {
  // 全88鍵の単音・和音の組み合わせで最低間隔を保証する
  for (let note = 21; note <= 108; note++) {
    const { left, right } = pianoHandOffsets([note], 0);
    assert.ok(left - right >= 0.16, `note ${note}: left ${left} right ${right}`);
    if (note < 60) assert.ok(left > 0, `低音 ${note} は左手側（+x）`);
    else assert.ok(right < 0, `高音 ${note} は右手側（-x）`);
  }
  for (const notes of [[21, 108], [59, 60], [41, 53, 69, 77], [60, 64, 67], [36, 48, 55]]) {
    const { left, right } = pianoHandOffsets(notes, 1.3);
    assert.ok(left - right >= 0.16, `${notes}: left ${left} right ${right}`);
  }
  // 旋律の全時刻でも交差しない
  for (let t = 0; t <= 6; t += 0.05) {
    const { left, right } = pianoMelodyHandOffsets(PIANO_MELODY, t);
    assert.ok(left - right >= 0.16, `t=${t}: left ${left} right ${right}`);
  }
  // 低音だけ弾けば左手がその鍵へ寄る
  const bass = pianoHandOffsets([41], 0);
  assert.ok(Math.abs(bass.left - pianoKeyPositionForMidi(41).x) < 0.2);
});

test('音高から鍵と周波数を引く（範囲外はオクターブ折り返し）', () => {
  assert.equal(midiToHz(69), 440);
  assert.ok(Math.abs(midiToHz(60) - 261.6256) < 0.001);
  assert.equal(whiteKeyIndexForMidi(41), 0); // 最低の白鍵 F2
  assert.equal(whiteKeyIndexForMidi(60), 11); // 中央のド
  assert.equal(whiteKeyIndexForMidi(61), -1); // 黒鍵
  const c4 = pianoKeyPositionForMidi(60);
  assert.equal(c4.isBlack, false);
  // 低音ほど +x（左手側）、高音ほど -x（右手側）
  assert.ok(pianoKeyPositionForMidi(41).x > pianoKeyPositionForMidi(60).x);
  assert.ok(pianoKeyPositionForMidi(60).x > pianoKeyPositionForMidi(100).x);
  const black = pianoKeyPositionForMidi(61);
  assert.equal(black.isBlack, true);
  assert.ok(black.x < c4.x && black.x > pianoKeyPositionForMidi(62).x);
  // 88鍵の端も鍵盤内に折り返す
  for (const note of [21, 108]) {
    const pos = pianoKeyPositionForMidi(note);
    assert.ok(Math.abs(pos.x) <= 0.612, `note ${note} x=${pos.x}`);
  }
  assert.equal(pianoKeyboardNote('KeyA', 4), 60);
  assert.equal(pianoKeyboardNote('KeyW', 4), 61);
  assert.equal(pianoKeyboardNote('KeyK', 4), 72);
  assert.equal(pianoKeyboardNote('KeyQ', 4), null);
  assert.ok(pianoVelocityVolume(1) < pianoVelocityVolume(64));
  assert.ok(pianoVelocityVolume(64) < pianoVelocityVolume(127));
  assert.ok(pianoVelocityVolume(127) <= 0.65);
});

test('発音管理はペダル・ダンパー・同時発音上限を守る', () => {
  const stopped = [];
  const timers = [];
  const voices = createPianoVoices({
    play: (note) => ({ stop: () => stopped.push(note) }),
    maxVoices: 3,
    schedule: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    cancel: () => {}
  });
  voices.noteOn(60, 100);
  voices.noteOn(64, 100);
  voices.setPedal(true);
  voices.noteOff(60); // ペダル中は止めない
  assert.deepEqual(stopped, []);
  voices.setPedal(false); // 離した音だけダンパーへ
  assert.equal(timers.length, 1);
  timers[0].fn();
  assert.deepEqual(stopped, [60]);
  assert.deepEqual(voices.activeNotes(), [64]);
  // 上限を超えたら一番古い音を止める
  voices.noteOn(65, 100);
  voices.noteOn(67, 100);
  voices.noteOn(69, 100);
  assert.ok(stopped.includes(64));
  assert.equal(voices.voiceCount(), 3);
  voices.stopAll();
  assert.equal(voices.voiceCount(), 0);
});

test('createGrandPiano は造形・コライダー・座席を返し、鍵が沈む', () => {
  const piano = createGrandPiano({ position: [10, 0, -5], yaw: Math.PI / 2 });
  assert.ok(piano.group.children.length > 80);
  assert.equal(piano.group.position.x, 10);
  // yaw=π/2: 尾は +x、椅子は -x 側。奏者は +x を向く
  const [body, bench] = piano.colliders;
  assert.ok(body.maxX > 10.8 && Math.abs(body.minX - 9) < 1e-9);
  assert.ok(bench.maxX < body.minX + 0.1);
  assert.equal(piano.seat.faceYaw, Math.PI / 2);
  assert.ok(piano.seat.x < 10);
  assert.equal(piano.seat.seatY, 0.48);
  // 旋律は重ねて始められない
  assert.equal(piano.playMelody(), true);
  assert.equal(piano.playMelody(), false);
  assert.equal(piano.isAnimating(), true);
  // 途中で止められる。止めた後はまた始められる
  assert.equal(piano.stopMelody(), true);
  assert.equal(piano.isPlayingMelody(), false);
  assert.equal(piano.stopMelody(), false);
  assert.equal(piano.playMelody(), true);
  piano.update(10);
  assert.equal(piano.isPlayingMelody(), false);
  // 直接演奏の鍵
  piano.pressKey(60, 100);
  assert.deepEqual(piano.liveMidis(), [60]);
  piano.setPedal(true);
  piano.releaseKey(60);
  assert.deepEqual(piano.liveMidis(), [60]); // ペダルで残る
  piano.setPedal(false);
  assert.deepEqual(piano.liveMidis(), []);
  assert.throws(() => createGrandPiano({ position: [0, 0] }), /position/);
  assert.throws(() => createGrandPiano({ bogus: 1 }), /知らないオプション/);
  piano.dispose();
});

function fakePlayer(position, { seated = false } = {}) {
  return {
    group: { position: { ...position } },
    sitState: { active: seated },
    emote: null,
    playEmote(id, def, params) {
      this.emote = { id, t: 0, def, params };
    }
  };
}
const seatPosition = { x: 8.78, y: 0, z: -5 }; // position [10,0,-5] yaw π/2 の椅子

test('プラグインは操作・両手・共有を配線し、audio/midi が無くても落ちない', () => {
  const player = fakePlayer(seatPosition, { seated: true });
  const host = createPluginHost({ player });
  const sent = [];
  host.hooks.on('multiplayer:send', (name, data) => sent.push([name, data]));
  host.use(pianoPlugin({ position: [10, 0, -5], yaw: Math.PI / 2 }));
  const api = host.plugins.get('piano');
  assert.equal(api.atPiano(), true);
  assert.equal(api.seatedAtPiano(), true);
  assert.deepEqual(api.midiState(), { state: 'unavailable', inputs: [] });
  const action = host.registries.of('interactable').get('piano').action();
  assert.equal(action.name, 'グランドピアノ');
  assert.equal(action.verb, '弾く');
  assert.equal(action.seatedOk, true); // 座ったまま弾ける
  action.run(); // audio なしでも旋律と手が始まる
  assert.equal(api.piano.isPlayingMelody(), true);
  assert.equal(player.emote.id, 'piano-hands');
  assert.deepEqual(player.emote.params, { live: false });
  assert.deepEqual(sent, [['piano:note', { piano: 'piano', type: 'melody' }]]);
  // 両手の目標は鍵盤の上、左手が低音側（yaw=π/2 で東を向く奏者の左 = -z 側）
  const aim = player.emote.def.aim(1);
  assert.ok(aim.leftTarget.z < aim.rightTarget.z - 0.16);
  assert.ok(Math.abs(aim.leftTarget.y - 0.78) < 0.05);
  // 直接演奏も共有される
  assert.equal(api.noteOn(41, 90), true);
  api.noteOff(41);
  assert.deepEqual(sent.slice(1), [
    ['piano:note', { piano: 'piano', type: 'noteOn', note: 41, velocity: 90 }],
    ['piano:note', { piano: 'piano', type: 'noteOff', note: 41 }]
  ]);
  // 相手の音で鍵が沈む（自分の id のイベントだけ）
  host.hooks.emit('multiplayer:event', 'piano:note',
    { piano: 'piano', type: 'noteOn', note: 72, velocity: 80 }, { id: 'peer-1' });
  assert.deepEqual(api.piano.liveMidis(), [72]);
  host.hooks.emit('multiplayer:event', 'piano:note',
    { piano: 'other', type: 'noteOn', note: 50 }, { id: 'peer-1' });
  assert.deepEqual(api.piano.liveMidis(), [72]);
  host.hooks.emit('multiplayer:event', 'piano:note',
    { piano: 'piano', type: 'noteOff', note: 72 }, { id: 'peer-1' });
  assert.deepEqual(api.piano.liveMidis(), []);
  host.unload('piano');
});

test('audio があれば位置つきで鳴らし、旋律はイベントで知らせる', () => {
  const player = fakePlayer(seatPosition, { seated: true });
  const host = createPluginHost({ player });
  const played = [];
  host.use(pianoPlugin({
    position: [10, 0, -5], yaw: Math.PI / 2,
    audio: { playSfx: (url, opts) => { played.push([url.slice(0, 15), opts]); return { stop() {} }; } }
  }));
  const api = host.plugins.get('piano');
  api.playMelody();
  assert.equal(played.length, 1);
  assert.equal(played[0][1].shared, false); // 旋律も音高イベントと同じく開始・停止で共有
  assert.deepEqual(played[0][1].at, { x: 10, y: 1, z: -5 });
  api.noteOn(60, 127);
  assert.equal(played.length, 2);
  assert.equal(played[1][1].shared, false); // 直接演奏は音高イベントで共有
  assert.ok(played[1][1].volume > 0.5);
  api.noteOff(60);
  host.unload('piano');
});

test('ピアノから離れたら自分の旋律・音・両手が止まり、相手にも知らせる', () => {
  const player = fakePlayer(seatPosition, { seated: true });
  const host = createPluginHost({ player });
  const sent = [];
  host.hooks.on('multiplayer:send', (name, data) => sent.push([name, data]));
  const stopped = [];
  host.use(pianoPlugin({
    position: [10, 0, -5], yaw: Math.PI / 2,
    audio: {
      playSfx: (url) => ({ stop: () => stopped.push(url.slice(0, 15)) })
    }
  }));
  const api = host.plugins.get('piano');
  api.playMelody();
  api.noteOn(60, 100);
  assert.equal(api.piano.isPlayingMelody(), true);
  assert.equal(player.emote.id, 'piano-hands');
  // そばにいる間は止まらない
  host.hooks.emit('frame', 0.016);
  assert.equal(api.piano.isPlayingMelody(), true);
  // 離れたら旋律の音・鍵・両手・残した音が止まる
  player.group.position = { x: 0, y: 0, z: 0 };
  host.hooks.emit('frame', 0.016);
  assert.equal(api.piano.isPlayingMelody(), false);
  assert.deepEqual(api.piano.liveMidis(), []);
  assert.equal(player.emote.id, null);
  assert.ok(stopped.length >= 1); // 旋律のハンドルが止められた
  assert.ok(sent.some(([, data]) => data.type === 'melodyStop'));
  // 戻ればまた弾ける
  player.group.position = { ...seatPosition };
  assert.equal(api.playMelody(), true);
  host.unload('piano');
});

test('相手の旋律は自分の移動では止まらず、相手の停止で止まる', () => {
  const player = fakePlayer(seatPosition, { seated: true });
  const host = createPluginHost({ player });
  const played = [];
  const stopped = [];
  host.use(pianoPlugin({
    position: [10, 0, -5], yaw: Math.PI / 2,
    audio: {
      playSfx: (url, opts) => {
        played.push(opts);
        return { stop: () => stopped.push(url.slice(0, 15)) };
      }
    }
  }));
  const api = host.plugins.get('piano');
  host.hooks.emit('multiplayer:event', 'piano:note',
    { piano: 'piano', type: 'melody' },
    { id: 'peer-1', spatial: () => ({ gain: 0.4, pan: 0.2 }) });
  assert.equal(api.piano.isPlayingMelody(), true);
  assert.equal(played.length, 1);
  assert.equal(played[0].shared, false);
  assert.deepEqual(played[0].spatial, { gain: 0.4, pan: 0.2 });
  // 自分が離れても相手の旋律は止まらない
  player.group.position = { x: 0, y: 0, z: 0 };
  host.hooks.emit('frame', 0.016);
  assert.equal(api.piano.isPlayingMelody(), true);
  assert.deepEqual(stopped, []);
  // 別の人の停止では止まらない
  host.hooks.emit('multiplayer:event', 'piano:note',
    { piano: 'piano', type: 'melodyStop' }, { id: 'peer-2' });
  assert.equal(api.piano.isPlayingMelody(), true);
  // 始めた相手の停止で音も鍵も止まる
  host.hooks.emit('multiplayer:event', 'piano:note',
    { piano: 'piano', type: 'melodyStop' }, { id: 'peer-1' });
  assert.equal(api.piano.isPlayingMelody(), false);
  assert.equal(stopped.length, 1);
  host.unload('piano');
});

test('弾く両手は座って弾いている間だけ出て、立ったら止まる', () => {
  const player = fakePlayer(seatPosition, { seated: false });
  const host = createPluginHost({ player });
  host.use(pianoPlugin({ position: [10, 0, -5], yaw: Math.PI / 2 }));
  const api = host.plugins.get('piano');
  // 立ったまま旋律を始めても、座る前から弾く手にはならない
  assert.equal(api.playMelody(), true);
  assert.equal(player.emote, null);
  assert.equal(api.noteOn(60, 100), true);
  assert.equal(player.emote, null);
  // 座れば演奏中の手が出る
  player.sitState.active = true;
  host.hooks.emit('frame', 0.016);
  assert.equal(player.emote.id, 'piano-hands');
  // 立ったら手だけ止まる（旋律は離れるまで止まらない）
  player.sitState.active = false;
  host.hooks.emit('frame', 0.016);
  assert.equal(player.emote.id, null);
  assert.equal(api.piano.isPlayingMelody(), true);
  api.noteOff(60);
  host.unload('piano');
});

test('activeWhen が false の部屋では操作も直接演奏もできない', () => {
  const player = fakePlayer(seatPosition, { seated: true });
  const host = createPluginHost({ player });
  let active = false;
  host.use(pianoPlugin({
    position: [10, 0, -5], yaw: Math.PI / 2, activeWhen: () => active
  }));
  const api = host.plugins.get('piano');
  assert.equal(host.registries.of('interactable').get('piano').action(), null);
  assert.equal(api.noteOn(60, 100), false);
  active = true;
  assert.equal(api.noteOn(60, 100), true);
  // 部屋を出たら自分の残した音は片付く
  active = false;
  host.hooks.emit('frame', 0.016);
  assert.deepEqual(api.piano.liveMidis(), []);
  host.unload('piano');
});

test('PCキーボードは座っている間だけ有効で、MIDI入力も同じ経路を通る', async () => {
  const listeners = new Map();
  const originalAdd = globalThis.addEventListener;
  const originalRemove = globalThis.removeEventListener;
  globalThis.addEventListener = (type, fn) => listeners.set(type, fn);
  globalThis.removeEventListener = (type) => listeners.delete(type);
  try {
    const player = fakePlayer(seatPosition, { seated: false });
    const host = createPluginHost({ player });
    const input = { id: 'a', name: 'Keys', state: 'connected', onmidimessage: null };
    const access = { inputs: new Map([['a', input]]), onstatechange: null };
    host.use(midiPlugin({ navigatorLike: { requestMIDIAccess: async () => access } }));
    host.use(pianoPlugin({ position: [10, 0, -5], yaw: Math.PI / 2 }));
    const api = host.plugins.get('piano');
    const keydown = listeners.get('keydown');
    const keyup = listeners.get('keyup');
    // 立っている間はPCキーで弾けない
    keydown({ code: 'KeyA', target: null, preventDefault() {} });
    assert.deepEqual(api.piano.liveMidis(), []);
    player.sitState.active = true;
    keydown({ code: 'KeyA', target: null, preventDefault() {} });
    assert.deepEqual(api.piano.liveMidis(), [60]);
    keydown({ code: 'Space', target: null, preventDefault() {} });
    keyup({ code: 'KeyA' });
    assert.deepEqual(api.piano.liveMidis(), [60]); // ペダルで残る
    keyup({ code: 'Space' });
    assert.deepEqual(api.piano.liveMidis(), []);
    // MIDIは操作したときに接続し、以後そのまま弾ける
    host.registries.of('interactable').get('piano').action().run();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(api.midiState().state, 'connected');
    input.onmidimessage({ data: new Uint8Array([0x90, 41, 100]) });
    assert.deepEqual(api.piano.liveMidis(), [41]);
    input.onmidimessage({ data: new Uint8Array([0x80, 41, 0]) });
    assert.deepEqual(api.piano.liveMidis(), []);
    host.unload('piano');
    host.unload('midi');
    assert.equal(listeners.size, 0);
  } finally {
    globalThis.addEventListener = originalAdd;
    globalThis.removeEventListener = originalRemove;
  }
});

test('ピアノの音は強打ほど明るく、速い減衰の後に余韻が残り、割れない', () => {
  const decode = (url) => {
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    const samples = Float32Array.from({ length: (bytes.length - 44) / 2 },
      (_, i) => bytes.readInt16LE(44 + i * 2) / 32768);
    return { samples, rate: bytes.readUInt32LE(24) };
  };
  const level = ({ samples, rate }, from, to) => {
    let sum = 0;
    for (let i = Math.round(from * rate); i < Math.round(to * rate); i++) sum += samples[i] ** 2;
    return 10 * Math.log10(sum / ((to - from) * rate));
  };
  const component = ({ samples, rate }, frequency) => {
    let c = 0;
    let s = 0;
    for (let i = 0; i < rate * 0.3; i++) {
      c += samples[i] * Math.cos(2 * Math.PI * frequency * i / rate);
      s += samples[i] * Math.sin(2 * Math.PI * frequency * i / rate);
    }
    return Math.hypot(c, s);
  };
  const soft = decode(pianoNoteUrl(60, 40));
  const hard = decode(pianoNoteUrl(60, 120));
  const overtone = (sound) => component(sound, midiToHz(60) * 6 * Math.sqrt(1 + 35 * 0.00035)) /
    component(sound, midiToHz(60));
  assert.ok(overtone(hard) > overtone(soft) * 1.15);
  // 1秒あたりの減衰量は、はじめより後のほうが小さい
  const early = level(hard, 0, 0.2) - level(hard, 1, 1.2);
  const late = level(hard, 2.5, 2.7) - level(hard, 3.5, 3.7);
  assert.ok(early > late, `early ${early} dB, late ${late} dB`);
  for (const midi of [21, 60, 108]) {
    const { samples } = decode(pianoNoteUrl(midi));
    const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    assert.ok(peak > 0.7 && peak < 0.73, `note ${midi}: ${peak}`);
    assert.ok(Math.abs(samples.at(-1)) < 0.001);
  }
  assert.equal(pianoNoteUrl(60, 110), pianoNoteUrl(60, 120)); // 同じ段階は作り直さない
});
