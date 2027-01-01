"""Simulates the motion study. Design-only: it exists to agree on how things should feel, it is not game code.
usage: physics.py <bodies.npz from motion.py> <out.npz>      Units: 1 = about 3.6 cm of board. Penalty contacts, Coulomb friction, soft-body fish."""
import sys, math, numpy as np
B = np.load(sys.argv[1], allow_pickle=True); rng = np.random.default_rng(5); rad = math.radians
FPS, RATE, LEN, GR = 30, 2400, 10.6, 120.; dt = 1/RATE; names = [str(n) for n in B['names']]
SLICE = [.80, 1.32, 1.84, 2.36, 2.88]; CUTS = [(t, 'egg') for t in SLICE]+[(3.85, 'tail'), (4.95, 'mid'), (6.35, 'head')]+[(7.35+.19*i, w) for i, w in enumerate(('mid', 'tail', 'mid', 'head', 'mid', 'tail', 'mid', 'head'))]
HEAT = []; _l = 0.      # 0 for cuts more than about half a second apart, climbing to 1 over five or six quick ones
for _i, (_t, _) in enumerate(CUTS): _l = 0. if not _i else (_l+1)*math.exp(-(_t-CUTS[_i-1][0])/.25); HEAT.append(min(1., max(0., (_l-.25)/.60)))
sst = lambda x, a, b: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1)); norm = lambda v: v/(np.linalg.norm(v, axis=-1, keepdims=True)+1e-9)
# ---------------- rigid bodies
class Body: pass
def fps(P, n):
    P = P[rng.permutation(len(P))[:1500]]; idx = [int(np.argmax(np.linalg.norm(P-P.mean(0), axis=1)))]; d = np.linalg.norm(P-P[idx[0]], axis=1)
    while len(idx) < min(n, len(P)): i = int(np.argmax(d)); idx.append(i); d = np.minimum(d, np.linalg.norm(P-P[i], axis=1))
    return P[idx]
def rod(P, rmax=9, inset=.8):
    c = P.mean(0); u, s, vt = np.linalg.svd(P-c, full_matrices=False); a = vt[0]; t = (P-c)@a; lo, hi = t.min(), t.max(); S = []; x = lo
    while x < hi:
        m = np.abs(t-x) < .12
        if m.sum() > 4:
            Q = P[m]; q = (Q.max(0)+Q.min(0))/2; q = q+a*(x-(q-c)@a); r = min(rmax, np.percentile(np.linalg.norm((Q-q)-np.outer((Q-q)@a, a), axis=1), 50)); xx = np.clip(x, lo+r*inset, max(lo+r*inset, hi-r*inset)); S.append((*(q+a*(xx-x)), r))
        x += max(.12, .55*(S[-1][3] if S else .2))
    return np.array(S)
MASS = dict(tomato=1.7, cheese=2.0, carrot=.8, egg=1.5); bodies = []
for i, n in enumerate(names):
    b = Body(); b.name = n; P = B[f'pts{i}']; M = B[f'M{i}']; b.com0 = (P.max(0)+P.min(0))/2 if not n.startswith('cheese') else P.mean(0); b.on = n[:2] != 'P_' and n[:2] != 'R_' or n == 'R_0'
    if n == 'tomato': S = np.array([[*b.com0, .88]])
    elif n == 'cheese': S = np.array([(*(M@np.array([x, y, z, 1]))[:3], .2) for x in np.arange(-1.0, 1.1, .42) for z in (.24, .72) for y in np.arange(-1.2, 1.21, .4) if abs(y) < (x+1.75)*math.tan(rad(23))-.2])
    elif n[:2] == 'P_' and n != 'P_1':
        q = P.mean(0); ax = norm(M[:3, 0]); r = np.percentile(np.linalg.norm(P-q, axis=1), 90); e1 = norm(np.cross(ax, [0, 0, 1.])); e2 = np.cross(ax, e1); S = np.array([[*(q+e1*a+e2*c), .085] for a in np.arange(-.6, .61, .17) for c in np.arange(-.6, .61, .17) if math.hypot(a, c) < r-.07])
    else: S = rod(P, .16 if n.startswith('scal') else 9, .55 if n[:2] in ('R_', 'P_') else .8)
    b.pts = fps(P, 60 if n.startswith('scal') else 150)-b.com0; b.sph = S[:, :3]-b.com0; b.rad = S[:, 3]
    e = P.max(0)-P.min(0); b.m = MASS.get(n, .28 if n.startswith('scal') else 1.5 if n[:2] == 'R_' else .32); Sg = np.cov(b.pts.T); b.I0 = b.m*(np.trace(Sg)*np.eye(3)-Sg)*.72+np.eye(3)*b.m*.004
    b.x = b.com0.copy(); b.v = np.zeros(3); b.R = np.eye(3); b.w = np.zeros(3); b.cuts = 0; bodies.append(b)
