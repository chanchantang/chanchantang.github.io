"""Blender scene for the discovery mockups. Run: blender -b --python scene.py -- <texdir> <outpng> <state> <w> <h> <samples>
Design-only: used to agree on the look. States: default hover cut after all fish_* portrait_after tray tray_m coin knives motion."""
import bpy, bmesh, sys, math, random, numpy as np
from mathutils import Matrix, Vector, noise as mnoise
A = sys.argv[sys.argv.index('--')+1:]; TEX, OUT, STATE = A[:3]; RW, RH, SPP = int(A[3]), int(A[4]), int(A[5])
PORT = STATE.endswith('_p') or STATE.startswith('portrait'); random.seed(3)
import os; RES = float(os.environ.get('RES', 1)); K = lambda n: max(4, 2*round(n*RES/2))     # RES below 1 makes the lighter meshes the website loads
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; C = S.collection
rad = math.radians
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from creases import CREASES

# ---------------- materials
def srgb(h): h = h.lstrip('#'); f = lambda c: c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4; return tuple(f(int(h[i:i+2], 16)/255) for i in (0, 2, 4))+(1,)
_im = {}
def img(n, data=False):
    k = (n, data)
    if k not in _im:
        i = bpy.data.images.load(f'{TEX}/{n}.png', check_existing=False); i.colorspace_settings.name = 'Non-Color' if data else 'sRGB'; _im[k] = i
    return _im[k]
def mat(name, col='#ffffff', tex=None, rough=.5, spec=.5, metal=0, sss=0, sssc=None, coat=0, bump=None, trans=0, wave=None, extend='EXTEND'):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']; I = b.inputs
    I['Base Color'].default_value = srgb(col); I['Roughness'].default_value = rough; I['Specular'].default_value = spec; I['Metallic'].default_value = metal
    I['Clearcoat'].default_value = coat; I['Clearcoat Roughness'].default_value = .06; I['Transmission'].default_value = trans
    if sss: I['Subsurface'].default_value = sss; I['Subsurface Radius'].default_value = (.35, .14, .08); I['Subsurface Color'].default_value = srgb(sssc or col)
    if tex:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(tex); t.extension = extend; nt.links.new(t.outputs[0], I['Base Color'])
        if sss: nt.links.new(t.outputs[0], I['Subsurface Color'])
    if bump:
        n, dist, strength = bump; bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = dist; bp.inputs['Strength'].default_value = strength
        if isinstance(n, str): t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(n, True)
        else: t = nt.nodes.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value = n; tc = nt.nodes.new('ShaderNodeTexCoord'); nt.links.new(tc.outputs['Object'], t.inputs['Vector'])
        nt.links.new(t.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], I['Normal'])
    return m
def vcol_mat(name, rough=.35, sss=.1, coat=.3):
    m = mat(name, '#ffffff', rough=rough, sss=sss, coat=coat); nt = m.node_tree; a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'Col'; b = nt.nodes['Principled BSDF']
    nt.links.new(a.outputs[0], b.inputs['Base Color']); nt.links.new(a.outputs[0], b.inputs['Subsurface Color']); return m

# ---------------- mesh helpers
def obj(name, bm, mats, smooth=True, angle=40):
    me = bpy.data.meshes.new(name); bm.normal_update(); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new(name, me); C.objects.link(o)
    for m in mats: me.materials.append(m)
    for p in me.polygons: p.use_smooth = smooth
    me.use_auto_smooth = True; me.auto_smooth_angle = rad(angle); return o
def loft(rings, uvs=None, cap=True, cols=None):
    """rings: list of closed rings of Vectors -> closed tube"""
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); cl = bm.loops.layers.color.new('Col'); V = [[bm.verts.new(p) for p in r] for r in rings]; n = len(rings[0])
    for i in range(len(V)-1):
        for j in range(n):
            q = [(i, j), (i, j+1), (i+1, j+1), (i+1, j)]; f = bm.faces.new([V[a][b % n] for a, b in q])
            for l, (a, b) in zip(f.loops, q):
                l[uvl].uv = uvs(a, b) if uvs else (a/(len(V)-1), b/n)
                if cols: l[cl] = cols(a, b % n)
    if cap:
        for r, i in ((V[0], 0), (V[-1], len(V)-1)):
            f = bm.faces.new(r)
            for l in f.loops:
                l[uvl].uv = uvs(i, 0) if uvs else (0, 0)
                if cols: l[cl] = cols(i, 0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return bm
def lathe(prof, n=96, wob=None):
    return loft([[Vector((r*math.cos(t)*(wob(t, z) if wob else 1), r*math.sin(t)*(wob(t, z) if wob else 1), z)) for t in (2*math.pi*j/n for j in range(n))] for r, z in prof])
def half(o, co, no, keep, capmat, capuv):
    """copy of o keeping one side of a plane; the open section is filled and UV mapped"""
    bm = bmesh.new(); bm.from_mesh(o.data); uvl = bm.loops.layers.uv.verify()
    r = bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:], plane_co=co, plane_no=no, clear_outer=(keep < 0), clear_inner=(keep > 0), dist=1e-5)
    ed = [g for g in r['geom_cut'] if isinstance(g, bmesh.types.BMEdge)]
    if ed:
        f = bmesh.ops.triangle_fill(bm, edges=ed, use_beauty=True, normal=Vector(no)*(-keep))
        for g in f['geom']:
            if isinstance(g, bmesh.types.BMFace):
                g.material_index = capmat; g.smooth = False
                for l in g.loops: l[uvl].uv = capuv(l.vert.co)
    me = bpy.data.meshes.new('pc'); bm.to_mesh(me); bm.free(); p = bpy.data.objects.new('pc', me); C.objects.link(p)
    for m in o.data.materials: me.materials.append(m)
    me.use_auto_smooth = True; me.auto_smooth_angle = rad(38); return p
def slab(o, a, b, axis, capmat, capuv):
    no = Vector(axis).normalized(); p = o; made = []
    if a is not None: p = half(p, no*a, no, 1, capmat, capuv); made.append(p)
    if b is not None: p = half(p, no*b, no, -1, capmat, capuv); made.append(p)
    for q in made[:-1]: bpy.data.objects.remove(q)
    return p
def bake(o, M): o.data.transform(M); o.data.update(); return o
def center(o):
    v = [w.co for w in o.data.vertices]; return Vector([(min(q[i] for q in v)+max(q[i] for q in v))/2 for i in range(3)])
def rest(o, z=0): bake(o, Matrix.Translation((0, 0, z-min(v.co.z for v in o.data.vertices)))); return o
def tip(o, axis, deg, to=None, spin=0, z=0):
    c = center(o); M = Matrix.Rotation(rad(spin), 4, 'Z')@Matrix.Rotation(rad(deg), 4, axis)@Matrix.Translation(-c); bake(o, M); rest(o, z)
    t = to if to is not None else (c.x, c.y); return bake(o, Matrix.Translation((t[0], t[1], 0)))
def place(objs, x, y, rot, z=0, s=1):
    M = Matrix.Translation((x, y, z))@Matrix.Rotation(rad(rot), 4, 'Z')@Matrix.Scale(s, 4)
    for o in objs: o.matrix_world = M@o.matrix_world
def lerp(a, b, t): return a+(b-a)*t
def interp(pts, x):
    for (a, p), (b, q) in zip(pts, pts[1:]):
        if x <= b: t = (x-a)/(b-a); t = t*t*(3-2*t)*.5+t*.5; return lerp(p, q, t)
    return pts[-1][1]
def tube(path, rfun, n=16, flat=None, col=None, m=None, name='tube', cap=True):
    R = []; N = len(path)
    for i, p in enumerate(path):
        d = (path[min(i+1, N-1)]-path[max(i-1, 0)]).normalized(); up = Vector((0, 0, 1)); sd = d.cross(up).normalized(); u2 = sd.cross(d); r = rfun(i/(N-1)); fl = flat(i/(N-1)) if flat else 1
        R.append([p+sd*math.cos(t)*r+u2*math.sin(t)*r*fl for t in (2*math.pi*j/n for j in range(n))])
    return obj(name, loft(R, cap=cap, cols=(lambda a, b: col(a/(N-1), b)) if col else None), [m])

def mixc(a, b, t): t = max(0, min(1, t)); return tuple(lerp(p, q, t) for p, q in zip(a, b))+(1,)
G1, G2, G3, CUTEND = (.24, .42, .10), (.42, .62, .18), (.66, .78, .36), (.86, .88, .62)      # deep, mid and pale green, and a trimmed end
def stem(path, rs, cols, n=12, ridge=0):
    """closed stalk with its own radius and colour at every point; `ridge` gives it soft ribs"""
    R = []; N = len(path)
    for i, p in enumerate(path):
        d = (path[min(i+1, N-1)]-path[max(i-1, 0)]).normalized(); ref = Vector((0, 0, 1)) if abs(d.z) < .9 else Vector((0, 1, 0)); sd = d.cross(ref).normalized(); u2 = sd.cross(d)
        R.append([p+(sd*math.cos(t)+u2*math.sin(t))*rs[i]*(1+ridge*math.cos(5*t)) for t in (2*math.pi*j/n for j in range(n))])
    return obj('stem', loft(R, cols=lambda a, b: cols[a]), [vcol_mat('stalk', rough=.5, sss=.05, coat=.1)], angle=50)

