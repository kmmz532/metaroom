// 相手の足音。歩数の累計を受け取り、増えた分だけ鳴らす（届かなかった状態の分や、参加・再接続の直後に古い足音を鳴らさない）。
// spatialFootstep は、聞く人からの距離と左右の位置から、音量と左右の振り分けを求める
export function nextRemoteFootstep(state, count, now) {
  if (!Number.isInteger(count) || count < 0 || count > 0xffffffff) return null;
  const previous = state.count,
    previousAt = state.receivedAt;
  state.count = count;
  state.receivedAt = now;
  if (previous === undefined || now - previousAt > 1500) return null;
  const delta = (count - previous) >>> 0;
  if (delta === 0 || delta > 8 || now - (state.playedAt ?? -Infinity) < 110) return null;
  state.playedAt = now;
  return count % 2 === 0 ? -1 : 1;
}

export const spatialFootstep = (source, listener, right) => spatialSound(source, listener, right, { near: 1, range: 9, level: 0.8 });

// near（m）までは level の音量で聞こえ、range（m）で聞こえなくなる。range を Infinity にすると、離れても音量が変わらない
export function spatialSound(source, listener, right, { near = 2, range = 20, level = 1 } = {}) {
  const dx = source.x - listener.x,
    dy = source.y - listener.y,
    dz = source.z - listener.z;
  const distance = Math.hypot(dx, dy, dz);
  if (distance >= range) return { gain: 0, pan: 0 };
  const horizontal = Math.hypot(dx, dz);
  const pan = horizontal > 1e-5 ? Math.max(-1, Math.min(1, (dx * right.x + dz * right.z) / horizontal)) : 0;
  const attenuation = range === Infinity ? 1 : (1 - Math.max(0, distance - near) / (range - near)) ** 2;
  return { gain: level * attenuation, pan };
}
