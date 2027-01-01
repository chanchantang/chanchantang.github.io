"""Writes the files the website loads. Runs inside scene.py (state 'export', 'plate_*', 'gobo' or 'lut'), so the live kitchen uses the same shapes and light as the approved mockups.

food.pack (gzip) + food.json: every part as an indexed shape. Positions are shared between triangles, so a closed body stays closed and can be cut live."""
import gzip
import json
def solid(o):
    """evaluated mesh -> welded positions, triangles, and per-corner normal / uv / colour"""
    dg = bpy.context.evaluated_depsgraph_get(); e = o.evaluated_get(dg); me = e.to_mesh(); M = o.matrix_world; me.calc_loop_triangles(); me.calc_normals_split()
    keys = {}; P = []; remap = []
    for v in me.vertices:
        k = tuple(round(c, 5) for c in v.co)
        if k not in keys: keys[k] = len(P); P.append(M@v.co)
        remap.append(keys[k])
    Rn = M.to_3x3().inverted().transposed(); uvl = me.uv_layers.active.data if me.uv_layers.active else None; col = me.vertex_colors.get('Col') if hasattr(me, 'vertex_colors') else None
    parts = {}
    for t in me.loop_triangles:
        tri = [remap[me.loops[l].vertex_index] for l in t.loops]
        if len(set(tri)) < 3: continue
        name = me.materials[t.material_index].name if len(me.materials) else 'none'; parts.setdefault(name, []).append((tri, t.loops[:]))
    N = [(Rn@l.normal).normalized() for l in me.loops]; UV = [tuple(d.uv) for d in uvl] if uvl else None; CO = [tuple(d.color)[:3] for d in col.data] if col else None
    e.to_mesh_clear(); return P, parts, N, UV, CO
def opened(parts):
    c = {}
    for L_ in parts.values():
        for tri, _ in L_:
            for a, b in ((0, 1), (1, 2), (2, 0)): k = (tri[a], tri[b]); c[k] = c.get(k, 0)+1
    return sum(1 for (a, b), n in c.items() if c.get((b, a), 0) != n)
class Pack:
    def __init__(s): s.buf = bytearray(); s.items = {}
    def put(s, a):
        while len(s.buf) % 4: s.buf.append(0)
        at = len(s.buf); s.buf += a.tobytes(); return [at, int(a.size)]
    def add(s, group, o, closed):
        P, parts, N, UV, CO = solid(o); bad = opened(parts)
        if closed and bad: raise SystemExit(f'{group}/{o.name}: {bad} open edges, cannot be cut')
        P = np.array([tuple(p) for p in P]); lo = P.min(0); hi = P.max(0); q = np.round((P-lo)/np.maximum(hi-lo, 1e-6)*65535).astype('<u2')
        ak = {}; an = []; au = []; ac = []; tri = []; cor = []; mats = []
        for m, L_ in parts.items():
            mats.append([m, len(L_)])
            for t, ls in L_:
                tri += t
                for l in ls:
                    n = tuple(int(round(c*127)) for c in N[l]); u = tuple(round(c, 4) for c in UV[l]) if UV else (0, 0); c_ = tuple(int(round((max(0, c)**(1/2.2) if False else c)*255)) for c in CO[l]) if CO else None; k = (n, u, c_)
                    if k not in ak: ak[k] = len(an); an.append(n); au.append(u); ac.append(c_)
                    cor.append(ak[k])
        r = dict(lo=[round(float(v), 5) for v in lo], hi=[round(float(v), 5) for v in hi], mats=mats, pos=s.put(q), tri=s.put(np.array(tri, '<u2')), cor=s.put(np.array(cor, '<u2')), nor=s.put(np.array(an, 'i1')), closed=not bad)
        if any(u != (0, 0) for u in au): r['uv'] = s.put(np.array(au, '<f4'))
        if CO: r['col'] = s.put(np.array(ac, 'u1'))
        s.items.setdefault(group, []).append(r); return len(tri)//3