# ---------------- ingredients. each returns a list of objects around the origin, resting on z=0
EL = 2.0; erb = lambda u: lerp(.40, .67, sst(u, -1, .75)); ecv = lambda u: .24*u*u
def esurf(u, t, off=0): r = erb(u)*max(0, 1-abs(u)**9)**.5+off; return Vector((u*EL, ecv(u)+r*math.cos(t), erb(u)+r*math.sin(t)))
euv = lambda q: (lambda u: (lambda r: (.5+(q.y-ecv(u))/(r*2.03), .5+(q.z-r)/(r*2.03)))(erb(u)))(q.x/EL)
def eggplant(cut=None):
    n = K(72); NR = K(140); skin = mat('egg', '#48196e', rough=.13, coat=1, spec=.6); face = mat('eggf', tex='eggplant_face', rough=.42, sss=.05, coat=.12); cap = mat('eggcap', '#5b7a33', rough=.5, sss=.04)
    o = obj('eggplant', loft([[esurf(max(-.9999, min(.9999, i*2/NR-1)), 2*math.pi*j/n) for j in range(n)] for i in range(NR+1)]), [skin, face]); T = []
    m = K(60); rows = K(14); lobe = lambda a: (.5+.5*math.cos(5*a+.6))**1.5; ln = lambda a: .13+(.34+.07*math.sin(2*a+1))*lobe(a)      # cap: a crown of pointed lobes in one piece, lying on the skin
    top = lambda q, a: .012+.05*(1-q)**.6*(.7+.3*lobe(a))+.055*q**4*lobe(a)+.010*math.cos(10*a)*(1-q)
    ring = lambda q, f: [esurf(max(-.99995, -1+.00005+ln(a)*q**1.25), a, f(q, a)) for a in (2*math.pi*j/m for j in range(m))]
    T.append(obj('cap', loft([ring(max(.02, i/rows), top) for i in range(rows+1)]+[ring(q, lambda q, a: -.012) for q in (.985, .6, .25, .02)], cols=lambda a, b: mixc(mixc(G1, G2, .3+.9*a/rows), (.30, .20, .30), .5*max(0, a/rows-.75)*4*.6) if a <= rows else G1+(1,)), [vcol_mat('stalk', rough=.5, sss=.05, coat=.1)]))
    P = [Vector((-EL+.10-.66*q, ecv(1)+.22*q*q, erb(-1)+.10*q)) for q in (w/11 for w in range(12))]
    T.append(stem(P+[P[-1]+Vector((-.004, 0, 0))], [.21, .19, .165, .148, .138, .132, .130, .131, .135, .142, .152, .158, .148], [mixc(G1, G2, .15+.5*q/11) for q in range(11)]+[mixc(G2, CUTEND, .7), CUTEND+(1,)], 14, .05))
    if not cut: return [o]+T
    X = (1, 0, 0); out = []; w = .2; c0 = cut['from']; k = cut['n']; out.append(slab(o, None, c0, X, 1, euv))
    for i in range(k):                       # coins topple like dominoes toward +x
        q = slab(o, c0+i*w, c0+(i+1)*w, X, 1, euv); g = cut['gap']+cut['step']*i; out.append(tip(q, 'Y', -cut['lean'][min(i, len(cut['lean'])-1)], (c0+g, ecv((c0+i*w)/EL)+cut['jit'][i % 5]), spin=cut['jit'][(i+2) % 5]*60, z=.012*(k-i)))
    q = slab(o, c0+k*w, None, X, 1, euv); out.append(tip(q, 'Z', cut.get('endrot', -14), (c0+cut['gap']+cut['step']*k+cut.get('end', .75), -.02)))
    bpy.data.objects.remove(o)
    if cut.get('bare'):
        for t in T: bpy.data.objects.remove(t)
        return out
    return out+T

def tomato(cut=None):
    R = 1.08; m = mat('tom', '#d3200f', rough=.16, sss=.12, sssc='#ff3a16', coat=.8); f = mat('tomf', tex='tomato_face', rough=.18, sss=.15, coat=.8); g = mat('calyx', '#3f7d24', rough=.55, sss=.05)
    prof = []
    for i in range(65):
        a = math.pi*i/64; r = math.sin(a)**.92*R; z = -math.cos(a)*R*.83; d = math.exp(-(r/.34)**2)*.2; z += d if z < 0 else -d*1.15; prof.append((max(r, .002), z))
    lob = lambda t, z: 1+(.014+.034*sst(z, .1, .8))*math.cos(5*t)+.014*math.cos(3*t+1); body = obj('tomato', lathe(prof[::1 if RES == 1 else 2], K(120), lob), [m, f, g]); parts = []
    for k in range(6):
        t = k/6*2*math.pi+.2*math.sin(k*3); reach = .66+.10*math.sin(k*2.3); q_ = lambda s, w, up: (lambda a, d: Vector((math.cos(a)*d-math.sin(a)*w, math.sin(a)*d+math.cos(a)*w, up)))(t+.35*s*s*(1 if k % 2 else -.7), .04+reach*s)
        hump = lambda s: R*.665+.10*math.sin(s*2.7)-.03*s+(.20 if k % 3 == 0 else .06)*s**3; wd = lambda s: .115*(1-s)**.8*(.55+1.5*s)+.003; SG = [i/K(24) for i in range(K(24)+1)]
        parts.append(obj('sepal', loft([[q_(s, wd(s)*x, hump(s)+z) for x, z in ((-1, .030), (-.5, .022), (0, .002), (.5, .022), (1, .030), (.5, -.004), (0, -.022), (-.5, -.004))] for s in SG], cols=lambda a, b: mixc(G1, G2, .25+.75*a/len(SG)+(.15 if b in (0, 4) else 0))), [vcol_mat('stalk', rough=.5, sss=.05, coat=.1)], angle=60))
    P = [Vector((.02*math.sin(s*3)+.14*s*s, .09*s, R*.60+.46*s)) for s in (q/9 for q in range(10))]
    parts.append(stem(P+[P[-1]+Vector((.002, .001, .004))], [.12, .085, .066, .060, .060, .078, .070, .062, .064, .070, .058], [mixc(G1, G2, .2+.05*q) for q in range(9)]+[mixc(G2, CUTEND, .6), CUTEND+(1,)], 12, .04))
    Mt = Matrix.Rotation(rad(-90 if cut else -38), 4, 'Y')@Matrix.Rotation(rad(20), 4, 'Z')
    for o in [body]+parts: bake(o, Mt)
    if not cut:
        z0 = min(v.co.z for v in body.data.vertices)
        for o in [body]+parts: bake(o, Matrix.Translation((0, 0, -z0)))
        return [body]+parts
    uvc = lambda c: (.5+c.y/(R*2.08), .5+c.z/(R*2.08)); X = (1, 0, 0); out = []
    a = slab(body, None, -.12, X, 1, uvc)     # stem half, rolls onto its back so the face shows
    grp = [a]+parts; c = Vector((-.5, 0, 0)); M = Matrix.Rotation(rad(-63), 4, 'Y')@Matrix.Translation(-c)
    for o in grp: bake(o, M)
    z0 = min(v.co.z for v in a.data.vertices)
    for o in grp: bake(o, Matrix.Translation((-.92, .25, -z0)))
    out += grp; s = slab(body, -.12, .16, X, 1, uvc); out.append(tip(s, 'Y', -84, (.12, -.86), spin=20, z=.0)); b = slab(body, .16, None, X, 1, uvc); out.append(tip(b, 'Y', -112, (1.12, .42), spin=-28))
    out[-2].matrix_world = Matrix.Translation((0, 0, 0)); bpy.data.objects.remove(body); return out

UP = [(0, .02), (.05, .20), (.15, .44), (.3, .66), (.45, .70), (.65, .54), (.85, .24), (.95, .12), (1, .13)]; LO = [(0, -.03), (.05, -.20), (.15, -.42), (.3, -.60), (.45, -.62), (.65, -.46), (.85, -.19), (.95, -.11), (1, -.12)]
def bend(P, yaw, pitch, pivot, zc, roll=0, lift=0):
    """curl the fish along its spine: yaw = sideways, pitch = up off the board"""
    st = .02; tab = {}; c = Vector((pivot, 0, 0)); N = 260
    for sg in (1, -1):
        c = Vector((pivot, 0, 0))
        for i in range(N): x = pivot+sg*i*st; a, q = yaw(x), pitch(x); tab[sg*i] = (c.copy(), a, q); c = c+Vector((math.cos(q)*math.cos(a), math.cos(q)*math.sin(a), math.sin(q)))*st*sg
    Rm = Matrix.Rotation(rad(roll), 3, 'X')
    for o in P:
        for v in o.data.vertices:
            f = (v.co.x-pivot)/st; i = max(-N+2, min(N-2, math.floor(f))); k = f-i; (c0, a, q), (c1, _, _) = tab[i], tab[i+1]; T = Vector((math.cos(q)*math.cos(a), math.cos(q)*math.sin(a), math.sin(q))); B = Vector((-math.sin(a), math.cos(a), 0)); U = T.cross(B)
            v.co = Rm@(c0.lerp(c1, k)+B*v.co.y+U*(v.co.z-zc))+Vector((0, 0, zc+lift))
        o.data.update()
sst = lambda x, a, b: (lambda t: t*t*(3-2*t))(max(0, min(1, (x-a)/(b-a))))
TAILM = lambda x: sst(x, -.1, 1.7); HEADM = lambda x: -sst(-x, -.6, 1.75); FOLDM = lambda x: -math.tanh(x/.62)
POSE = {'fish_idle': dict(yaw=lambda x: -.62*math.tanh(x/1.1)+.12*math.sin(x*2), pitch=lambda x: .12*x, pivot=0, lift=.25),
        'fish_tail': dict(yaw=lambda x: 1.95*TAILM(x)-.22*HEADM(x), pitch=lambda x: .30*sst(x, .2, 1.8), pivot=0, lift=.1),
        'fish_head': dict(yaw=lambda x: 1.75*HEADM(x)-.35*TAILM(x), pitch=lambda x: -.25*sst(-x, .2, 1.8), pivot=0, lift=.1),
        'fish_fold': dict(yaw=lambda x: .92*FOLDM(x), pitch=lambda x: 0, pivot=0, lift=.55),
        'fish_leap': dict(yaw=lambda x: .55*math.sin(x*1.2+.4), pitch=lambda x: .95*math.sin(x*1.15+.3), pivot=0, roll=52, lift=2.3)}
