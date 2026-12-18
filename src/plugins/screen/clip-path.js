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
