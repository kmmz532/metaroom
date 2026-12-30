// ほかのワールドへの入口。庭園の建物と、ロビーのホテルの入口に置く。
//   place は庭園の場所の名前（rooms/garden/layout.js の PLACES）で、戻ってきた人はその前に着く
//   at: 行き先の確認を出す位置（reach の中に入ると出す。高さの差が rise までの人だけ）
//   gate: { color, view }: ポータルを置く / view: 扉の奥に映す絵（扉は、部屋の worldDoors にある同じ id のもの）
import { GATE_SITES, sitePoint } from './rooms/garden/gate-sites.js';
import { HOTEL_SITE } from './rooms/garden/hotel-site.js';
import { GARDEN } from './rooms/garden/layout.js';
import { RYOKAN_SITE } from './rooms/garden/ryokan-site.js';
import { STAIRWELL } from './rooms/garden/stairwell-site.js';
import { HOTEL_ENTRANCE } from './rooms/lobby/doorway.js';

const NIGHT_HOTEL = 'https://kmmz.jp/nighthotel/';
const garden = ({ x, z, y = 0 }) => ({ room: 'garden', x: GARDEN.x + x, y, z: GARDEN.z + z });
const hotel = { url: NIGHT_HOTEL, spawn: 'hotel', view: 'garden/hotel-view', name: 'sample.location.hotel', reach: 0.6 };

export const WORLD_GATES = Object.freeze([
  { id: 'clubroom', url: 'https://osu-denken.net/clubroom-walkthrough/', gate: { color: 0xa78bfa, view: 'clubroom/portal-view' }, name: 'sample.world.clubroom', reach: 0.5, at: garden(GATE_SITES.clubroom) },
  // 階段を下りきった、改札の扉の前
  { id: 'station', url: 'https://kmmz.jp/station-meta/', name: 'sample.world.station', reach: 1.3, rise: 0.6, near: 2.4,
    at: garden({ ...sitePoint(GATE_SITES.station, 0, STAIRWELL.door + 0.1), y: STAIRWELL.floor }) },
  // 扉をくぐった、前室の中
  { id: 'hotel', ...hotel, at: garden({ x: HOTEL_SITE.x, z: HOTEL_SITE.doorZ - 0.75 }) },
  { id: 'hotel-lobby', ...hotel, at: { room: 'room', x: HOTEL_ENTRANCE.x, y: 0, z: HOTEL_ENTRANCE.z - 0.75 } },
  { id: 'shoji', url: NIGHT_HOTEL, spawn: 'shoji', view: 'garden/shoji-view', name: 'sample.location.shoji', reach: 0.8, near: 2.9,
    at: garden({ x: RYOKAN_SITE.x + 0.6, z: RYOKAN_SITE.z + RYOKAN_SITE.depth / 2 - 0.8 }) }
]);
