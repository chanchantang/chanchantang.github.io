"""Sews the name onto the towel, stitch by stitch: colour with its outline (name.png) and height (name_h.png).  usage: name.py <texdir>, after art/letters.mjs"""
import json, sys, numpy as np
from PIL import Image, ImageFilter
T = sys.argv[1]; L = json.load(open(f'{T}/letters.json'))
CAP, PAD = 360, 120; U = CAP/1.9      # height of a capital and the cloth around the letters, in pixels. scene.py places the picture by these
WIDE = 1.24      # letters further apart and rounder than on paper, so the yarn has room
W, H = int(L['width']*U*WIDE)+2*PAD, CAP+2*PAD; rng = np.random.default_rng(11)
blur = lambda a, r: np.asarray(Image.fromarray((a*255).clip(0, 255).astype('u1')).filter(ImageFilter.GaussianBlur(r)))/255.
col = np.zeros((H, W, 3)); top = np.zeros((H, W)); cover = np.zeros((H, W)); BLUE = np.array((31, 70, 172.))
def stitch(a, b, r, tone, lift=1.):
    """one pull of yarn from a to b: round, twisted, and diving into the cloth at both ends"""
    a, b = np.array(a), np.array(b); d = b-a; n = np.hypot(*d); d = d/n; x0, y0 = np.floor(np.minimum(a, b)-r-3).astype(int); x1, y1 = np.ceil(np.maximum(a, b)+r+3).astype(int); x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, W), min(y1, H)
    y, x = np.mgrid[y0:y1, x0:x1]; s = (x-a[0])*d[0]+(y-a[1])*d[1]; v = -(x-a[0])*d[1]+(y-a[1])*d[0]; bow = .10*r*np.sin(np.clip(s/n, 0, 1)*np.pi); v = v-bow
    e = np.clip(np.minimum(s, n-s)/(r*1.5), 0, 1); w = r*(.62+.38*np.sqrt(e)); over = np.maximum(-s, s-n).clip(0); q = np.hypot(v/w, over/(r*.55)); m = np.clip((1-q)*w/1.3, 0, 1)
    twist = .5+.5*np.sin((s*1.0+v*1.5)/(r*.30)); z = np.sqrt(np.clip(1-q**2, 0, 1))*(.35+.65*np.sqrt(e))*lift; h = z*(.90+.10*twist)
    c = BLUE*(tone*(.60+.34*z+.12*twist*z))[..., None]; M = m[..., None]; col[y0:y1, x0:x1] = col[y0:y1, x0:x1]*(1-M)+c*M; cover[y0:y1, x0:x1] = np.maximum(cover[y0:y1, x0:x1], m); top[y0:y1, x0:x1] = top[y0:y1, x0:x1]*(1-m)+h*m
for line in L['strokes']:
    p = np.array(line)*(U*WIDE, -U)+(PAD, PAD+CAP); seg = np.hypot(*np.diff(p, axis=0).T); at = np.r_[0, np.cumsum(seg)]; n = at[-1]; P = lambda s: np.array([np.interp(s, at, p[:, 0]), np.interp(s, at, p[:, 1])])
    k = max(1, round(n/78)); e = np.linspace(0, n, k+1)+np.r_[0, rng.uniform(-6, 6, k-1), 0]      # separate stitches, none quite as long as the next
    for i in range(k): stitch(P(e[i]+3)+rng.uniform(-2, 2, 2), P(e[i+1]-3)+rng.uniform(-2, 2, 2), 30+rng.uniform(-2, 2), rng.uniform(.88, 1.14))
# the cloth: darker beside the yarn on the side away from the sun, and pulled in a little all round
sh = np.roll(np.roll(blur(cover, 7), 9, 0), 9, 1)*(1-cover); near = blur(cover, 20)*(1-cover); a = np.clip(cover+sh*.50+near*.10, 0, 1); rest = np.maximum(a-cover, 0)
c = (col*cover[..., None]+np.array((84, 88, 104.))*rest[..., None])/np.maximum(a, 1e-3)[..., None]; Image.fromarray(np.dstack([c, a*255]).clip(0, 255).astype('u1'), 'RGBA').save(f'{T}/name.png')
h = .30-.16*blur(cover, 12)+.66*top*cover; Image.fromarray((h*65535).clip(0, 65535).astype('u2')).save(f'{T}/name_h.png'); print('name', W, H, 'wide', round(L['width']*U*WIDE))