def fish(cut=None):
    L = 4.7; n = K(64); NR = K(110) if RES < 1 else 110; rings = []; prm = []
    for i in range(NR+1):
        u = i/NR; a, b = interp(UP, u), interp(LO, u); mid, h = (a+b)/2, (a-b)/2; T = h*(.60 if u < .8 else .60-.32*(u-.8)/.2); rings.append([Vector(((u-.46)*L, mid+h*math.cos(t), math.copysign(abs(math.sin(t))**.9, math.sin(t))*T)) for t in (2*math.pi*j/n for j in range(n))])
    skin = mat('fish', tex='fish_skin', rough=.24, metal=.22, coat=.7, spec=.8); face = mat('fishf', tex='fish_face', rough=.3, sss=.2, coat=.4); fin = mat('fin', '#3f7f9c', rough=.45, coat=.2)
    o = obj('fish', loft(rings, uvs=lambda a, b: (a/NR, .5+.5*math.cos(2*math.pi*b/n))), [skin, face, fin])
    def finmesh(base, tipf, nr=22, z=0, th=.018):
        bm = bmesh.new(); V = []; nq = K(8); nr = K(nr)
        for i in range(nr*2+1):
            s = i/(nr*2); b, t = base(s), tipf(s); V.append([bm.verts.new(b.lerp(t, q/nq)+Vector((0, 0, z+th*.55*math.sin(i*1.57)*(1-.3*q/nq)))) for q in range(nq+1)])
        for i in range(len(V)-1):
            for q in range(nq): bm.faces.new((V[i][q], V[i+1][q], V[i+1][q+1], V[i][q+1]))
        fo = obj('fin', bm, [fin]); md = fo.modifiers.new('s', 'SOLIDIFY'); md.thickness = .02; return fo
    X = lambda u: (u-.46)*L
    tail = finmesh(lambda s: Vector((X(.97), lerp(-.12, .13, s), 0)), lambda s: Vector((X(1.0)+.30+.72*abs(2*s-1)**1.4, lerp(-.80, .84, s), .04)))
    dors = finmesh(lambda s: Vector((X(lerp(.30, .60, s)), interp(UP, lerp(.30, .60, s))-.06, 0)), lambda s: Vector((X(lerp(.36, .66, s)), interp(UP, lerp(.30, .60, s))+.34*(1-s)**.6*min(1, .4+s*6)+.03, .02)))
    d2 = finmesh(lambda s: Vector((X(lerp(.63, .88, s)), interp(UP, lerp(.63, .88, s))-.05, 0)), lambda s: Vector((X(lerp(.66, .91, s)), interp(UP, lerp(.63, .88, s))+.16*(1-s)+.03, .02)), 14)
    an = finmesh(lambda s: Vector((X(lerp(.60, .87, s)), interp(LO, lerp(.60, .87, s))+.05, 0)), lambda s: Vector((X(lerp(.64, .90, s)), interp(LO, lerp(.60, .87, s))-.20*(1-s)-.03, .02)), 14)
    zc = interp(UP, .3)*.6; pec = finmesh(lambda s: Vector((X(.262), lerp(-.19, -.03, s), .335)), lambda s: Vector((X(.40+.05*s), lerp(-.34, -.02, s), .47)), 12, 0, .012)
    ew = mat('eyew', '#e9e2c4', rough=.1, coat=1); eb = mat('eyeb', '#0b0d12', rough=.05, coat=1); eye = []
    for r, z, m_ in ((.135, .235, ew), (.082, .285, eb)):
        e = obj('eye', lathe([(max(.001, r*math.sin(a)), r*.55*-math.cos(a)) for a in (math.pi*q/20 for q in range(21))], 32), [m_]); eye.append(bake(e, Matrix.Translation((X(.112), .12, z))))
    head, back = [pec]+eye, [tail]; fins = [dors, d2, an]; zl = max(v.co.z for v in o.data.vertices)
    if not cut:
        P = [o]+head+back+fins
        if STATE in ('fish_leap', 'motion', 'export'):      # the far side needs a face too
            for q in list(head): c = q.copy(); c.data = q.data.copy(); C.objects.link(c); bake(c, Matrix.Scale(-1, 4, (0, 0, 1))); P.append(c)
        for q in P: bake(q, Matrix.Translation((0, 0, zl)))
        if STATE in ('motion', 'export'): return P
        po = dict(POSE.get(STATE, dict(yaw=lambda x: .13*x, pitch=lambda x: 0, pivot=0))); bend(P, zc=zl, **po); return P
    uvc = lambda c: (.5+c.z/.9, .5+c.y/1.45); A3 = (1, 0, 0); cs = [X(.30), X(.45), X(.60), X(.75)]
    segs = [(None, cs[0]), (cs[0], cs[1]), (cs[1], cs[2]), (cs[2], cs[3]), (cs[3], None)]; dx = [-.24, -.04, .26, .44, .50]; dy = [.0, .06, -.02, .05, -.03]; rz = [3, -4, 3, -5, 7]; out = []
    for i, (a, b) in enumerate(segs):
        ps = [slab(o, a, b, A3, 1, uvc)]; c = center(ps[0])
        for f in fins:
            v = [w.co.x for w in f.data.vertices]
            if (a is None or max(v) > a) and (b is None or min(v) < b):
                bpy.context.view_layer.objects.active = f; dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(f.evaluated_get(dg)); fo = bpy.data.objects.new('f', me); C.objects.link(fo); ps.append(slab(fo, a, b, A3, 0, lambda c: (0, 0))); bpy.data.objects.remove(fo)
        if i == 0: ps += [slab(pec, None, cs[0]+.16, A3, 0, lambda c: (0, 0))]+eye; bpy.data.objects.remove(pec)
        if i == 4: ps += back
        if i in (1, 2):    # two steaks fall onto their cut face, showing the flesh
            M = Matrix.Rotation(rad([0, 82, 78][i]), 4, 'Y')@Matrix.Translation(-c)
            for q in ps: bake(q, M)
            z0 = min(v.co.z for v in ps[0].data.vertices); T = Matrix.Translation((c.x+dx[i], c.y+dy[i], -z0))@Matrix.Rotation(rad(rz[i]*2), 4, 'Z')
        else: T = Matrix.Translation((c.x+dx[i], c.y+dy[i], zl))@Matrix.Rotation(rad(rz[i]), 4, 'Z')@Matrix.Translation((-c.x, -c.y, 0))
        for q in ps: bake(q, T)
        out += ps
    for q in [o]+fins: bpy.data.objects.remove(q)
    return out

def cheese(cut=None):
    y = mat('cheese', tex='cheese_face', rough=.38, sss=.22, coat=.15); rind = mat('rind', '#d98a1e', rough=.45, sss=.1); ang = rad(23); R = 3.0; H = .95; bm = bmesh.new()
    pts = [Vector((0, 0, 0))]+[Vector((R*math.cos(t), R*math.sin(t), 0)) for t in (lerp(-ang, ang, q/20) for q in range(21))]; pts = [p-Vector((1.75, 0, 0)) for p in pts]
    a = [bm.verts.new(p) for p in pts]; b = [bm.verts.new(p+Vector((0, 0, H))) for p in pts]; bm.faces.new(a[::-1]); bm.faces.new(b); n = len(a)
    for i in range(n): f = bm.faces.new((a[i], a[(i+1) % n], b[(i+1) % n], b[i])); f.material_index = 1 if 0 < i < n-1 else 0
    uvl = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        for l in f.loops: l[uvl].uv = (l.vert.co.x*.3+.5, l.vert.co.y*.3+.5+l.vert.co.z*.2)
    o = obj('cheese', bm, [y, rind], angle=35); bv = o.modifiers.new('b', 'BEVEL'); bv.width = .07; bv.segments = K(4) if RES == 1 else 2; bv.limit_method = 'ANGLE'
    for (hx, hy, hz, hr) in ((.45, .42, H+.05, .30), (.62, -.55, H+.02, .22), (-.35, -.08, H+.05, .23), (.05, -.42, .55, .16), (-.62, .27, .5, .2), (.95, .02, H+.06, .19), (.10, .52, .35, .2), (-.95, .0, H+.03, .10), (.2, 0, .4, .24)):
        e = obj('h', lathe([(max(.001, hr*math.sin(t)), -hr*math.cos(t)) for t in (math.pi*q/24 for q in range(0, 25, 1 if RES == 1 else 3))], K(40)), [y]); bake(e, Matrix.Translation((hx, hy, hz))); md = o.modifiers.new('h', 'BOOLEAN'); md.object = e; md.operation = 'DIFFERENCE'; md.solver = 'EXACT'; e.hide_render = True; e.hide_set(True); e['hole'] = 1
    dg = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(dg)); p = bpy.data.objects.new('cheese', me); C.objects.link(p)
    for q in [q for q in bpy.data.objects if q.get('hole')]+[o]: bpy.data.objects.remove(q)
    for q in me.polygons: q.use_smooth = True
    me.use_auto_smooth = True; me.auto_smooth_angle = rad(35)
    if not cut: return [p]
    uvc = lambda c: (c.y*.4+.5, c.z*.4+.5); X = (1, 0, .0); a = slab(p, None, -.38, X, 0, uvc); b = slab(p, -.38, .02, X, 0, uvc); c = slab(p, .02, None, X, 0, uvc); bpy.data.objects.remove(p)
    return [tip(a, 'Z', 13, (-1.32, .10)), tip(b, 'Y', 80, (-.26, -.10), spin=-7), tip(c, 'Z', -5, (1.02, 0))]

