"""Paints counter tile, board wood and linen maps for the mockup scene. Design-only."""
import sys, numpy as np
from PIL import Image, ImageFilter
OUT = sys.argv[1]
def noise(w, h, sx, sy, seed):
    r = np.random.default_rng(seed)
    a = Image.fromarray((r.random((max(3, int(h/sy)), max(3, int(w/sx))))*65535).astype('uint16').astype('int32'), 'I').convert('F').resize((w, h), Image.BICUBIC)
    return np.asarray(a)/65535
sm = lambda x, a, b: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))
def rgb(a, n): Image.fromarray(np.clip(a, 0, 255).astype('uint8')).save(f'{OUT}/{n}.png')
def gray16(a, n): Image.fromarray((np.clip(a, 0, 1)*65535).astype('uint16')).save(f'{OUT}/{n}.png')
def mix(a, b, t): return a*(1-t[..., None])+np.array(b, float)*t[..., None]
# --- glazed tile, covers 20 x 20 units, 12 tiles across
N = 4096; T = 12; y, x = np.mgrid[0:N, 0:N]/N*T
wx = x+(noise(N, N, 200, 200, 1)-.5)*.022; wy = y+(noise(N, N, 200, 200, 2)-.5)*.022
ix, iy = np.floor(wx).astype(int) % T, np.floor(wy).astype(int) % T; fx, fy = wx % 1, wy % 1
e = np.minimum(np.minimum(fx, 1-fx), np.minimum(fy, 1-fy))
R = np.random.default_rng(5); pick = R.random((T, T)); tx, ty = R.normal(0, .5, (T, T)), R.normal(0, .5, (T, T)); g = pick[iy, ix]
base = mix(np.ones((N, N, 3))*np.array((38, 122, 116.)), (76, 158, 146), g); pool = noise(N, N, 90, 90, 4)
base = mix(base, (22, 92, 92), sm(pool, .5, 1)*.35); base = mix(base, (120, 190, 174), (1-sm(e, .022, .075))*.45)
grout = 1-sm(e, .010, .022); base = mix(base, (206, 200, 184), grout); rgb(base, 'tile_col')
h = .5+(fx-.5)*tx[iy, ix]*.16+(fy-.5)*ty[iy, ix]*.16+(noise(N, N, 130, 130, 6)-.5)*.10
h = h*(sm(e, .008, .06)*.45+.55); gray16(h, 'tile_h'); gray16(grout, 'tile_grout')
# --- hinoki board 11.2 x 7.2, four planks
W, H = 4096, 2640; y, x = np.mgrid[0:H, 0:W]; P = 4; py = y/H*P; p = np.floor(py).astype(int).clip(0, P-1); f = py-p
out = np.zeros((H, W, 3)); hh = np.zeros((H, W))
for k in range(P):
    m = p == k; warp = noise(W, H, 900, 170, 30+k)*5+noise(W, H, 300, 60, 40+k)*.7
    kn = np.exp(-(((x/W-[.2, .82, .4, .66][k])/.05)**2+((f-[.4, .55, .35, .6][k])/.24)**2))*2.6
    ring = (f*[7, 9, 6, 8][k]+warp+kn) % 1; late = sm(ring, .45, .93)*(1-sm(ring, .93, 1)); fine = noise(W, H, 260, 3, 50+k)
    c = np.ones((H, W, 3))*np.array([(233, 188, 126), (226, 176, 112), (237, 195, 135), (229, 181, 117)][k], float)
    c = mix(c, (190, 134, 78), late*.55); c = c*(.93+.14*fine)[..., None]; out[m] = c[m]; hh[m] = (.6-.25*late+.12*fine)[m]
s = np.exp(-((np.minimum(f, 1-f)*H/P)/2.0)**2)*((py > .3) & (py < P-.3)); out = mix(out, (138, 92, 52), s*.75)
damp = sm(noise(W, H, 700, 600, 70), .58, .9)*.10; out = out*(1-damp)[..., None]
rgb(out, 'wood_col'); gray16(hh, 'wood_h')
# --- linen
N = 1536; y, x = np.mgrid[0:N, 0:N]; weave = .93+.05*np.sin(x*1.05)+.05*np.sin(y*1.05); c = np.ones((N, N, 3))*np.array((240, 236, 226.))
v = y/N; band = np.zeros((N, N))
for a, b in ((.10, .125), (.145, .215), (.235, .26), (.74, .765), (.785, .855), (.875, .90)): band = np.maximum(band, ((v > a) & (v < b))*1.)
c = mix(c, (34, 72, 168), band*.92)*weave[..., None]; rgb(c, 'linen')
