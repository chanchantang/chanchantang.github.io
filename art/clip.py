"""Assembles the motion clip: a faint ring travels out from each board hit, then mp4 + animated webp, and four stills.
usage: clip.py <renderdir> <outdir> <motion.npz>     The downward thump itself is in the render (camera and props), so there is no sideways shake here."""
import sys, glob, math, cv2, numpy as np
from PIL import Image
R, OUT = sys.argv[1], sys.argv[2]; F = sorted(glob.glob(R+'/motion_[0-9]*.png')); D = np.load(sys.argv[3], allow_pickle=True); fps = int(D['fps']); im = [cv2.imread(f) for f in F]; h, w = im[0].shape[:2]
gx, gy = np.meshgrid(np.arange(w, dtype='f4'), np.arange(h, dtype='f4')); U = w/16
def ripple(a, t):
    mx, my = gx.copy(), gy.copy(); hit = False
    for (ti, px, py, amp, kn, heat) in D['imp']:
        s = t-ti
        if 0 <= s < .42:
            hit = True; dx, dy = gx-(px+8)*U, gy-(5-py)*U; r = np.sqrt(dx*dx+dy*dy)+1e-3; rr = r/U; q = rr-s*30; k = (.25+2.6*heat)*w/960*(1 if kn else .5)*math.exp(-s/.16)*np.exp(-(q/.75)**2)*np.sin(q*3.2)*np.minimum(1, rr/.8); mx += k*dx/r; my += k*dy/r
    return cv2.remap(a, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE) if hit else a
vw = cv2.VideoWriter(OUT+'/fish-motion.mp4', cv2.VideoWriter_fourcc(*'mp4v'), fps, (w, h)); P = []
for i, a in enumerate(im): a = ripple(a, i/fps); vw.write(a); P.append(Image.fromarray(a[:, :, ::-1]))
vw.release(); P[0].save(OUT+'/fish-motion.webp', save_all=True, append_images=P[1:], duration=[33, 33, 34]*(len(P)//3)+[33]*(len(P) % 3), loop=0, quality=72, method=3)
for k, i in enumerate((224, 231, 238, 250)):      # stills for the 'spam the knife' panel
    x0, y0 = int(w*.15), int(h*.10); cv2.imwrite(f'{OUT}/spam_{k+1}.jpg', im[i][y0:y0+int(h*.60), x0:x0+int(h*.60*237/162)], [cv2.IMWRITE_JPEG_QUALITY, 93])
