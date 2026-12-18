// テスト用。仲間の状態を、参加者と同じ送信・通信形式・受信の検査に通す
import { cleanState, packAction, packPose } from 'metaroom/multiplayer/remote-action.js';
import { decodeState, encodeState } from 'metaroom/multiplayer/state-codec.js';
import { compactAction } from 'metaroom/multiplayer/state-gate.js';

const limit = 2048;
const bounds = { x: limit, yMin: -32, yMax: 32, z: limit };
const shared = new Set(['wave', 'cheer', 'clap', 'hotel-reach', 'hotel-exhaustion']);

export function receiveState(message, extend) {
  return cleanState(message, { bounds, positionLimit: limit, isSharedEmote: (id) => shared.has(id), extend });
}
export function transmit(record, { pose, time = 0, send = (action) => action, extend } = {}) {
  const action = compactAction(send(packAction(record.action, { positionLimit: limit }), record.action));
  const { x, y, z } = record.position;
  const bytes = encodeState({ seq: 1, time, id: 'ai', p: [x, y, z, record.heading], pose: packPose(pose), action });
  return bytes && receiveState(decodeState(bytes), extend);
}
