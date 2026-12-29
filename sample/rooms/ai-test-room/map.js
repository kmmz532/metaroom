import { ROOMS } from './layout.js';

const MAP_BOUNDS = { minX: -56, maxX: 30, minZ: -98, maxZ: 6 };

const roomPlaces = Object.entries(ROOMS).map(([id, room]) => ({
  id, label: id, x: room.x, z: room.z,
  destination: {
    x: room.x + (id === 'D' ? -4 : id === 'K' ? -3.5 : 0),
    z: room.z + (id === 'D' ? 4 : id === 'K' ? -3.5 : 0)
  },
  yaw: Math.PI
}));

// Markers describe the actual facility position; destinations are clear
// approach points so a jump does not place the visitor inside furniture.
export const AI_TEST_MAP_PLACES = [
  ...roomPlaces,
  { id: 'network-lab', label: 'ネットワークラボ', x: -41, z: -18,
    destination: { x: -28.4, z: -18 }, yaw: -Math.PI / 2 },
  { id: 'casino', label: 'カジノ', x: -18, z: -88,
    destination: { x: -5.2, z: -88 }, yaw: -Math.PI / 2 },
  { id: 'courtyard', label: '中央広場', x: -21.5, z: -38,
    destination: { x: -16, z: -32 }, yaw: Math.PI },
  { id: 'woodland', label: '散策エリア', x: -43, z: -57,
    destination: { x: -37, z: -47 }, yaw: Math.PI }
];

// Draws the AI test room directory, north up. Coordinates are local to AI_TEST_ORIGIN.
// The returned rectangles are also used as the clickable destinations in the surface view.
export function drawAiTestMap(ctx, width, height, here = null, { labels = true } = {}) {
  const margin = 20, top = 58, bottom = 18;
  const px = x => margin + (x - MAP_BOUNDS.minX) / (MAP_BOUNDS.maxX - MAP_BOUNDS.minX) * (width - margin * 2);
  const py = z => top + (MAP_BOUNDS.maxZ - z) / (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ) * (height - top - bottom);
  const rect = (minX, minZ, maxX, maxZ, fill, stroke = '#9eb6bb') => {
    const left = px(minX), right = px(maxX), upper = py(maxZ), lower = py(minZ);
    ctx.fillStyle = fill;
    ctx.fillRect(left, upper, right - left, lower - upper);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.strokeRect(left, upper, right - left, lower - upper);
  };
  const path = points => {
    ctx.beginPath();
    points.forEach(([x, z], i) => (i ? ctx.lineTo(px(x), py(z)) : ctx.moveTo(px(x), py(z))));
    ctx.stroke();
  };

  ctx.fillStyle = '#172630';
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = '#d3b276';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, width - 16, height - 16);
  ctx.fillStyle = '#f3e8cf';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('AI TEST ROOM', margin, 39);
  ctx.font = '20px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#9ee2dc';
  ctx.fillText('↑ 北', width - margin, 39);

  // West Wing grounds, the main A–L gallery, and the southern casino.
  rect(-55, -69, -3, 3, '#314b53', '#8ca8ad');
  rect(-52.25, -27.25, -29.75, -8.75, '#526d72', '#d3b276');
  rect(-29.25, -97.25, -6.75, -78.75, '#685847', '#d3b276');
  for (const [id, room] of Object.entries(ROOMS)) {
    const palette = ['#435b67', '#4c625f', '#59616c', '#536775'];
    const color = palette['ABCDEFGHIJKL'.indexOf(id) % palette.length];
    rect(room.x - 6, room.z - 6, room.x + 6, room.z + 6, color, '#b7c9c9');
  }

  // Main walking spine and the short branches to the west-wing destinations.
  ctx.strokeStyle = '#a9d6d0';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  path([[-7, -14], [-13, -18], [-21.5, -29], [-21.5, -38], [-34, -46], [-43, -57]]);
  path([[-21.5, -38], [-18, -61], [-18, -88]]);

  // Woodland landmarks are intentionally schematic; the existing outdoor map
  // beside the grove gives the detailed walking route.
  for (const [x, z] of [[-45, -40], [-43, -57], [-35, -63], [-29, -38]]) {
    ctx.fillStyle = '#d7b777';
    ctx.beginPath();
    ctx.arc(px(x), py(z), 5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const targets = [];
  for (const place of AI_TEST_MAP_PLACES) {
    const x = px(place.x), y = py(place.z);
    const buttonWidth = Math.max(34, ctx.measureText(place.label).width + 16);
    const target = {
      id: place.id, label: place.label,
      x: x - buttonWidth / 2, y: y - 15,
      width: buttonWidth, height: 30
    };
    targets.push(target);
    ctx.fillStyle = '#d3b276';
    ctx.beginPath();
    ctx.arc(x, y, place.id.length === 1 ? 5 : 7, 0, Math.PI * 2);
    ctx.fill();
    if (labels) {
      ctx.fillStyle = '#172630e8';
      ctx.fillRect(target.x, target.y, target.width, target.height);
      ctx.strokeStyle = '#d3b276';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(target.x, target.y, target.width, target.height);
      ctx.fillStyle = '#f3e8cf';
      ctx.fillText(place.label, x, y);
    }
  }

  if (here && Number.isFinite(here.x) && Number.isFinite(here.z) &&
      here.x >= MAP_BOUNDS.minX && here.x <= MAP_BOUNDS.maxX &&
      here.z >= MAP_BOUNDS.minZ && here.z <= MAP_BOUNDS.maxZ) {
    const x = px(here.x), y = py(here.z);
    ctx.fillStyle = '#e0453a';
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();
    if (labels) {
      const labelX = Math.min(width - margin - 58, Math.max(margin + 58, x));
      ctx.fillStyle = '#e0453a';
      ctx.fillRect(labelX - 48, y - 34, 96, 24);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('現在地', labelX, y - 22);
    }
  }
  return targets;
}
