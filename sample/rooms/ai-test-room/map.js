import { ROOMS } from './layout.js';

// All coordinates are local to AI_TEST_ORIGIN. Both axes use the same scale.
export const AI_TEST_MAP_BOUNDS = { minX: -56, maxX: 31, minZ: -98, maxZ: 7 };

const roomPlaces = Object.entries(ROOMS).map(([id, room], index) => {
  const column = Math.floor(index / 4);
  const row = index % 4;
  const enterFromEast = column < 2;
  return {
    id, label: id, x: room.x, z: room.z,
    destination: {
      x: room.x + (id === 'A' ? 0 : enterFromEast ? 4.8 : -4.8),
      z: room.z + (id === 'A' ? 3.8 : row < 2 ? 3.8 : 0)
    },
    yaw: id === 'A' ? Math.PI : enterFromEast ? -Math.PI / 2 : Math.PI / 2,
    hitWidth: 30, hitHeight: 28
  };
});

// Facility footprints and arrival points are based on the installed geometry,
// not on a decorative or evenly spaced illustration.
export const AI_TEST_MAP_PLACES = [
  ...roomPlaces,
  {
    id: 'network-lab', label: 'LAB', title: 'ネットワークラボ',
    x: -41, z: -18, destination: { x: -28.4, z: -18 },
    yaw: -Math.PI / 2, hitWidth: 76, hitHeight: 30
  },
  {
    id: 'casino', label: 'CASINO', title: 'カジノ',
    x: -18, z: -53, destination: { x: -9, z: -53 },
    yaw: -Math.PI / 2, hitWidth: 116, hitHeight: 30
  },
  {
    id: 'mob-arena', label: 'MOB', title: 'Mob Arena',
    x: -18, z: -83.1, destination: { x: -18, z: -70.2 },
    yaw: Math.PI, hitWidth: 70, hitHeight: 30
  },
  {
    id: 'courtyard', label: '広場', title: '中央広場',
    x: -21.5, z: -38, destination: { x: -16, z: -32 },
    yaw: Math.PI, hitWidth: 68, hitHeight: 28
  },
  {
    id: 'woodland', label: '林', title: '散策エリア',
    x: -43, z: -57, destination: { x: -40, z: -53.5 },
    yaw: Math.PI, hitWidth: 58, hitHeight: 28
  }
];

export function createAiTestMapProjection(width, height) {
  const { minX, maxX, minZ, maxZ } = AI_TEST_MAP_BOUNDS;
  const margin = 18, top = 54, bottom = 18;
  const scale = Math.min(
    (width - margin * 2) / (maxX - minX),
    (height - top - bottom) / (maxZ - minZ)
  );
  const mapWidth = (maxX - minX) * scale;
  const mapHeight = (maxZ - minZ) * scale;
  const left = (width - mapWidth) / 2;
  const upper = top + (height - top - bottom - mapHeight) / 2;
  return {
    scale,
    px: x => left + (x - minX) * scale,
    py: z => upper + (maxZ - z) * scale
  };
}

