// Checks the @immich/native-core addon (Immich >= v4) of a deployed app: it
// loads, encodes every preview format, and uses the media libraries built by
// pre-install.sh in /usr/local/lib rather than distribution copies.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const appDir = process.env.IMMICH_APP_DIR;
assert.ok(appDir, 'IMMICH_APP_DIR must point to the deployed Immich application');

const core = await import(pathToFileURL(path.join(appDir, 'node_modules/@immich/native-core/dist/index.js')));
console.log(`native-core=${core.version()} libvips=${core.vipsVersion()}`);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'immich-native-core-'));
try {
  const input = path.join(dir, 'in.ppm');
  fs.writeFileSync(input, Buffer.concat([Buffer.from('P6 64 48 255\n'), Buffer.alloc(64 * 48 * 3, 0x66)]));

  const bitmap = await core.decodeImage(input, { profile: 'srgb', strict: true });
  for (const format of ['jpeg', 'webp', 'jxl']) {
    const output = path.join(dir, `out.${format}`);
    await bitmap.save(
      output,
      { format, quality: 80, progressive: false, effort: 'medium', decodingTier: 0 },
      { steps: [], fit: 'inside', size: 32 },
    );
    const { width, height } = await core.imageDimensions(output);
    assert.deepEqual([width, height], [32, 24], `${format} output has the wrong size`);
    console.log(`${format}_bytes=${fs.statSync(output).size}`);
  }
  bitmap.close();
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

const maps = fs.readFileSync('/proc/self/maps', 'utf8');
const mapped = [...new Set(maps.split('\n').map((line) => line.split(/\s+/)[5]).filter(Boolean))];
for (const lib of ['libvips', 'libheif', 'libjxl', 'libraw_r', 'libuhdr', 'libjpeg']) {
  const paths = mapped.filter((p) => path.basename(p).startsWith(`${lib}.so`));
  assert.ok(paths.length > 0, `${lib} is not loaded`);
  assert.deepEqual(
    paths.filter((p) => !p.startsWith('/usr/local/lib/')),
    [],
    `${lib} was loaded from outside /usr/local/lib`,
  );
}
console.log('linkage=system /usr/local/lib');
