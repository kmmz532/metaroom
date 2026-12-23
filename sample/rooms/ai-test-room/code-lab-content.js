export const CODE_LAB_EXAMPLES = [
  { title: 'はじめの一歩', code: `// アバターを前に進めて、箱を置いてみよう
await avatar.walk(2);
const box = objects.box({ x: 0, y: 0.5, z: -2, color: 0x39d5ff });
await avatar.turn(90);
await avatar.walk(1);
box.move({ x: 1, y: 0, z: 0 });
console.log('できた！');
` },
  { title: '塔を積む', code: `// 繰り返しで塔を積もう。色も少しずつ変える
for (let i = 0; i < 6; i++) {
  objects.box({ x: 0, y: 0.35 + i * 0.68, z: -3, color: 0x2266ff + i * 0x221100 });
  await wait(0.25);
}
console.log('6段積んだ');
` },
  { title: '円を描く', code: `// 球を円形に並べる。sin / cos が使える
for (let i = 0; i < 12; i++) {
  const a = i / 12 * Math.PI * 2;
  objects.sphere({ x: Math.cos(a) * 2.2, y: 0.6, z: -3 + Math.sin(a) * 2.2, color: 0xff77cc });
  await wait(0.15);
}
` },
  { title: '四角く歩く', code: `// 関数にすると同じ動きを使い回せる
async function side() {
  await avatar.walk(1.2);
  await avatar.turn(90);
}
for (let i = 0; i < 4; i++) await side();
console.log('一周した');
` },
  { title: 'UIパネル', code: `// ワールド内にパネルを置いて、ボタンで操作しよう
const panel = ui.panel({ title: 'マイゲーム' });
await panel.text('スコア: 0');
await panel.button('スタート', () => console.log('ゲーム開始！'));
` },
  { title: '物理', code: `// ボールに弾む力を加えてみよう
const ball = objects.sphere({ x: 0, y: 3, z: -3 });
ball.physics({ mass: 1, restitution: 0.7, friction: 0.3 });
ball.applyImpulse({ x: 1, y: 3, z: 0 });
` }
];
export const SAMPLE = CODE_LAB_EXAMPLES[0].code;

// 課題モード: 目標と判定。判定は物の状態（snapshot）だけで決まる純粋関数。
export const CODE_LAB_CHALLENGES = [
  {
    id: 'tower-5', title: '塔を5段積もう', concept: '繰り返し（for）',
    goal: '箱を5個以上、崩れずに高さ2.5m以上積む',
    hint: 'for の条件を探そう。i < 3 を i < 5 に変えると、繰り返す回数が増えるよ。',
    starter: '// ミッション: まずは3段。5段にするにはどこを変える？\nfor (let i = 0; i < 3; i++) {\n  objects.box({ x: 0, y: 0.33 + i * 0.66, z: -3 });\n  await wait(0.3);\n}\n'
  },
  {
    id: 'circle-8', title: '球で円を作ろう', concept: '変数と計算',
    goal: '球を8個以上、直径3m以上の円に並べる',
    hint: 'i は今何個目か、a は角度。i < 4 を i < 8 にして、角度の計算はそのまま使ってみよう。',
    starter: '// ミッション: まずは4個。円を完成させるには？\nfor (let i = 0; i < 4; i++) {\n  const a = i / 8 * Math.PI * 2;\n  objects.sphere({ x: Math.cos(a) * 1.8, y: 0.4, z: -3 + Math.sin(a) * 1.8 });\n  await wait(0.15);\n}\n'
  },
  {
    id: 'many-10', title: '物を10個置こう', concept: '繰り返しと座標',
    goal: '箱と球を合わせて10個以上置く',
    hint: 'i < 5 の数字を10にしてみよう。i % 5 と Math.floor(i / 5) は、物を2段に並べる計算だよ。',
    starter: '// ミッション: まずは5個。10個に増やしてみよう\nfor (let i = 0; i < 5; i++) {\n  objects.box({ x: -2 + (i % 5), y: 0.33, z: -2 - Math.floor(i / 5) });\n  await wait(0.1);\n}\n'
  }
];
export function evaluateCodeLabChallenge(id, snap) {
  const boxes = snap?.boxes ?? 0, spheres = snap?.spheres ?? 0;
  const total = snap?.objectCount ?? (boxes + spheres);
  const top = snap?.maxTop ?? 0, spread = snap?.spread ?? 0;
  const boxPositions = snap?.boxPositions ?? [];
  const spherePositions = snap?.spherePositions ?? [];
  switch (id) {
    case 'tower-5': {
      let tallestColumn = 0;
      for (const base of boxPositions) {
        const column = boxPositions
          .filter(point => Math.abs(point.x - base.x) <= 0.35 && Math.abs(point.z - base.z) <= 0.35)
          .map(point => point.y)
          .sort((a, b) => a - b);
        let current = 1;
        for (let i = 1; i < column.length; i++) {
          current = column[i] - column[i - 1] >= 0.45 && column[i] - column[i - 1] <= 0.85
            ? current + 1 : 1;
          tallestColumn = Math.max(tallestColumn, current);
        }
        tallestColumn = Math.max(tallestColumn, column.length ? 1 : 0);
      }
      const passed = boxes >= 5 && top >= 2.5 && tallestColumn >= 5;
      return { passed, message: `箱 ${boxes}/5個・高さ ${top.toFixed(1)}/2.5m・連続 ${tallestColumn}/5段` };
    }
    case 'circle-8': {
      const center = spherePositions.reduce((sum, point) => ({
        x: sum.x + point.x / Math.max(1, spherePositions.length),
        z: sum.z + point.z / Math.max(1, spherePositions.length)
      }), { x: 0, z: 0 });
      const angles = spherePositions.map(point => Math.atan2(point.z - center.z, point.x - center.x))
        .sort((a, b) => a - b);
      const radii = spherePositions.map(point => Math.hypot(point.x - center.x, point.z - center.z));
      const maxGap = angles.length > 1
        ? Math.max(...angles.map((angle, i) => (angles[(i + 1) % angles.length] - angle + Math.PI * 2) % (Math.PI * 2)))
        : Math.PI * 2;
      const radius = radii.length ? radii.reduce((sum, value) => sum + value, 0) / radii.length : 0;
      const radialSpread = radii.length ? Math.max(...radii) - Math.min(...radii) : Infinity;
      const circular = radius >= 1.5 && radialSpread <= 0.75 && maxGap <= Math.PI * 0.75;
      const passed = spheres >= 8 && spread >= 3 && circular;
      return { passed, message: `球 ${spheres}/8個・広がり ${spread.toFixed(1)}/3m` };
    }
    case 'many-10': return { passed: total >= 10, message: `物 ${total}/10個` };
    default: return { passed: false, message: '未知の課題です' };
  }
}