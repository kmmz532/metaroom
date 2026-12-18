// Convert a bottom-up RGBA visibility mask to a viewport-space CSS clip.
export function maskClipPath(pixels, width, height, viewportWidth, viewportHeight, bounds, offsetX = 0, offsetY = 0) {
  const x0 = bounds ? Math.max(0, Math.min(width, Math.floor(bounds.left * width / viewportWidth))) : 0;
  const x1 = bounds ? Math.max(x0, Math.min(width, Math.ceil(bounds.right * width / viewportWidth))) : width;
  const y0 = bounds ? Math.max(0, Math.min(height, Math.floor(bounds.top * height / viewportHeight))) : 0;
  const y1 = bounds ? Math.max(y0, Math.min(height, Math.ceil(bounds.bottom * height / viewportHeight))) : height;
  const rectangles = [];
  let active = new Map();
  for (let y = y0; y < y1; y++) {
    const next = new Map();
    let start = -1;
    for (let x = x0; x <= x1; x++) {
      const visible = x < x1 && pixels[((height - 1 - y) * width + x) * 4] > 127;
      if (visible && start < 0) start = x;
      if (!visible && start >= 0) {
        const key = start + ':' + x;
        const rect = active.get(key) || { x: start, end: x, top: y, bottom: y };
        rect.bottom = y + 1;
        next.set(key, rect);
        active.delete(key);
        start = -1;
      }
    }
    rectangles.push(...active.values());
    active = next;
  }
  rectangles.push(...active.values());
  const w = viewportWidth / width;
  const h = viewportHeight / height;
  const commands = rectangles.map(r => `M${offsetX + r.x * w} ${offsetY + r.top * h}H${offsetX + r.end * w}V${offsetY + r.bottom * h}H${offsetX + r.x * w}Z`);
  return { clipPath: commands.length ? `path("${commands.join(' ')}")` : 'inset(100%)', rectangles: rectangles.length };
}

// Trace marching-squares contours at half-cell positions. Preserve separate
// components and holes using evenodd filling; ambiguous cells stay separated.
export function contourClipPath(pixels, width, height, viewportWidth, viewportHeight, offsetX = 0, offsetY = 0) {
  const visible = (x, y) => x >= 0 && y >= 0 && x < width && y < height && pixels[((height - 1 - y) * width + x) * 4] > 127;
  const edges = new Map();
  const cases = [[], [[3,0]], [[0,1]], [[3,1]], [[1,2]], [[3,0],[1,2]], [[0,2]], [[3,2]], [[2,3]], [[0,2]], [[0,1],[2,3]], [[1,2]], [[1,3]], [[0,1]], [[3,0]], []];
  const stride = 2 * width + 3;
  for (let y = -1; y < height; y++) {
    for (let x = -1; x < width; x++) {
      const code = Number(visible(x,y)) | Number(visible(x+1,y))*2 | Number(visible(x+1,y+1))*4 | Number(visible(x,y+1))*8;
      if (!cases[code].length) continue;
      const base = (2*y+2)*stride+2*x+2;
      const points = [base+1,base+2+stride,base+1+2*stride,base+stride];
      for (const [a,b] of cases[code]) {
        const p = points[a], q = points[b];
        if (!edges.has(p)) edges.set(p, []);
        if (!edges.has(q)) edges.set(q, []);
        edges.get(p).push(q);
        edges.get(q).push(p);
      }
    }
  }
  const commands = [];
  const decode = p => [p%stride-1,Math.floor(p/stride)-1];
  while (edges.size) {
    const start = edges.keys().next().value;
    const loop = [];
    let p = start;
    do {
      loop.push(decode(p));
      const neighbors = edges.get(p);
      if (!neighbors?.length) break;
      const q = neighbors.pop();
      if (!neighbors.length) edges.delete(p);
      const reverse = edges.get(q);
      reverse.splice(reverse.indexOf(p),1);
      if (!reverse.length) edges.delete(q);
      p = q;
    } while (p !== start);
    if (p !== start || loop.length < 3) continue;
    const reduced = loop.filter((b,i) => {
      const a = loop[(i+loop.length-1)%loop.length], c = loop[(i+1)%loop.length];
      return (b[0]-a[0])*(c[1]-b[1]) !== (b[1]-a[1])*(c[0]-b[0]);
    });
    // Remove only shallow deviations, keeping small contours intact.
    // Half-grid units: 0.5 corresponds to a quarter of a mask cell.
    if (reduced.length > 8) {
      for (let i = reduced.length - 1; i >= 0 && reduced.length > 8; i--) {
        const a = reduced[(i + reduced.length - 1) % reduced.length];
        const b = reduced[i];
        const c = reduced[(i + 1) % reduced.length];
        const dx = c[0] - a[0], dy = c[1] - a[1];
        const length = Math.hypot(dx, dy);
        const projection = (b[0] - a[0]) * dx + (b[1] - a[1]) * dy;
        if (length && projection > 0 && projection < length * length &&
            Math.abs(dx * (b[1] - a[1]) - dy * (b[0] - a[0])) / length <= 0.5) {
          reduced.splice(i, 1);
          i--;
        }
      }
    }
    commands.push(reduced.map(([x,y],i) => (i?'L':'M')+(offsetX+x*viewportWidth/(2*width))+' '+(offsetY+y*viewportHeight/(2*height))).join(' ')+'Z');
  }
  return { clipPath: commands.length ? `path(evenodd, "${commands.join(' ')}")` : 'inset(100%)', rectangles: 0, contours: commands.length };
}
