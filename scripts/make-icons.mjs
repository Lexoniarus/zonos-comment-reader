import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

/** @param {Uint8Array} bytes */
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
/** @param {string} type @param {Buffer} data */
function block(type, data) {
  const label = Buffer.from(type);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([label, data])));
  return Buffer.concat([length, label, data, crc]);
}
mkdirSync('public/icons', { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = ((x + 0.5) / size) * 128,
        v = ((y + 0.5) / size) * 128;
      const rounded = Math.hypot(Math.max(28 - u, 0, u - 100), Math.max(28 - v, 0, v - 100)) <= 28;
      const z =
        (u >= 35 && u <= 86 && v >= 42 && v <= 52) ||
        (u >= 33 && u <= 87 && v >= 85 && v <= 95) ||
        (v >= 51 && v <= 86 && Math.abs(u - (86 - (v - 51) * 1.12)) < 8);
      const dot = Math.hypot(u - 101, v - 91) < 5;
      const color = z || dot ? [203, 233, 152] : [24, 48, 41];
      const at = y * (size * 4 + 1) + 1 + x * 4;
      raw.set([...color, rounded ? 255 : 0], at);
    }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    block('IHDR', header),
    block('IDAT', deflateSync(raw)),
    block('IEND', Buffer.alloc(0)),
  ]);
  writeFileSync(`public/icons/${size}.png`, png);
}
