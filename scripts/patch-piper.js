// @mintplex-labs/piper-tts-web needs local changes: speakerId support (multi-speaker voices),
// a local /onnx/ wasm base instead of cdnjs, and clamping of out-of-range phoneme ids.
// The patched files for the pinned version live in scripts/piper-patched/ and are copied over the
// installed package (deterministic on a fresh install / CI; the old regex patching was fragile).
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgDir = path.resolve(here, '../node_modules/@mintplex-labs/piper-tts-web');
const PATCHED_VERSION = '1.0.5';

if (fs.existsSync(pkgDir)) {
  const { version } = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  if (version !== PATCHED_VERSION) {
    console.error(`[patch-piper] piper-tts-web ${version} installed, patched files are for ${PATCHED_VERSION}. Regenerate scripts/piper-patched/.`);
    process.exit(1);
  }
  for (const file of fs.readdirSync(path.join(here, 'piper-patched'))) {
    fs.copyFileSync(path.join(here, 'piper-patched', file), path.join(pkgDir, 'dist', file));
  }
  console.log('[patch-piper] Applied patched piper-tts-web files.');
}