def carrot(cut=None):
    """a plain stout cone: broad round shoulder, straight sides, ringed all the way down, with a leafy top"""
    L, R = 1.62, .60; n = K(64); X0, X1 = -1.95, 1.28; at = lambda c: lerp(X0, X1, c); prof = lambda u: R*(max(.0001, u*L-X0)/3.0)**.74      # radius along the body, shoulder aside
    ax = lambda x: .045*math.sin(x*1.5+.4)
    groove = lambda x, t: sum(-.0085*math.exp(-((x-at(c))/.034)**2)*(.75+.25*math.cos(t+i*2.1)) for i, c in enumerate(CREASES))*min(1, prof(x/L)/.35)+.010*math.cos(3*t+x)*min(1, prof(x/L)/.5)
    xs = sorted([X0, X0+.015, X0+.05, X0+.11, X0+.19, X0+.29]+[at(c)+d for c in CREASES for d in (-.055, -.022, 0, .022, .055)]+[at((a+b)/2) for a, b in zip(CREASES, CREASES[1:]) if b-a > .07])
    pr = [(x, prof(x/L)) for x in xs]+[(1.06, .588), (1.13, .570), (1.19, .532), (1.235, .478), (1.265, .410), (1.28, .335), (1.275, .265), (1.255, .205), (1.235, .15), (1.225, .08), (1.222, .002)]; rings = []
    for x, rr in pr: k = 1 if x < 1.03 else .5 if rr > .4 else 0; rings.append([Vector((x, ax(x)+(rr+groove(x, t)*k)*math.cos(t), R*.93+(rr+groove(x, t)*k)*math.sin(t))) for t in (2*math.pi*j/n for j in range(n))])
    nr = len(pr); R = R*.93; U_ = lambda a: min(1, max(0, (pr[a][0]-X0)/(X1-X0))) if a < nr-6 else 1.0
    sk = mat('carrot', '#e8560a', rough=.42, sss=.12, sssc='#ff7a14', coat=.15, bump=(5, .04, .35)); fc = mat('carrotf', tex='carrot_face', rough=.32, sss=.05, coat=.3); o = obj('carrot', loft(rings, uvs=lambda a, b: (U_(a), b/n)), [sk, fc]); T = []
    LEAF, DEEP = (.30, .60, .12), (.13, .42, .08); cy = ax(1.24)
    def leaf(p, d, l, w, c):      # one plump little leaf, a closed body of its own
        d = d.normalized(); T.append(tube([p+d*(l*s)+Vector((0, 0, -.10*l*s*s)) for s in (0, .22, .5, .78, 1)], lambda s: w*(.30, .80, 1, .72, .06)[round(s*4)], 6, lambda s: .42, col=lambda s, j: mixc(c, LEAF, .55*s), m=vcol_mat('stalk', rough=.5, sss=.05, coat=.1), name='leaf'))
    for k, (yaw, l, up) in enumerate(((-.62, .74, .10), (.58, .78, .08), (-.24, .92, .20), (.26, .90, .26), (.02, .80, .44))):      # fronds, fanned out
        b0 = Vector((1.20, cy+.16*yaw, R+.05*(k-1.5))); P = [b0+Vector((l*s*math.cos(yaw*s*.9), l*(.35*yaw*s+.65*yaw*s*s), up*math.sin(s*1.9)-.10*s*s)) for s in (q/8 for q in range(9))]
        T.append(stem(P, [.062, .056, .050, .044, .038, .032, .026, .020, .010], [mixc(G3, LEAF, .2)]+[mixc(G3, mixc(LEAF, DEEP, .3)[:3], q/4) for q in range(1, 9)], 8, .04))
        for q, i in enumerate((3, 4, 6)):
            d = P[i+1]-P[i-1]; d.normalize(); sd = d.cross(Vector((0, 0, 1))).normalized(); z = l*(.36, .33, .25)[q]
            for e in (-1, 1): leaf(P[i], d*.75+sd*e*.85+Vector((0, 0, .12*e*(-1)**q)), z, z*.27, mixc(DEEP, LEAF, .22*((q+k) % 3))[:3])
        leaf(P[7], P[8]-P[6], l*.30, l*.085, DEEP)
    zl = min(v.co.z for v in o.data.vertices)
    if not cut:
        M = Matrix.Rotation(rad(-10), 4, 'Y')
        for q in [o]+T: bake(q, M)
        z0 = min(v.co.z for v in o.data.vertices)
        for q in [o]+T: bake(q, Matrix.Translation((0, 0, -z0)))
        return [o]+T
    X = (1, 0, 0); out = []; w = .17; c0 = -.55; k = 6; uvc = lambda q: (lambda rr: (.5+(q.y-ax(q.x))/(rr*2.04), .5+(q.z-R)/(rr*2.04)))(prof(q.x/L))
    out.append(tip(slab(o, None, c0, X, 1, uvc), 'Z', 6, (-1.24, .03)))
    spot = [(-.62, -.02, 88, 0), (-.32, .16, 84, 12), (-.02, -.10, 80, -10), (.30, .10, 84, 8), (-.05, .92, 90, 30), (.32, -.98, 28, 70)]     # the last two rolled away
    for i in range(k): out.append(tip(slab(o, c0+i*w, c0+(i+1)*w, X, 1, uvc), 'Y', -spot[i][2], spot[i][:2], spin=spot[i][3], z=.01*(k-i) if i < 4 else 0))
    b = slab(o, c0+k*w, None, X, 1, uvc); z0 = min(v.co.z for v in b.data.vertices)
    for q in [b]+T: bake(q, Matrix.Translation((.42, 0, -z0)))
    bpy.data.objects.remove(o); return out+[b]+T

def scol(t, b=0):
    st = [(0, (.93, .93, .84)), (.16, (.92, .95, .80)), (.30, (.62, .80, .36)), (.48, (.24, .54, .13)), (1, (.07, .34, .08))]
    for (a, p), (c, q) in zip(st, st[1:]):
        if t <= c: k = (t-a)/(c-a); v = [lerp(p[i], q[i], k) for i in range(3)]; break
    s = 1+.10*math.sin(b*2.4+t*3); return (min(1, v[0]*s), min(1, v[1]*s), min(1, v[2]*s), 1)
def scallion(cut=None):
    m = vcol_mat('scal'); out = []; L = 5.6; first = 0; rt = mat('root', '#e6dcbd', rough=.8)
    for k in range(4):
        oy = (k-1.5)*.40; ph = k*1.7; bend = [.10, -.05, .07, -.12][k]; rr = [.150, .170, .145, .160][k]; x0 = [-.05, .12, -.12, .08][k]; fat = [.42, .55, .36, .48][k]
        P = lambda t, k=k, oy=oy, ph=ph, bend=bend, x0=x0: Vector(((t-.5)*L+x0, oy+bend*math.sin(t*3+ph)+.05*math.sin(t*7+ph), .19+(.05 if k % 2 else 0)))
        def rf(t, rr=rr, fat=fat):      # d is the distance from the root plate
            d = t*L; w = rr*(1+fat*(1/(1+((d-.17)/.42)**2)**1.6 if d > .17 else math.exp(-((d-.17)/.30)**2))); w *= .22+.78*math.sqrt(max(0, 1-(1-min(1, d/.21))**2)); return w*(1-.80*sst(t, .50, .65))
        ST = [0, .0012, .004, .008, .013, .019, .026, .034, .043, .054, .068, .086, .11, .14, .18, .23, .28, .33, .38, .43, .47, .50, .515, .53, .545, .56, .575, .59, .605, .62, .635, .65]
        dirt = lambda t, j: (lambda c: tuple(lerp(q, w, .75*max(0, 1-t*L/.05)) for q, w in zip(c[:3], (.62, .52, .34)))+(1,))(scol(t, j))
        for (a, b, dx) in ([(0, .30, -.34), (.50, .65, .30)] if cut else [(0, .65, 0)]):
            ts = [t for t in ST if a <= t <= b]; pts = [P(t)+Vector((dx, 0, 0)) for t in ts]; N = len(ts)-1; out.append(tube(pts, lambda s, ts=ts, N=N: rf(ts[round(s*N)]), K(24), col=lambda s, j, ts=ts, N=N: dirt(ts[round(s*N)], j), m=m))
        dx = .30 if cut else 0
        for q in range(3):
            m_ = 1 if k % 2 else -1; ln = [.27, .30, .345][(q+k) % 3]; wide = [.78, .80, .86][q]; NL = K(34)      # two leaves side by side and one on top of them, far enough apart that every open end shows
            to = [(-.165*m_, .02), (.150*m_, .05), (.035*m_, .27)][q]
            way = lambda s, q=q, ln=ln, to=to: P(.495)+Vector((dx+s*ln*L, to[0]*sst(s, .03, .80)*(1+.25*s)+.035*math.sin(s*4+q*2+ph)*s*s, to[1]*sst(s, .03, .75)+.05*s*s))
            # a hollow leaf, trimmed at a slant: along the outside to the end, over the rim, and back down the inside. One closed skin, so it can still be cut.
            wall = .024; deep = .42/(ln*L); size = lambda s: rr*lerp((.95, .92, .97)[q], wide, sst(s, .05, .50)); flat = lambda s: lerp(lerp(1, .60, sst(s, .05, .58)), .88, sst(s, .62, .95)); face = .12*(1+.25*math.sin(q*2.3+k))
            LR = [(w/NL, 0, 0) for w in range(NL+1)]+[(1, .4, 1), (1, 1, 1)]+[(1-deep*w/4, 1, 1+w) for w in range(1, 5)]; R_ = []
            for s, inn, _ in LR:
                p = way(s); d = (way(min(1, s+.02))-way(max(0, s-.02))).normalized(); sd_ = d.cross(Vector((0, 0, 1))).normalized(); u2 = sd_.cross(d); r0 = size(s)-wall*inn; slant = face*sst(s, 1-deep*1.05, 1)
                R_.append([p+sd_*math.cos(t)*r0+u2*math.sin(t)*(size(s)*flat(s)-wall*inn)-d*slant*math.sin(t) for t in (2*math.pi*j/K(28) for j in range(K(28)))])
            shade = lambda a, b, q=q, LR=LR: (scol(min(.92, .495+LR[a][0]*ln+.55*LR[a][0]**1.5), b) if not LR[a][2] else (.52, .74, .30, 1) if LR[a][2] == 1 else mixc((.20, .42, .12), (.03, .13, .03), (LR[a][2]-1)/2.5))
            out.append(obj('tube', loft(R_, cols=shade), [m], angle=50))
        for q in range(K(30)):
            a = q*2.39996; e = (q/K(30))**.5; l = random.uniform(.20, .50); b0 = P(0)+Vector((-.34 if cut else 0, 0, 0)); d0 = rr*.42*e; w1, w2 = random.uniform(-.06, .06), random.uniform(-.05, .05)
            out.append(tube([b0+Vector((.012-l*s, math.cos(a)*(d0+(.05+.24*e)*s)+w1*math.sin(s*5+q), math.sin(a)*(d0+(.03+.11*e)*s)-.05*s*s+w2*math.sin(s*4+q*2))) for s in (0, .2, .42, .7, 1)], lambda s: .0135*(1-.62*s), 5, m=rt))
        for o in out[first:]: o['stalk'] = k
        first = len(out)
    if cut:        # a spill of little rings
        for q in range(46):
            t = random.uniform(.30, .52); r = random.uniform(.12, .17); w = random.uniform(.07, .13); wall = .34; c = scol(t, q); inn = tuple(min(1, v*1.0+.35*(1-v)) for v in c[:3])+(1,); n = 26; R = []
            for (rr, z) in ((r, 0), (r, w), (r*(1-wall*.45), w), (r*(1-wall), w), (r*(1-wall), 0), (r*(1-wall*.45), 0), (r, 0)): R.append([Vector((rr*math.cos(2*math.pi*j/n), rr*math.sin(2*math.pi*j/n), z)) for j in range(n)])
            o = obj('ring', loft(R, cap=False, cols=lambda a, b, c=c, inn=inn: c if a in (0, 1, 6) else inn), [m]); o2 = tip(o, 'X', random.choice([0, 0, 0, 4, 78, 20]), (random.gauss(-.62, .42), random.gauss(-.02, .50)), spin=random.uniform(0, 360), z=max(0, random.gauss(0, .06))); out.append(o2)
    return out

