import { describe, expect, it } from 'vitest';
import { INGREDIENTS } from '../../src/kitchen/ingredients/registry';
import { write } from '../../src/kitchen/view/hand';

describe('handwriting', () => {
  it('can write every label, the knife counter and the name on the towel', () => {
    const all = [
      ...INGREDIENTS.flatMap((i) => i.label ?? []),
      'Start fresh',
      'Sound on',
      'Sound off',
      '× 0123456789',
      'Chanson',
    ];
    for (const t of all) expect(write(t), t).not.toBeNull();
  });
  it('knows the whole alphabet, and says when it cannot write something', () => {
    const a = 'abcdefghijklmnopqrstuvwxyz';
    for (const c of a + a.toUpperCase() + 'éüñ') expect(write(c), c).not.toBeNull();
    expect(write('漢')).toBeNull();
  });
  it('writes the same words the same way, and the same letter differently', () => {
    expect(write('Who I am')).toEqual(write('Who I am'));
    const [first, second] = write('oo')!.strokes.map((line) =>
      line.map(([x, y]) => `${(x - line[0]![0]).toFixed(2)} ${(y - line[0]![1]).toFixed(2)}`),
    );
    expect(second).not.toEqual(first);
  });
  it('keeps the letters within the width it gives', () => {
    const t = write("Where I've worked")!,
      x = t.strokes.flat().map((p) => p[0]);
    expect(Math.min(...x)).toBeGreaterThan(-0.15);
    expect(Math.max(...x)).toBeLessThan(t.width + 0.25);
  });
});
