// 部屋L（ロッジア、東寄り）のグランドピアノ展示。
// 造形・操作・MIDI/PC直接演奏・共有は標準プラグイン
// （metaroom/plugins/piano と metaroom/plugins/midi）が持ち、
// ここは置き場所と名札だけを決める。
//
// 配置（ai-test-room 原点からの相対座標。部屋Lは x 18..30、z -42..-30）:
//   本体中心 (28.6, -36)、yaw=π/2 で尾は東壁側、鍵盤と椅子は西側。
//   奏者は西に座って東を向く。西の開口（x=18、z -37.5..-34.5）と
//   北の開口（z=-30、x 21.5..26.5）は塞がず、椅子の接近点
//   (26.88, -36) へはどちらの開口からも歩いて行ける
//   （sample/test/ai-test-grand-piano.test.mjs で数値検証）。
import midiPlugin from 'metaroom/plugins/midi';
import pianoPlugin from 'metaroom/plugins/piano';

export const GRAND_PIANO_PLACEMENT = Object.freeze({ dx: 28.6, dz: -36, yaw: Math.PI / 2 });

export function installGrandPiano({ x, z, group, box, material, colliders, seats, host, nameplate, text, roomId }) {
  const { dx, dz, yaw } = GRAND_PIANO_PLACEMENT;
  // ロッジアの床に敷く絨毯で、演奏の場所がひと目で分かるようにする。
  box(dx - 0.7, 0.012, dz, 3.6, 0.024, 2.7, material(0x5d2a33));
  box(dx - 0.7, 0.026, dz, 3.3, 0.006, 2.4, material(0x6e3540));
  // MIDIプラグインは許可を操作時まで遅延するので、常時登録しても害はない。
  // ピアノ自体は activeWhen でこの部屋にいる間だけ操作できる。
  if (!host.plugins.has('midi')) host.use(midiPlugin());
  host.use(pianoPlugin({
    position: [x + dx, 0, z + dz],
    yaw,
    parent: group,
    name: () => text('grandPiano.name'),
    verb: () => text('grandPiano.verb'),
    activeWhen: () => host.plugins.get('portal')?.room() === roomId
  }));
  const { piano } = host.plugins.get('piano');
  colliders.push(...piano.colliders);
  if (piano.seat) seats.push(piano.seat);
  // 東壁、ピアノの北側に名札（開口から入ってすぐ見える位置）。
  nameplate(29.9, 0.95, dz + 1.9, -Math.PI / 2);
  return piano;
}
