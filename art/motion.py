"""Motion study for the mockup: a pre-rendered clip, not app logic. Runs inside scene.py with STATE == 'motion'.
env MOTION=dump writes <texdir>/bodies.npz for physics.py; MOTION=start:end:step renders <texdir>/motion.npz to <outpng without .png>_NNN.png"""
import os, numpy as np
mode = os.environ.get('MOTION', '0:9999:1'); CUTAT = [1.36, 1.14, .92, .70, .48]; bpy.context.view_layer.update()
grp = {}
for o in [o for o in bpy.data.objects if o.get('food')]: grp.setdefault(o['food'], []).append(o)
for n in grp: grp[n].sort(key=lambda o: (not o.name.startswith(n), o.name))
fishP = grp.pop('fish'); PARTS = {n: grp[n] for n in ('tomato', 'cheese', 'carrot')}
for o in grp['scallion']: PARTS.setdefault(f'scal{o["stalk"]}', []).append(o)
egg = grp['eggplant'][0]; caps = grp['eggplant'][1:]; Me = Matrix.Translation((L['eggplant'][0], L['eggplant'][1], 0))@Matrix.Rotation(rad(L['eggplant'][2]), 4, 'Z')@Matrix.Scale(L['eggplant'][4], 4)
PARTS['R_0'] = [egg]
for i, c in enumerate(CUTAT): PARTS[f'R_{i+1}'] = [slab(egg, None, c, (1, 0, 0), 1, euv)]; PARTS[f'P_{i+1}'] = [slab(egg, c, CUTAT[i-1] if i else None, (1, 0, 0), 1, euv)]
M0 = {}
for n, OO in PARTS.items():
    M = Me if n[:2] in ('R_', 'P_') else Matrix.Translation((L[n if n in L else 'scallion'][0], L[n if n in L else 'scallion'][1], 0))@Matrix.Rotation(rad(L[n if n in L else 'scallion'][2]), 4, 'Z')@Matrix.Scale(L[n if n in L else 'scallion'][4], 4)
    M0[n] = M
if mode == 'dump':
    d = dict(names=np.array(list(PARTS)), cuts=np.array(CUTAT))
    for i, (n, OO) in enumerate(PARTS.items()):
        P = [M0[n]@v.co for o in OO if not (n.startswith('scal') and len(o.data.vertices) < 60) and not (n in ('tomato', 'carrot') and o != OO[0]) for v in o.data.vertices]; d[f'pts{i}'] = np.array([tuple(p) for p in P]); d[f'M{i}'] = np.array(M0[n])
    np.savez(TEX+'/bodies.npz', **d); print('RENDERED bodies', list(PARTS))
