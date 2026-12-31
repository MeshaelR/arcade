// Renders web/public icons from an original SVG (Biscuit, the cat in web/src/components/Cat.svelte). Run: npm run icons
import { writeFileSync } from 'node:fs';
import sharp from 'sharp';

const out = new URL('../web/public/', import.meta.url);
const GROUND = '#80497a';

/** `width` is how much of the 512 square the cat's head takes (maskable icons need a safe zone). `rx` rounds the ground. */
function svg(width, rx = 0) {
  const k = width / 72; // the head is 72 wide, ears to chin 70 tall, centred on 60,40
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
<rect width="512" height="512" rx="${rx}" fill="${GROUND}"/>
<g transform="translate(${256 - 60 * k} ${256 - 39.5 * k}) scale(${k})">
<path d="M30 34 32 9c.3-3 3.3-3.7 5.3-1.7L52 22ZM90 34 88 9c-.3-3-3.3-3.7-5.3-1.7L68 22Z" fill="#eeb27f"/>
<path d="m36 24 1-10 8 9ZM84 24l-1-10-8 9Z" fill="#f7a8a0"/>
<path d="M60 74C38 74 26 63 26 46s13-29 34-29 34 12 34 29-12 28-34 28Z" fill="#f4bf8f"/>
<path d="M60 17c3 0 6 .3 8.6.8L66 30c-.8 3-2.5 3-3 0l-1-5h-4l-1 5c-.5 3-2.2 3-3 0l-2.600-12.200c2.700-.5 5.500-.8 8.600-.8Z" fill="#d8935f"/>
<path d="M26.500 42 38 44M27 52l10.500-1.500M93.500 42 82 44M93 52l-10.500-1.500" stroke="#d8935f" stroke-width="3" stroke-linecap="round"/>
<ellipse cx="60" cy="59" rx="13" ry="9.500" fill="#fff4e6"/>
<path d="M40 48q6-7.500 12 0M68 48q6-7.500 12 0" fill="none" stroke="#46302b" stroke-width="3.600" stroke-linecap="round"/>
<path d="M54 60.500q3 4 6 0 3 4 6 0" fill="none" stroke="#46302b" stroke-width="2.600" stroke-linecap="round"/>
<path d="M56.500 54h7L60 58Z" fill="#e07b78"/>
<ellipse cx="37" cy="57" rx="5" ry="3.200" fill="#f08a86" opacity="0.65"/><ellipse cx="83" cy="57" rx="5" ry="3.200" fill="#f08a86" opacity="0.65"/>
</g>
</svg>
`;
}

async function png(name, size, width, rx) {
  writeFileSync(new URL(name, out), await sharp(Buffer.from(svg(width, rx))).resize(size, size).png({ compressionLevel: 9 }).toBuffer());
}

await png('icon-192.png', 192, 384, 112);
await png('icon-512.png', 512, 384, 112);
await png('icon-maskable-512.png', 512, 300); // full bleed, the head inside the safe zone
await png('apple-touch-icon.png', 180, 372); // iOS rounds it itself
writeFileSync(new URL('favicon.svg', out), svg(420, 112));
console.log('icons written to web/public');
