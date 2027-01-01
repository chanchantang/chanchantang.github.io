import { beforeAll, expect, it } from 'vitest';
import { INGREDIENTS } from '../../src/kitchen/ingredients/registry';
import { Physics } from '../../src/kitchen/physics/world';
import { endless } from './bench';

beforeAll(async () => {
  await Physics.load();
});
// The foods are spread over two files, so they are tested side by side.
for (const id of ['tomato', 'cheese', 'eggplant'])
  it(`${id} can still be cut after 120 cuts`, () => {
    const { share, left } = endless(id, 6);
    expect(share).toBeGreaterThan(0.97);
    expect(left).toBeLessThanOrEqual(INGREDIENTS.find((i) => i.id === id)!.cut.maxPieces);
  });
