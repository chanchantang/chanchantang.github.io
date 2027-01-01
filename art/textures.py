"""Paints the food/board texture maps used by the mockup scene. Design-only; not production code."""
import sys, math, random
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
OUT = sys.argv[1]
rng = np.random.default_rng(7); random.seed(7)
def save(im, n): im.convert('RGB').save(f'{OUT}/{n}.png')
def noise(w, h, sx, sy, seed=0):
    r = np.random.default_rng(seed)
    a = Image.fromarray((r.random((max(2, h//sy), max(2, w//sx)))*255).astype('uint8')).resize((w, h), Image.BICUBIC)
    return np.asarray(a).astype(float)/255
def lerp(a, b, t): return np.array(a)[None, None]*(1-t[..., None]) + np.array(b)[None, None]*t[..., None]
def toimg(a): return Image.fromarray(np.clip(a, 0, 255).astype('uint8'))
def sm(x, a, b):
    t = np.clip((x-a)/(b-a), 0, 1); return t*t*(3-2*t)

# ---------- tomato slice: thick coral walls, four big glossy seed pockets, a few neat teardrop seeds ----------
N = 1024
y, x = np.mgrid[0:N, 0:N]; u = (x/N-.5)*2; v = (y/N-.5)*2; r = np.hypot(u, v); th = np.arctan2(v, u)
def blob(cx, cy, rx, ry, rot, col, wob=.05, n=60, seed=0):
    rr = random.Random(seed); ph = [rr.random()*6.28 for _ in range(4)]; pts = []
    for i in range(n):
        t = i/n*2*math.pi; k = 1+wob*(math.sin(2*t+ph[0])+.6*math.sin(3*t+ph[1])+.4*math.sin(5*t+ph[2]))
        px, py = rx*k*math.cos(t), ry*k*math.sin(t); pts.append((cx+px*math.cos(rot)-py*math.sin(rot), cy+px*math.sin(rot)+py*math.cos(rot)))
    d.polygon(pts, fill=col)
def over(a, k, col): return a*(1-k[..., None])+np.array(col, float)*k[..., None]
SK, WALL, PALE, GEL, GELD, SEED = (196, 26, 16), (240, 96, 72), (250, 158, 128), (226, 52, 22), (178, 24, 12), (255, 226, 160)
a = np.ones((N, N, 3))*np.array(WALL, float); a = over(a, np.exp(-((r-.50)/.30)**2)*.30, PALE)
pockets = 4; w = (th/(2*math.pi)*pockets+.12) % 1-.5           # -.5 .. .5 across one pocket
half = (abs(w)*2*math.pi/pockets)*r                            # distance from the pocket's middle line
# rounded wedge: signed distance built from its three sides, smoothly joined
side = (r*np.sin(math.pi/pockets)-.085)-half*np.cos(abs(w)*2*math.pi/pockets*.0)*1.0; outer = .815-r; inner = r-.27
def smin(p, q, k): h = np.clip(.5+.5*(q-p)/k, 0, 1); return q*(1-h)+p*h-k*h*(1-h)
sd_ = smin(smin(side, outer, .16), inner, .16)
a = over(a, sm(sd_, -.045, .0)*(1-sm(sd_, .0, .02))*.55, PALE)   # soft pale lip
g = sm(sd_, -.004, .012); gel = np.ones((N, N, 3))*np.array(GELD, float); gel = over(gel, sm(sd_, .0, .10), GEL); gel = over(gel, sm(sd_, .07, .17)*.5, (244, 96, 40)); a = a*(1-g[..., None])+gel*g[..., None]
im = toimg(a).resize((N*2, N*2), Image.LANCZOS); d = ImageDraw.Draw(im); M2 = N
def seed_(cx, cy, rot, s=1.0):
    def drop(l, wd, col, ox=0):
        pts = [(ox+l*math.cos(t), wd*math.sin(t)*(1 if math.cos(t) < 0 else (1-math.cos(t)*.62))) for t in (i/40*2*math.pi for i in range(40))]
        d.polygon([(cx+px*math.cos(rot)-py*math.sin(rot), cy+px*math.sin(rot)+py*math.cos(rot)) for px, py in pts], fill=col)
    drop(64*s, 45*s, (246, 120, 48)); drop(46*s, 30*s, SEED); drop(20*s, 11*s, (255, 246, 214), -12*s)
for k in range(pockets):
    mid = (k+.5-.12-.0)*2*math.pi/pockets
    for rr_, da in ((.41, 0), (.56, -.30), (.56, .30), (.71, -.13), (.71, .20), (.68, -.37), (.67, .39)):
        t = mid+da+.04*math.sin(k*5+da*9); q = rr_+.012*math.cos(k*3+da*7); seed_(M2+math.cos(t)*q*N, M2+math.sin(t)*q*N, t+math.pi+da*.6, .93+.1*math.sin(k+da*11))
im = im.resize((N, N), Image.LANCZOS); a = np.asarray(im).astype(float)
core = sm(.20+.02*np.cos(4*th+2)-r, 0, .05); a = over(a, core*.75, PALE); a = over(a, sm(.09-r, 0, .05)*.7, (255, 206, 178))
a = over(a, sm(r, .925, .955), SK); a = over(a, np.exp(-((r-.915)/.016)**2)*.35, (255, 170, 140))
im = toimg(a); d = ImageDraw.Draw(im); save(im.filter(ImageFilter.GaussianBlur(.8)), 'tomato_face')

# ---------- eggplant: coin ----------
a = lerp((222, 206, 150), (238, 226, 176), noise(N, N, 80, 80, 3)); k = sm(.055-(1-r), -.012, .012); g = np.exp(-((1-r-.075)/.035)**2)*.6
a = a*(1-g[..., None])+np.array((176, 190, 104))*g[..., None]; a = a*(1-k[..., None])+np.array((74, 24, 110))*k[..., None]
im = toimg(a); d = ImageDraw.Draw(im)
for q in range(150):
    t = q*2.39996+random.uniform(-.15, .15); R = 150+230*((q % 50)/50)**.7+random.uniform(-14, 14); R *= 1+.10*math.cos(3*t); cx, cy = N/2+math.cos(t)*R, N/2+math.sin(t)*R
    blob(cx, cy, 24, 12, t, (206, 180, 112), .04); blob(cx, cy, 14, 7, t, (146, 104, 52), .03)
save(im.filter(ImageFilter.GaussianBlur(2.2)), 'eggplant_face')

# ---------- carrot: coin ----------
star = .40+.035*np.cos(9*th)+.02*np.cos(5*th+1); a = lerp((224, 84, 8), (236, 104, 14), sm(1-r, .01, .16)); a = a*(.96+.08*noise(N, N, 40, 40, 17)[..., None])
k = np.exp(-((r-star)/.022)**2)*.7; a = a*(1-k[..., None])+np.array((246, 156, 52))*k[..., None]
k = sm(star-r, 0, .07); a = a*(1-k[..., None])+np.array((242, 132, 30))*k[..., None]
k = np.abs(np.sin(17*th/2+.4+.5*np.sin(3*th)))**14*sm(r, .10, .2)*(1-sm(r, .34, .42))*.45; a = a*(1-k[..., None])+np.array((252, 168, 66))*k[..., None]      # fine rays, only in the core
k = np.abs(np.sin(23*th/2+.7*np.sin(5*th)))**20*sm(r, .46, .56)*(1-sm(r, .80, .92))*.14; a = a*(1-k[..., None])+np.array((250, 146, 48))*k[..., None]
k = sm(.07-r, 0, .05)*.5; a = a*(1-k[..., None])+np.array((250, 176, 84))*k[..., None]
save(toimg(a).filter(ImageFilter.GaussianBlur(2.5)), 'carrot_face')

# ---------- cheese ----------
a = lerp((246, 190, 62), (252, 210, 98), noise(N, N, 90, 90, 8)); save(toimg(a), 'cheese_face')

# ---------- fish flank (x: nose left 0 -> tail right 1) ----------
W, H = 3072, 1024
y, x = np.mgrid[0:H, 0:W]; X = x/W; Y = y/H   # Y 0 = back, 1 = belly
wv = (noise(W, H, 300, 200, 11)-.5)*.05
a = lerp((24, 62, 96), (58, 122, 150), sm(Y+wv, .06, .3))
t = sm(Y+wv, .28, .44); a = a*(1-t[..., None])+np.array((176, 200, 208))*t[..., None]
t = sm(Y+wv, .5, .8); a = a*(1-t[..., None])+np.array((240, 240, 234))*t[..., None]
g = np.exp(-((Y-.43-.03*np.sin(X*5))/.035)**2)*.55*(X > .24); a = a*(1-g[..., None])+np.array((226, 190, 92))*g[..., None]
# scales
S = 30; row = np.floor(y/(S*.62)); xx = (x+(row % 2)*S*.5) % S-S/2; yy = y % (S*.62); arc = np.abs(np.hypot(xx, yy-2)-S*.46)
sc = np.exp(-(arc/2.2)**2)*sm(X, .25, .29)*.2; a = a*(1-sc[..., None])+np.array((22, 48, 70))*sc[..., None]
gl = noise(W, H, 34, 20, 12); a = a+((gl-.5)*30*sm(X, .25, .3)*sm(Y, .2, .4))[..., None]
# back marbling
mk = sm(noise(W, H, 60, 34, 14), .6, .72)*(1-sm(Y, .16, .3))*sm(X, .2, .28); a = a*(1-.5*mk[..., None])+np.array((14, 36, 60))*(.5*mk[..., None])
im = toimg(a); d = ImageDraw.Draw(im)
im = im.filter(ImageFilter.GaussianBlur(1.2)); d = ImageDraw.Draw(im)
# gill plate, cheek, mouth
pts = [(int(W*(.235+.028*math.sin(t*math.pi))), int(H*(.16+.7*t))) for t in np.linspace(0, 1, 40)]
d.line(pts, fill=(48, 74, 92), width=11); d.line([(p[0]+9, p[1]) for p in pts], fill=(226, 234, 236), width=6)
pts = [(int(W*(.165+.02*math.sin(t*math.pi))), int(H*(.36+.42*t))) for t in np.linspace(0, 1, 30)]
d.line(pts, fill=(130, 156, 168), width=7)
d.line([(0, int(H*.58)), (int(W*.03), int(H*.6)), (int(W*.062), int(H*.69))], fill=(70, 74, 84), width=10)
save(im.filter(ImageFilter.GaussianBlur(1.6)), 'fish_skin')

# ---------- fish steak face ----------
y, x = np.mgrid[0:N, 0:N]; u = (x/N-.5)*2; v = (y/N-.5)*2; r = np.hypot(u, v)
a = lerp((244, 150, 132), (252, 186, 168), noise(N, N, 70, 40, 15))
rings = np.abs(np.sin((np.hypot(u*1.0, (np.abs(v)-.45)*1.25)*9.5)))
a = a*(1-(1-sm(rings, 0, .22))[..., None]*.7)+np.array((255, 238, 228))*(1-sm(rings, 0, .22))[..., None]*.7
bl = np.exp(-(v/(.05+.05*np.abs(u)))**2)*sm(np.abs(u), .1, .3)*(1-sm(r, .7, .95))*.6; a = a*(1-bl[..., None])+np.array((196, 74, 70))*bl[..., None]
k = sm(r, .86, .94); a = a*(1-k[..., None])+np.array((250, 236, 228))*k[..., None]; k = sm(r, .955, .975); a = a*(1-k[..., None])+np.array((112, 136, 150))*k[..., None]      # pale fat, then a line of skin
im = toimg(a); d = ImageDraw.Draw(im); d.ellipse([N/2-70, N/2-70, N/2+70, N/2+70], fill=(250, 240, 226)); d.ellipse([N/2-26, N/2-26, N/2+26, N/2+26], fill=(190, 90, 84))
save(im.filter(ImageFilter.GaussianBlur(3)), 'fish_face')

# ---------- cutting board wear + fresh cuts. 4096 x 2640 covering the board top ----------
W, H = 4096, 2640
def scratches(fresh):
    im = Image.new('L', (W, H), 0); d = ImageDraw.Draw(im); rr = random.Random(21)
    for _ in range(330):
        cx, cy = rr.gauss(W/2, W*.2), rr.gauss(H/2, H*.2); L = rr.uniform(120, 520); t = rr.gauss(1.45, .16) if rr.random() < .8 else rr.uniform(0, 3.14)
        d.line([(cx-math.cos(t)*L/2, cy-math.sin(t)*L/2), (cx+math.cos(t)*L/2, cy+math.sin(t)*L/2)], fill=rr.randint(18, 70), width=rr.choice([2, 2, 3]))
    im = im.filter(ImageFilter.GaussianBlur(.8)); d = ImageDraw.Draw(im)
    for (bx, by, t, L) in fresh:   # board uv 0..1, angle rad, length in px; tapered mark
        cx, cy = bx*W, (1-by)*H; c, s = math.cos(t), -math.sin(t); w = 6.5
        d.polygon([(cx-c*L/2, cy-s*L/2), (cx-s*w, cy+c*w), (cx+c*L/2, cy+s*L/2), (cx+s*w, cy-c*w)], fill=255)
    return im
import json, os
cuts = json.load(open(f'{OUT}/cuts.json')) if os.path.exists(f'{OUT}/cuts.json') else {}
scratches([]).save(f'{OUT}/board_clean.png')
for k, v in cuts.items(): scratches(v).save(f'{OUT}/board_{k}.png')
print('ok')
