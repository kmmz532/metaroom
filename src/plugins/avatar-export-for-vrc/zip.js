const encoder = new TextEncoder();

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let value = n;
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    table[n] = value >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function header(size) {
  return new Uint8Array(size);
}

function write16(view, offset, value) { view.setUint16(offset, value, true); }
function write32(view, offset, value) { view.setUint32(offset, value, true); }

// ZIP stores local time in 2-second steps.
function dosTime(date) {
  return {
    time: date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1,
    day: (date.getFullYear() - 1980) << 9 | (date.getMonth() + 1) << 5 | date.getDate()
  };
}

// Small ZIP writer using the STORE method. It avoids external runtime
// dependencies and preserves binary VRM data embedded in the JSON file.
// Files carry the export time: Unity does not recompile a replaced script whose
// timestamp is unchanged, so a fixed date would keep the old exporter running.
export async function createZip(files, date = new Date()) {
  const { time, day } = dosTime(date);
  const local = [];
  const central = [];
  let offset = 0;

  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = typeof file.data === 'string'
      ? encoder.encode(file.data)
      : file.data instanceof Blob
        ? new Uint8Array(await file.data.arrayBuffer())
        : new Uint8Array(file.data);
    const crc = crc32(data);
    const localHeader = header(30 + name.length);
    const localView = new DataView(localHeader.buffer);
    write32(localView, 0, 0x04034b50);
    write16(localView, 4, 20);
    write16(localView, 6, 0x0800);
    write16(localView, 8, 0);
    write16(localView, 10, time);
    write16(localView, 12, day);
    write32(localView, 14, crc);
    write32(localView, 18, data.length);
    write32(localView, 22, data.length);
    write16(localView, 26, name.length);
    localHeader.set(name, 30);
    local.push(localHeader, data);

    const centralHeader = header(46 + name.length);
    const centralView = new DataView(centralHeader.buffer);
    write32(centralView, 0, 0x02014b50);
    write16(centralView, 4, 20);
    write16(centralView, 6, 20);
    write16(centralView, 8, 0x0800);
    write16(centralView, 10, 0);
    write16(centralView, 12, time);
    write16(centralView, 14, day);
    write32(centralView, 16, crc);
    write32(centralView, 20, data.length);
    write32(centralView, 24, data.length);
    write16(centralView, 28, name.length);
    write32(centralView, 42, offset);
    centralHeader.set(name, 46);
    central.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = header(22);
  const endView = new DataView(end.buffer);
  write32(endView, 0, 0x06054b50);
  write16(endView, 8, files.length);
  write16(endView, 10, files.length);
  write32(endView, 12, centralSize);
  write32(endView, 16, offset);
  return new Blob([...local, ...central, end], { type: 'application/zip' });
}
