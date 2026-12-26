// サンプルの各部屋で、形の違う椅子に実際に座り、座れること、足が床に埋まらないこと、すねが座面に埋まらないことを確かめる。
//   npm run sample:build
//   npm run sample:seats -- [ビルド先] [部屋...]
// CHECK_SEATS_SHOTS にフォルダーを指定すると、座った様子を横から撮った画像を保存する。
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOMS, wait, withSample } from './sample-browser.mjs';

const [outDir = 'dist-sample', ...names] = process.argv.slice(2);
const shots = process.env.CHECK_SEATS_SHOTS;

// ページの中で実行する。椅子ごとの { label, at, problems, detail, image? } を返す
async function inspect(withImage) {
  const { player, scene, camera: source, renderer } = metaroomSample;
  const Vector3 = scene.position.constructor;
  const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
  const { leftUpperLeg, leftLowerLeg } = player.avatar.bones ?? {};
  if (!leftUpperLeg || !leftLowerLeg) throw new Error('アバターの脚が見つかりません');
  const joints = leftLowerLeg.bone.children.filter((child) => !child.isMesh);
  const ankle = joints.sort((a, b) => b.position.lengthSq() - a.position.lengthSq())[0];
  const worldOf = (bone) => bone.getWorldPosition(new Vector3());
  player.sitting.reset();
  await sleep(500);
  const restAnkle = worldOf(ankle).y - player.group.position.y;
  const kinds = new Map();
  for (const seat of player.seats()) {
    const key = [seat.kind, seat.label, seat.seatY.toFixed(2), seat.frontEdgeDistance].join();
    if (!kinds.has(key)) kinds.set(key, seat);
  }
  const results = [];
  for (const seat of kinds.values()) {
    const yaw = seat.approachYaw ?? seat.faceYaw;
    const distance = Math.min(seat.approachDistance ?? 0.42, 0.8);
    const front = new Vector3(seat.x + Math.sin(yaw) * distance, seat.seatY - 0.15, seat.wz + Math.cos(yaw) * distance);
    const floor = seat.floorY ?? player.movement.getSupportHeight(front, 0);
    player.sitting.reset();
    player.group.position.set(front.x, floor, front.z);
    player.sitting.sitDown(seat);
    const end = Date.now() + 45000; // GPUのない環境では1フレームに時間がかかる
    while (player.sitState.phase !== 'seated' && Date.now() < end) await sleep(100);
    await sleep(300);
    const problems = [];
    let detail = '';
    if (player.sitState.phase !== 'seated') problems.push('座れない');
    else {
      const [knee, foot] = [worldOf(leftLowerLeg.bone), worldOf(ankle)];
      const lift = foot.y - restAnkle - floor;
      if (lift < -0.03) problems.push(`足が床に ${(-lift * 100).toFixed(1)} cm 埋まる`);
      const ahead = (point) => (point.x - seat.x) * Math.sin(seat.faceYaw) + (point.z - seat.wz) * Math.cos(seat.faceYaw);
      const edge = player.sitState.frontEdge;
      if (edge === undefined) problems.push('座席の高さと位置に座面が見つからない');
      const calf = knee.clone().lerp(foot, 0.4);
      if (edge !== undefined && calf.y < seat.seatY && ahead(calf) < edge + 0.02)
        problems.push(`すねが座面の前端より ${((edge - ahead(calf)) * 100).toFixed(1)} cm 内側にある`);
      detail = `足の浮き ${(lift * 100).toFixed(1)} cm、前端 ${edge?.toFixed(2) ?? '不明'}`;
    }
    const result = {
      label: seat.label ?? seat.kind ?? '椅子', height: +(seat.seatY - floor).toFixed(2),
      at: [seat.x, seat.seatY, seat.wz].map((v) => +v.toFixed(2)), problems, detail
    };
    if (withImage) {
      const camera = source.clone();
      const look = new Vector3(seat.x, seat.seatY, seat.wz);
      Object.assign(camera, { near: 0.02, fov: 35, zoom: 1, aspect: renderer.domElement.width / renderer.domElement.height });
      camera.position.copy(look).add(new Vector3(
        Math.cos(seat.faceYaw) * 1.9 + Math.sin(seat.faceYaw) * 0.6, 0.35, -Math.sin(seat.faceYaw) * 1.9 + Math.cos(seat.faceYaw) * 0.6
      ));
      camera.lookAt(look);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      renderer.render(scene, camera);
      result.image = renderer.domElement.toDataURL('image/jpeg', 0.8).split(',')[1];
    }
    results.push(result);
    player.sitting.reset();
  }
  return results;
}

let total = 0;
await withSample({ outDir, query: 'debug', timeout: 90000, size: shots ? undefined : [320, 180] }, async ({ evaluate, enter, until }) => {
  await until('アバター', () => Boolean(globalThis.metaroomSample.player.avatar.bones?.leftLowerLeg));
  await wait(1500);
  for (const room of names.length ? names : ROOMS) {
    await enter(room);
    await wait(1500);
    const results = await evaluate(inspect, Boolean(shots));
    console.log(`${room}: ${results.length}種類`);
    for (const [index, { label, height, at, problems, detail, image }] of results.entries()) {
      total += problems.length;
      console.log(`  ${problems.length ? '×' : '○'} ${label} 高さ ${height} m [${at}] ${[...problems, detail].filter(Boolean).join('、')}`);
      if (image) await writeFile(join(shots, `${room}-${index}.jpg`), Buffer.from(image, 'base64'));
    }
  }
});
process.exit(total ? 1 : 0);
