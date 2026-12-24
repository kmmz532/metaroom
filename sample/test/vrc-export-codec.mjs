import sharp from 'sharp';

// Lossless; heavy compression only slows the tests down.
const FAST_PNG = { compressionLevel: 1 };

export async function encodeTexture(image, mask, recolor) {
  const { data, info } = await sharp(Buffer.from(await image.arrayBuffer())).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true });
  const maskPixels = await sharp(Buffer.from(await mask.arrayBuffer())).ensureAlpha().raw().toBuffer();
  const pixels = new Uint8ClampedArray(data);
  recolor(pixels, maskPixels);
  return new Blob([await sharp(pixels, { raw: info }).png(FAST_PNG).toBuffer()], { type: 'image/png' });
}

// Canvas is unavailable in Node; sharp stands in for the browser codec.
export const images = {
  async decode(blob) {
    const { data, info } = await sharp(Buffer.from(await blob.arrayBuffer())).ensureAlpha().raw()
      .toBuffer({ resolveWithObject: true });
    return { data: new Uint8ClampedArray(data), width: info.width, height: info.height };
  },
  encode: async ({ data, width, height }) =>
    new Blob([await sharp(data, { raw: { width, height, channels: 4 } }).png(FAST_PNG).toBuffer()], { type: 'image/png' })
};

export function readModel(bytes) {
  return JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12)));
}
