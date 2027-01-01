# Kitchen portfolio

A portfolio that is a kitchen counter. Your cursor is a knife. Cut an ingredient, and it falls apart for real and opens a section.

![A kitchen counter seen from above, with vegetables, cheese and a fish on a cutting board](public/kitchen/preview.jpg)

**[See it live](https://chanchantang.github.io)**

## Run it

Needs Node 22.22 or newer.

```
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run build`, then `npm run preview` | Builds the site and shows the result |
| `npm run check` | Types, lint and formatting |
| `npm test` | Unit tests, on the real simulation |
| `npm run test:browser` | Tests in Edge, Firefox and Safari's engine. Run `npx playwright install webkit` once first. Run it before you push: GitHub has no graphics card, so it skips the tests that open the kitchen |
| `npm run release` | Everything a public build needs. It refuses placeholders and broken links |

## How it is made

Astro, TypeScript, three.js and the Rapier physics engine. No interface framework. The text is Markdown in `src/content/`, and the pages work without the kitchen, without WebGL and without JavaScript. See [the architecture](docs/ARCHITECTURE.md).

## The interesting problems

- **Cutting for real.** Every piece is a closed 3D shape. A cut splits it into closed shapes again, with the right insides showing, and the pieces can be cut again: `src/kitchen/cut/`.
- **Looking like a render, live.** The counter is a picture from Blender, and the food is drawn live. Both share one sun, one colour treatment and one set of shadows: `src/kitchen/view/light.ts`.
- **A fish that gets away.** It sees the knife coming and bends, folds or leaps out of the way: `src/kitchen/fish/`.
- **Sound without recordings.** Every knock and crunch is calculated: `src/kitchen/audio/synth.ts`.
- **Tests that can replay a cut.** The simulation runs without a browser and with fixed randomness, so tests compare exact results.

## Who made it

Designed and directed by [Chanson Tang](https://github.com/chanchantang), and built with the help of AI tools.

There is no licence, so please ask before reusing the code, text, résumé or pictures.
