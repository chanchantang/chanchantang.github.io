// Fails when the site gets much heavier. Sizes are compressed, as they are sent.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = process.argv[2] ?? 'dist',
  KB = 1024,
  read = (f) => readFileSync(join(root, f)),
  zipped = (f) => gzipSync(read(f)).length,
  scripts = readdirSync(join(root, '_astro')).filter((f) => f.endsWith('.js')),
  physics = readdirSync(join(root, '_astro')).filter((f) => f.endsWith('.pack')),
  checks = [
    [
      'all scripts and the physics engine',
      scripts.reduce((sum, f) => sum + zipped(`_astro/${f}`), 0) +
        physics.reduce((sum, f) => sum + read(`_astro/${f}`).length, 0),
      1500 * KB,
    ],
  ];
for (const p of existsSync(join(root, 'projects')) ? readdirSync(join(root, 'projects')) : []) {
  const page = `projects/${p}/index.html`,
    html = read(page).toString(),
    // the page itself, its styles and its scripts, and the fonts its text needs; pictures come on top
    linked = [...html.matchAll(/(?:href|src)="\/(_astro\/[^"]+\.(?:css|js))"/g)].map((m) => m[1]),
    fonts = readdirSync(join(root, '_astro')).filter((f) => /zen-maru-gothic-latin-.*\.woff2$/.test(f));
  checks.push([
    page,
    [page, ...linked].reduce((sum, f) => sum + zipped(f), 0) +
      fonts.reduce((sum, f) => sum + read(`_astro/${f}`).length, 0),
    100 * KB,
  ]);
}
let heavy = false;
for (const [what, size, most] of checks) {
  const over = size > most;
  heavy ||= over;
  console.log(`${over ? 'TOO BIG' : 'ok     '} ${what}: ${Math.round(size / KB)} of ${most / KB} KB`);
}
process.exit(heavy ? 1 : 0);
