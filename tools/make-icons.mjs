// Draws the app icon as PNG with no dependencies: node tools/make-icons.mjs
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function colour(x, y) {
  const wave = (base, amp, phase) => base + amp * Math.sin(x * Math.PI * 2 * 1.1 + phase);
  if (y > wave(0.7, 0.04, 2.4)) return [11, 74, 78];
  if (y > wave(0.54, 0.05, 0.4)) return [47, 138, 134];
  if (Math.hypot(x - 0.5, y - 0.41) < 0.19) return [247, 178, 92];
  return mix([223, 238, 236], [240, 246, 244], y);
}
function png(n) {
  const S = 4, rows = [];
  for (let y = 0; y < n; y++) {
    const row = Buffer.alloc(1 + n * 3);
    for (let x = 0; x < n; x++) {
      const sum = [0, 0, 0];
      for (let i = 0; i < S * S; i++) colour((x + (i % S + 0.5) / S) / n, (y + (Math.floor(i / S) + 0.5) / S) / n).forEach((v, k) => { sum[k] += v; });
      sum.forEach((v, k) => { row[1 + x * 3 + k] = Math.round(v / (S * S)); });
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4);
    len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(n, 0); head.writeUInt32BE(n, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}
for (const n of [180, 192, 512]) writeFileSync(new URL(`../app/icons/icon-${n}.png`, import.meta.url), png(n));
