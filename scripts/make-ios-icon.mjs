// CI only: replaces Capacitor's default iOS app icon with the AudioEpub icon (public/favicon.svg).
// iOS applies its own rounded mask and rejects transparency, so render full-bleed (no rounded corners)
// at 1024x1024 and flatten onto the gradient's mid colour.
import { readFileSync } from 'node:fs';
import sharp from 'sharp';

const out = process.argv[2] || 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png';
const svg = readFileSync('public/favicon.svg', 'utf8').replace(/ rx="112"/g, ' rx="0"');
await sharp(Buffer.from(svg), { density: 288 })
  .resize(1024, 1024)
  .flatten({ background: '#5a4bdc' })
  .png()
  .toFile(out);
console.log('iOS icon written to', out);
