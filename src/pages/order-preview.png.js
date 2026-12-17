import sharp from 'sharp';
import { cases, firstLine, lines, rule } from '../order.js';

// Render the display-only case at build time, without a browser or a stale checked-in image.
export async function GET() {
  const [display] = cases;
  const text = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const image = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" font-family="Arial, sans-serif" fill="#f4f8fb">
    <text x="110" y="102" font-size="38" font-weight="bold">No-Sheep</text>
    <text x="52" y="254" font-size="55" font-weight="bold">Would you keep</text>
    <text x="50" y="355" font-size="108" font-weight="bold" fill="#76f1b4">line ${firstLine + 1}?</text>
    <rect x="554" y="65" rx="20" width="594" height="427" fill="#151f27" stroke="#2e3c45"/>
    <text x="580" y="117" font-size="22" font-family="monospace" fill="#76f1b4">Candidate ${text(rule.id)} · ${text(rule.family)}</text>
    <text x="580" y="163" font-size="21">${text(display.request)}</text>
    ${lines.map((line,i) => `
      <rect x="555" y="${190+54*i}" width="592" height="54" fill="${['#271f26','#14332e','#39272f'][i]}"/>
      <text x="578" y="${225+54*i}" font-family="monospace" font-size="21" fill="${i===1 ? '#76f1b4' : '#ffaaa2'}">${i===2 ? firstLine+1 : firstLine} ${i ? '+' : '-'} ${text(line)}</text>`).join('')}
    <text x="580" y="398" font-size="30" font-weight="bold" fill="#ff968c">${text(display.decision)} ${text(display.subject)}</text>
    ${display.check.split(/(?<=\.) /).map((sentence,i) => `<text x="580" y="${434+28*i}" font-size="20">${text(sentence)}</text>`).join('')}
  </svg>`;
  const hills = await sharp('public/pasture.png').resize(1200,245,{kernel:'nearest'}).png().toBuffer();
  const mark = await sharp('public/sheep.svg').resize(48).png().toBuffer();
  const png = await sharp({create:{width:1200,height:630,channels:3,background:'#0a1115'}})
    .composite([{input:hills,gravity:'south'},{input:mark,left:52,top:67},{input:Buffer.from(image)}]).png().toBuffer();
  return new Response(png, {headers:{'Content-Type':'image/png'}});
}
