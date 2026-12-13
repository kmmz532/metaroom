// 既定の足音。音声ファイルを同梱しないため、減衰する雑音から短い WAV を作り、その URL を返す
export function footstepUrls(count = 3) {
  const rate = 22050;
  const length = Math.floor(rate * 0.09);
  return Array.from({ length: count }, (_, variant) => {
    const view = new DataView(new ArrayBuffer(44 + length * 2));
    const text = (offset, s) => [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
    text(0, 'RIFF');
    view.setUint32(4, 36 + length * 2, true);
    text(8, 'WAVEfmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    text(36, 'data');
    view.setUint32(40, length * 2, true);
    // 低い音にするため、雑音を平滑化してから減衰させる
    const smooth = 0.12 + variant * 0.04;
    let value = 0;
    for (let i = 0; i < length; i++) {
      value += (Math.random() * 2 - 1 - value) * smooth;
      const envelope = Math.min(1, i / (rate * 0.004)) * Math.exp(-i / (rate * 0.018));
      view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, value * 3 * envelope)) * 0x7fff, true);
    }
    return URL.createObjectURL(new Blob([view], { type: 'audio/wav' }));
  });
}
