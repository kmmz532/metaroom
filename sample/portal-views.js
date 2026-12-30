// Where the picture in each portal is taken from. The key is the asset name that the gate is given as
// `view`; "garden/portal-view" is stored as rooms/garden/assets/portal-view.webp.
// Run `npm run portal:views` to take all of them again, or name some: `npm run portal:views -- garden`.
//   { room, x, z, yaw }: a place in this app, in world coordinates (yaw 0 faces +Z)
//     (keep out of reach of the automatic portals, which would carry the camera away)
//   { url }: another world, seen in first person from where its visitors arrive.
//     Its contents change on their own, so it is taken only when named: `npm run portal:views -- clubroom`
export const PORTAL_VIEWS = {
  'lobby/portal-view': { room: 'room', x: 2.6, z: 2.6, yaw: -2.55 },
  'garden/portal-view': { room: 'garden', x: -2.6, z: -32.4, yaw: -3.02 },
  'ai-test-room/portal-view': { room: 'ai-test-room', x: 80, z: -36.4, yaw: Math.PI },
  'fambia-factory/portal-view': { room: 'fambia-factory', x: 398.6, z: -43.2, yaw: 0.35 },
  'clubroom/portal-view': { url: 'https://osu-denken.net/clubroom-walkthrough/?noavatar=1' },
  'garden/station-view': { url: 'https://kmmz.jp/station-meta/' },
  'garden/hotel-view': { url: 'https://kmmz.jp/nighthotel/?noavatar&metaroom-spawn=hotel' },
  'garden/shoji-view': { url: 'https://kmmz.jp/nighthotel/?noavatar&metaroom-spawn=shoji' }
};
