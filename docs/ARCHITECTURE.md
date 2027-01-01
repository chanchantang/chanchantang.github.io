# Architecture

A static site built by Astro. Everything people read is ordinary HTML. The kitchen is a live 3D scene behind it, and the site works without it.

## The parts

| Folder | What it holds | May use |
|---|---|---|
| `src/content/` | All words and pictures, as Markdown with checked fields (`src/content.config.ts`) | |
| `src/pages/`, `src/components/` | The pages, trays and menu, as HTML | Content |
| `src/styles/global.css` | All styles | |
| `src/shell/` | The page's own behaviour: opening trays, the address, remembered settings, buttons for keyboard and screen reader | The kitchen, only through `src/kitchen/index.ts` |
| `src/kitchen/` | The 3D kitchen | Nothing from the page. It reports what happened through events |
| `art/` | Blender and Python scripts that make the pictures and models in `public/kitchen/` | |

ESLint checks these borders, and that the simulation never touches the screen.

## Inside the kitchen

| Part | Files |
|---|---|
| Start, input, drawing | `index.ts`, `input/pointer.ts` |
| What is given up first on a slow device | `quality.ts` |
| What happens on the board. Runs without a browser, so the unit tests use the real thing | `sim.ts`, `board.ts`, `clock.ts`, `random.ts` |
| Cutting closed shapes into closed shapes | `cut/solid.ts`, `cut/slice.ts`, `cut/face.ts`, `cut/pieces.ts` |
| Physics. The only file that uses Rapier | `physics/world.ts` |
| Where whole food lies once it has settled | `settled.json` |
| How the knife is held and moves | `knife/chop.ts`, `knife/shape.ts` |
| The fish: what it does, and how it bends | `fish/fish.ts`, `fish/pose.ts` |
| One file for each food: place, label, section, feel and sound | `ingredients/` |
| Everything seen | `view/` |
| Sounds, made by the code itself rather than recorded | `audio/synth.ts`, `audio/audio.ts` |

## How a cut travels

1. `input/pointer.ts` turns mouse, pen or touch into one kind of press.
2. `sim.ts` finds what lies under the edge. After a very short freeze at contact, `cut/` splits those shapes and `physics/world.ts` lets the pieces go.
3. The simulation reports events. `index.ts` turns them into sound, marks, juice and movement.
4. The first cut into a food also asks the page to open a section. `shell/boot.ts` passes that to `shell/windows.ts`.

## Choices worth knowing

- **One clock with fixed steps.** A slow computer runs slower instead of glitching, and the same seed always gives the same result. The tests depend on that.
- **Compile before the first drawing.** Drawing with a material that is not compiled yet locks the page. The order in `start()` matters.
- **Everything else before the first drawing is spread out.** Pictures go to the graphics card as they arrive, and the physics engine and the reflections get ready while downloads are under way. `pause()` lets the page answer in between.
- **Nothing is drawn twice for nothing.** `view/changes.ts` compares the scene with the last drawing, and shadows are only drawn again when something that casts one has moved. While only the fish breathes there are 30 drawings a second. What moves without casting a shadow must call `wake()` or be covered by `calm`.
- **A slow device gives up beauty, never play.** `quality.ts` has two settings, because a slow graphics card and a slow processor need different cures. A busy processor never makes the picture less sharp: that was measured, and it gains nothing. When nothing else helps, the smallest crumbs are brushed away. Fresh food brings back what many pieces had cost, and after a passing slowdown the level climbs back step by step, but only once, so that it never goes to and fro.
- **The backdrop is a picture.** Counter and board are rendered in Blender twice, in sun and in shade, and the live shadow blends the two.
- **The kitchen may fail.** Without WebGL 2, a graphics card, WebAssembly or a file it needs, or when it stays far too slow, a plain menu opens the same trays. Without JavaScript, all sections stand on the page.
- **A direct link to a section loads the kitchen later**, when its tray closes.
- **The physics engine is a file of its own** on the public site. See `scripts/physics-file.mjs`.

## Options in the address

They are on the public site too, because the browser tests run against the real build. They are harmless.

| Option | What it does |
|---|---|
| `?no-kitchen` | Shows the plain menu |
| `?seed=7` | Fixes the randomness |
| `?perf` | Shows how fast the kitchen runs, in a corner |
| `?inspect` | Makes the kitchen reachable as `window.kitchen`, skips the arrival of the food, and keeps the kitchen running however slow it is |

## Measuring

A change that should make the kitchen faster is worth keeping only if these show it. They need a finished build, nothing else running, and `npm run build` output of the version before, copied to another folder.

| Command | What it tells |
|---|---|
| `node scripts/perf/pictures.mjs <before> <after>` | Whether both builds still look the same, moment by moment |
| `node scripts/perf/steps.mjs <before> <after>` | The time of a drawing and of a step of physics. The steadiest numbers |
| `node scripts/perf/measure.mjs <folder> [scenario ...]` | Frames, loading, memory and more, as a visitor gets them |
| `?perf` in the address | The same kind of numbers in a corner of the screen, for a real phone |

Tried and not kept, because it gained nothing: one drawing for each piece in the shadow passes, and not asking the engine about pieces that lie still.

## Adding things

| To add | Do this |
|---|---|
| A project | A new file in `src/content/projects/`, with its pictures beside it |
| Your photo, links, jobs, skills, résumé | `src/content/sections/` |
| Your name, job title, address | `src/site.ts` |
| The name on the towel | `art/build.sh` says how: it is part of the pictures |
| Food, or another place or size for it | Afterwards run `SETTLE=1 npx vitest run tests/unit/settled.test.ts`, which writes `settled.json` anew. A test fails if this was forgotten |
| An inline script | Run `npm run release`. It prints the fingerprint that `public/_headers` needs |