def kmat(x, y, yaw, roll, lift, s=.74, pitch=0):
    """pitch lifts the handle about the tip, so it clears food nearer the viewer"""
    t = Vector((0, 2.25*s, 0)); return Matrix.Translation((x, y, lift))@Matrix.Rotation(rad(yaw), 4, 'Z')@Matrix.Translation(t)@Matrix.Rotation(rad(-pitch), 4, 'X')@Matrix.Translation(-t)@Matrix.Rotation(rad(-roll), 4, 'Y')@Matrix.Scale(s, 4)
def knife(x, y, yaw, roll, lift, s=.74, pitch=0):
    st = mat('steel', '#c9d0d6', rough=.3, metal=1); nt = st.node_tree
    if 'hm' not in nt.nodes:
        b = nt.nodes['Principled BSDF']; tc = nt.nodes.new('ShaderNodeTexCoord'); tc.name = 'hm'; vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 4.6; vo.feature = 'SMOOTH_F1'; sp = nt.nodes.new('ShaderNodeSeparateXYZ'); mr = nt.nodes.new('ShaderNodeMapRange')
        nz = nt.nodes.new('ShaderNodeTexNoise'); nz.inputs['Scale'].default_value = 2.2; ad = nt.nodes.new('ShaderNodeMath'); ad.operation = 'MULTIPLY_ADD'; ad.inputs[1].default_value = .22
        mr.inputs[1].default_value = .50; mr.inputs[2].default_value = .56; mu = nt.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = .05; bp.inputs['Strength'].default_value = .38; K = nt.links.new
        K(tc.outputs['Object'], vo.inputs['Vector']); K(tc.outputs['Object'], sp.inputs[0]); K(tc.outputs['Object'], nz.inputs['Vector']); K(nz.outputs[0], ad.inputs[0]); K(sp.outputs[0], ad.inputs[2]); K(ad.outputs[0], mr.inputs[0]); K(vo.outputs[0], mu.inputs[0]); K(mr.outputs[0], mu.inputs[1]); K(mu.outputs[0], bp.inputs['Height']); K(bp.outputs[0], b.inputs['Normal'])
        rp = nt.nodes.new('ShaderNodeValToRGB'); rp.color_ramp.elements[0].color = srgb('#eef2f4'); rp.color_ramp.elements[1].color = srgb('#a7b2bc'); K(mr.outputs[0], rp.inputs[0]); K(rp.outputs[0], b.inputs['Base Color'])
    co = mat('lacquer', '#1f45b8', rough=.16, coat=1); br = mat('brass', '#d9a441', rough=.22, metal=1); O = []; N = 60; Mz = 14; bm = bmesh.new(); H = 1.12; Y0, Y1 = -1.95, 2.25
    def edge(t): return .05*(2*t-1)**2+(.26*max(0, (t-.72)/.28)**2.2)
    def spine(t): return H-(.80*max(0, (t-.62)/.38)**2.5)
    top, bot = [], []
    for i in range(N+1):
        t = i/N; yy = lerp(Y0, Y1, t); e, sp_ = edge(t), max(edge(t)+.004, spine(t)); ro, ru = [], []
        for j in range(Mz+1): k = j/Mz; xx = lerp(e, sp_, k); th = .045*min(1, (xx-e)/.6+.02); ro.append(bm.verts.new((xx, yy, th))); ru.append(bm.verts.new((xx, yy, -th)))
        top.append(ro); bot.append(ru)
    for i in range(N):
        for j in range(Mz): bm.faces.new((top[i][j], top[i][j+1], top[i+1][j+1], top[i+1][j])); bm.faces.new((bot[i][j], bot[i+1][j], bot[i+1][j+1], bot[i][j+1]))
        bm.faces.new((top[i][Mz], bot[i][Mz], bot[i+1][Mz], top[i+1][Mz])); bm.faces.new((top[i][0], top[i+1][0], bot[i+1][0], bot[i][0]))
    for q in (0, N):
        for j in range(Mz): bm.faces.new((top[q][j], bot[q][j], bot[q][j+1], top[q][j+1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); O.append(obj('blade', bm, [st], angle=25)); cx = .72
    def bar(y0, y1, w0, w1, m, n=8, bev=.03):
        R = []
        for (yy, w) in ((y0, w0-bev), (y0+bev, w0), (y1-bev, w1), (y1, w1-bev)): R.append([Vector((cx+w*math.cos(t)*1.0, yy, w*.82*math.sin(t))) for t in (2*math.pi*(j+.5)/n for j in range(n))])
        O.append(obj('bar', loft(R), [m], angle=20))
    bar(-2.2, -1.86, .12, .15, br, 24); bar(-2.56, -2.18, .24, .245, br); bar(-5.05, -2.56, .235, .275, co); bar(-5.17, -5.05, .27, .262, br)
    for o in O: o.matrix_world = kmat(x, y, yaw, roll, lift, s, pitch)
    return O

def tape(x, y, w, rot, h=.40, col='#dfe9f2', z=.012, curl=0, m=None):
    m = m or mat('tape'+col, col, rough=.7, bump=(14, .012, .2)); bm = bmesh.new(); n = 40; V = []; r = random.Random(int(x*100+y*37))
    for i in range(n+1):
        u = i/n; jag = lambda: r.uniform(-.018, .018) if i in (0, n) else 0; xx = (u-.5)*w; zz = z+.006*mnoise.noise(Vector((xx*2, y, 0)))+curl*max(0, (u-.6)/.4)**2; V.append([bm.verts.new((xx+jag(), (q/5-.5)*h, zz)) for q in range(6)])
    for i in range(n):
        for q in range(5): bm.faces.new((V[i][q], V[i+1][q], V[i+1][q+1], V[i][q+1]))
    o = obj('tape', bm, [m]); o.matrix_world = Matrix.Translation((x, y, 0))@Matrix.Rotation(rad(rot), 4, 'Z'); md = o.modifiers.new('s', 'SOLIDIFY'); md.thickness = .012; return o
def drops(cx, cy, n, sx, sy, col='#efe6c4'):
    m = mat('drop'+col, col, rough=.03, trans=.85, coat=1, spec=.8)
    for _ in range(n):
        r = min(.05, abs(random.gauss(.02, .02))+.012); o = obj('d', lathe([(max(.0005, r*math.sin(a)), r*.45*(1-math.cos(a))) for a in (math.pi*q/10 for q in range(11))], 18), [m]); o.matrix_world = Matrix.Translation((random.gauss(cx, sx), random.gauss(cy, sy), .003))
def rbox(sx, sy, sz, r, m, name='box'):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); uv = bm.loops.layers.uv.new('UVMap')
    for v in bm.verts: v.co = Vector((v.co.x*sx, v.co.y*sy, v.co.z*sz))
    for f in bm.faces:
        for l in f.loops: l[uv].uv = (l.vert.co.x/sx+.5, l.vert.co.y/sy+.5)
    ve = [e for e in bm.edges if abs(e.verts[0].co.z-e.verts[1].co.z) > sz*.5]; bmesh.ops.bevel(bm, geom=ve, offset=r, segments=14 if RES == 1 else 5, affect='EDGES', profile=.5)
    o = obj(name, bm, [m], angle=50); b = o.modifiers.new('b', 'BEVEL'); b.width = min(.07, sz*.3); b.segments = 5 if RES == 1 else 2; b.limit_method = 'ANGLE'; b.angle_limit = rad(50); return o

# ---------------- set
BW, BH = (13.2, 8.2) if not PORT else (7.6, 12.6); BT = .55     # the same as BOARD in src/kitchen/config.ts
def setdress():
    t = mat('tile', tex='tile_col', rough=.13, coat=.5, bump=('tile_h', .35, .55), extend='REPEAT'); bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap'); f = bm.faces.new([bm.verts.new(p) for p in ((-15, -15, 0), (15, -15, 0), (15, 15, 0), (-15, 15, 0))])
    for l in f.loops: l[uv].uv = (l.vert.co.x/20+.52, l.vert.co.y/20+.485)
    nt = t.node_tree; b = nt.nodes['Principled BSDF']; g = nt.nodes.new('ShaderNodeTexImage'); g.image = img('tile_grout', True); mr = nt.nodes.new('ShaderNodeMapRange'); mr.inputs[3].default_value = .13; mr.inputs[4].default_value = .8; nt.links.new(g.outputs[0], mr.inputs[0]); nt.links.new(mr.outputs[0], b.inputs['Roughness'])
    o = obj('counter', bm, [t]); o.location.z = -BT-.12
    w = mat('wood', tex='wood_col', rough=.5, coat=.06, bump=('wood_h', .02, .4)); nt = w.node_tree; b = nt.nodes['Principled BSDF']; base = b.inputs['Base Color'].links[0].from_node
    k = nt.nodes.new('ShaderNodeTexImage'); k.image = img('board_'+({'default': 'clean', 'hover': 'clean', 'portrait_default': 'clean', 'fish_idle': 'clean', 'motion': 'clean', 'plate_sun': 'clean', 'plate_shade': 'clean', 'plate_sun_p': 'clean', 'plate_shade_p': 'clean'}.get(STATE, STATE)), True); mx = nt.nodes.new('ShaderNodeMixRGB'); mx.inputs[2].default_value = srgb('#6b3f1c'); mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul.inputs[1].default_value = .82
    nt.links.new(k.outputs[0], mul.inputs[0]); nt.links.new(mul.outputs[0], mx.inputs[0]); nt.links.new(base.outputs[0], mx.inputs[1]); nt.links.new(mx.outputs[0], b.inputs['Base Color'])
    b1 = [n for n in nt.nodes if n.type == 'BUMP'][0]; b2 = nt.nodes.new('ShaderNodeBump'); b2.invert = True; b2.inputs['Distance'].default_value = .05; b2.inputs['Strength'].default_value = .9; nt.links.new(k.outputs[0], b2.inputs['Height']); nt.links.new(b1.outputs[0], b2.inputs['Normal']); nt.links.new(b2.outputs[0], b.inputs['Normal'])
    bd = rbox(max(BW, BH), min(BW, BH), BT, .42, w, 'board'); bd.location.z = -BT/2-.0005
    if PORT: bd.rotation_euler.z = rad(90)
def stitch(m, x, y, cap, turn):
    """works the name (art/name.py) into a cloth: left end and foot of its first letter, and the height of a capital, in units on the counter"""
    nt = m.node_tree; b = nt.nodes['Principled BSDF']; i = img('name'); u = cap/360; pad = 120*u; a = rad(turn); w, h = i.size
    g = nt.nodes.new('ShaderNodeNewGeometry'); mp = nt.nodes.new('ShaderNodeMapping'); mp.vector_type = 'TEXTURE'; mp.inputs['Location'].default_value = (x-pad*math.cos(a)+pad*math.sin(a), y-pad*math.sin(a)-pad*math.cos(a), 0); mp.inputs['Rotation'].default_value = (0, 0, a); mp.inputs['Scale'].default_value = (w*u, h*u, 1); nt.links.new(g.outputs['Position'], mp.inputs['Vector'])
    def tex(n, data):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(n, data); t.extension = 'CLIP'; nt.links.new(mp.outputs[0], t.inputs['Vector']); return t
    c, t = tex('name', False), tex('name_h', True); mx = nt.nodes.new('ShaderNodeMixRGB'); nt.links.new(c.outputs['Alpha'], mx.inputs[0]); nt.links.new(b.inputs['Base Color'].links[0].from_socket, mx.inputs[1]); nt.links.new(c.outputs[0], mx.inputs[2]); nt.links.new(mx.outputs[0], b.inputs['Base Color'])
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Distance'].default_value = .14*cap; bp.inputs['Strength'].default_value = 1
    # outside the picture the height is 0, so it only counts within
    sx = nt.nodes.new('ShaderNodeMixRGB'); sx.inputs[1].default_value = (.30, .30, .30, 1); nt.links.new(t.outputs['Alpha'], sx.inputs[0]); nt.links.new(t.outputs[0], sx.inputs[2]); nt.links.new(sx.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], b.inputs['Normal'])
