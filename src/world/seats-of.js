// 物の形と指定（features.js の seat）から、座席 [{ x, wz, seatY, faceYaw, approachYaw? }] を世界座標で求める
import * as THREE from 'three';
import { measureSeat, worldYaw } from './shape-probe.js';

const SEAT_WIDTH = 0.55; // 並んで座るときの1人分の幅（m）

export function seatsOf(mesh, spec) {
  // 座面の高さと向きは形から決める。手で座標を計算しなくてよい
  mesh.updateWorldMatrix?.(true, false);
  const bounds = new THREE.Box3().setFromObject(mesh);
  const center = bounds.getCenter(new THREE.Vector3());
  const round = (v) => Math.round(v * 1e6) / 1e6;
  const x = round(center.x + spec.offset[0]);
  const wz = round(center.z + spec.offset[1]);
  const measured = spec.top === undefined || spec.facing === undefined ? measureSeat(mesh, { x, z: wz, heightOnly: spec.facing !== undefined }) : undefined;
  const seat = {
    x,
    wz,
    seatY: spec.top ?? round(measured?.seatY ?? bounds.max.y),
    faceYaw: spec.facing ?? measured?.faceYaw ?? worldYaw(mesh),
    ...(spec.approachYaw !== undefined ? { approachYaw: spec.approachYaw } : {})
  };
  // 並んで座る場合は、座る向きに対して横へ均等に分ける
  // 人数を省くと、物の幅から決める。座面のない所（肘掛けなど）には席を作らない
  const across = [Math.cos(seat.faceYaw), -Math.sin(seat.faceYaw)];
  const extent = bounds.getSize(new THREE.Vector3());
  const width = Math.abs(across[0]) >= Math.abs(across[1]) ? extent.x : extent.z;
  const moved = spec.offset.some((v) => v !== 0);
  const count = spec.count ?? (moved ? 1 : Math.max(1, Math.floor(width / SEAT_WIDTH + 0.01)));
  let seats = count === 1 ? [seat] : Array.from({ length: count }, (_, i) => {
    const shift = ((i + 0.5) / count - 0.5) * width;
    return { ...seat, x: round(x + across[0] * shift), wz: round(wz + across[1] * shift) };
  });
  if (spec.count === undefined && count > 1) {
    const flat = seats.filter((each) => Math.abs((measureSeat(mesh, { x: each.x, z: each.wz, heightOnly: true })?.seatY ?? Infinity) - seat.seatY) < 0.05);
    seats = flat.length ? flat : [seat];
  }
  return seats;
}
