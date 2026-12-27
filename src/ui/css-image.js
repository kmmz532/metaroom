// CSS の計算済みの値から、グラデーションを Canvas で描くための値を求める

// かっこの外のコンマで分ける
export function splitList(value) {
  const parts = [];
  let depth = 0, start = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') depth++;
    else if (value[i] === ')') depth--;
    else if (value[i] === ',' && depth === 0) {
      parts.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

const SIDES = { top: 0, 'top right': 45, 'right top': 45, right: 90, 'bottom right': 135, 'right bottom': 135, bottom: 180, 'bottom left': 225, 'left bottom': 225, left: 270, 'left top': 315, 'top left': 315 };
const degrees = (text) => {
  const match = /(-?[\d.]+)(deg|turn|rad)/.exec(text);
  return match ? Number(match[1]) * { deg: 1, turn: 360, rad: 180 / Math.PI }[match[2]] : 0;
};

// 色の停止位置（0〜1）。length は、px の位置を割合に直すときの全長
function readStops(parts, length) {
  const stops = [];
  for (const part of parts) {
    const match = /^((?:[a-z-]+\(.*?\))|#[\da-f]+|[a-z]+)\s*(.*)$/i.exec(part);
    if (!match) return null;
    const positions = match[2].split(/\s+/).filter(Boolean).map((text) => {
      if (text.endsWith('%')) return Number.parseFloat(text) / 100;
      if (/deg|turn|rad/.test(text)) return degrees(text) / 360;
      return Number.parseFloat(text) / length;
    });
    for (const at of positions.length ? positions : [null]) stops.push([at, match[1]]);
  }
  if (stops.length < 2) return null;
  stops[0][0] ??= 0;
  stops.at(-1)[0] ??= 1;
  // 省略した位置は前後の間を等分し、前より小さい位置は前に揃える
  for (let i = 1; i < stops.length; i++) {
    if (stops[i][0] === null) {
      let next = i;
      while (stops[next][0] === null) next++;
      const from = stops[i - 1][0], step = (stops[next][0] - from) / (next - i + 1);
      for (let j = i; j < next; j++) stops[j][0] = from + step * (j - i + 1);
    }
    stops[i][0] = Math.max(stops[i][0], stops[i - 1][0]);
  }
  return stops.map(([at, color]) => [Math.min(1, Math.max(0, at)), color]);
}

// spec は計算済みの linear-gradient・radial-gradient・conic-gradient。r は塗る長方形、scale は px の拡大率
export function parseGradient(spec, r, scale = 1) {
  const match = /^(?:repeating-)?(linear|radial|conic)-gradient\((.*)\)$/s.exec(spec);
  if (!match) return null;
  const type = match[1];
  const parts = splitList(match[2]);
  const hasHead = !/^(#|rgb|hsl|color|ok|lab|lch|transparent)/i.test(parts[0]) && /deg|turn|rad|to |at |from |circle|ellipse|closest|farthest|px/.test(parts[0]);
  const head = hasHead ? parts.shift() : '';
  const center = [r.left + r.width / 2, r.top + r.height / 2];
  if (type === 'linear') {
    const angle = ((head.startsWith('to ') ? SIDES[head.slice(3)] : head ? degrees(head) : 180) * Math.PI) / 180;
    const x = Math.sin(angle), y = -Math.cos(angle);
    const length = Math.abs(r.width * x) + Math.abs(r.height * y);
    const stops = readStops(parts, length / scale || 1);
    const line = [center[0] - (x * length) / 2, center[1] - (y * length) / 2, center[0] + (x * length) / 2, center[1] + (y * length) / 2];
    return stops && { type, line, stops };
  }
  const at = /at (-?[\d.]+)% (-?[\d.]+)%/.exec(head);
  if (at) {
    center[0] = r.left + (r.width * at[1]) / 100;
    center[1] = r.top + (r.height * at[2]) / 100;
  }
  if (type === 'conic') {
    const stops = readStops(parts, 1);
    return stops && { type, center, from: (degrees(/from\s+(\S+)/.exec(head)?.[1] ?? '0deg') * Math.PI) / 180, stops };
  }
  const dx = Math.max(center[0] - r.left, r.left + r.width - center[0]);
  const dy = Math.max(center[1] - r.top, r.top + r.height - center[1]);
  const radius = head.includes('closest-side') ? Math.min(dx, dy) : Math.hypot(dx, dy);
  const stops = readStops(parts, radius / scale || 1);
  return stops && { type, center, radius: Math.max(radius, 0.01), stops };
}