OUTD = os.path.dirname(OUT)
if STATE == 'export':
    pk = Pack(); tot = {}
    def group(name, objs, closed):
        bpy.context.view_layer.update(); n = sum(pk.add(name, o, closed) for o in objs); tot[name] = n; print('RENDERED', name, len(objs), 'parts', n, 'triangles')
        for o in list(objs): bpy.data.objects.remove(o)
    for n, f in (('eggplant', eggplant), ('tomato', tomato), ('carrot', carrot), ('cheese', cheese), ('fish', fish)): group(n, f(), True)
    sc = scallion(); st = sc
    by = [[o for o in st if o['stalk'] == k] for k in range(4)]
    for k in range(4): group(f'stalk{k}', by[k], True)
    group('knife', knife(0, 0, 0, 0, 0, 1), False)
    for o in list(bpy.data.objects): 
        if o.type == 'MESH': bpy.data.objects.remove(o)
    for n, f, a in (('radio', radio, (0, 0, 0)), ('bowl', bowl, (0, 0)), ('cards', cards, (0, 0, 0)), ('dish', dish, (0, 0))):
        was = set(bpy.data.objects); f(*a); new = [o for o in bpy.data.objects if o not in was and o.type == 'MESH']; drop = [o for o in new if o.name.startswith(('salt', 'hole'))]
        for o in drop: bpy.data.objects.remove(o)
        group(n, [o for o in new if o not in drop], False)
    limit = dict(eggplant=9000, tomato=7000, carrot=9000, cheese=7000, fish=12000)
    for n, m in limit.items():
        if tot[n] > m: raise SystemExit(f'{n} has {tot[n]} triangles, limit {m}')
    open(OUTD+'/food.pack', 'wb').write(gzip.compress(bytes(pk.buf), 9, mtime=0)); json.dump(pk.items, open(OUTD+'/food.json', 'w'), separators=(',', ':')); print('RENDERED export', len(pk.buf), 'bytes')
elif STATE == 'lut':
    n = 33; im = bpy.data.images.new('lut', n*n, n, float_buffer=True); px = np.ones((n, n*n, 4), 'f4'); v = 2.0**np.linspace(-10, 6.5, n); v[0] = 0
    b, g, r = np.meshgrid(np.arange(n), np.arange(n), np.arange(n), indexing='ij')
    px[g, b*n+r, 0] = v[r]; px[g, b*n+r, 1] = v[g]; px[g, b*n+r, 2] = v[b]; im.pixels.foreach_set(px.ravel()); im.update(); S.render.image_settings.color_mode = 'RGB'; S.render.image_settings.color_depth = '16'; im.save_render(OUT, scene=S); print('RENDERED lut')
else:
    vw_, vh_ = (26, 22) if STATE == 'gobo' else (15, 20) if PORT else (24, 19); cd.lens = cd.sensor_width*Z/vw_; S.render.film_transparent = False
    if STATE == 'gobo':
        m = mat('white', '#ffffff', rough=1, spec=0); me = bpy.data.meshes.new('p'); me.from_pydata([(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [], [(0, 1, 2, 3)]); o = bpy.data.objects.new('p', me); C.objects.link(o); me.materials.append(m); bg.inputs[1].default_value = 0; sd.color = (1, 1, 1); sd.energy = 4.2; S.cycles.max_bounces = 0
        for l in [o for o in bpy.data.objects if o.name.startswith('pane')]: bpy.data.objects.remove(l)
        S.view_settings.view_transform = 'Standard'; S.view_settings.look = 'None'; S.view_settings.exposure = 0
    else:
        setdress()
        if not PORT: towel(-8.0, 5.12, -91.5, 2.9, 8.6)      # runs off to the left on every screen, so the name in the corner always lies on cloth
        else: towel(-1.9, 7.75, -92, 3.2, 6.6, 1.9)
        stitch(bpy.data.materials['linen'], *((-7.55, 4.35, .43, -1.2) if not PORT else (-3.75, 7.05, .78, -1.6)))      # NAME in src/kitchen/config.ts says where it is
        if os.environ.get('PART'):      # only a part of the picture: left, right, bottom, top, from 0 to 1
            S.render.use_border = S.render.use_crop_to_border = True; S.render.border_min_x, S.render.border_max_x, S.render.border_min_y, S.render.border_max_y = map(float, os.environ['PART'].split(','))
        if 'shade' in STATE: sd.energy = 0
    bpy.ops.render.render(write_still=True); print('RENDERED', STATE)