def towel(x, y, rot, sx, sy, dens=1):
    """laid along the counter, stripes at the far end only so the name has clean cloth"""
    m = mat('linen', tex='linen', rough=.9); bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap'); n = 130; V = []
    def tv(c): t = 1-(1-c)*sy/5.2*dens; return t if t > .7 else .3+abs((.7-t) % .8-.4)
    for i in range(n+1):
        V.append([])
        for j in range(n+1):
            u, v = i/n, j/n; p = Vector((u*2, v*4, 0)); z = .05+.09*max(0, math.sin(v*9+1.3*mnoise.noise(p)+u*1.2))**2+.05*mnoise.noise(p*1.4); V[-1].append(bm.verts.new(((u-.5)*sx+.05*math.sin(v*6), (v-.5)*sy+.08*math.sin(u*5), max(.03, z))))
    for i in range(n):
        for j in range(n):
            f = bm.faces.new((V[i][j], V[i+1][j], V[i+1][j+1], V[i][j+1]))
            for l, (a, c) in zip(f.loops, ((i, j), (i+1, j), (i+1, j+1), (i, j+1))): l[uv].uv = (a/n*.6, tv(c/n))
    o = obj('towel', bm, [m]); o.modifiers.new('s', 'SOLIDIFY').thickness = .05; o.matrix_world = Matrix.Translation((x, y, -BT-.10))@Matrix.Rotation(rad(rot), 4, 'Z'); return o
def bowl(x, y, r=1.35):
    e = mat('enamel', '#f4f3ec', rough=.12, coat=1); c = mat('cobalt', '#1f45b8', rough=.14, coat=1); s = r/1.35
    P = [(.01, .10), (.55, .10), (.85, .2), (1.08, .45), (1.22, .82), (1.27, 1.0)]; o = obj('bowl', loft([[Vector((a*s*math.cos(t), a*s*math.sin(t), z*s)) for t in (2*math.pi*j/K(96) for j in range(K(96)))] for a, z in P], cap=False), [e]); o.modifiers.new('s', 'SOLIDIFY').thickness = -.06
    rim = tube([Vector((1.30*s*math.cos(t), 1.30*s*math.sin(t), 1.0*s)) for t in (2*math.pi*j/K(128) for j in range(K(128)+1))], lambda q: .055, K(14), m=c); O = [o, rim]
    for q in O: q.matrix_world = Matrix.Translation((x, y, -BT-.1))
    pz = -BT-.1+.12
    for (dx, dy, k) in ((.1, .1, 0), (-.25, .2, 1), (.2, -.25, 2)):   # a few scraps so its job is obvious
        P_ = [Vector((x+dx+.28*math.cos(a+k*2), y+dy+.2*math.sin(a+k*2), pz+.06+.04*k)) for a in (q/14*3.6 for q in range(15))]; sc = tube(P_, lambda s_: .06*math.sin(math.pi*min(1, max(0, s_*.94+.03))), 10, lambda s_: .4, col=lambda s_, j: scol(.35+.3*s_, j), m=vcol_mat('scal')); sc['prop'] = f'scrap{k}'
def radio(x, y, rot):
    body = mat('radiob', '#e8573f', rough=.22, coat=.8); gr = mat('grille', '#f2ead8', rough=.4); dk = mat('dark', '#2a2320', rough=.5); br = mat('brass', '#d9a441', rough=.22, metal=1); O = []
    def add(o, dx, dy, dz): bake(o, Matrix.Identity(4)); o.location = (dx, dy, dz); O.append(o)
    add(rbox(1.72, 2.62, .62, .26, body), 0, 0, .31); add(rbox(1.42, 1.36, .05, .16, gr), 0, .42, .635)
    for i in range(9):
        for j in range(8):
            if (i in (0, 8)) and (j in (0, 7)): continue
            add(obj('hole', lathe([(.001, 0), (.045, 0), (.045, .006), (.001, .006)], 14), [dk]), -.56+i*.14, .42-.49+j*.14, .661)
    add(rbox(.72, .30, .05, .06, gr), -.32, -.62, .635); add(rbox(.03, .24, .02, .008, body), -.42, -.62, .67)
    for (dx, dy, r) in ((.42, -.66, .24), ): add(obj('knob', lathe([(.001, .0), (r, 0), (r, .16), (r*.9, .2), (r*.7, .21), (.001, .2)], 40, lambda t, z: 1+.02*math.cos(18*t)), [br]), dx, dy, .62); add(rbox(.035, .2, .02, .008, dk), dx, dy+.1, .835)
    add(obj('led', lathe([(.04*math.sin(a)+.0005, -.04*math.cos(a)) for a in (math.pi*q/10 for q in range(11))], 16), [mat('led', '#8cf08a', rough=.1, coat=1)]), -.62, -1.0, .64)
    add(tube([Vector((.70, -1.0, 0)), Vector((.70, .2, .02)), Vector((.70, 1.12, .03))], lambda s: .028, 10, m=br), .0, 0, .67)
    M = Matrix.Translation((x, y, -BT-.12))@Matrix.Rotation(rad(rot), 4, 'Z')
    bpy.context.view_layer.update()
    for o in O: o.matrix_world = M@o.matrix_world
def cards(x, y, rot):
    pm = mat('paper', '#fbf8ef', rough=.8); cb = mat('cobalt', '#1f45b8', rough=.14, coat=1); rd = mat('ruled', '#9fc0d8', rough=.8)
    for i, (dx, dy, r) in enumerate(((.10, -.08, -7), (-.05, .04, 4), (0, 0, 0))):
        o = rbox(1.7, 2.3, .02, .08, pm); o.matrix_world = Matrix.Translation((x+dx, y+dy, -BT-.1+.03*i))@Matrix.Rotation(rad(rot+r), 4, 'Z')
    for k in range(6):
        o = rbox(1.36 if k else 1.0, .035 if k else .13, .004, .001, rd if k else cb); o.matrix_world = Matrix.Translation((x, y, -BT-.1+.074))@Matrix.Rotation(rad(rot), 4, 'Z')@Matrix.Translation((0 if k else -.18, .80-.27*k, 0))
def prop(name, fn, *a):
    was = set(bpy.data.objects); fn(*a)
    for o in set(bpy.data.objects)-was:
        if not o.get('prop') and o.name != 'saltgrains': o['prop'] = name
