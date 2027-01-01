/** The lines the needle follows for the name on the towel, in the handwriting of the paper labels. art/name.py sews along them.  usage: node art/letters.mjs <out.json> <name> */
import fs from 'node:fs';
import { write } from '../src/kitchen/view/hand.ts';

const [out, name] = process.argv.slice(2),
  text = write(name, 0.5);
if (!text) throw new Error(`a letter of ${name} is missing in src/kitchen/view/hand.ts`);
fs.writeFileSync(out, JSON.stringify(text));
