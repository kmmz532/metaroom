// サンプルの各部屋で、形の違う椅子に実際に座り、座れること、足が床に埋まらないこと、尻・太もも・すねが座面に埋まらず、尻が座面から離れないことを確かめる。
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
  const { player, scene, camera: source, renderer, Raycaster } = metaroomSample;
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
  // 尻と太ももの頂点が座面より下にある深さの最大（m）。負なら浮いている。座面の高さは、頂点の周りの面を調べて求める
  const plain = (bone) => bone.name.replace('Normalized_', '');
  const { rightUpperLeg } = player.avatar.bones;
  const body = new Set([leftUpperLeg.bone, rightUpperLeg.bone, leftUpperLeg.bone.parent].map(plain));
  const seatDepth = (seat, edge = Infinity) => {
    const CELL = 0.03, HALF = 0.45;
    const cellOf = (x, z) => `${Math.floor((x - seat.x) / CELL)},${Math.floor((z - seat.wz) / CELL)}`;
    const lowest = new Map(); // 升目 → いちばん低い頂点
    const vertex = new Vector3();
    player.group.updateMatrixWorld(true);
    player.group.traverseVisible((mesh) => {
      if (!mesh.isSkinnedMesh) return;
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
      const bones = mesh.skeleton.bones.map((bone) => body.has(plain(bone)));
      for (let i = 0; i < position.count; i++) {
        let weight = 0;
        for (let k = 0; k < 4; k++) if (bones[skinIndex.getComponent(i, k)]) weight += skinWeight.getComponent(i, k);
        if (weight < 0.7) continue;
        mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld);
        if (Math.max(Math.abs(vertex.x - seat.x), Math.abs(vertex.z - seat.wz)) > HALF) continue;
        const cell = cellOf(vertex.x, vertex.z);
        if (!(lowest.get(cell)?.y <= vertex.y)) lowest.set(cell, vertex.clone());
      }
    });
    const meshes = [];
    const center = new Vector3(seat.x, seat.seatY, seat.wz);
    (function collect(object) {
      if (!object.visible || object === player.group) return;
      if (object.isMesh && !object.isSkinnedMesh && object.geometry.attributes.position) {
        const owner = object.isInstancedMesh || object.isBatchedMesh ? object : object.geometry;
        if (!owner.boundingSphere) owner.computeBoundingSphere();
        if (owner.boundingSphere.clone().applyMatrix4(object.matrixWorld).distanceToPoint(center) < HALF * 1.5) meshes.push(object);
      }
      object.children.forEach(collect);
    })(scene);
    const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, 0.2);
    let depth;
    for (const point of lowest.values()) {
      if ((point.x - seat.x) * Math.sin(seat.faceYaw) + (point.z - seat.wz) * Math.cos(seat.faceYaw) > edge) continue;
      ray.ray.origin.set(point.x, seat.seatY + 0.1, point.z);
      const [hit] = ray.intersectObjects(meshes, false);
      if (hit) depth = Math.max(depth ?? -Infinity, hit.point.y - point.y);
    }
    return depth;
  };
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
      const depth = seatDepth(seat, edge);
      if (depth > 0.035) problems.push(`尻・太ももが座面に ${(depth * 100).toFixed(1)} cm 埋まる`);
      if (depth < -0.03) problems.push(`尻・太ももが座面から ${(-depth * 100).toFixed(1)} cm 浮く`);
      detail = `尻・太ももの沈み ${depth === undefined ? '不明' : `${(depth * 100).toFixed(1)} cm`}、足の浮き ${(lift * 100).toFixed(1)} cm、前端 ${edge?.toFixed(2) ?? '不明'}`;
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
