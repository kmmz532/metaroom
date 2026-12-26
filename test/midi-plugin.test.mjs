import assert from 'node:assert/strict';
import test from 'node:test';
import midiPlugin, { connectMidiInput, parseMidiMessage } from '../src/plugins/midi/index.js';
import { createPluginHost } from '../src/plugins.js';

test('MIDIメッセージを note on/off・ベロシティ・ペダルへ解釈する', () => {
  assert.deepEqual(parseMidiMessage(new Uint8Array([0x90, 60, 100])),
    { type: 'noteOn', channel: 0, note: 60, velocity: 100 });
  assert.deepEqual(parseMidiMessage(new Uint8Array([0x91, 41, 1])),
    { type: 'noteOn', channel: 1, note: 41, velocity: 1 });
  // ベロシティ0の note on は note off
  assert.deepEqual(parseMidiMessage(new Uint8Array([0x90, 60, 0])),
    { type: 'noteOff', channel: 0, note: 60, velocity: 0 });
  assert.deepEqual(parseMidiMessage(new Uint8Array([0x80, 60, 64])),
    { type: 'noteOff', channel: 0, note: 60, velocity: 64 });
  assert.deepEqual(parseMidiMessage(new Uint8Array([0xb0, 64, 127])),
    { type: 'pedal', channel: 0, down: true, value: 127 });
  assert.deepEqual(parseMidiMessage(new Uint8Array([0xb0, 64, 63])),
    { type: 'pedal', channel: 0, down: false, value: 63 });
  // 関係ないメッセージ（CC1・ピッチベンド・短すぎる）は null
  assert.equal(parseMidiMessage(new Uint8Array([0xb0, 1, 127])), null);
  assert.equal(parseMidiMessage(new Uint8Array([0xe0, 0, 64])), null);
  assert.equal(parseMidiMessage(new Uint8Array([0x90])), null);
  assert.equal(parseMidiMessage(null), null);
});

function fakeAccess(inputs) {
  return {
    inputs: new Map(inputs.map((input) => [input.id, input])),
    onstatechange: null
  };
}
const fakeInput = (id, name) => ({ id, name, state: 'connected', onmidimessage: null });

test('未対応・拒否でも例外を投げず状態を返す', async () => {
  const unavailable = await connectMidiInput({ navigatorLike: {} });
  assert.equal(unavailable.state, 'unavailable');
  assert.deepEqual(unavailable.inputs, []);
  const denied = await connectMidiInput({
    navigatorLike: { requestMIDIAccess: async () => { throw new Error('denied'); } }
  });
  assert.equal(denied.state, 'denied');
  assert.deepEqual(denied.inputs, []);
});

test('接続・抜き差し・dispose で入力を追従する', async () => {
  const first = fakeInput('a', 'Keyboard A');
  const access = fakeAccess([first]);
  const events = [];
  const states = [];
  const connection = await connectMidiInput({
    navigatorLike: { requestMIDIAccess: async () => access },
    onEvent: (event, name) => events.push([event, name]),
    onState: (state) => states.push(state)
  });
  assert.equal(connection.state, 'connected');
  assert.deepEqual(connection.inputs, ['Keyboard A']);
  first.onmidimessage({ data: new Uint8Array([0x90, 72, 80]) });
  assert.deepEqual(events, [[{ type: 'noteOn', channel: 0, note: 72, velocity: 80 }, 'Keyboard A']]);
  // 後から挿した機器も使える
  const second = fakeInput('b', 'Keyboard B');
  access.inputs.set('b', second);
  access.onstatechange();
  assert.equal(typeof second.onmidimessage, 'function');
  assert.deepEqual(states.at(-1), { state: 'connected', inputs: ['Keyboard A', 'Keyboard B'] });
  // 抜いた機器は一覧から消える
  second.state = 'disconnected';
  access.onstatechange();
  assert.deepEqual(states.at(-1).inputs, ['Keyboard A']);
  connection.dispose();
  assert.equal(first.onmidimessage, null);
  assert.equal(access.onstatechange, null);
});

test('プラグインは許可要求を ensureConnected まで遅延する', async () => {
  let requests = 0;
  const input = fakeInput('a', 'Keys');
  const access = fakeAccess([input]);
  const host = createPluginHost();
  host.use(midiPlugin({
    navigatorLike: {
      requestMIDIAccess: async () => { requests++; return access; }
    }
  }));
  const midi = host.plugins.get('midi');
  assert.equal(requests, 0);
  assert.deepEqual(midi.state(), { state: 'idle', inputs: [] });
  const events = [];
  const off = midi.onEvent((event) => events.push(event));
  const hookEvents = [];
  host.hooks.on('midi:event', (event) => hookEvents.push(event));
  assert.equal(await midi.ensureConnected(), 'connected');
  assert.equal(requests, 1);
  assert.deepEqual(midi.state(), { state: 'connected', inputs: ['Keys'] });
  assert.equal(midi.connected(), true);
  // 二度目は再要求しない
  assert.equal(await midi.ensureConnected(), 'connected');
  assert.equal(requests, 1);
  input.onmidimessage({ data: new Uint8Array([0x90, 60, 90]) });
  assert.equal(events.length, 1);
  assert.equal(hookEvents.length, 1);
  off();
  input.onmidimessage({ data: new Uint8Array([0x80, 60, 0]) });
  assert.equal(events.length, 1);
  host.unload('midi');
  assert.equal(input.onmidimessage, null);
});

test('未対応環境のプラグインも落ちない', async () => {
  const host = createPluginHost();
  host.use(midiPlugin({ navigatorLike: {} }));
  const midi = host.plugins.get('midi');
  assert.equal(await midi.ensureConnected(), 'unavailable');
  assert.deepEqual(midi.state(), { state: 'unavailable', inputs: [] });
  assert.equal(midi.connected(), false);
  host.unload('midi');
});
