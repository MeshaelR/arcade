// Renders web/public icons from an original SVG. Run: npm run icons
import { writeFileSync } from 'node:fs';
import sharp from 'sharp';

const out = new URL('../web/public/', import.meta.url);

/** `pad` shrinks the artwork towards the centre (maskable icons need a safe zone). */
function svg(pad) {
  const s = 512;
  const inner = s - pad * 2;
  const gap = inner * 0.06;
  const t = (inner - gap) / 2;
  const r = t * 0.22;
  const x0 = pad, x1 = pad + t + gap;
  const tile = (x, y, fill, extra = '') => `<rect x="${x}" y="${y}" width="${t}" height="${t}" rx="${r}" fill="${fill}"/>${extra}`;
  const cx = x1 + t / 2, cy = x0 + t / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">
<rect width="${s}" height="${s}" fill="#163c3a"/>
${tile(x0, x0, '#f2b134')}
${tile(x1, x0, '#e9eef0', `<circle cx="${cx}" cy="${cy}" r="${t * 0.2}" fill="#163c3a"/>`)}
${tile(x0, x1, '#e5674d')}
${tile(x1, x1, '#4fb48a')}
</svg>`;
}

const roundedMask = (size) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${size * 0.22}"/></svg>`);

async function png(name, size, pad, rounded) {
  let img = sharp(Buffer.from(svg(pad))).resize(size, size);
  if (rounded) img = img.composite([{ input: roundedMask(size), blend: 'dest-in' }]);
  writeFileSync(new URL(name, out), await img.png({ compressionLevel: 9 }).toBuffer());
}

await png('icon-192.png', 192, 64, true);
await png('icon-512.png', 512, 64, true);
await png('icon-maskable-512.png', 512, 110, false); // full bleed, art inside the safe zone
await png('apple-touch-icon.png', 180, 64, false); // iOS rounds it itself
writeFileSync(new URL('favicon.svg', out), svg(64).replace('<rect width="512" height="512" fill="#163c3a"/>', '<rect width="512" height="512" rx="112" fill="#163c3a"/>'));
console.log('icons written to web/public');