// Draws the AI test room and its west-wing grounds without stretching either axis.
// The returned rectangles are used as the clickable destinations on the board.
export function drawAiTestMap(ctx, width, height, here = null, { labels = true } = {}) {
  const { scale, px, py } = createAiTestMapProjection(width, height);
  const rectangle = (minX, minZ, maxX, maxZ, fill, stroke = '#9eb6bb', lineWidth = 2) => {
    const left = px(minX), right = px(maxX), upper = py(maxZ), lower = py(minZ);
    ctx.fillStyle = fill;
    ctx.fillRect(left, upper, right - left, lower - upper);
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.strokeRect(left, upper, right - left, lower - upper);
    }
  };
  const line = (points, color, metres = 0.8) => {
    ctx.beginPath();
    points.forEach(([x, z], index) =>
      index ? ctx.lineTo(px(x), py(z)) : ctx.moveTo(px(x), py(z)));
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, metres * scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  };
  const polygon = (points, fill, stroke) => {
    ctx.beginPath();
    points.forEach(([x, z], index) =>
      index ? ctx.lineTo(px(x), py(z)) : ctx.moveTo(px(x), py(z)));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  };

  ctx.fillStyle = '#172630';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#d3b276';
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, width - 12, height - 12);

  ctx.fillStyle = '#f3e8cf';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('AI TEST ROOM', 18, 34);
  ctx.font = '17px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#9ee2dc';
  ctx.fillText('↑ 北', width - 18, 34);

  // West-wing campus outline: the north-east notch follows the real site boundary.
  polygon([
    [-55, -69], [-3.5, -69], [-3.5, -42], [-6.2, -42], [-6.2, -3], [-55, -3]
  ], '#405a51', '#9bb5a4');

  // Main paths through the campus, the lab branch, the casino entrance and the grove.
  line([[-8.4, -12], [-8.4, -30], [-8.4, -48]], '#d4c6a4', 1.45);
  line([[-8.4, -18], [-20.2, -18], [-30.2, -18]], '#d4c6a4', 1.35);
  line([[-5.2, -43.5], [-5.2, -53], [-5.2, -62.5]], '#d4c6a4', 1.35);
  line([[-29, -32.5], [-29, -41], [-40, -41], [-40, -47.5],
    [-37, -47.5], [-37, -57], [-40, -57]], '#b6d5c5', 0.85);
  line([[-29, -32.5], [-21.5, -38], [-21.5, -43]], '#b6d5c5', 0.85);

  // Real building footprints. The casino has a -35 m installer offset.
  rectangle(-52.25, -27.25, -29.75, -8.75, '#263f4d', '#d3b276', 2);
  rectangle(-29.25, -62.25, -6.75, -43.75, '#4b293c', '#d3b276', 2);

  // The central court and the woodland destinations are outside the buildings.
  ctx.fillStyle = '#58a6ad';
  ctx.beginPath();
  ctx.arc(px(-21.5), py(-38), Math.max(4, 3.8 * scale), 0, Math.PI * 2);
  ctx.fill();
  for (const [x, z, radius] of [
    [-45, -40, 1.2], [-45, -48, 1.2], [-43, -57, 2.1], [-35, -63, 1.1], [-29, -38, 1.2]
  ]) {
    ctx.fillStyle = '#71966b';
    ctx.beginPath();
    ctx.arc(px(x), py(z), Math.max(3, radius * scale), 0, Math.PI * 2);
    ctx.fill();
  }

  // Mob Arena is south of the campus gate; its long three-lane track runs north–south.
  rectangle(-23.7, -96.35, -12.3, -69.85, '#554b42', '#d3b276', 2);
  for (const laneX of [-21.4, -18, -14.6]) {
    line([[laneX, -71.6], [laneX, -92.6]], '#d7b777', 0.34);
  }
  line([[-21, -69.5], [-18, -69.5], [-15, -69.5]], '#f0d28b', 0.55);

  // Twelve exhibition rooms, in their actual three-column / four-row layout.
  const roomColors = ['#41596b', '#4d625e', '#59616b', '#536775'];
  for (const [id, room] of Object.entries(ROOMS)) {
    const row = 'ABCDEFGHIJKL'.indexOf(id) % 4;
    rectangle(room.x - 6, room.z - 6, room.x + 6, room.z + 6,
      roomColors[row], '#b7c9c9', 1.5);
  }

  // Door openings are drawn over the partition lines at their actual offsets.
  const doorway = (points, widthMetres = 0.18) => line(points, '#263d47', widthMetres);
  for (let row = 0; row < 4; row++) {
    const centreZ = -12 * row + (row < 2 ? 3.8 : 0);
    for (const boundaryX of [6, 18]) {
      doorway([[boundaryX, centreZ - 1.5], [boundaryX, centreZ + 1.5]]);
    }
  }
  for (const boundaryZ of [-6, -18, -30]) {
    for (const centreX of [0, 12, 24]) {
      const half = centreX === 0 && boundaryZ === -6 ? 1.8 : 2.5;
      doorway([[centreX - half, boundaryZ], [centreX + half, boundaryZ]]);
    }
  }
  // Room B opens west into the campus promenade.
  doorway([[-6, -13.8], [-6, -10.2]]);

  const targets = [];
  for (const place of AI_TEST_MAP_PLACES) {
    const x = px(place.x), y = py(place.z);
    const hitWidth = place.hitWidth ?? 30;
    const hitHeight = place.hitHeight ?? 28;
    const target = {
      id: place.id, label: place.label, title: place.title ?? place.label,
      x: x - hitWidth / 2, y: y - hitHeight / 2,
      width: hitWidth, height: hitHeight
    };
    targets.push(target);

    if (place.id.length === 1) {
      ctx.fillStyle = '#172630';
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e7d6ae';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (labels) {
      ctx.fillStyle = '#172630eF';
      ctx.fillRect(target.x, target.y, target.width, target.height);
      ctx.strokeStyle = '#d3b276';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(target.x, target.y, target.width, target.height);
      ctx.fillStyle = '#f3e8cf';
      ctx.font = place.id.length === 1 ? 'bold 15px sans-serif' : 'bold 14px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(place.label, x, y, target.width - 6);
    }
  }

  // A fresh position is marked whenever the board is opened.
  if (here && Number.isFinite(here.x) && Number.isFinite(here.z) &&
      here.x >= AI_TEST_MAP_BOUNDS.minX && here.x <= AI_TEST_MAP_BOUNDS.maxX &&
      here.z >= AI_TEST_MAP_BOUNDS.minZ && here.z <= AI_TEST_MAP_BOUNDS.maxZ) {
    const x = px(here.x), y = py(here.z);
    ctx.fillStyle = '#e0453a';
    ctx.beginPath();
    ctx.arc(x, y, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    if (labels) {
      ctx.fillStyle = '#e0453a';
      ctx.fillRect(x - 34, y - 27, 68, 19);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('現在地', x, y - 17);
    }
  }
  return targets;
}
