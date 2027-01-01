#!/usr/bin/env bash
# Rebuilds everything in public/kitchen that comes from the Blender scene (Git Bash, from the project root).
# Needs Python with Pillow and numpy, and Blender 3.6 with a HIP GPU.
# The first name on the towel: NAME=Alex npm run art, after deleting name.png, strip.png and the plate_* pictures in .cache/art. Then update NAME in src/kitchen/config.ts.
# usage: npm run art              only makes what is missing in .cache/art; delete a picture there to have it rendered again
#        WORK=dir OUT=dir npm run art
# Not covered: tray.webp and coin.webp are trimmed from the mockup renders (art/mockups.sh); preview.jpg is a screenshot of the finished site.
set -e
WORK=${WORK:-.cache/art}; OUT=${OUT:-public/kitchen}; mkdir -p "$WORK/tex" "$WORK/out" "$OUT"
W=$(cygpath -m "$(cd "$WORK" && pwd)"); BLENDER=${BLENDER:-/c/Program Files/Blender Foundation/Blender 3.6/blender.exe}
[ -f "$W/tex/tomato_face.png" ] || { python art/cuts.py "$W/tex"; python art/textures.py "$W/tex"; python art/skins.py "$W/tex"; python art/surfaces.py "$W/tex"; }
[ -f "$W/tex/name.png" ] || { node art/letters.mjs "$W/tex/letters.json" "${NAME:-Chanson}"; python art/name.py "$W/tex"; }
render() { [ -f "$W/out/$1.png" ] && return; echo "rendering $1"; "$BLENDER" -b --python art/scene.py -- "$W/tex" "$W/out/$1.png" "$1" "$2" "$3" "$4" >"$W/$1.log" 2>&1; [ -f "$W/out/$1.png" ] || { echo "failed, see $W/$1.log"; exit 1; }; }
for s in sun shade; do render plate_$s 3600 2850 80; render plate_${s}_p 2100 2800 80; done
# the header of the project pages: the same towel, closer
[ -f "$W/out/strip.png" ] || { echo "rendering strip"; PART=.1725,.6225,.6965,.7605 "$BLENDER" -b --python art/scene.py -- "$W/tex" "$W/out/strip.png" plate_sun 5334 4223 80 >"$W/strip.log" 2>&1; }
# taller than it needs to be, so that no shadow is cut off at the edge
for g in tomato eggplant carrot cheese scallion fish; do render garnish_$g 1100 1100 90; done
render gobo 1300 1100 64; render lut 10 10 1
# models: always exported again, it only takes a few seconds
RES=.5 "$BLENDER" -b --python art/scene.py -- "$W/tex" "$W/out/export.png" export 10 10 1 >"$W/export.log" 2>&1; grep -q "RENDERED export" "$W/export.log" || { echo "failed, see $W/export.log"; exit 1; }
cp "$W/out/food.pack" "$W/out/food.json" "$OUT/"
python art/web.py "$W/out" "$W/tex" "$OUT"
