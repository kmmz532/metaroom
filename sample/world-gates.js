// ほかのワールドへのポータル。庭園の建物の入口と、ロビーのホテルの入口に置く。
// place は庭園の場所の名前（rooms/garden/layout.js の PLACES）で、戻ってきた人はその前に着く。
// sign: false は、建物に看板があるため、ポータルに看板を付けない。
import { GATE_SITES } from './rooms/garden/gate-sites.js';
import { HOTEL_SITE } from './rooms/garden/hotel-site.js';
import { GARDEN } from './rooms/garden/layout.js';
import { RYOKAN_SITE } from './rooms/garden/ryokan-site.js';
import { HOTEL_ENTRANCE } from './rooms/lobby/doorway.js';

const NIGHT_HOTEL = 'https://kmmz.jp/nighthotel/';
const garden = ({ x, z, y = 0, yaw = 0 }) => ({ room: 'garden', x: GARDEN.x + x, y, z: GARDEN.z + z, yaw });
const hotel = { url: NIGHT_HOTEL, spawn: 'hotel', color: 0xf0b35a, view: 'garden/hotel-view', name: 'sample.location.hotel' };

export const WORLD_GATES = Object.freeze([
  { id: 'clubroom', url: 'https://osu-denken.net/clubroom-walkthrough/', color: 0xa78bfa, view: 'clubroom/portal-view', name: 'sample.world.clubroom', at: garden(GATE_SITES.clubroom) },
  { id: 'station', url: 'https://kmmz.jp/station-meta/', color: 0x3f9c7c, view: 'garden/station-view', name: 'sample.world.station', at: garden(GATE_SITES.station) },
  { id: 'hotel', ...hotel, at: garden({ x: HOTEL_SITE.x, z: HOTEL_SITE.gateZ }) },
  { id: 'hotel-lobby', ...hotel, at: { room: 'room', x: HOTEL_ENTRANCE.x, y: 0, z: HOTEL_ENTRANCE.z + 0.27, yaw: 0 } },
  { id: 'shoji', url: NIGHT_HOTEL, spawn: 'shoji', color: 0xd9573f, view: 'garden/shoji-view', name: 'sample.location.shoji', sign: false, at: garden({ x: RYOKAN_SITE.x, y: RYOKAN_SITE.gateY, z: RYOKAN_SITE.entranceZ }) }
]);
