import sharp from 'sharp';
import { cases, lines, rule } from '../order.js';

// Render the display-only case at build time, without a browser or a stale checked-in image.
export async function GET() {
  const [display] = cases;
  const text = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const image = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="sans-serif" fill="#f8fbfa">
    <rect width="1200" height="630" fill="#0c1211"/>
    <text x="64" y="78" font-size="38" font-weight="bold">No-Sheep</text>
    <text x="1136" y="78" text-anchor="end" font-size="30" fill="#75efb2">${text(rule.id)} · ${text(rule.family)}</text>
    <text x="64" y="160" font-size="40" font-weight="bold">${text(display.request)}</text>
    ${lines.map((line,i) => `
      <rect x="64" y="${208+75*i}" width="1072" height="75" fill="${['#2b1e1f','#153328','#3b2324'][i]}"/>
      <text x="96" y="${256+75*i}" font-family="monospace" font-size="36" fill="${i===1 ? '#75efb2' : '#ffada4'}">${i ? '+' : '-'} ${text(line)}</text>`).join('')}
    <text x="64" y="510" font-size="38" font-weight="bold" fill="#ff958a">${text(display.decision)} ${text(display.subject)}.</text>
    <text x="64" y="567" font-size="28">${text(display.check)}</text>
  </svg>`;
  const png = await sharp(Buffer.from(image)).png().toBuffer();
  return new Response(png, {headers:{'Content-Type':'image/png'}});
}
