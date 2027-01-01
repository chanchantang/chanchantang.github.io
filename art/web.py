"""Turns renders and painted textures into the small files the website loads.  usage: web.py <renders> <textures> <public/kitchen>"""
import gzip
import sys, os, math, shutil, numpy as np
from PIL import Image, ImageFilter
R, T, OUT = sys.argv[1:4]; ONLY = sys.argv[4:]      # name pictures to make only those; os.makedirs(OUT, exist_ok=True)
from concurrent.futures import ThreadPoolExecutor
pool = ThreadPoolExecutor(6); jobs = []
def webp(im, n, q=82, size=None):
    if ONLY and n not in ONLY: return
    im.load(); jobs.append(pool.submit(write, im, n, q, size))
def write(im, n, q, size):
    if size: im = im.resize(size, Image.LANCZOS)
    im.save(f'{OUT}/{n}.webp', quality=q, method=6); print(f'{n}.webp', im.size, os.path.getsize(f'{OUT}/{n}.webp')//1024, 'KB')
# backdrops, two sizes each
for n, big, small in (('desktop', (3600, 2850), (2160, 1710)), ('portrait', (2100, 2800), (1320, 1760))):
    s = '_p' if n == 'portrait' else ''
    for k in ('sun', 'shade'):
        im = Image.open(f'{R}/plate_{k}{s}.png').convert('RGB'); q = 80 if k == 'sun' else 72; webp(im, f'{n}-{k}', q, big if k == 'sun' else tuple(int(v*.6) for v in big)); webp(im, f'{n}-{k}-small', q, small if k == 'sun' else tuple(int(v*.7) for v in small))
webp(Image.open(f'{R}/strip.png').convert('RGB'), 'strip', 84)
webp(Image.open(f'{R}/gobo.png').convert('L').convert('RGB'), 'window-light', 70, (650, 550))
# colour treatment, 33 x 33 x 33, red fastest
a = np.asarray(Image.open(f'{R}/lut.png').convert('RGB')); n = 33; a = a[::-1]      # row 0 = darkest green
out = np.zeros((n, n, n, 3), 'u1')
for b in range(n): out[b] = a[:, b*n:(b+1)*n]
open(f'{OUT}/look.pack', 'wb').write(gzip.compress(out.tobytes(), 9, mtime=0))
# food
for src, name, size in (('tomato_face', 'tomato-inside', 768), ('eggplant_face', 'eggplant-inside', 512), ('carrot_face', 'carrot-inside', 512), ('fish_face', 'fish-inside', 512), ('cheese_face', 'cheese', 512), ('fish_skin', 'fish-skin', (1536, 512)),
                        ('carrot_skin', 'carrot-skin', 768), ('tomato_skin', 'tomato-skin', 768), ('eggplant_skin', 'eggplant-skin', 512), ('onion_skin', 'onion-skin', 256)): webp(Image.open(f'{T}/{src}.png').convert('RGB'), name, 84, size if isinstance(size, tuple) else (size, size))
# slopes and heights (see art/skins.py)
for src, size in (('tomato_relief', 512), ('eggplant_relief', 384), ('carrot_relief', 384), ('fish_relief', 384), ('cheese_relief', 384), ('carrot_skin_relief', 384), ('onion_skin_relief', 256), ('fish_skin_relief', (1024, 344))): webp(Image.open(f'{T}/{src}.png').convert('RGB'), src.replace('_', '-'), 84, size if isinstance(size, tuple) else (size, size))
# green onion ring: hollow middle, paler toward the inside
N = 256; y, x = np.mgrid[0:N, 0:N]; r = np.hypot((x+.5)/N-.5, (y+.5)/N-.5)*2; sm = lambda v, a, b: (lambda t: t*t*(3-2*t))(np.clip((v-a)/(b-a), 0, 1))
c = np.array((236, 246, 206.))*(1-sm(r, .80, .98))[..., None]+np.array((150, 200, 84.))*sm(r, .80, .98)[..., None]; line = np.exp(-((r-.78)/.03)**2)*.35; c = c*(1-line[..., None])+np.array((190, 220, 130.))*line[..., None]
for q, k in ((.86, .5), (.72, .6)): line = np.exp(-((r-q)/.014)**2)*k; c = c*(1-line[..., None])+np.array((128, 176, 74.))*line[..., None]      # layers
h = .35+.65*np.sqrt(np.clip(np.abs(np.sin((r-.58)/.14*math.pi)), 0, 1)); gy_, gx_ = np.gradient(h*.030, 1/N, 1/N); nrm = np.dstack([-gx_, gy_, np.ones_like(h)]); nrm /= np.linalg.norm(nrm, axis=2, keepdims=True); webp(Image.fromarray(np.dstack([nrm[..., :2]*127+128, h*255]).clip(0, 255).astype('u1')), 'onion-relief', 84)
im = Image.fromarray(np.dstack([c, sm(r, .56, .60)*255]).clip(0, 255).astype('u1'), 'RGBA'); im.save(f'{OUT}/onion-inside.webp', lossless=True)
# hammered blade: colour (pale edge, darker body) and dents
W, H = 256, 896; L = (1.15, 4.3); rng = np.random.default_rng(4); y, x = np.mgrid[0:H, 0:W]; X = x/W*L[0]; Y = y/H*L[1]; gx, gy = np.meshgrid(np.arange(-1, 8), np.arange(-1, 23)); P = np.stack([(gx+rng.random(gx.shape))/4.6, (gy+rng.random(gy.shape))/4.6], -1).reshape(-1, 2)
d = np.sort(np.stack([np.hypot(X-p[0], Y-p[1]) for p in P]), 0); h = d[0]*4.6; h = h-np.maximum(0, .16-(d[1]-d[0])*4.6)*.6
nz = np.asarray(Image.fromarray((rng.random((14, 5))*255).astype('u1')).resize((W, H), Image.BICUBIC))/255.; m = sm(X+.22*nz, .50, .56); h = h*m
h = np.asarray(Image.fromarray((np.clip(h, 0, 1.5)/1.5*65535).astype('i4')).convert('F').resize((W//6, H//6), Image.BOX).resize((W, H), Image.BICUBIC))/65535*1.5
gy_, gx_ = np.gradient(h*.05*.16, L[1]/H, L[0]/W)      # soft hammering on the upper half
# a flat mirror shows one colour, so the sides are ground slightly hollow: light runs across them in broad bands as the knife turns. The edge has its own bright bevel.
hollow = np.interp(X, [0, .11, .135, .16, .52, 1.15], [-.34, -.30, -.05, .20, -.02, -.22]); sweep = .07*np.sin(Y/L[1]*math.pi*1.5)
nrm = np.dstack([-gx_+hollow+sweep*.6, -gy_+sweep, np.ones_like(h)]); nrm /= np.linalg.norm(nrm, axis=2, keepdims=True); Image.fromarray(((nrm*.5+.5)*255).clip(0, 255).astype('u1')).save(f'{OUT}/blade-dents.webp', lossless=True) if not ONLY or 'blade-dents' in ONLY else None
e, b = np.array((252, 253, 254.)), np.array((222, 229, 236.)); webp(Image.fromarray((e*(1-m[..., None])+b*m[..., None]).astype('u1')), 'blade', 86)
def soft_shadow(im):
    """the shadow sheet renders nearly black; on white enamel it should be a light, cool grey"""
    p = np.asarray(im).astype(float); w = 1-sm(p[..., :3].max(2), 14, 60); w = np.asarray(Image.fromarray((w*255).astype('u1')).filter(ImageFilter.GaussianBlur(1)))/255.*(p[..., :3].max(2) < 60)
    p[..., 3] *= 1-.70*w; p[..., :3] = p[..., :3]*(1-w[..., None])+np.array((52, 66, 84.))*w[..., None]; return Image.fromarray(p.clip(0, 255).astype('u1'), 'RGBA')
# window corners and small coin, trimmed so they can be placed in CSS
for g in ('tomato', 'eggplant', 'carrot', 'cheese', 'scallion', 'fish'):
    im = soft_shadow(Image.open(f'{R}/garnish_{g}.png').convert('RGBA')); box = im.getchannel('A').point(lambda v: 255 if v > 6 else 0).getbbox(); webp(im.crop(box), f'garnish-{g}', 84, tuple(int(v*.62) for v in (box[2]-box[0], box[3]-box[1])))
for j in jobs: j.result()
print('total', sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT))//1024, 'KB')
