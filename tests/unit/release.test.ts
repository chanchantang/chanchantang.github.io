import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const root = mkdtempSync(join(tmpdir(), 'release-'));
afterAll(() => {
  rmSync(root, { recursive: true });
});
const GOOD =
  '<link rel="canonical" href="https://example.com/"><a href="mailto:a@example.com">Email</a><a href="/cv.pdf" download>CV</a><a href="/work/">Work</a><pre>const a = [1, 2];</pre>';
let n = 0;
/** Runs the check on a tiny site with this home page. */
function check(home: string, projects = true): { ok: boolean; says: string } {
  const dir = join(root, String(n++));
  for (const d of ['work', ...(projects ? ['projects/one'] : [])]) mkdirSync(join(dir, d), { recursive: true });
  if (projects) writeFileSync(join(dir, 'projects/one/index.html'), '<p>A project</p>');
  writeFileSync(join(dir, 'index.html'), home);
  writeFileSync(join(dir, 'work/index.html'), '<p>Fine</p>');
  writeFileSync(join(dir, 'cv.pdf'), '');
  const r = spawnSync(process.execPath, ['scripts/check-content.mjs', dir], { encoding: 'utf8' });
  return { ok: r.status === 0, says: r.stdout + r.stderr };
}

describe('the check before publishing', () => {
  it('lets a finished site through, square brackets in code included', () => {
    expect(check(GOOD).says).toContain('Ready to publish');
  });
  it('stops a site without a single project', () => {
    expect(check(GOOD, false).says).toContain('no project');
  });
  it.each([
    ['a placeholder', `${GOOD}<p>[Your name]</p>`, 'placeholder [Your name]'],
    ['a placeholder with bold words', `${GOOD}<p>[<strong>Your</strong> name]</p>`, 'placeholder [Your name]'],
    ['a dead link', `${GOOD}<a href="/nowhere/">x</a>`, 'leads to /nowhere/'],
    ['no email address', GOOD.replace('mailto:', 'https:'), 'no email link'],
    ['no résumé', GOOD.replace(' download', ''), 'no résumé'],
    ['no address', GOOD.replace('canonical', 'other'), 'no site address'],
  ])('stops a site with %s', (_, home, why) => {
    const r = check(home);
    expect(r.ok).toBe(false);
    expect(r.says).toContain(why);
  });
});
