// Gera as cópias comprimidas (gzip) do PostgreSQL-WASM usadas pela demonstração em arquivo único.
import { createReadStream, createWriteStream, mkdirSync, statSync } from 'node:fs';
import { createGzip, constants } from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';

const src = path.resolve('node_modules/@electric-sql/pglite/dist');
const out = path.resolve('demo-assets');
mkdirSync(out, { recursive: true });

for (const f of ['postgres.wasm', 'postgres.data']) {
  await pipeline(createReadStream(path.join(src, f)), createGzip({ level: constants.Z_BEST_COMPRESSION }), createWriteStream(path.join(out, f + '.gz')));
  console.log(`${f}.gz: ${(statSync(path.join(out, f + '.gz')).size / 1024 / 1024).toFixed(1)} MB`);
}