def dish(x, y):
    e = mat('cel', '#1c2f3a', rough=.15, coat=1); o = obj('dish', lathe([(.001, .05), (.5, .05), (.68, .14), (.76, .26), (.80, .27), (.80, .24), (.70, .08), (.5, 0), (.001, 0)], 80), [e]); o.location = (x, y, -BT-.1); s = mat('salt', '#fbfaf6', rough=.7, sss=.2, bump=(60, .05, .8))
    h = obj('saltheap', lathe([(.50, .05), (.42, .12), (.28, .225), (.1, .29), (.001, .305)][::-1], 60, lambda t, z: 1+.05*math.sin(3*t+1)+.03*math.sin(7*t)), [mat('saltb', '#d9dcd9', rough=.9)]); h.location = (x, y, -BT-.1)
    saltgrains(saltstart(), 0, (x, y), s)
def saltstart():
    """resting place of every crystal: a rough heap with an uneven edge and a few strays (physics.py starts from the same numbers)"""
    rs = np.random.default_rng(9); n = 8000; a = rs.random(n)*6.283; edge = .55+.035*np.sin(3*a+1)+.025*np.sin(7*a)+.02*np.sin(13*a+2); q = np.sqrt(rs.random(n))*edge; st = rs.random(n) < .035; q[st] = rs.uniform(.5, .73, st.sum())
    return np.stack([q*np.cos(a), q*np.sin(a), np.interp(q, [0, .1, .28, .45, .55, .62, .72, .8], [.33, .315, .25, .15, .07, .09, .20, .30])+rs.random(n)**2*.035], 1)
def saltgrains(P, lift, at=None, m=None):
    """loose crystals on the heap, one mesh so the motion study can make them jump"""
    n = len(P); rs = np.random.default_rng(2); cube = np.array([(a, b, c) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)])*.5; q = rs.normal(size=(n, 4)); q /= np.linalg.norm(q, axis=1, keepdims=True); w, x, y, z = q.T
    Rm = np.stack([np.stack([1-2*(y*y+z*z), 2*(x*y-w*z), 2*(x*z+w*y)], 1), np.stack([2*(x*y+w*z), 1-2*(x*x+z*z), 2*(y*z-w*x)], 1), np.stack([2*(x*z-w*y), 2*(y*z+w*x), 1-2*(x*x+y*y)], 1)], 1); V = (np.einsum('nij,kj->nki', Rm, cube)*(.011+.013*rs.random(n)**2)[:, None, None]+np.asarray(P)[:, None]+[0, 0, lift+.004]).reshape(-1, 3)
    o = bpy.data.objects.get('saltgrains')
    if o is None: me = bpy.data.meshes.new('salt'); me.from_pydata(V.tolist(), [], [[a+8*k for a in f] for k in range(n) for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3))]); o = bpy.data.objects.new('saltgrains', me); C.objects.link(o); me.materials.append(m); me.materials.append(mat('saltc', '#dfe6ea', rough=.12, trans=.45)); me.materials.append(mat('salts', '#c9ced0', rough=.5)); me.polygons.foreach_set('material_index', np.repeat(rs.choice(3, n, p=[.62, .24, .14]), 6).astype('i4')); o.location = (*at, -BT-.1)
    else: o.data.vertices.foreach_set('co', V.ravel().astype('f4')); o.data.update()

# ---------------- compose
Q = 4.4
if not PORT:
    L = dict(fish=(-3.0, 1.7, 5, 0, .88), tomato=(1.45, 1.9, 0, 0, .90), cheese=(4.2, 1.45, 84, 0, .86), eggplant=(-3.2, -1.45, -7, 0, .84), carrot=(.40, -1.6, 80, 0, .88), scallion=(3.35, -1.85, 5, 0, .72))
    TP = dict(tomato=(1.85, .44, -3), cheese=(4.25, -.44, 4), eggplant=(-2.95, -2.62, -7), carrot=(.25, -3.25, 4), scallion=(4.55, -2.97, 3))
else:
    L = dict(fish=(-.42, 4.0, 0, 0, .94), tomato=(-1.75, 1.75, 0, 0, .96), cheese=(1.75, 1.75, 80, 0, .98), eggplant=(-1.15, -1.0, -7, 0, .84), carrot=(2.7, -1.72, 82, 0, .72), scallion=(-.5, -4.1, 5, 0, .86))
    TP = dict(tomato=(-1.9, .34, -3), cheese=(1.6, -.05, 4), eggplant=(-1.7, -2.08, -7), carrot=(2.55, -3.14, -3), scallion=(-1.7, -5.08, 3))
EXPORT = STATE in ('export', 'plate_sun', 'plate_shade', 'plate_sun_p', 'plate_shade_p', 'gobo', 'lut'); GARN = STATE[8:] if STATE.startswith('garnish_') else ''
SPECIAL = EXPORT or bool(GARN) or STATE in ('tray', 'tray_plain', 'tray_tomato', 'tray_m', 'coin', 'knives')
def rrect(w, h, r, z, n=14):
    P = []
    for (cx, cy, a0) in ((w/2-r, h/2-r, 0), (-w/2+r, h/2-r, 90), (-w/2+r, -h/2+r, 180), (w/2-r, -h/2+r, 270)): P += [Vector((cx+r*math.cos(rad(a0+90*q/n)), cy+r*math.sin(rad(a0+90*q/n)), z)) for q in range(n+1)]
    return P
def tray(w, h):
    e = mat('enamel', '#f4f3ec', rough=.12, coat=1); c = mat('cobalt', '#1f45b8', rough=.14, coat=1); pm = mat('paper', '#fbf8ef', rough=.85, bump=(9, .01, .15))
    R = [rrect(w+a, h+a, .55+a/2, z) for a, z in ((-.62, 0), (-.3, .06), (-.12, .25), (-.02, .50), (.02, .52), (-.04, .52), (-.16, .27), (-.36, .10), (-.66, .06))]; obj('tray', loft(R), [e], angle=60)
    p = rrect(w+.02, h+.02, .56, .53); tube(p+[p[0]], lambda q: .085, 14, m=c); o = rbox(w-.9, h-.9, .02, .12, pm); o.location.z = .085
if STATE in ('tray', 'tray_plain', 'tray_tomato', 'tray_m'):
    tw, th = (11.6, 8.0) if STATE != 'tray_m' else (7.9, 15.2); tray(tw, th)
if STATE == 'tray_tomato': place(tomato(True), -tw/2+1.55, th/2-1.35, 12, z=.56, s=.62)
if STATE in ('tray', 'tray_m'): o = eggplant(dict(bare=1, **{'from': .1}, n=3, gap=.2, step=.62, lean=[84, 86, 87], jit=[0, .09, -.06, .05, 0], end=9)); bpy.data.objects.remove(o[0]); bpy.data.objects.remove(o[-1]); place(o[1:-1], -tw/2+.62, th/2-(.72 if STATE == 'tray' else 1.15), 24, z=.56, s=.92)
if GARN:                # a few slices for the corner of a window; the shadow falls on an invisible sheet
    sh = bpy.data.objects.new('sheet', bpy.data.meshes.new('sheet')); sh.data.from_pydata([(-9, -9, 0), (9, -9, 0), (9, 9, 0), (-9, 9, 0)], [], [(0, 1, 2, 3)]); C.objects.link(sh); sh.is_shadow_catcher = True
    if GARN == 'tomato': place(tomato(True), .1, .1, 12, s=.74)
    if GARN == 'eggplant': o = eggplant(dict(bare=1, **{'from': .1}, n=3, gap=.2, step=.62, lean=[84, 86, 87], jit=[0, .09, -.06, .05, 0], end=9)); bpy.data.objects.remove(o[0]); bpy.data.objects.remove(o[-1]); place(o[1:-1], -1.05, -.35, 24, s=1)
    if GARN == 'carrot':
        o = carrot(True); [bpy.data.objects.remove(q) for q in o[:1]+o[7:]]; [bake(q, Matrix.Translation(Vector(((.0, -.55, .5, -.9, .75, .1)[i], (.45, -.1, -.15, .75, .7, -.8)[i], .05*i))-Vector((*center(q).xy, 0)))) for i, q in enumerate(o[1:7])]; place(o[1:7], 0, 0, 0, s=1.15)
    if GARN == 'cheese': place(cheese(True), 0, 0, 24, s=.92)
    if GARN == 'fish':      # only the two steaks that lie on their cut face, without their fins
        o = fish(True); keep = [q for q in o if -1.05 < center(q).x < 1.12 and q.data.materials and q.data.materials[0].name.startswith('fish')]; [bpy.data.objects.remove(q) for q in o if q not in keep]; place(keep, -.12, .1, 8, s=1.3)
    if GARN == 'scallion': o = scallion(True); keep = [q for q in o if q.name.startswith('ring')]; [bpy.data.objects.remove(q) for q in o if q not in keep]; place(keep, .75, .05, 0, s=1.25)
if STATE == 'coin': o = eggplant(dict(bare=1, **{'from': .1}, n=1, gap=0, step=0, lean=[90], jit=[0]*5)); bpy.data.objects.remove(o[0]); bpy.data.objects.remove(o[-1]); c = center(o[1]); place([o[1]], -c.x, -c.y, 0)
if STATE == 'knives':
    for q, (dx, y, pt) in enumerate(((0, .15, 6), (.12, .62, 19), (.05, -.94, 15), (-.22, -1.09, 1))): knife(-6.0+q*4.0+dx-.72, y, 90+pt, 0, .3, .50)      # side view: the same grip through one chop