else:
    D = np.load(TEX+'/motion.npz', allow_pickle=True); nm = [str(n) for n in D['names']]; FPS = int(D['fps']); nf = len(D['X']); away = Matrix.Translation((0, 0, -60))
    # fish mesh follows the simulated cross-sections
    base = [np.array([tuple(v.co) for v in o.data.vertices]) for o in fishP]; zl_ = base[0][:, 2].max()*.5; sx, FS = D['sx'], float(D['FS'])
    def herm(A, x):
        g = np.gradient(A, sx, axis=0); i = np.clip(np.searchsorted(sx, x)-1, 0, len(sx)-2); h = sx[i+1]-sx[i]; t = np.clip((x-sx[i])/h, -.6, 1.2)[:, None]; h = h[:, None]; return (2*t**3-3*t**2+1)*A[i]+(t**3-2*t**2+t)*h*g[i]+(-2*t**3+3*t**2)*A[i+1]+(t**3-t**2)*h*g[i+1]
    nrm = lambda v: v/(np.linalg.norm(v, axis=1, keepdims=True)+1e-9)
    KNF = knife(0, 0, 0, 24, 1.2)
    # water: one mesh, every drop a small sphere stretched along its flight
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1); iv = np.array([tuple(v.co) for v in bm.verts]); iF = [[v.index for v in f.verts] for f in bm.faces]; bm.free(); nd = D['drops'].shape[1]; me = bpy.data.meshes.new('water'); me.from_pydata(np.tile(iv, (nd, 1)).tolist(), [], [[a+len(iv)*k for a in f] for k in range(nd) for f in iF]); wo = bpy.data.objects.new('water', me); C.objects.link(wo); me.materials.append(mat('spraym', '#f4fcff', rough=.03, trans=.55, coat=1, spec=.9)); me.polygons.foreach_set('use_smooth', [True]*len(me.polygons))
    lm = bpy.data.materials.new('ink'); lm.use_nodes = True; nt = lm.node_tree; ti = nt.nodes.new('ShaderNodeTexImage'); ti.image = img('labels'); pb = nt.nodes['Principled BSDF']; pb.inputs['Roughness'].default_value = .8; nt.links.new(ti.outputs[0], pb.inputs['Base Color']); nt.links.new(ti.outputs[1], pb.inputs['Alpha'])
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap'); fc = bm.faces.new([bm.verts.new((x, y, .045)) for x, y in ((-8, -5), (8, -5), (8, 5), (-8, 5))])      # labels.png: transparent 1600 x 1000 text layer
    for l in fc.loops: l[uv].uv = (l.vert.co.x/16+.5, l.vert.co.y/10+.5)
    obj('labels', bm, [lm]).visible_shadow = False
    mk = mat('markm', '#5a3518', rough=.8); marks = []
    for (tc, x, y, yaw, p) in D['hits']:
        bm = bmesh.new(); bm.faces.new([bm.verts.new(q) for q in ((0, -.95, 0), (.022, 0, 0), (0, .95, 0), (-.022, 0, 0))]); o = obj('mark', bm, [mk]); o.matrix_world = Matrix.Translation((x, y+.1, .003))@Matrix.Rotation(rad(yaw), 4, 'Z'); marks.append((tc, o))
    props = {}
    for o in bpy.data.objects:
        if o.get('prop'): props.setdefault(o['prop'], []).append((o, o.matrix_world.copy()))
    pc = dict(radio=(-6.95, -2.35), bowl=(7.15, 3.35), cards=(7.0, -1.9), dish=(6.75, .72), scrap0=(7.25, 3.45), scrap1=(6.9, 3.55), scrap2=(7.35, 3.1)); pn = [str(p) for p in D['props']]; cz0 = co.location.z
    S.render.use_persistent_data = True; a, b, st_ = (int(q) for q in mode.split(':'))
    for f_ in range(a, min(b, nf), st_):
        t = f_/FPS; fc_, fb, fu = D['fc'][f_], D['fb'][f_], D['fu'][f_]
        for o, Bv in zip(fishP, base):
            x = Bv[:, 0]; v = herm(fc_, x)+nrm(herm(fb, x))*Bv[:, 1:2]*FS+nrm(herm(fu, x))*(Bv[:, 2:3]-zl_)*FS; o.data.vertices.foreach_set('co', v.ravel()); o.data.update(); o.matrix_world = Matrix.Identity(4)
        for i, n in enumerate(nm):
            Xb = Matrix.Translation(D['X'][f_][i])@Matrix(D['R'][f_][i]).to_4x4()@Matrix.Translation(-Vector(D['com0'][i])); on = bool(D['on'][f_][i])
            for o in PARTS[n]: o.matrix_world = Xb@M0[n] if on else away
            if on and n[:2] == 'R_':
                for o in caps: o.matrix_world = Xb@M0[n]
        d = D['drops'][f_]; P = d[:, :3]; v = d[:, 3:6]; r = d[:, 6]; age, land = d[:, 7], d[:, 8] > 0; sp = np.linalg.norm(v, axis=1); ax = np.where(sp[:, None] > .1, v/(sp[:, None]+1e-9), [0, 0, 1.]); k = np.where(land, 0, np.minimum(1.1, sp*.035))
        al = iv@ax.T; W = np.tile(iv[None], (nd, 1, 1))+(al.T[..., None]*ax[:, None])*k[:, None, None]; W *= np.where(land, 1.5*np.sqrt(np.clip(1-age/.9, 0, 1)), 1)[:, None, None]*r[:, None, None]; W[land, :, 2] *= .28; W += P[:, None]; W[r == 0] = [0, 0, -60]; wo.data.vertices.foreach_set('co', W.ravel().astype('f4')); wo.data.update()
        for j, n in enumerate(pn):
            z, tx, ty, tr = D['PZ'][f_][j]; c = Vector((*pc[n], -BT-.1)); H = Matrix.Translation(c+Vector((0, 0, z)))@Matrix.Rotation(rad(tr*6), 4, 'Z')@Matrix.Rotation(tx*.05, 4, 'X')@Matrix.Rotation(ty*.05, 4, 'Y')@Matrix.Translation(-c)
            for o, M in props[n]: o.matrix_world = H@M
        saltgrains(D['salt'][f_], float(D['PZ'][f_][pn.index('dish')][0]))
        x, y, yw, rl, lf, pt, _ = D['knife'][f_]; M = kmat(x, y, yw, rl, lf, .74, pt)
        for o in KNF: o.matrix_world = M
        co.location.z = cz0+float(D['cam'][f_])
        for tc, o in marks: o.location.z = -60 if t < tc else .003
        S.render.filepath = f'{OUT[:-4]}_{f_:03d}.png'; bpy.ops.render.render(write_still=True)
    print('RENDERED frames', nf)