NB = len(bodies); m = np.array([b.m for b in bodies]); I0i = np.array([np.linalg.inv(b.I0) for b in bodies]); X = np.array([b.x for b in bodies]); V = np.zeros((NB, 3)); W = np.zeros((NB, 3)); R = np.array([np.eye(3)]*NB); ON = np.array([b.on for b in bodies])
PT = np.concatenate([b.pts for b in bodies]); PB = np.concatenate([[i]*len(b.pts) for i, b in enumerate(bodies)]); SP = np.concatenate([b.sph for b in bodies]); SB = np.concatenate([[i]*len(b.sph) for i, b in enumerate(bodies)]); SR = np.concatenate([b.rad for b in bodies]); nS = len(SP)
ix = {n: i for i, n in enumerate(names)}; extra = np.zeros(NB); fresh = np.full(NB, -9.); isR = np.array([n[:2] == 'R_' for n in names])
# ---------------- the fish: cross-sections of four particles, pulled toward a pose that keeps changing
FS = .88; XU = lambda u: (u-.46)*4.7
UP = [(0, .02), (.05, .20), (.15, .44), (.3, .66), (.45, .70), (.65, .54), (.85, .24), (.95, .12), (1, .13)]; LO = [(0, -.03), (.05, -.20), (.15, -.42), (.3, -.60), (.45, -.62), (.65, -.46), (.85, -.19), (.95, -.11), (1, -.12)]
ip = lambda T, u: np.interp(u, [a for a, _ in T], [b for _, b in T]); us = np.array([.02, .10, .20, .30, .41, .52, .63, .74, .85, .96]); sx = np.r_[XU(us), XU(1)+.42, XU(1)+.95]; up_ = np.r_[ip(UP, us), .42, .74]; lo_ = np.r_[ip(LO, us), -.40, -.72]
hh = (up_-lo_)/2; th = np.r_[hh[:10]*np.where(us < .8, .60, .60-.32*(us-.8)/.2), .05, .04]; rr = np.minimum(hh*.55, np.maximum(.05, th*.62)); nK = len(sx)
FY = np.stack([up_-rr, lo_+rr, (up_+lo_)/2, (up_+lo_)/2], 1); tz = np.maximum(.02, th-rr); FZ = np.stack([0*rr, 0*rr, tz, -tz], 1); FRr = (np.repeat(rr[:, None], 4, 1)*FS).ravel(); fm = np.repeat((hh*th*np.gradient(sx))[:, None], 4, 1).ravel(); fm = np.maximum(fm, .012*fm.max()); fm = fm/fm.sum()*1.25; FX = np.repeat(sx, 4)
TAILM = lambda x: sst(x, -.1, 1.7); HEADM = lambda x: -sst(-x, -.6, 1.75); FOLDM = lambda x: -np.tanh(x/.62)
fine = np.linspace(-2.6, 3.7, 127)
def frame(md):
    """centre line and local axes of the fish for bend values md, sampled finely then at the sections"""
    yaw = md['H']*HEADM(fine)+md['T']*TAILM(fine)+md['F']*FOLDM(fine)+md['S']*np.sin(1.5*fine-md['ph']); pit = md['C']*np.tanh(fine/1.3)+md['TP']*TAILM(fine)-md['HP']*(-HEADM(fine)); tw = md['W']*np.sin(fine*.8+.4)
    T = np.stack([np.cos(pit)*np.cos(yaw), np.cos(pit)*np.sin(yaw), np.sin(pit)], 1); c = np.cumsum(T, 0)*(fine[1]-fine[0]); Bq = np.stack([-np.sin(yaw), np.cos(yaw), 0*yaw], 1); U = np.cross(T, Bq); cs, sn = np.cos(tw)[:, None], np.sin(tw)[:, None]; return c, Bq*cs+U*sn, U*cs-Bq*sn
