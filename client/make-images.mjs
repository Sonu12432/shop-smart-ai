// Run from the client folder after checking photos-raw/:  node make-images.mjs
// Shrinks the photos and writes src/productImages.js and public/photo-credits.txt.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const from = 'photos-raw';
const to = 'public/images/products';
fs.rmSync(to, { recursive: true, force: true }); // rebuilt from photos-raw each time
fs.mkdirSync(to, { recursive: true });

const creditsFile = `${from}/credits.json`;
const credits = fs.existsSync(creditsFile) ? JSON.parse(fs.readFileSync(creditsFile, 'utf8')) : {};
const images = {};
const lines = [];

for (const file of fs.readdirSync(from).sort()) {
  if (!/\.(jpe?g|png|webp)$/i.test(file)) continue;
  const name = path.parse(file).name; // e.g. LAP101-1
  try {
    await sharp(path.join(from, file)).rotate()
      .resize(800, 800, { fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 78 }).toFile(`${to}/${name}.webp`);
  } catch (err) {
    console.log(`Skipped ${file}: ${err.message}`);
    continue;
  }
  (images[name.split('-')[0]] ||= []).push(`/images/products/${name}.webp`);
  const c = credits[name];
  if (c) lines.push(`${c.product} (${name}): ${c.author}, ${c.license}, ${c.source} (resized)`);
}

fs.writeFileSync('src/productImages.js', `export const IMAGES = ${JSON.stringify(images, null, 2)};\n`);
fs.writeFileSync('public/photo-credits.txt', lines.join('\n') + '\n');
console.log(`Photos ready for ${Object.keys(images).length} product(s).`);
