// Refuses to publish a site that is not finished. It reads the built pages, exactly as a visitor would get them.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'dist',
  wrong = [];
if (!existsSync(join(root, 'index.html'))) {
  console.error(`No built site in ${root}. Run npm run build first.`);
  process.exit(1);
}
const pages = readdirSync(root, { recursive: true })
    .map((f) => String(f).replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.html')),
  headers = existsSync(join(root, '_headers')) ? readFileSync(join(root, '_headers'), 'utf8') : '';

for (const page of pages) {
  const html = readFileSync(join(root, page), 'utf8'),
    say = (what) => wrong.push(`${page}: ${what}`),
    // code may contain square brackets, and scripts always do
    words = html
      .replace(/<(script|style|pre|code)\b[\s\S]*?<\/\1>/g, '')
      // bold or slanted words must not hide the brackets around them
      .replace(/<\/?(strong|em|b|i)>/g, '');
  for (const text of new Set([...words.matchAll(/\[[^\]<>\n]{1,300}\]/g)].map((m) => m[0]))) say(`placeholder ${text}`);
  for (const [, to] of words.matchAll(/(?:href|src)="(\/[^"#?]*)/g)) {
    const file = join(root, decodeURI(to), to.endsWith('/') ? 'index.html' : '');
    if (!existsSync(file)) say(`leads to ${to}, which does not exist`);
  }
  // the security policy names each inline script by its fingerprint
  for (const [, attributes, code] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    if (/\bsrc=|ld\+json/.test(attributes) || !headers) continue;
    const print = `sha256-${createHash('sha256').update(code).digest('base64')}`;
    if (!headers.includes(print)) say(`public/_headers does not allow an inline script. Add '${print}'`);
  }
}
const home = readFileSync(join(root, 'index.html'), 'utf8');
if (!home.includes('href="mailto:')) wrong.push('index.html: no email link. Add it in src/content/sections/about.md');
if (!/href="[^"]+" download/.test(home))
  wrong.push('index.html: no résumé. Add the file in src/content/sections/resume.md');
if (!home.includes('rel="canonical"')) wrong.push('index.html: no site address. Add it in src/site.ts');

if (!pages.some((p) => p.startsWith('projects/')))
  wrong.push('index.html: no project. Add one in src/content/projects/');

if (wrong.length) {
  console.error(
    `Not ready to publish. ${wrong.length} things are missing or wrong:\n\n${wrong.map((w) => `  ${w}`).join('\n')}`,
  );
  process.exit(1);
}
console.log(`Ready to publish: ${pages.length} pages, no placeholders, no broken links.`);