def rest(md):
    c, Bq, U = frame(md); g = lambda A: np.stack([np.interp(sx, fine, A[:, k]) for k in range(3)], 1); c, Bq, U = g(c), norm(g(Bq)), norm(g(U)); return ((c[:, None]+Bq[:, None]*FY[..., None]+U[:, None]*FZ[..., None])*FS).reshape(-1, 3)
md = dict(H=0., T=.05, F=0., S=.03, ph=0., C=0., TP=0., HP=0., W=0.); mv = dict.fromkeys(md, 0.); tgt = {}; q = rest(md); a = rad(5); Rz = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]]); fx = (q-(q*fm[:, None]).sum(0)/fm.sum())@Rz.T+np.array([-2.85, 1.75, 0]); fx[:, 2] += -(fx[:, 2]-FRr).min(); fv = np.zeros_like(fx)
def polar(A): U, s, Vt = np.linalg.svd(A); D = np.diag([1, 1, np.sign(np.linalg.det(U@Vt))]); return U@D@Vt
# ---------------- water
drops = []      # pos vel r age landed
def spray(p, v, n, spread, up, big=1):
    for _ in range(n):
        d = rng.normal(size=3)*spread; d[2] = abs(d[2])*.8+up*rng.uniform(.4, 1.2); drops.append([p+rng.normal(size=3)*.12+[0, 0, .15], v*rng.uniform(.4, .9)+d, float(np.clip(rng.normal(.056, .022), .022, .11))*big, 0., False])
