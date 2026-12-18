import sharp from 'sharp';

// Keep the artwork reviewable as SVG. Rasterize once at its native pixel grid
// so both the hero and reading rail can scale the same compact PNGs.
export function getStaticPaths() {
  return ['pasture-day', 'pasture-night', 'sheep-jump'].map(art => ({ params: { art } }));
}

export async function GET({ params }) {
  const png = await sharp(`src/art/${params.art}.svg`).png().toBuffer();
  return new Response(png, { headers: { 'Content-Type': 'image/png' } });
}
