import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { readModels } from '../../src/kitchen/models';
const bin = gunzipSync(readFileSync('public/kitchen/food.pack'));
export const models = readModels(
  JSON.parse(readFileSync('public/kitchen/food.json', 'utf8')),
  bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer,
);
