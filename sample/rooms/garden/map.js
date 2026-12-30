import { GARDEN, GARDEN_PATHS, PLACES, centerline } from './layout.js';
import { GATE_SETBACK, GATE_SITES, sitePoint } from './gate-sites.js';
import { HOTEL_SITE } from './hotel-site.js';
import { RYOKAN_SITE } from './ryokan-site.js';

// Draws the garden map from the layout data, north up, with a "you are here" marker.
// ctx: a 2D canvas context of width × height pixels; here: garden-local { x, z }.
export function drawGardenMap(ctx, width, height, here, { labels = true, note = '↑ 北' } = {}) {
  const minX = -GARDEN.half, maxX = GARDEN.half, minZ = -GARDEN.north, maxZ = GARDEN.half;
  const top = 78, margin = 22;
  const targets = [];
  const s = Math.min((width - 2 * margin) / (maxX - minX), (height - top - margin) / (maxZ - minZ));
  const ox = (width - s * (maxX - minX)) / 2, oy = top;
  const px = x => ox + (x - minX) * s, py = z => oy + (z - minZ) * s;

  ctx.fillStyle = '#203c36';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#f3e8ce';
  ctx.font = 'bold 44px sans-serif';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillText('庭園マップ', margin, 58);
  ctx.font = '24px sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(note, width - margin, 58);

  ctx.fillStyle = '#7fa66a';
  ctx.fillRect(px(minX), py(minZ), s * (maxX - minX), s * (maxZ - minZ));
  ctx.fillStyle = '#5d7f50';
  ctx.fillRect(px(HOTEL_SITE.x - 9.5), py(HOTEL_SITE.z - 8), s * 19, s * 7.5);

  ctx.fillStyle = ctx.strokeStyle = '#e4d8bf';
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const path of GARDEN_PATHS) {
    ctx.beginPath();
    if (path.kind === 'disc') {
      ctx.arc(px(path.x), py(path.z), path.radius * s, 0, Math.PI * 2);
      ctx.fill();
    } else if (path.kind === 'rect') {
      ctx.fillRect(px(path.x - path.width / 2), py(path.z - path.depth / 2), path.width * s, path.depth * s);
    } else {
      ctx.lineWidth = path.width * s;
      centerline(path, 0.5).forEach(([x, z], i) => (i ? ctx.lineTo(px(x), py(z)) : ctx.moveTo(px(x), py(z))));
      ctx.stroke();
    }
  }
  // Landmarks: the hotel, the fountain and the stage screen.
  ctx.fillStyle = '#8a5a48';
  ctx.fillRect(px(HOTEL_SITE.x - 7), py(HOTEL_SITE.z - 6), s * 14, s * 6.5);
  ctx.fillStyle = '#745e42';
  ctx.fillRect(px(RYOKAN_SITE.x - RYOKAN_SITE.width / 2), py(RYOKAN_SITE.z - RYOKAN_SITE.depth / 2), s * RYOKAN_SITE.width, s * RYOKAN_SITE.depth);
  for (const [site, color] of [['lobby', '#c9b48d'], ['ai-test', '#dfe8ea'], ['fambia-factory', '#a2705a'], ['clubroom', '#6d8ba0'], ['station', '#2f6b54']]) {
    const { width: w, depth: d } = GATE_SITES[site];
    const [a, b] = [[-w / 2, -GATE_SETBACK], [w / 2, -GATE_SETBACK - d]].map(([right, forward]) => sitePoint(GATE_SITES[site], right, forward));
    ctx.fillStyle = color;
    ctx.fillRect(px(Math.min(a.x, b.x)), py(Math.min(a.z, b.z)), s * Math.abs(a.x - b.x), s * Math.min(Math.abs(a.z - b.z), maxZ - Math.min(a.z, b.z)));
  }
  ctx.fillStyle = '#6fb6d6';
  ctx.beginPath();
  ctx.arc(px(0), py(0), 1.8 * s, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#26323a';
  ctx.fillRect(px(20.6), py(8), s * 0.6, s * 10);

  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [id, place] of Object.entries(PLACES)) {
    const x = px(place.x), y = py(place.z);
    const w = ctx.measureText(place.label).width + 14;
    const lx = Math.min(width - margin - w / 2, Math.max(margin + w / 2, x));
    // Move a label down until it clears the ones already placed.
    const box = { id, x: lx - w / 2, y: y - 15, width: w, height: 30 };
    const touches = b => b.x < box.x + w + 6 && box.x < b.x + b.width + 6 && Math.abs(b.y - box.y) < 40;
    for (let hit = targets.find(touches); hit; hit = targets.find(touches)) box.y = hit.y + 40;
    targets.push(box);
    if (!labels) continue;
    ctx.fillStyle = '#203c36e0';
    ctx.fillRect(box.x, box.y, w, 30);
    ctx.fillStyle = '#fff6df';
    ctx.fillText(place.label, lx, box.y + 15);
  }
  if (here) {
    const x = px(here.x), y = py(here.z);
    ctx.fillStyle = '#e0453a';
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#e0453a';
    // The label sits left of the marker, away from the place labels on the paths.
    const labelX = Math.max(margin, x - 112);
    ctx.fillRect(labelX, y - 14, 92, 28);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('現在地', labelX + 46, y);
  }
  return targets;
}
