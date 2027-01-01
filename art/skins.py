"""Paints the skins, and the height of every cut face, so insides have real pits, ridges and seeds.  usage: skins.py <textures dir>
A relief picture holds the surface's slope in red and green and its height in blue."""
import sys, math, random, subprocess
import numpy as np
from PIL import Image, ImageDraw
from creases import CREASES
OUT = sys.argv[1]; random.seed(11)
sm = lambda v, a, b: (lambda t: t*t*(3-2*t))(np.clip((v-a)/(b-a), 0, 1))
def noise(w, h, nx, ny, seed, wrap=False):
    r = np.random.default_rng(seed).random((ny, nx)); r = np.pad(r, 3, mode='wrap') if wrap else np.pad(r, 3, mode='edge')
    a = Image.fromarray((r*65535).astype('f4'), 'F').resize((w*(nx+6)//nx, h*(ny+6)//ny), Image.BICUBIC); ox, oy = 3*w//nx, 3*h//ny; return np.asarray(a)[oy:oy+h, ox:ox+w]/65535
def blur(a, r):
    n = int(r*3)+1; k = np.exp(-(np.arange(-n, n+1)/r)**2/2); k /= k.sum()
    for ax in (0, 1): a = sum(w*np.take(a, np.clip(np.arange(a.shape[ax])+i-n, 0, a.shape[ax]-1), axis=ax) for i, w in enumerate(k))
    return a
def save(a, n): Image.fromarray(np.clip(a, 0, 255).astype('u1')).save(f'{OUT}/{n}.png')
def over(a, k, c): return a*(1-k[..., None])+np.array(c, float)*k[..., None]
def relief(h, n, deep, wrap=False, soft=1.2):
    """`deep` is how far the lowest point lies under the surface, as a share of the picture's width"""
    h = np.clip(h, 0, 1); g = blur(np.pad(h, 8, mode='wrap' if wrap else 'edge'), soft)[8:-8, 8:-8]; p = np.pad(g, 1, mode='wrap' if wrap else 'edge'); H, W = h.shape
    gx = (p[1:-1, 2:]-p[1:-1, :-2])/2*W*deep; gy = (p[2:, 1:-1]-p[:-2, 1:-1])/2*H*deep; nn = np.dstack([-gx, gy, np.ones_like(g)]); nn /= np.linalg.norm(nn, axis=2, keepdims=True)
    save(np.dstack([nn[..., 0]*127+128, nn[..., 1]*127+128, g*255]), n)
N = 1024; y, x = np.mgrid[0:N, 0:N]; u = (x+.5)/N*2-1; v = (y+.5)/N*2-1; r = np.hypot(u, v); th = np.arctan2(v, u)
rim = lambda a=.93: 1-sm(r, a, 1.0)*.55                       # every slice rounds off a little at its skin

# Each picture is painted by its own process, all at once.
PARTS = ('tomato', 'carrot', 'eggplant', 'fish', 'cheese', 'carrot_skin', 'tomato_skin', 'eggplant_skin', 'onion_skin', 'fish_skin')
if len(sys.argv) < 3:
    if any([j.wait() for j in [subprocess.Popen([sys.executable, __file__, OUT, p]) for p in PARTS]]): sys.exit('painting failed')
    print('ok'); sys.exit()
PART = sys.argv[2]

# ---------------------------------------------------------------- tomato slice
if PART == 'tomato':
    WALL, PALE, DEEP = (232, 74, 50), (252, 150, 116), (150, 18, 8)
    P = 5; wob = .10*np.sin(2*th+.7)+.05*np.sin(3*th+2); cell = ((th+wob)/(2*math.pi)*P+.12) % 1-.5; size = 1+.10*np.sin(np.floor((th+wob)/(2*math.pi)*P+.12)*2.4)
    side = r*np.sin(math.pi/P)-.050-np.abs(cell)*2*math.pi/P*r; outer = .800+.018*np.sin(7*th)-r; inner = r-.265*size
    def smin(p, q, k): h = np.clip(.5+.5*(q-p)/k, 0, 1); return q*(1-h)+p*h-k*h*(1-h)
    sd = smin(smin(side, outer, .15), inner, .15); pit = sm(sd, -.012, .075)
    fib = noise(N, N, 40, 40, 3)*.5+noise(N, N, 110, 110, 4)*.5; rays = np.sin(th*46+6*noise(N, N, 9, 9, 6))*sm(r, .78, .84)
    a = np.ones((N, N, 3))*np.array(WALL, float); a = over(a, sm(r, .86, .62)*.42, PALE); a = a*(.93+.14*fib[..., None]); a = over(a, np.clip(rays, 0, 1)*.16, (255, 176, 140))
    a = over(a, np.exp(-((r-.872-.006*np.sin(23*th))/.011)**2)*(.35+.65*(np.sin(th*31) > .1))*.34, (255, 196, 150))                                   # the ring of veins just under the skin
    a = over(a, sm(sd, -.050, -.004)*(1-pit)*.7, (255, 168, 128))                                                                                         # pale lip where the wall ends
    gel = np.ones((N, N, 3))*np.array((196, 36, 12), float); gel = over(gel, sm(sd, .02, .16)*.75, (232, 82, 22)); gel = over(gel, sm(noise(N, N, 16, 16, 8), .45, .8)*.5, (214, 120, 26)); gel = over(gel, 1-sm(sd, 0, .06), DEEP); a = over(a, sm(sd, -.004, .022), (0, 0, 0))*1.0+gel*sm(sd, -.004, .022)[..., None]
    core = sm(.215+.03*np.cos(P*th+.6)-r, 0, .07); a = over(a, core*.8, (254, 178, 146)); a = over(a, sm(.10+.02*np.cos(3*th)-r, 0, .05)*.6, (255, 218, 190)); a = over(a, np.exp(-((r-.13)/.012)**2)*(np.sin(9*th) > .2)*.25, (240, 120, 90))
    h = np.ones((N, N))*.86+.022*(fib-.5)+.05*np.exp(-((r-.88)/.05)**2); h = h*(1-pit)+(.10+.16*sm(sd, .19, .0)+.05*noise(N, N, 24, 24, 9))*pit; h += core*.07

    # the seeds are not painted: the site places them inside the gel (src/kitchen/view/grain.ts)
    a = over(a, sm(r, .948, .972), (186, 20, 12)); a = over(a, np.exp(-((r-.94)/.012)**2)*.35, (255, 150, 116)); save(a, 'tomato_face'); relief(h*rim(.95), 'tomato_relief', .055)

# ---------------------------------------------------------------- carrot coin
if PART == 'carrot':
    star = .46+.035*np.cos(9*th+.5*np.sin(2*th)); g = noise(N, N, 60, 60, 17); a = np.ones((N, N, 3))*np.array((244, 106, 12), float); a = over(a, sm(r, .78, 1)*.8, (228, 78, 6)); a = a*(.98+.04*g[..., None])
    core = sm(star-r, -.012, .04); a = over(a, core*.85, (255, 156, 40)); a = over(a, np.exp(-((r-star)/.016)**2)*.6, (255, 196, 96)); ray = np.abs(np.sin(11*th/2+.4+.5*np.sin(3*th)))**12
    a = over(a, ray*sm(r, .10, .2)*(1-sm(r, star-.10, star))*.45, (255, 204, 104)); ray2 = np.abs(np.sin(23*th/2+.8*np.sin(5*th)))**14*sm(r, star+.03, star+.12)*(1-sm(r, .80, .92)); a = over(a, ray2*.22, (255, 158, 60)); a = over(a, sm(.09-r, 0, .06)*.5, (255, 212, 120)); a = over(a, sm(r, .965, .985), (214, 66, 6))
    h = .74+.10*core-.12*np.exp(-((r-star)/.020)**2)-.06*ray*core*sm(r, .08, .2)-.05*ray2+.03*(g-.5)-.16*sm(.075-r, 0, .05); save(a, 'carrot_face'); relief(h*rim(), 'carrot_relief', .026)

# ---------------------------------------------------------------- eggplant coin
if PART == 'eggplant':
    g = noise(N, N, 90, 90, 21); g2 = noise(N, N, 26, 26, 22); a = np.ones((N, N, 3))*np.array((232, 220, 168), float); a = over(a, sm(g2, .4, .8)*.35, (214, 202, 140)); a = a*(.94+.11*g[..., None]); a = over(a, np.exp(-((1-r-.070)/.030)**2)*.6, (178, 190, 104)); h = .74+.12*(g-.5)+.08*(g2-.5)
    for q in range(170):
        t = q*2.39996+random.uniform(-.16, .16); R = (.30+.44*((q % 56)/56)**.7+random.uniform(-.03, .03))*(1+.09*math.cos(3*t)); cx, cy, ro = math.cos(t)*R, math.sin(t)*R, t+random.uniform(-.4, .4); c, s = math.cos(ro), math.sin(ro)
        i0, i1, j0, j1 = [int(np.clip((w+1)/2*N, 0, N)) for w in (cx-.07, cx+.07, cy-.07, cy+.07)]; sl = np.s_[j0:j1, i0:i1]; X = (u[sl]-cx)*c+(v[sl]-cy)*s; Y = -(u[sl]-cx)*s+(v[sl]-cy)*c; hal = sm(np.hypot(X/.054, Y/.030), 1.1, .6); d = 1-np.hypot(X/.027, Y/.014); k = sm(d, -.08, .15)
        a[sl] = over(a[sl], hal*.55, (196, 168, 96)); a[sl] = over(a[sl], k, (138, 94, 44)); a[sl] = over(a[sl], k*sm(d, .3, .9)*.6, (190, 146, 84)); h[sl] = h[sl]*(1-hal*.45)+k*np.sqrt(np.clip(d, 0, 1))*.32
    a = over(a, sm(r, .940, .962), (72, 22, 108)); save(a, 'eggplant_face'); relief(h*rim(), 'eggplant_relief', .028)

# ---------------------------------------------------------------- fish steak: flakes of muscle around the bone
if PART == 'fish':
    g = noise(N, N, 70, 40, 15); a = np.ones((N, N, 3))*np.array((244, 146, 126), float); a = over(a, sm(g, .3, .8)*.6, (252, 186, 166)); w = np.hypot(u*1.02, (np.abs(v)-.46)*1.22)+.03*np.sin(6*th); fl = np.abs(np.sin(w*10.5)); gap = 1-sm(fl, 0, .26); a = over(a, gap*.72, (255, 236, 224))
    mid = np.exp(-(v/.022)**2)*sm(np.abs(u), .12, .2)*(1-sm(r, .80, .9)); a = over(a, mid*.8, (255, 232, 218)); bl = np.exp(-(v/(.05+.05*np.abs(u)))**2)*sm(np.abs(u), .12, .3)*(1-sm(r, .7, .95))*.5*(1-mid); a = over(a, bl, (186, 60, 56))
    a = over(a, sm(r, .875, .94), (250, 234, 224)); a = over(a, sm(r, .958, .975), (112, 136, 150)); b = sm(.150-r, 0, .02); a = over(a, b, (250, 240, 224)); a = over(a, sm(.062-r, 0, .02), (170, 74, 70)); h = .66-.30*gap*(1-b)-.28*mid+.10*(g-.5)+.16*sm(fl, .3, 1)*(1-b); h = h*(1-b)+b*(.95-.55*sm(.066-r, 0, .025)); save(a, 'fish_face'); relief(h*rim(.9), 'fish_relief', .034)

# ---------------------------------------------------------------- cheese, repeats at its edges: small eyes in a smooth paste
if PART == 'cheese':
    g = noise(N, N, 12, 12, 8, True); g2 = noise(N, N, 80, 80, 9, True); a = np.ones((N, N, 3))*np.array((248, 196, 70), float); a = over(a, sm(g, .3, .8)*.6, (253, 214, 108)); a = a*(.975+.04*g2[..., None]); h = .90+.05*(g-.5)+.04*(g2-.5); done = []
    for rr_ in [.050, .040, .034, .030]+[random.uniform(.010, .024) for _ in range(34)]:
        for _ in range(200):
            cx, cy = random.random(), random.random(); near = lambda q: math.hypot((cx-q[0]+.5) % 1-.5, (cy-q[1]+.5) % 1-.5)
            if all(near(q) > (rr_+q[2])*1.25 for q in done): done.append((cx, cy, rr_)); break
    for cx, cy, q in done:
        d = np.hypot(((x+.5)/N-cx+.5) % 1-.5, (((y+.5)/N-cy+.5) % 1-.5)*1.12)/q; k = np.sqrt(np.clip(1-d*d, 0, 1)); h = h-k*min(1, q/.040)*.85*(d < 1); a = over(a, sm(d, 1.02, .55)*.55, (222, 150, 36)); a = over(a, np.exp(-((d-1.06)/.09)**2)*.35, (255, 232, 150))
    save(a, 'cheese_face'); relief(h, 'cheese_relief', .042, True)

# ---------------------------------------------------------------- skins (left to right along the food, top to bottom around it)
W, H = 1024, 1024; yy, xx = np.mgrid[0:H, 0:W]; X = (xx+.5)/W; Y = (yy+.5)/H
def across(n, seed, lo, hi, thin, long):      # short fine lines running around the food
    im = Image.new('F', (W*2, H*2), 0); d = ImageDraw.Draw(im); rr = random.Random(seed)
    for _ in range(n):
        cx = rr.uniform(lo, hi)*W*2; cy = rr.random()*H*2; L = rr.uniform(*long)*H*2; wd = rr.uniform(*thin); bow = rr.uniform(-9, 9); amp = rr.uniform(.4, 1)
        for off in (-H*2, 0, H*2): d.line([(cx+bow*(t*t), cy+t*L/2+off) for t in np.linspace(-1, 1, 12)], fill=amp, width=max(1, round(wd)))
    return blur(np.asarray(im.resize((W, H), Image.BOX)), .9)
# carrot: deep even orange, a soft, slightly darker line in every groove with a light lower lip, a few short nicks between them, green at the crown
if PART == 'carrot_skin':
    g = noise(W, H, 6, 12, 31, True); g2 = noise(W, H, 90, 60, 32, True); rr = random.Random(5); line = np.zeros((H, W)); lip = np.zeros((H, W))
    def mark(cx, cy, long, wide, k):       # a line around the carrot, thin at both ends
        global line, lip
        dy = (Y-cy+.5) % 1-.5; e = np.clip(1-(dy/long)**2, 0, 1); x_ = X-cx-.0035*np.sin(dy*15+cy*40); w = wide*(.25+.75*e**.5); line = np.maximum(line, np.exp(-(x_/w)**2)*sm(e, 0, .25)*k); lip = np.maximum(lip, np.exp(-((x_+w*2.0)/(w*1.2))**2)*sm(e, 0, .3)*k)
    for c in CREASES:
        p = rr.random()
        for q in range(2): mark(c, p+q*.5+rr.uniform(-.04, .04), rr.uniform(.20, .27), rr.uniform(.0036, .0050), rr.uniform(.8, 1))
    for q in range(34): mark(rr.uniform(.10, .94), rr.random(), rr.uniform(.025, .07), rr.uniform(.0018, .0028), rr.uniform(.35, .7))
    a = np.ones((H, W, 3))*np.array((236, 72, 4), float); a = over(a, sm(g, .3, .8)*.30, (246, 92, 8)); a = over(a, sm(X, .30, .02)*.35, (246, 116, 24)); a = a*(.99+.02*g2[..., None]); a = over(a, lip*.16, (255, 142, 52)); a = over(a, line*.36, (190, 50, 4)); a = over(a, sm(X, .945, .985)*.55, (176, 92, 14)); a = over(a, sm(X, .985, .998)*.8, (112, 122, 34))
    save(a, 'carrot_skin'); relief(.75-.17*line+.05*lip+.02*(g2-.5)+.05*(g-.5), 'carrot_skin_relief', .010, True, 1.4)
# tomato: the skin runs from the flower end (left) to the stem (right)
if PART == 'tomato_skin':
    g = noise(W, H, 6, 24, 41, True); st = noise(W, H, 4, 150, 42, True); a = np.ones((H, W, 3))*np.array((206, 28, 14), float); a = over(a, sm(g, .35, .85)*.45, (226, 48, 20)); a = over(a, sm(st, .55, .85)*sm(X, .55, .92)*.35, (240, 96, 36)); a = over(a, sm(X, .86, .975)*.55, (214, 112, 30)); a = over(a, sm(X, .955, .985)*.6, (150, 130, 40)); a = over(a, sm(X, .035, .012)*.8, (120, 60, 26)); f = np.zeros((H, W))
    for _ in range(1500):
        cx, cy = random.random()*W, random.random()*H; q = random.uniform(.8, 1.7); i, j = int(cx), int(cy); sl = np.s_[max(0, j-4):j+5, max(0, i-4):i+5]; f[sl] = np.maximum(f[sl], np.exp(-((xx[sl]-cx)**2*1.0+(yy[sl]-cy)**2)/q**2)*random.uniform(.3, 1))
    a = over(a, f*.42, (252, 150, 84)); save(a, 'tomato_skin')
# eggplant: near black purple with long soft streaks, paler where the cap shaded it
if PART == 'eggplant_skin':
    g = noise(W, H, 5, 90, 51, True); g2 = noise(W, H, 14, 200, 52, True); a = np.ones((H, W, 3))*np.array((58, 20, 92), float); a = over(a, sm(g, .45, .85)*.30, (84, 32, 124)); a = over(a, sm(g2, .6, .9)*.16, (112, 56, 150)); a = over(a, sm(g, .45, .1)*.25, (38, 12, 64)); a = over(a, sm(X, .20, .06)*(.55+.45*g2)*.75, (168, 120, 176)); a = over(a, sm(X, .985, .998)*.5, (110, 74, 60)); save(a, 'eggplant_skin')
# green onion: fine veins along the stalk, used as light and shade over its own colours
if PART == 'onion_skin':
    g = noise(W, H, 5, 64, 61, True); g2 = noise(W, H, 9, 150, 62, True); a = 232+34*(g-.5)+30*(g2-.5); save(np.dstack([a, a+2, a-4]), 'onion_skin'); relief(.6+.35*(g-.5)+.35*(g2-.5), 'onion_skin_relief', .010, True, .8)
# fish: overlapping scales, a raised gill cover and a ridge along the side
if PART == 'fish_skin':
    W, H = 1536, 512; yy, xx = np.mgrid[0:H, 0:W]; X = (xx+.5)/W; Y = (yy+.5)/H; S = 15.0; best = np.zeros((H, W))
    for k in (0, 1):       # two sets of rows, each scale a small dome that slips under the next
        row = np.floor(yy/(S*1.24)+k*.5); cy = (row-k*.5+.5)*S*1.24; cx = (np.floor(xx/S)+.5)*S+(k*S*.5) % S; dx = (xx-cx+S*.5) % S-S*.5; d = np.hypot(dx/(S*.62), (yy-cy)/(S*.74)); best = np.maximum(best, np.sqrt(np.clip(1-d*d, 0, 1))*(.65+.35*(dx/S+.5)))
    gx = .235+.028*np.sin(np.clip((Y-.16)/.7, 0, 1)*math.pi); gill = sm(X, gx+.012, gx-.004); body = sm(X, .25, .30)*(1-sm(X, .93, .97)); h = .40+.42*best*body+.34*gill*sm(np.abs(Y-.5), .5, .3)-.35*np.exp(-((X-gx-.006)/.005)**2)*sm(np.abs(Y-.5), .42, .3)+.10*np.exp(-((Y-.43-.03*np.sin(X*5))/.02)**2)*body
    relief(h, 'fish_skin_relief', .010, False, .9)
