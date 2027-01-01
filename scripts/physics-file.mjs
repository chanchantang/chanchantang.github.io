import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

/**
 * The physics package carries its engine as text inside the script. That makes the download 400 KB larger, and the
 * browser has to read 4 MB of text first. For the public site this moves the same bytes into a file of their own,
 * zipped here because hosts do not all compress this type. Tests and `astro dev` use the package as it comes.
 */
export function physicsFile() {
  return {
    name: 'physics-file',
    apply: 'build',
    transform(code, id) {
      if (!/rapier3d-compat[\\/]dist[\\/]rapier\.mjs$/.test(id)) return null;
      const engine = readFileSync(id.replace('rapier.mjs', 'rapier_wasm3d_bg.wasm')),
        start = code.search(/\w+\.toByteArray\("AGFz/),
        end = code.indexOf('").buffer', start),
        text = code.slice(code.indexOf('"', start) + 1, end);
      if (start < 0 || !Buffer.from(text, 'base64').equals(engine))
        this.error('The physics package has changed. Look at how it carries its engine, or take this step out.');
      const file = this.emitFile({ type: 'asset', name: 'physics.pack', source: gzipSync(engine, { level: 9 }) }),
        load = `fetch(import.meta.ROLLUP_FILE_URL_${file}).then((a)=>{if(!a.ok)throw new Error("could not load the physics");return new Response(a.body.pipeThrough(new DecompressionStream("gzip")),{headers:{"Content-Type":"application/wasm"}})})`;
      return { code: code.slice(0, start) + load + code.slice(end + '").buffer'.length), map: null };
    },
  };
}