if not SPECIAL:
    setdress()
    allc = STATE in ('all', 'portrait_all'); jit = [.0, .05, -.04, .06, -.03]
    cc = None
    if STATE == 'cut': cc = dict(**{'from': .55}, n=4, gap=.70, step=.27, lean=[38, 62, 78, 84], jit=jit, end=.72, endrot=-10)
    if STATE == 'after' or allc: cc = dict(**{'from': .35}, n=6, gap=.68, step=.29, lean=[76, 78, 78, 80, 82, 84], jit=jit, end=.74, endrot=-24)
    if allc: cc.update(n=5, gap=.60, step=.27, end=.66)
    if STATE == 'portrait_after': cc = dict(**{'from': .35}, n=6, gap=.62, step=.29, lean=[76, 78, 78, 80, 82, 84], jit=jit, end=.74, endrot=-24)
    if STATE == 'fish_idle': L.update(fish=(-1.62, 1.75, -9, 0, .88), tomato=(2.02, 2.12, -14, 0, .90), cheese=(4.38, 1.62, 96, 0, .86), eggplant=(-3.3, -1.52, -11, 0, .82), carrot=(.62, -1.68, 68, 0, .92))
    if STATE == 'fish_fold': L['fish'] = (-2.85, 2.62, 2, 0, .88)
    if STATE == 'fish_leap': L.update(fish=(-.42, 1.95, 4, 0, .92), tomato=(2.30, 2.32, -34, 0, .90), cheese=(4.42, 1.75, 104, 0, .86), carrot=(.95, -1.72, 62, 0, .88))
    hov = .16 if STATE == 'hover' else 0; x, y, r, _, cs_ = L['eggplant']
    if STATE == 'motion':
        for n, f in (('eggplant', eggplant), ('fish', fish), ('tomato', tomato), ('cheese', cheese), ('carrot', carrot), ('scallion', scallion)):
            G_ = f()
            for o in G_: o['food'] = n
            if n == 'scallion': place(G_, *L[n])
    else: place(eggplant(cc), x-(.22 if cc else 0), y, r, z=hov, s=cs_*(1.03 if hov else 1))
    for n, f in () if STATE == 'motion' else (('fish', fish), ('tomato', tomato), ('cheese', cheese), ('carrot', carrot), ('scallion', scallion)): place(f(allc and n), *((1.62, 1.98, 0, 0, .74) if allc and n == 'tomato' and not PORT else L[n]))
    W_ = dict(carrot=1.3, tomato=1.2, cheese=2.0, eggplant=1.75, scallion=1.65); hot = {'hover': 'eggplant', 'cut': 'eggplant'}.get(STATE)
    done = list(W_) if allc else ['eggplant'] if STATE in ('after', 'portrait_after') else []
    for n, (tx, ty, tr) in TP.items(): tape(tx, ty, W_[n]*(1.48 if PORT else 1), tr, .58 if PORT else .40, col='#17359a' if n == hot else '#cfe3f1', curl=.16 if n == hot else .03)
    if cc: a = rad(r); drops(x+.75*math.cos(a), y+.1, 60 if STATE == 'cut' else 40, .6, .5)
    if STATE.startswith('fish_'):
        fx, fy = L['fish'][:2]; drops(fx, fy-.5, 13, 1.3, .7, '#d8eef4'); wm = mat('spray', '#e6f6fb', rough=.02, trans=.9, coat=1)
        for _ in range(9):
            q = abs(random.gauss(.03, .015))+.012; o = obj('sp', lathe([(max(.0005, q*math.sin(a)), -q*math.cos(a)) for a in (math.pi*w/10 for w in range(11))], 16), [wm]); o.matrix_world = Matrix.Translation((random.gauss(fx, 1.5), random.gauss(fy-.1, .8), random.uniform(.3, 1.8)))
    if allc: drops(L['tomato'][0]+.1, L['tomato'][1]-.3, 50, .75, .65, '#f0502c'); 
if not SPECIAL:
    if not PORT:
        towel(-5.4, 4.66, -91.5, 2.9, 7.2); prop('radio', radio, -6.95, -2.35, 4); prop('bowl', bowl, 7.15, 3.35); prop('cards', cards, 7.0, -1.9, -8); prop('dish', dish, 6.75, .72)
        tape(-6.85, -4.05, 1.15, 3, .36, col='#cfe3f1', z=-BT-.10); tape(7.0, 1.72, 1.25, -3, .34, col='#cfe3f1', z=-BT-.10); tape(6.95, -3.42, 1.45, -6, .36, col='#cfe3f1', z=-BT-.10)
    else: towel(-1.9, 7.75, -92, 3.2, 6.6, 1.9); bowl(2.95, 7.72, 1.05); radio(-2.35, -7.2, 88); cards(1.9, -7.25, 82); tape(-2.35, -8.42, 2.0, 2, .55, col='#cfe3f1', z=-BT-.10); tape(2.75, 6.12, 2.0, -3, .55, col='#cfe3f1', z=-BT-.10); tape(1.9, -8.42, 2.5, -2, .55, col='#cfe3f1', z=-BT-.10)
    KN = dict(default=(2.66, -.72, 3, 48, 1.25, .74, 7), hover=(-2.2, -1.62, -7, 50, 1.45, .74, 9), cut=(-2.72, -1.44, -7, 60, .02, .74, 4), after=(2.66, -.72, 3, 48, 1.25, .74, 7), all=(-.9, -4.86, 90, 5, -.52), fish_idle=(2.66, -.72, 3, 48, 1.25, .74, 7), fish_tail=(-1.22, 1.75, 4, 60, .02, .74, 14), fish_head=(-4.52, 1.55, 5, 60, .02, .74, 21), fish_fold=(-2.85, .34, 3, 60, .02, .74, 21), fish_leap=(-3.55, 1.0, 6, 50, 1.3, .74, 9))
    if STATE in KN: knife(*KN[STATE])
if STATE == 'hover':       # chalk guide: where the blade will land
    g = bpy.data.materials.new('guide'); g.use_nodes = True; e = g.node_tree.nodes['Principled BSDF']; e.inputs['Emission'].default_value = (1, 1, 1, 1); e.inputs['Emission Strength'].default_value = 1.1
    kx, ky, yw = KN['hover'][:3]
    for i in range(6):
        o = rbox(.035, .12, .012, .015, g); o.matrix_world = Matrix.Translation((kx, ky, 1.30))@Matrix.Rotation(rad(yw), 4, 'Z')@Matrix.Translation((-.17, -.52+i*.21, 0)); o.visible_shadow = False

# ---------------- light: late-morning sun through a mullioned window, upper left
def sun_dir(az, el): return Vector((math.cos(rad(az))*math.cos(rad(el)), math.sin(rad(az))*math.cos(rad(el)), math.sin(rad(el))))
D = sun_dir(138, 47); sd = bpy.data.lights.new('sun', 'SUN'); sd.energy = 5.6; sd.color = (1, .87, .68); sd.angle = rad(1.1); so = bpy.data.objects.new('sun', sd); so.rotation_euler = D.to_track_quat('Z', 'Y').to_euler(); C.objects.link(so)
wd = bpy.data.worlds.new('w'); S.world = wd; wd.use_nodes = True; bg = wd.node_tree.nodes['Background']; bg.inputs[0].default_value = (.70, .84, 1, 1); bg.inputs[1].default_value = .40
gm = mat('gobo', '#000000')
def gobo(o): o.visible_camera = False; o.visible_glossy = False; o.visible_diffuse = False; o.visible_transmission = False
def bar(cx, cy, w, l, rot, dist=17):
    o = rbox(w, l, .05, .01, gm); o.matrix_world = Matrix.Translation(D*dist)@Matrix.Translation((cx, cy, 0))@Matrix.Rotation(rad(rot), 4, 'Z'); gobo(o)
NOGOBO = SPECIAL and not (STATE == 'gobo' or STATE.startswith('plate'))
NOGOBO or bar(-3.6, 0, .5, 40, -24); NOGOBO or bar(3.9, 0, .5, 40, -24); NOGOBO or bar(0, 2.9, 40, .45, -24); NOGOBO or bar(-14.6, 0, 8, 40, -24); NOGOBO or bar(14.6, 0, 8, 40, -24)
for i in range(0 if NOGOBO else 11):       # a herb pot on the sill
    a = i*2.4; o = obj('leaf', lathe([(.001, 0), (.34, .001), (.34, .02), (.001, .021)], 24), [gm]); o.matrix_world = Matrix.Translation(D*9)@Matrix.Translation((-7.6+1.5*math.cos(a)*(i/11)**.5, 3.4+1.7*math.sin(a)*(i/11)**.5, 0))@Matrix.Rotation(a, 4, 'Z')@Matrix.Diagonal((1.7, .8, 1, 1)); gobo(o)
for (px, py) in ((-9.2, 8.4), (-7.0, 9.7), (-10.5, 6.2), (-8.3, 7.5)):
    l = bpy.data.lights.new('pane', 'AREA'); l.shape = 'RECTANGLE'; l.size = 1.7; l.size_y = 1.7; l.energy = 130; l.color = (1, .97, .92); o = bpy.data.objects.new('pane', l); o.location = (px, py, 10.5); o.rotation_euler = (Vector((px, py, 10.5))).to_track_quat('Z', 'Y').to_euler(); C.objects.link(o)
cd = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cd); C.objects.link(co); S.camera = co; Z = 34; vw = {'garnish': 4.6, 'tray': 12.8, 'tray_plain': 12.8, 'tray_tomato': 12.8, 'tray_m': 8.6, 'coin': 1.25}.get('garnish' if GARN else STATE, 16 if not PORT else 8.35); co.location = (0, 0, Z); cd.sensor_fit = 'HORIZONTAL'; cd.lens = cd.sensor_width*Z/vw; cd.clip_end = 200
S.render.engine = 'CYCLES'; p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'HIP'; p.refresh_devices()
for d in p.devices: d.use = d.type == 'HIP'
S.cycles.device = 'GPU'; S.cycles.samples = SPP; S.cycles.use_denoising = True; S.cycles.denoiser = 'OPENIMAGEDENOISE'; S.cycles.adaptive_threshold = .02; S.cycles.max_bounces = 8
S.render.film_transparent = SPECIAL; S.render.resolution_x, S.render.resolution_y = RW, RH; S.view_settings.view_transform = 'Filmic'; S.view_settings.look = 'High Contrast'; S.view_settings.exposure = .35; S.render.filepath = OUT; S.render.image_settings.file_format = 'PNG'
if EXPORT: exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'export.py')).read())
elif STATE == 'motion': exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'motion.py')).read())
else: bpy.ops.render.render(write_still=True); print('RENDERED', STATE)
