// Convert a bottom-up RGBA visibility mask to a viewport-space CSS clip.
export function maskClipPath(pixels, width, height, viewportWidth, viewportHeight) {
  const rectangles = [];
  let active = new Map();
  for (let y = 0; y < height; y++) {
    const next = new Map();
    let start = -1;
    for (let x = 0; x <= width; x++) {
      const visible = x < width && pixels[((height - 1 - y) * width + x) * 4] > 127;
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
  const commands = rectangles.map(r => `M${r.x * w} ${r.top * h}H${r.end * w}V${r.bottom * h}H${r.x * w}Z`);
  return { clipPath: commands.length ? `path("${commands.join(' ')}")` : 'inset(100%)', rectangles: rectangles.length };
}
