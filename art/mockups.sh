#!/usr/bin/env bash
# Rebuilds the mockup renders and motion clip (Git Bash, from the project root). Needs Python with Pillow, numpy and opencv, Edge, and Blender 3.6 with a HIP GPU.
# usage: art/mockups.sh <workdir>     Renders land in <workdir>/r, web-size files and the clip in <workdir>/web, frames as HTML in <workdir>/html
set -e
W=$(cygpath -m "$(mkdir -p "$1" && cd "$1" && pwd)"); SRC=art; B="/c/Program Files/Blender Foundation/Blender 3.6/blender.exe"; EDGE="/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"
mkdir -p "$W/tex" "$W/r" "$W/web"
python $SRC/cuts.py "$W/tex"; python $SRC/textures.py "$W/tex"; python $SRC/surfaces.py "$W/tex"
python - "$SRC" "$W" <<'P'
import sys; sys.path.insert(0, sys.argv[1]); W = sys.argv[2]; sys.argv = ['x', 'x', 'x']; sys.dont_write_bytecode = True
import frames as f
open(W+'/labels.html', 'w', encoding='utf-8').write(f'<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="{f.FONT}"><style>body{{margin:0;background:transparent}}</style><div style="position:relative;width:1600px;height:1000px;{f.BODY}">{f.desk()}</div>')
P
"$EDGE" --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 --user-data-dir="$W/edge" --virtual-time-budget=8000 --force-device-scale-factor=2 --window-size=1600,1000 --screenshot="$W/tex/labels.png" "file:///$W/labels.html"
render() { "$B" -b --python $SRC/scene.py -- "$W/tex" "$W/r/$1.png" "$1" "$2" "$3" "$4" >"$W/$1.log" 2>&1; }
for s in default hover cut after all fish_tail fish_head fish_fold fish_leap; do render $s 2400 1500 90; done
render portrait_after 1000 2164 90; render tray 2560 1800 80; render tray_plain 2560 1800 80; render tray_tomato 2560 1800 80; render tray_m 860 1600 80; render coin 360 360 90; render knives 2400 600 110
MOTION=dump render motion 960 600 8; python $SRC/physics.py "$W/tex/bodies.npz" "$W/tex/motion.npz"; render motion 960 600 28
python - "$W" <<'P'
import sys, glob, os
from PIL import Image
for f in glob.glob(sys.argv[1]+'/r/*.png'):
    n = os.path.basename(f)[:-4]
    if n.startswith('motion_'): continue
    im = Image.open(f); im.save(f'{sys.argv[1]}/web/{n}.png') if n.startswith('tray') or n in ('coin', 'knives') else im.convert('RGB').save(f'{sys.argv[1]}/web/{n}.jpg', quality=88)
P
python $SRC/clip.py "$W/r" "$W/web" "$W/tex/motion.npz"
python $SRC/frames.py "file:///$W/web" "$W/html"