# ---------------- loop
S_ = lambda P, i, n: np.stack([np.bincount(i, P[:, k], n) for k in range(3)], 1); hits = []; aimed = set(); act = []; fr = dict(X=[], R=[], on=[], fc=[], fb=[], fu=[], drops=[]); nF = len(fx); cand = None; imp = []; eggk = 0; lastslap = 0; settle = 1.4; allr = np.r_[SR, FRr]; owner = np.r_[SB, np.full(nF, NB)]; minv = np.r_[1/m, 0]
roll = (-1, 0); wf = np.zeros(3); quiet = 0.; q0 = q-(q*fm[:, None]).sum(0)/fm.sum()
for k in range(int(-settle*RATE), int(LEN*RATE)):
    t = k*dt
    if k == 0: V *= 0; W *= 0; fv *= 0
    if t < 0 and k % 24 == 0: V *= .97; W *= .95
    cm = (fx*fm[:, None]).sum(0)/fm.sum(); vc = (fv*fm[:, None]).sum(0)/fm.sum()
    if k % 10 == 0 and t >= 0:           # ---- decisions and pose targets at 240 Hz
        q = rest(md); q0 = q-(q*fm[:, None]).sum(0)/fm.sum(); Rf = polar(((fx-cm)*fm[:, None]).T@q0); side = 1 if Rf[2, 2] >= 0 else -1; low = (fx[:, 2]-FRr).min()
        for i, (tc, w) in enumerate(CUTS):
            if t >= tc-.12 and i not in aimed:
                aimed.add(i); fast = i > 7
                if w == 'egg': M = B[f'M{ix["R_0"]}']; c = B['cuts'][i]; b = ix[f'R_{eggk}']; p = R[b]@((M@np.array([c, .24*(c/2)**2, .3, 1]))[:3]-bodies[b].com0)+X[b]; ax = R[b]@M[:3, 0]; hits.append([tc, p[0], p[1], math.degrees(math.atan2(ax[1], ax[0])), 0]); continue
                sel = dict(tail=1.75, head=-1.6, mid=.05)[w]; j = int(np.argmin(np.abs(sx-sel))); p = fx[4*j:4*j+4].mean(0); hd = norm((fx[16:20].mean(0)-fx[32:36].mean(0))*[1, 1, 0]); lat = np.array([-hd[1], hd[0], 0]); wt = (TAILM(FX) if w == 'tail' else -HEADM(FX))[:, None]; pwr = 1.15 if fast else 1.
                yw = math.degrees(math.atan2(-hd[1], -hd[0])); yw = (yw+90) % 180-90; hits.append([tc, float(np.clip(p[0], -5, 5)), float(np.clip(p[1], -1.2, 3.0))-(1.05 if w == 'mid' else .1), float(np.clip(yw, -16, 16)), 1])
                if w == 'tail': tgt['T'] = (1.95, t+.24); tgt['TP'] = (.5*side, t+.18); pwr *= 1 if cm[2] < .8 else .25; fv += wt*[0, 0, 15*pwr]+hd*4.5*pwr+[0, 0, 4]; act.append((t+.24, 'spin', -hd*rng.uniform(5, 8)*side))
                if w == 'head': tgt['H'] = (1.8, t+.24); tgt['HP'] = (.5*side, t+.18); pwr *= 1 if cm[2] < .8 else .25; fv += wt*[0, 0, 15*pwr]-hd*4.5*pwr+[0, 0, 4]; act.append((t+.24, 'spin', hd*rng.uniform(5, 8)*side))
                if w == 'mid': tgt['F'] = (1.02, t+(.17 if fast else .27)); fv += [0, 0, 7.5 if cm[2] < .8 else 0]+lat*np.sign(lat[1])*3.4; act.append((t+(.17 if fast else .27), 'leap', fast))
                spray(p, np.zeros(3), 3, 4, 6)
        for a in [a for a in act if t >= a[0]]:
            act.remove(a)
            if a[1] == 'spin': fv += np.cross(a[2], fx-cm)
            else:                 # the fold springs open and throws it, turning over as it goes
                hd = norm((fx[16:20].mean(0)-fx[32:36].mean(0))*[1, 1, 0]); sgn = 1 if cm[0] < -1.0 else -1; to = np.array([.35 if sgn > 0 else -3.0, 1.35+rng.uniform(-.4, .4), 0])-cm; top = 2.5 if not a[2] else 2.1; vz = math.sqrt(2*GR*max(.25, top-cm[2])); air = vz/GR+math.sqrt(2*max(top, cm[2])/GR); fv += np.array([to[0]/air, to[1]/air, vz])-vc; roll = (t+air*.92, math.pi*(1.0 if not a[2] else rng.choice([.55, 1., 1.5]))/air*sgn); fv += np.cross([0, 0, rng.uniform(-2.5, 2.5)], fx-cm); tgt['S'] = (.45, t+.35); tgt['C'] = (.35*rng.choice([-1, 1]), t+.16); spray(cm, fv.mean(0)*.4, 6, 5, 7)
        if t < roll[0]:          # keep it turning about its own length while it is in the air
            hd = norm(fx[16:20].mean(0)-fx[32:36].mean(0)); fv += np.cross(hd*(roll[1]-wf@hd)*.5, fx-cm)
        busy = sst(np.linalg.norm(vc), 1.5, 7); quiet = max(quiet*.985, busy); calm = 1-quiet; md['ph'] += (5+9*quiet)/240
        flick = .10*max(0, math.sin(t*2.3+.5))**8         # at rest: breathing and a lazy tail
        base = dict(T=.05+.035*math.sin(t*3.1)*calm+flick*calm+.35*quiet*math.sin(t*21), H=.02*math.sin(t*2.2)*calm+.22*quiet*math.sin(t*19+1), S=.03+.10*quiet, F=0, C=.16*quiet*math.sin(t*23), TP=.03*calm*max(0, math.sin(t*1.7))*side, HP=0, W=.30*quiet*math.sin(t*17))
        for n_, b0 in base.items():
            v0, hold = tgt.get(n_, (0, -1)); g_ = v0 if t < hold else b0; kk, cc = (1500, 36) if t < hold else (520, 20); mv[n_] += (kk*(g_-md[n_])-cc*mv[n_])/240; md[n_] += mv[n_]/240
        q = rest(md); q0 = q-(q*fm[:, None]).sum(0)/fm.sum()
        sp = np.linalg.norm(fv, axis=1); hot = np.where(sp > 13)[0]
        if len(hot) and rng.random() < .07: j = rng.choice(hot); spray(fx[j], fv[j]*.8, 1, 2.2, 1.5, .85)
        if low < .02 and vc[2] < -7 and t > lastslap+.12: lastslap = t; spray(np.array([cm[0], cm[1], .1]), vc*.2, 4, 5, 5); imp.append((t, cm[0], cm[1], .22, 0, 0.))      # it slaps the board
        for d in drops:
            d[3] += 1/240
            if not d[4]:
                d[1][2] -= GR*.62/240; d[0] = d[0]+d[1]/240
                if d[0][2] < .01: d[4] = True; d[3] = 0; d[0][2] = .004 if abs(d[0][0]) < 5.6 and abs(d[0][1]) < 3.6 else -.66
        drops = [d for d in drops if d[3] < (.9 if d[4] else 3)]
    if t >= 0:
        for h in hits:
            if h[0] <= t < h[0]+dt*.999:       # ---- the blade lands
                heat = HEAT[len([1 for i_ in imp if i_[4]])]; imp.append((h[0], h[1], h[2]+.2, .30+.70*heat, 1, heat))
                if h[4] == 0:
                    a_, b_ = ix[f'R_{eggk}'], ix[f'R_{eggk+1}']; c_ = ix[f'P_{eggk+1}']; eggk += 1
                    for n_ in (b_, c_): X[n_] = X[a_]+R[a_]@(bodies[n_].com0-bodies[a_].com0); R[n_] = R[a_]; V[n_] = V[a_]; W[n_] = W[a_]
                    ax = R[a_]@B[f'M{ix["R_0"]}'][:3, 0]; ax = norm(ax*[1, 1, 0]); V[c_] += ax*(3.4 if eggk > 1 else 2.6)+[0, 0, .6]; W[c_] += np.cross([0, 0, 1.], ax)*(8 if eggk > 1 else 1.5)+rng.normal(size=3)*.5; fresh[c_] = t; ON[a_] = False; ON[b_] = ON[c_] = True; cand = None; extra[[b_, c_]] = eggk
        for (ti, px, py, amp, kn, heat) in imp:              # ---- the thump spreads out through the board
            if t-ti < .25:
                d = np.hypot(X[:, 0]-px, X[:, 1]-py); arr = ti+d/55; hit_ = ON & (arr <= t) & (arr > t-dt)
                for b in np.where(hit_)[0]:
                    low = (X[b]+bodies[b].pts@R[b].T)[:, 2].min()
                    if low < .04: k_ = amp*math.exp(-d[b]/7)*(1+.17*extra[b]); vz = 7.2*k_*(1.15 if m[b] < 1 else .9); V[b, 2] += vz; W[b] += rng.normal(size=3)*[1, 1, .5]*1.1*k_/max(.6, m[b])
                if kn: 
                    d2 = math.hypot(cm[0]-px, cm[1]-py)
                    if ti+d2/55 <= t < ti+d2/55+dt: fv[:, 2] += 4.0*amp*math.exp(-d2/7)
    # ---- forces
    F = np.zeros((NB, 3)); F[:, 2] = -GR*m; TQ = np.zeros((NB, 3)); Fn_tot = np.zeros(NB)
    r = np.einsum('nij,nj->ni', R[PB], PT); wp = r+X[PB]
    for ax_, sg, lim in ((2, -1, 0.), (0, 1, 5.5), (0, -1, 5.5), (1, 1, 3.5), (1, -1, 3.5)):
        pen = (wp[:, ax_]*sg-lim) if ax_ != 2 else -wp[:, 2]; c = np.where((pen > 0) & ON[PB])[0]
        if not len(c): continue
        b = PB[c]; nc = np.maximum(3, np.bincount(b, minlength=NB))[b]; mb = m[b]/nc; v = V[b]+np.cross(W[b], r[c]); nn = np.zeros(3); nn[ax_] = 1 if ax_ == 2 else -sg; vn = v@nn; fn = np.maximum(0, mb*(80000*pen[c]-190*vn)); vt = v-vn[:, None]*nn; s = np.linalg.norm(vt, axis=1); mu = .62 if ax_ == 2 else .2; ft = np.minimum(mu*fn/(s+.25), mb*.35/dt); f = nn*fn[:, None]-vt*ft[:, None]; F += S_(f, b, NB); TQ += S_(np.cross(r[c], f), b, NB); Fn_tot += np.bincount(b, fn, NB)
    # rolling resistance: soft food on wood does not roll forever
    ws = np.linalg.norm(W, axis=1); TQ -= W*(np.minimum(Fn_tot, GR*m*4)*.075/(ws+.6))[:, None]
    # fish: pose spring plus contacts
    if k % 5 == 0 or k <= 0: q0r = q0@polar(((fx-cm)*fm[:, None]).T@q0).T
    goal = cm+q0r; rx = fx-cm; Lm = (np.cross(rx, fv-vc)*fm[:, None]).sum(0); If = (fm[:, None, None]*((rx**2).sum(1)[:, None, None]*np.eye(3)-rx[:, :, None]*rx[:, None, :])).sum(0); wf = np.linalg.solve(If+np.eye(3)*1e-4, Lm); vr = vc+np.cross(wf, rx); FF = fm[:, None]*(7800*(goal-fx)-62*(fv-vr)); FF[:, 2] -= GR*fm
    for ax_, sg, lim in ((2, -1, 0.), (0, 1, 5.5), (0, -1, 5.5), (1, 1, 3.55), (1, -1, 3.55)):
        pen = (fx[:, ax_]*sg-lim+FRr) if ax_ != 2 else FRr-fx[:, 2]; c = np.where(pen > 0)[0]
        if not len(c): continue
        nn = np.zeros(3); nn[ax_] = 1 if ax_ == 2 else -sg; vn = fv[c]@nn; fn = np.maximum(0, fm[c]*(42000*pen[c]-150*vn)); vt = fv[c]-vn[:, None]*nn; s = np.linalg.norm(vt, axis=1); ft = np.minimum((.46 if ax_ == 2 else .15)*fn/(s+.25), fm[c]*.35/dt); FF[c] += nn*fn[:, None]-vt*ft[:, None]
    # ---- food against food, fish against food
    rs = np.einsum('nij,nj->ni', R[SB], SP); ws_ = np.concatenate([rs+X[SB], fx]); vs = np.concatenate([V[SB]+np.cross(W[SB], rs), fv])
    if cand is None or k % 12 == 0:
        ok = np.r_[ON[SB], np.ones(nF, bool)]; D = np.linalg.norm(ws_[:, None]-ws_[None], axis=2)-allr[:, None]-allr[None]; ii, jj = np.where((D < .22) & (owner[:, None] < owner[None]) & ok[:, None] & ok[None]); cand = (ii, jj)
    ii, jj = cand
    if len(ii):
        d = ws_[ii]-ws_[jj]; L = np.linalg.norm(d, axis=1); pen = allr[ii]+allr[jj]-L; c = pen > 0
        if c.any():
            ii, jj, d, L, pen = ii[c], jj[c], d[c], L[c], pen[c]; nn = d/(L[:, None]+1e-6); mj = np.where(owner[jj] == NB, 1.0, m[np.minimum(owner[jj], NB-1)]); mr = m[owner[ii]]*mj/(m[owner[ii]]+mj); key = owner[ii]*100+owner[jj]; cnt = np.bincount(key, minlength=100*(NB+1))[key]; mr = mr/np.maximum(2, cnt); v = vs[ii]-vs[jj]; vn = (v*nn).sum(1); soft = np.clip((t-np.maximum(fresh[owner[ii]], np.r_[fresh, -9][owner[jj]]))/.35, .04, 1); fn = np.clip(mr*soft*(26000*np.minimum(pen, .06)-110*vn), 0, None); vt = v-vn[:, None]*nn; s = np.linalg.norm(vt, axis=1); f = nn*fn[:, None]-vt*np.minimum(.32*fn/(s+.3), mr*.3/dt)[:, None]
            F += S_(f, owner[ii], NB); TQ += S_(np.cross(rs[ii], f), owner[ii], NB); g = jj < nS
            if g.any(): F -= S_(f[g], owner[jj[g]], NB); TQ -= S_(np.cross(rs[jj[g]], f[g]), owner[jj[g]], NB)
            if (~g).any(): FF -= S_(f[~g], jj[~g]-nS, nF)
    V += F/m[:, None]*dt; Ii = R@I0i@R.transpose(0, 2, 1); W += np.einsum('nij,nj->ni', Ii, TQ)*dt; W *= 1-.25*dt; sW = np.linalg.norm(W, axis=1); W *= np.minimum(1, 45/(sW+1e-9))[:, None]; new_ = t-fresh < .35; V[new_, 2] = np.minimum(V[new_, 2], 7.5); V[isR] *= 1-14*dt; W[isR] *= 1-14*dt; V[~ON] = 0; W[~ON] = 0; X += V*dt
    K = np.zeros((NB, 3, 3)); K[:, 0, 1], K[:, 0, 2], K[:, 1, 2] = -W[:, 2], W[:, 1], -W[:, 0]; K -= K.transpose(0, 2, 1); R = R+K@R*dt
    if k % 6 == 0: a0 = norm(R[:, :, 0]); a1 = norm(R[:, :, 1]-(R[:, :, 1]*a0).sum(1, keepdims=True)*a0); R = np.stack([a0, a1, np.cross(a0, a1)], 2)
    fv += FF/fm[:, None]*dt; s = np.linalg.norm(fv, axis=1); fv *= np.minimum(1, 75/(s+1e-9))[:, None]; fx = fx+fv*dt
    if k >= 0 and k % (RATE//FPS) == 0:
        fr['X'].append(X.copy()); fr['R'].append(R.copy()); fr['on'].append(ON.copy()); G = fx.reshape(nK, 4, 3); b_ = norm(G[:, 0]-G[:, 1]); u_ = G[:, 2]-G[:, 3]; u_ = norm(u_-(u_*b_).sum(1, keepdims=True)*b_); fr['fc'].append(((G[:, 2]+G[:, 3])/2)-b_*((up_+lo_)/2)[:, None]*FS); fr['fb'].append(b_); fr['fu'].append(u_); fr['drops'].append(np.array([[*d[0], *(d[1] if not d[4] else [0, 0, 0]), d[2], d[3], d[4]] for d in drops], float).reshape(-1, 9))
nf = len(fr['X'])
# ---------------- the rest of the kitchen feels it too: props hop, scraps jump, salt dances
HZ = 240; gz = 120.; PR = dict(radio=(-6.95, -2.35, 1.), bowl=(7.15, 3.35, .8), cards=(7.0, -1.9, 1.15), dish=(6.75, .72, 1.05), scrap0=(7.2, 3.4, 2.0), scrap1=(6.9, 3.5, 2.2), scrap2=(7.3, 3.1, 1.9)); pn = list(PR); PZ = np.zeros((nf, len(pn), 4)); st = np.zeros((len(pn), 8))      # z vz | tilt x,y,spin and speeds
rr_ = np.random.default_rng(9); NG = 8000; an = rr_.random(NG)*6.283; edge = .55+.035*np.sin(3*an+1)+.025*np.sin(7*an)+.02*np.sin(13*an+2); q = np.sqrt(rr_.random(NG))*edge; sg_ = rr_.random(NG) < .035; q[sg_] = rr_.uniform(.5, .73, sg_.sum()); off = rr_.random(NG)**2*.035; heap = lambda r: np.interp(r, [0, .1, .28, .45, .55, .62, .72, .8], [.33, .315, .25, .15, .07, .09, .20, .30]); gp = np.stack([q*np.cos(an), q*np.sin(an), heap(q)+off], 1); gv = np.zeros((NG, 3)); GP = np.zeros((nf, NG, 3), 'f4')
for k in range(nf*HZ//FPS):
    t = k/HZ
    for (ti, px, py, amp, kn, heat) in imp:
        for j, n in enumerate(pn):
            d = math.hypot(PR[n][0]-px, PR[n][1]-py); a_ = ti+d/55
            if a_ <= t < a_+1/HZ:
                vz = 6.6*amp*math.exp(-d/13)*PR[n][2]*rr_.uniform(.85, 1.15); st[j, 1] = max(st[j, 1], vz); st[j, 5:8] += rr_.normal(size=3)*[.9, .9, .5]*vz*.16*PR[n][2]
                if n == 'dish': up = rr_.random(NG) < .75; gv[up, 2] += vz*(.5+1.6*rr_.random(up.sum())**3); gv[up, :2] += rr_.normal(size=(up.sum(), 2))*1.0
    st[:, 1] -= gz/HZ; st[:, 0] += st[:, 1]/HZ; g = st[:, 0] < 0; st[g, 0] = 0; st[g, 1] *= -.28; st[:, 5:7] += (-900*st[:, 2:4]-26*st[:, 5:7])/HZ; st[:, 7] += -30*st[:, 7]/HZ; st[:, 2:5] += st[:, 5:8]/HZ
    gv[:, 2] -= gz*.8/HZ; gp += gv/HZ; r_ = np.hypot(gp[:, 0], gp[:, 1]); o = r_ > .74; gp[o, :2] *= (.74/r_[o])[:, None]; gv[o, :2] *= -.3; h_ = heap(np.minimum(r_, .74))+off; g = gp[:, 2] < h_; gp[g, 2] = h_[g]; gv[g, 2] *= -.25; gv[g, :2] *= .55
    if k % (HZ//FPS) == 0: PZ[k*FPS//HZ] = np.c_[st[:, 0], st[:, 2:5]]; GP[k*FPS//HZ] = gp+[0, 0, 0]
# ---------------- knife: one steady grip. Lift, chop tip-first, rock down through the food while pushing forward, lift away
e3 = lambda x: (lambda x: x*x*(3-2*x))(min(1, max(0, x))); mix = lambda a, b, u: [p+(q-p)*u for p, q in zip(a, b)]; KN = np.zeros((nf, 7))      # x y yaw roll lift pitch
def knife(t):
    pose = [-.5, -.7, 4, 50, 1.25, 7]; tp = 0
    for n, (tc, x, y, yaw, p) in enumerate(hits):
        gap = tc-(hits[n-1][0] if n else 0); s = min(1, gap/.5); wu, dn, pr, rc = .15*s, .085, .055*min(1, s*1.5), .20*s; pc = 17 if p else 5; ready = [x, y-.16, yaw, 50, 1.25, 9+pc*.4]; high = [x, y-.24, yaw, 47, 1.85, 17+pc*.6]; low = [x, y+.02, yaw, 60, .015, pc]; end = [x, y+.14, yaw, 61, .015, pc*.7]
        if t < tc-dn-wu: a0 = max(tp, tc-dn-wu-.75); return mix(pose, ready, e3((t-a0)/max(.02, tc-dn-wu-a0)))
        if t < tc-dn: return mix(ready, high, e3((t-tc+dn+wu)/wu))
        if t < tc: u = 1-(tc-t)/dn; return mix(high, low, u*u*.75+u*.25)
        if t < tc+pr: return mix(low, end, (t-tc)/pr)
        if t < tc+pr+rc or n == len(hits)-1:
            nx = hits[n+1][0]-.085-.15*min(1, (hits[n+1][0]-tc)/.5) if n < len(hits)-1 else 99
            if t < min(nx, tc+pr+rc): u = (t-tc-pr)/rc; return mix(end, [x, y-.05, yaw, 50, 1.25, 9], 1-(1-u)**2.2)
        u = min(1, max(0, (hits[n+1][0]-.085-.15*min(1, (hits[n+1][0]-tc)/.5)-tc-pr)/rc)) if n < len(hits)-1 else 1; pose = mix(end, [x, y-.05, yaw, 50, 1.25, 9], 1-(1-u)**2.2); tp = tc+pr+rc*u
    return mix(pose, [2.6, -.75, 9, 50, 1.25, 7], e3((t-tp-.25)/.8))
for i in range(nf): t = i/FPS; p, q = knife(t-.012), knife(t+.012); vx = (q[0]-p[0])/.024; K = knife(t); K[2] -= np.clip(vx*.55, -9, 9); K[3] += np.clip(vx*.5, -6, 6); KN[i, :6] = K
CZ = np.zeros(nf)      # the whole view drops away and rebounds, straight down, no sideways shake
for i in range(nf):
    t = i/FPS
    for (ti, px, py, amp, kn, heat) in imp:
        if 0 <= t-ti < .5 and kn: CZ[i] = CZ[i]*.35+.62*heat*math.exp(-(t-ti)/.085)*math.cos((t-ti)*52)
nd = max(len(d) for d in fr['drops']); D = np.zeros((nf, nd, 9)); [D.__setitem__((i, slice(0, len(d))), d) for i, d in enumerate(fr['drops'])]
np.savez_compressed(sys.argv[2], names=names, com0=np.array([b.com0 for b in bodies]), X=np.array(fr['X']), R=np.array(fr['R']), on=np.array(fr['on']), fc=np.array(fr['fc']), fb=np.array(fr['fb']), fu=np.array(fr['fu']), sx=sx, FS=FS, drops=D, props=np.array(pn), PZ=PZ, salt=GP, knife=KN, cam=CZ, hits=np.array(hits), imp=np.array(imp), fps=FPS)
print('frames', nf, 'spheres', nS, 'drops', nd, 'finite', np.isfinite(np.array(fr['X'])).all() and np.isfinite(np.array(fr['fc'])).all())
