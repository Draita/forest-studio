# blender -b --python build.py -- man|woman|child  -> <who>_rigged.blend (rest pose, next to the script)
# MPFB human with the default rig, MakeHuman clothes, a procedural quilted parka (long coat or short jacket) and a scarf.
import bpy, bmesh, sys, os, importlib, math, json
import numpy as np
from mathutils import Vector, kdtree
S = os.path.dirname(os.path.abspath(__file__))
OUTD = os.environ.get('PEOPLE_OUT', S)
mp = next(importlib.import_module(m) for m in list(sys.modules) if m.endswith('.mpfb'))
SV = mp.MPFB_CONTEXTUAL_INFORMATION['SERVICES']
HS, LS = SV['HumanService'], SV['LocationService']
U = LS.get_user_data()
bpy.ops.wm.read_factory_settings(use_empty=True)
macro = SV['TargetService'].get_default_macro_info_dict()
WHO = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else 'man'
# tint: object-name fragment -> (saturation, rgb multiply), applied when baking (bake.py)
CFG = {
 'man': dict(macro=dict(gender=1.0, age=0.6, muscle=0.5, weight=0.55, height=0.55, proportions=0.6), skin='middleage_caucasian_male', pants='male_worksuit01',
             clothes=['punkduck_winter_boots', 'toigo_gloves_short', 'mindfront_knitted_hat_01'], coat=(.07, .085, .11, 1), scarf=(.42, .09, .07, 1), skirt=True,
             tint={'worksuit': (.2, .15, .15, .17), 'boots': (.5, .34, .27, .21), 'hat': (1, .62, .64, .68), 'gloves': (1, .8, .8, .8)}),
 'woman': dict(macro=dict(gender=0.0, age=0.42, muscle=0.5, weight=0.5, height=0.5, proportions=0.65), skin='middleage_caucasian_female', pants='female_sportsuit01',
               clothes=['punkduck_female_knee_boots', 'toigo_gloves_short', 'elvs_slouchy_beanie1'], coat=(.26, .17, .1, 1), scarf=(.6, .57, .5, 1), skirt=True,
               tint={'sportsuit': (.3, .55, .55, .6), 'boots': (.7, .62, .5, .42), 'beanie': (.25, .5, .5, .52), 'gloves': (.6, .45, .42, .42)}),
 'child': dict(macro=dict(gender=0.5, age=0.13, muscle=0.5, weight=0.55, height=0.5, proportions=0.5), skin='young_caucasian_male', pants='male_casualsuit02',
               clothes=['punkduck_winter_boots', 'toigo_gloves_short', 'mindfront_knitted_hat_01'], coat=(.42, .07, .05, 1), scarf=(.1, .2, .4, 1), skirt=False,
               tint={'casualsuit': (.35, .4, .42, .5), 'boots': (.5, .3, .3, .32), 'hat': (.5, .75, .72, .55), 'gloves': (.6, .3, .35, .5)}),
}
# more everyday winter pedestrians (same procedural parka over the MPFB body; the macro, skin, hair, hat, boots and colours differ). hat = None leaves the head bare (hair asset)
def _v(base, macro, skin, coat, scarf, hat=None, hair=None, boots=None, gloves='toigo_gloves_short', htint=None, skirt=None):
    b = CFG[base]; c = dict(b); c['skirt'] = b['skirt'] if skirt is None else skirt; c['macro'] = macro; c['skin'] = skin; c['coat'] = coat; c['scarf'] = scarf
    cl = [boots or b['clothes'][0], gloves] + ([hat] if hat else [])
    c['clothes'] = cl; c['hair'] = hair
    t = {k: v for k, v in b['tint'].items() if k not in ('hat', 'beanie')}
    t['sherpa'] = t['cap'] = t['trilby'] = t['fishing'] = t['hat'] = t['beanie'] = htint or (1, .5, .5, .52)
    c['tint'] = t; return c
CFG.update({
 'man2': _v('man', dict(gender=1.0, age=0.9, muscle=0.4, weight=0.7, height=0.5, proportions=0.55), 'old_caucasian_male', (.14, .13, .12, 1), (.2, .2, .22, 1), hat='mindfront_sherpa_hat', gloves='toigo_gloves_medium'),
 'man3': _v('man', dict(gender=1.0, age=0.55, muscle=0.5, weight=0.5, height=0.6, proportions=0.6), 'middleage_asian_male', (.3, .2, .12, 1), (.18, .18, .2, 1), hat='elvs_male_trilby_hat', htint=(.3, .45, .45, .5)),
 'man4': _v('man', dict(gender=1.0, age=0.4, muscle=0.6, weight=0.45, height=0.65, proportions=0.6), 'young_african_male', (.07, .09, .17, 1), (.3, .05, .05, 1), hat='elvs_male_flat_cap1', htint=(.6, .35, .35, .38)),
 'man5': _v('man', dict(gender=1.0, age=0.35, muscle=0.45, weight=0.4, height=0.5, proportions=0.6), 'young_caucasian_male2', (.06, .11, .07, 1), (.55, .55, .52, 1), hat='mindfront_knitted_hat_01', htint=(.8, .55, .6, .6)),
 'woman2': _v('woman', dict(gender=0.0, age=0.5, muscle=0.4, weight=0.45, height=0.45, proportions=0.65), 'middleage_asian_female', (.16, .04, .06, 1), (.15, .15, .17, 1), hat='elvs_slouchy_beanie1', htint=(.4, .55, .52, .5)),
 'woman3': _v('woman', dict(gender=0.0, age=0.9, muscle=0.35, weight=0.55, height=0.35, proportions=0.6), 'old_caucasian_female', (.12, .12, .14, 1), (.45, .12, .12, 1), hat='mindfront_sherpa_hat', gloves='toigo_gloves_medium'),
 'woman4': _v('woman', dict(gender=0.0, age=0.38, muscle=0.5, weight=0.5, height=0.55, proportions=0.65), 'young_african_female', (.32, .22, .1, 1), (.5, .5, .55, 1), hair='braid01'),
 'man6': _v('man', dict(gender=1.0, age=0.45, muscle=0.5, weight=0.5, height=0.55, proportions=0.6), 'young_asian_male', (.2, .2, .2, 1), (.3, .1, .1, 1), hat='mindfront_knitted_hat_01', htint=(.6, .3, .35, .3), skirt=False),
 'woman6': _v('woman', dict(gender=0.0, age=0.45, muscle=0.45, weight=0.5, height=0.5, proportions=0.65), 'young_asian_female', (.2, .2, .2, 1), (.3, .3, .3, 1), hair='ponytail01', skirt=False),
 'woman5': _v('woman', dict(gender=0.0, age=0.33, muscle=0.45, weight=0.4, height=0.5, proportions=0.7), 'young_caucasian_female2', (.08, .12, .1, 1), (.12, .16, .3, 1), hat='mindfront_fishing_hat_01', htint=(.4, .5, .5, .45), boots='punkduck_female_half-boots'),
})
CFG = CFG[WHO]
macro.update(CFG['macro'])
bm = HS.create_human(macro_detail_dict=macro, scale=0.1)
# MakeHuman default legs read thin under a long coat: thicken thighs and calves with the stock MPFB leg targets (CFG legs = strength 0..1)
TS_ = SV['TargetService']
LEGS = [{'target': f'legs/{s}-{p}-{k}-incr', 'value': v} for s in 'lr' for p in ('upperleg', 'lowerleg') for k, v in (('scale-horiz', CFG.get('legs', .45)), ('scale-depth', CFG.get('legs', .45) * .7))]
try: TS_.bulk_load_targets(bm, LEGS); print('LEGS ok', len(LEGS))
except Exception as e: print('LEGS FAILED', e)
HS.set_character_skin(os.path.join(U, f"skins/{CFG['skin']}/{CFG['skin']}.mhmat"), bm, skin_type='GAMEENGINE')
rig = HS.add_builtin_rig(bm, 'default')
def clo(p, t='Clothes'):
    o = HS.add_mhclo_asset(os.path.join(U, p), bm, asset_type=t, subdiv_levels=0, material_type='MAKESKIN', set_up_rigging=True)
    print('ADDED', p, o.name, len(o.data.polygons)); return o
clo('eyebrows/eyebrow001/eyebrow001.mhclo', 'Eyebrows')
clo('eyes/low-poly/low-poly.mhclo', 'Eyes')
clo('eyelashes/eyelashes01/eyelashes01.mhclo', 'Eyelashes')
pants = clo(f"clothes/{CFG['pants']}/{CFG['pants']}.mhclo")
EYES = [(.5, 1, .9, .78), (.4, .78, .9, 1), (.45, .85, 1, .85), (.5, .95, .88, .76)]  # neutral iris palette: brown, blue-grey, green, hazel
CFG['tint']['low-poly'] = EYES[sum(map(ord, WHO)) % 4]
for c in CFG['clothes']: clo(f'clothes/{c}/{c}.mhclo')
if CFG.get('hair'): clo(f"hair/{CFG['hair']}/{CFG['hair']}.mhclo", 'Hair')

# bake shape keys/masks of the body into plain geometry (rest pose), keep vertex groups
dg = bpy.context.evaluated_depsgraph_get()
MASKS = []
def freeze(o, keep_arm=True):
    arm = [m for m in o.modifiers if m.type == 'ARMATURE']
    for m in arm: m.show_viewport = False
    for m in o.modifiers:
        if m.type == 'MASK' and m.vertex_group != 'body': MASKS.append(m.vertex_group); m.show_viewport = False
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    o.modifiers.clear(); o.shape_key_clear() if o.data.shape_keys else None
    old = o.data; o.data = me
    if keep_arm:
        m = o.modifiers.new('Armature', 'ARMATURE'); m.object = rig
for o in [o for o in bpy.data.objects if o.type == 'MESH']: freeze(o)
for o in bpy.data.objects: print('OBJ', o.name, o.type, len(o.data.polygons) if o.type == 'MESH' else '')

def bone_of(o):
    names = {g.index: g.name for g in o.vertex_groups}
    out = []
    for v in o.data.vertices:
        best = max(((g.weight, names[g.group]) for g in v.groups if names[g.group] in BONES), default=(0, ''))
        out.append(best[1])
    return out
BONES = set(b.name for b in rig.data.bones)
TORSO = {'spine01', 'spine02', 'spine03', 'spine04', 'spine05', 'breast.L', 'breast.R', 'clavicle.L', 'clavicle.R', 'shoulder01.L', 'shoulder01.R',
         'upperarm01.L', 'upperarm01.R', 'upperarm02.L', 'upperarm02.R', 'lowerarm01.L', 'lowerarm01.R', 'lowerarm02.L', 'lowerarm02.R',
         'pelvis.L', 'pelvis.R', 'root', 'neck01'}
body = bm
bb = bone_of(body)
P = np.array([v.co[:] for v in body.data.vertices]); N = np.array([v.normal[:] for v in body.data.vertices])
print('ZRANGE', P[:, 2].min(), P[:, 2].max())
# neck base, hip, knee heights from bones (rest, armature space == world here)
def bh(n, tail=False): b = rig.data.bones[n]; return rig.matrix_world @ (b.tail_local if tail else b.head_local)
neck_z = bh('neck01').z; hip_z = bh('pelvis.L', True).z if 'pelvis.L' in BONES else 0.95
knee_z = bh('lowerleg01.L').z; wrist_L = bh('wrist.L') if 'wrist.L' in BONES else bh('lowerarm02.L', True)
K = neck_z / 1.525  # shell offsets scale with the figure
print('NECK', neck_z, 'HIP', hip_z, 'KNEE', knee_z, 'WRIST', wrist_L, 'K', K)

def copy_groups(src, dst): [dst.vertex_groups.new(name=g.name) for g in src.vertex_groups if g.name in BONES and g.name not in dst.vertex_groups]

# ---- upper parka: torso + arm faces of the body pushed out along normals
me = body.data
fs = [p for p in me.polygons if all(bb[i] in TORSO for i in p.vertices) and not (all(bb[i] == 'neck01' for i in p.vertices))]
vids = sorted({i for p in fs for i in p.vertices}); remap = {v: k for k, v in enumerate(vids)}
def push(i):
    b, z = bb[i], P[i, 2]
    d = .026 if 'arm' in b else .042 if z > hip_z + .05 else .05
    if b == 'neck01': d = .03
    if 'lowerarm02' in b: d = .034  # cuffs a touch wider
    return P[i] + N[i] * d * (.6 + .4 * K)
cm = bpy.data.meshes.new('parka')
cm.from_pydata([push(i) for i in vids], [], [[remap[i] for i in p.vertices] for p in fs])
coat = bpy.data.objects.new('parka', cm); bpy.context.collection.objects.link(coat)
copy_groups(body, coat)
gi = {g.index: g.name for g in body.vertex_groups}
for i in vids:
    for g in body.data.vertices[i].groups:
        n = gi[g.group]
        if n in BONES and g.weight > 0: coat.vertex_groups[n].add([remap[i]], g.weight, 'REPLACE')
# smooth the shell (removes muscle detail, reads as padded fabric)
b = bmesh.new(); b.from_mesh(cm)
for _ in range(6): bmesh.ops.smooth_vert(b, verts=[v for v in b.verts if not v.is_boundary], factor=.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
# collar: extrude the neck opening upward
loops = []
bnd = {e for e in b.edges if e.is_boundary}
seen = set()
for e in bnd:
    if e in seen: continue
    ring, stack = [], [e]
    while stack:
        x = stack.pop()
        if x in seen: continue
        seen.add(x); ring.append(x)
        for v in x.verts:
            stack += [y for y in v.link_edges if y in bnd and y not in seen]
    loops.append(ring)
top = max(loops, key=lambda r: sum((e.verts[0].co.z) for e in r) / len(r))
r = bmesh.ops.extrude_edge_only(b, edges=top)
nv = [v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)]
c = sum((v.co for v in nv), Vector()) / len(nv)
for v in nv:
    d = (v.co - c); d.z = 0; v.co += d.normalized() * .003 + Vector((0, 0, .028))
# cut the parka at the hips; the skirt continues from this hem
Z_CUT = hip_z + (.13 if CFG['skirt'] else -.02 * K)  # long coat continues as a skirt; the child's jacket stops at the hip
bmesh.ops.delete(b, geom=[f for f in b.faces if f.calc_center_median().z < Z_CUT and abs(f.calc_center_median().x) < .3], context='FACES')
hem = [v.co.copy() for v in b.verts if v.is_boundary and abs(v.co.z - Z_CUT) < .06 and abs(v.co.x) < .3]
b.to_mesh(cm); b.free()
HEM = np.array([h[:] for h in hem]); print('HEM', len(HEM), HEM[:, 2].min(), HEM[:, 2].max())
# collar verts take the neck/spine05 weights of their source ring (extrude copies weights already)

# ---- coat skirt: rings from hip to just above the knee, hanging over both thighs
skirt = None
if CFG['skirt']:
    segs, rings = 40, 14
    z0, z1 = Z_CUT + .015, knee_z + .0
    legv = np.array([bb[i] in {'pelvis.L', 'pelvis.R', 'upperleg01.L', 'upperleg01.R', 'upperleg02.L', 'upperleg02.R', 'root', 'spine01'} for i in range(len(P))])
    L = P[legv]; cx, cy = L[:, 0].mean(), L[:, 1].mean()
    verts, prev = [], None
    for k in range(rings):
        z = z0 + (z1 - z0) * k / (rings - 1)
        band = L[np.abs(L[:, 2] - z) < .03]
        ang = np.arctan2(band[:, 1] - cy, band[:, 0] - cx); rad = np.hypot(band[:, 0] - cx, band[:, 1] - cy)
        rr = []
        for s in range(segs):
            a = -math.pi + 2 * math.pi * s / segs
            dd = np.abs((ang - a + math.pi) % (2 * math.pi) - math.pi)
            m = dd < .24
            rr.append((rad[m].max() if m.any() else .15) + .02 + .006 * k / (rings - 1))
        rr = np.array(rr)
        if k == 0:  # first ring sits just inside the parka hem
            ha = np.arctan2(HEM[:, 1] - cy, HEM[:, 0] - cx); hr = np.hypot(HEM[:, 0] - cx, HEM[:, 1] - cy)
            rr = np.array([hr[np.abs((ha - (-math.pi + 2 * math.pi * s / segs) + math.pi) % (2 * math.pi) - math.pi) < .3].mean() - .006 for s in range(segs)])
        rr = np.maximum(rr, np.convolve(np.r_[rr[-1:], rr, rr[:1]], np.ones(3) / 3, 'valid'))  # fill the dip between the legs a little
        if prev is not None: rr = np.maximum(rr, prev - .012)  # hangs straight: it may narrow a little over the knees, never pinch
        prev = rr
        for s in range(segs):
            a = -math.pi + 2 * math.pi * s / segs
            verts.append((cx + math.cos(a) * rr[s], cy + math.sin(a) * rr[s], z))
    faces = [[k * segs + s, k * segs + (s + 1) % segs, (k + 1) * segs + (s + 1) % segs, (k + 1) * segs + s] for k in range(rings - 1) for s in range(segs)]
    sm = bpy.data.meshes.new('skirt'); sm.from_pydata(verts, [], faces)
    skirt = bpy.data.objects.new('skirt', sm); bpy.context.collection.objects.link(skirt)
    copy_groups(body, skirt)
    # weights: k-nearest body leg/pelvis verts, then blended to the pelvis at the top and smoothed around each ring
    kd = kdtree.KDTree(len(P)); [kd.insert(P[i], i) for i in range(len(P)) if legv[i]]; kd.balance()
    W = {}
    for vi, co in enumerate(verts):
        acc = {}
        for (_, i, dist) in kd.find_n(co, 10):
            for g in body.data.vertices[i].groups:
                n = gi[g.group]
                if n in BONES: acc[n] = acc.get(n, 0) + g.weight / (dist + .01)
        t = sum(acc.values()); W[vi] = {n: w / t for n, w in acc.items()}
    for it in range(8):  # ring smoothing
        W2 = {}
        for vi in W:
            k, s = divmod(vi, segs); acc = {}
            for nb in (vi, k * segs + (s + 1) % segs, k * segs + (s - 1) % segs):
                for n, w in W[nb].items(): acc[n] = acc.get(n, 0) + w / 3
            W2[vi] = acc
        W = W2
    for vi in W:
        k = vi // segs; top = max(0, 1 - k / 4)  # top rings ride with the hips
        acc = {n: w * (1 - top) for n, w in W[vi].items()}; acc['spine01'] = acc.get('spine01', 0) + top
        for n, w in acc.items():
            if w > .01: skirt.vertex_groups[n].add([vi], w, 'REPLACE')

# ---- scarf: a knitted tube round the neck plus a hanging end
nk = P[np.array([x == 'neck01' for x in bb])]
nz = neck_z + .035 * K; band = nk[np.abs(nk[:, 2] - nz) < .03]; ncx, ncy = band[:, 0].mean(), band[:, 1].mean()
nr = np.hypot(band[:, 0] - ncx, band[:, 1] - ncy).max() + .035 * K
b = bmesh.new()
# a scarf wrapped two turns round the neck: a flat, slightly uneven band (wider than it is thick), stacked as a helix, not one round tube
SEG, TS, TURNS = 26, 8, 2
for i in range(SEG * TURNS + 1):
    a = 2 * math.pi * i / SEG
    rad_mod = 1.0 + .10 * math.sin(3 * a + 1.3) + .06 * math.sin(7 * a)
    for j in range(TS):
        t = 2 * math.pi * j / TS
        rr = nr + (.006 + .007 * i / SEG) * K + .014 * K * rad_mod * math.cos(t)
        zc = nz + K * (.026 * i / SEG - .02 - .008 * math.cos(a + 1)) + K * .022 * math.sin(t) * (1 + .15 * math.sin(2 * a))
        b.verts.new((ncx + math.cos(a) * rr, ncy + math.sin(a) * rr * 1.05, zc))
b.verts.ensure_lookup_table()
for i in range(SEG * TURNS):
    for j in range(TS):
        b.faces.new([b.verts[i * TS + j], b.verts[(i + 1) * TS + j], b.verts[(i + 1) * TS + (j + 1) % TS], b.verts[i * TS + (j + 1) % TS]])
# hanging end: a slab draped down the chest, slightly to the wearer's right
chest = P[np.array([x in TORSO for x in bb])]
def front_y(x, z):
    m = (np.abs(chest[:, 2] - z) < .03) & (np.abs(chest[:, 0] - x) < .03)
    return chest[m][:, 1].min() if m.any() else ncy - .15
W0, T0 = .052 * K, .012
for side, (xo, ln) in enumerate([(-.05 * K, .30 * K), (.035 * K, .21 * K)]):  # two tails of different length, the shorter one over the longer
    rows = 8; vs = []
    for k in range(rows):
        z = nz - .03 - ln * k / (rows - 1); x = xo + .01 * k / rows
        y = front_y(x, z) - .05 - .01 * side
        vs.append([b.verts.new((x + dx, y + dy, z)) for dx, dy in ((-W0, 0), (W0, 0), (W0, -T0), (-W0, -T0))])
    for k in range(rows - 1):
        for q in range(4):
            b.faces.new([vs[k][q], vs[k][(q + 1) % 4], vs[k + 1][(q + 1) % 4], vs[k + 1][q]])
    b.faces.new(vs[-1][::-1])
    for f in range(5):  # fringe: short thin tassels along the bottom edge of the tail
        fx = x + (-W0 + W0 * (2 * f + 1) / 5); fl = (.045 + .012 * ((f * 7 + side) % 3)) * K
        fv = []
        for zz in (z, z - fl):
            fv.append([b.verts.new((fx + dx, y + dy + (-.004 if zz < z else 0), zz)) for dx, dy in ((-.006 * K, 0), (.006 * K, 0), (.006 * K, -.006), (-.006 * K, -.006))])
        for q in range(4): b.faces.new([fv[0][q], fv[0][(q + 1) % 4], fv[1][(q + 1) % 4], fv[1][q]])
        b.faces.new(fv[1][::-1])
scm = bpy.data.meshes.new('scarf'); b.to_mesh(scm); b.free()
scarf = bpy.data.objects.new('scarf', scm); bpy.context.collection.objects.link(scarf)
copy_groups(body, scarf)
kd2 = kdtree.KDTree(len(P)); [kd2.insert(P[i], i) for i in range(len(P)) if bb[i] in {'neck01', 'spine05', 'spine04', 'clavicle.L', 'clavicle.R'}]; kd2.balance()
for v in scm.vertices:
    acc = {}
    for (_, i, dist) in kd2.find_n(v.co, 12):
        for g in body.data.vertices[i].groups:
            n = gi[g.group]
            if n in BONES: acc[n] = acc.get(n, 0) + g.weight / (dist + .01)
    t = sum(acc.values())
    for n, w in acc.items(): scarf.vertex_groups[n].add([v.index], w / t, 'REPLACE')

for o in [x for x in (coat, skirt, scarf) if x]:
    o.data.attributes.new('rest', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', np.array([v.co[:] for v in o.data.vertices]).ravel())
    m = o.modifiers.new('Armature', 'ARMATURE'); m.object = rig
    sol = o.modifiers.new('Solidify', 'SOLIDIFY'); sol.thickness = .008 if o is not scarf else .004; sol.offset = -1
    for p in o.data.polygons: p.use_smooth = True
    o.parent = rig

# ---- hide what the coat covers
bdel = [p.index for p in body.data.polygons if all(bb[i] in TORSO - {'neck01', 'lowerarm02.L', 'lowerarm02.R', 'clavicle.L', 'clavicle.R', 'spine05'} for i in p.vertices)
        or CFG['skirt'] and all(P[i, 2] > knee_z + .05 and P[i, 2] < hip_z for i in p.vertices) and all(bb[i] in {'upperleg01.L', 'upperleg01.R', 'upperleg02.L', 'upperleg02.R', 'pelvis.L', 'pelvis.R', 'root'} for i in p.vertices)]
print('MASKS', MASKS)
mi = {body.vertex_groups[n].index for n in MASKS if n in body.vertex_groups}
hid = [any(g.group in mi and g.weight > .5 for g in v.groups) for v in body.data.vertices]
bdel = sorted(set(bdel) | {p.index for p in body.data.polygons if all(hid[i] for i in p.vertices)})
b = bmesh.new(); b.from_mesh(body.data); b.faces.ensure_lookup_table()
bmesh.ops.delete(b, geom=[b.faces[i] for i in bdel], context='FACES'); b.to_mesh(body.data); b.free()
# boots: cut the top (cuff ties and laces dangle there) so the trouser leg shows above the shaft
for o in [o for o in bpy.data.objects if o.type == 'MESH' and 'boots' in o.name]:
    b = bmesh.new(); b.from_mesh(o.data); b.faces.ensure_lookup_table()
    bmesh.ops.delete(b, geom=[f for f in b.faces if f.calc_center_median().z > .33 * K], context='FACES'); b.to_mesh(o.data); b.free()
# trousers: keep only the shin-to-thigh part that can show (below the skirt, tucked into the boots)
b = bmesh.new(); b.from_mesh(pants.data); b.faces.ensure_lookup_table()
top = hip_z - .05 if CFG['skirt'] else hip_z + .06 * K  # under a jacket the trousers show from the waist down
bmesh.ops.delete(b, geom=[f for f in b.faces if f.calc_center_median().z > top or f.calc_center_median().z < .28 * K], context='FACES'); b.to_mesh(pants.data); b.free()

# ---- materials for the procedural pieces (rest-space patterns, baked later)
def fabric(name, col, kind):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; N_ = nt.nodes; Lk = nt.links.new
    bsdf = N_['Principled BSDF']; bsdf.inputs['Roughness'].default_value = .85
    at = N_.new('ShaderNodeAttribute'); at.attribute_name = 'rest'
    sep = N_.new('ShaderNodeSeparateXYZ'); Lk(at.outputs['Vector'], sep.inputs[0])
    noi = N_.new('ShaderNodeTexNoise'); noi.inputs['Scale'].default_value = 60; noi.inputs['Detail'].default_value = 6; Lk(at.outputs['Vector'], noi.inputs['Vector'])
    mix = N_.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'; mix.inputs['Factor'].default_value = .35
    mix.inputs['A'].default_value = col; Lk(noi.outputs['Fac'], mix.inputs['B'])
    out = mix.outputs['Result']
    def darken(fac_socket, amt):
        nonlocal out
        mm = N_.new('ShaderNodeMix'); mm.data_type = 'RGBA'; mm.blend_type = 'MULTIPLY'; Lk(fac_socket, mm.inputs['Factor'])
        Lk(out, mm.inputs['A']); mm.inputs['B'].default_value = (amt, amt, amt, 1); out = mm.outputs['Result']
    def band(src, period, width):  # 1 near multiples of period
        md = N_.new('ShaderNodeMath'); md.operation = 'PINGPONG'; Lk(src, md.inputs[0]); md.inputs[1].default_value = period / 2
        lt = N_.new('ShaderNodeMath'); lt.operation = 'LESS_THAN'; Lk(md.outputs[0], lt.inputs[0]); lt.inputs[1].default_value = width
        return lt.outputs[0]
    if kind == 'parka':
        darken(band(sep.outputs['Z'], .11, .003), .72)             # quilting seams
        ax = N_.new('ShaderNodeMath'); ax.operation = 'ABSOLUTE'; Lk(sep.outputs['X'], ax.inputs[0])
        zp = N_.new('ShaderNodeMath'); zp.operation = 'LESS_THAN'; Lk(ax.outputs[0], zp.inputs[0]); zp.inputs[1].default_value = .006
        fr = N_.new('ShaderNodeMath'); fr.operation = 'LESS_THAN'; Lk(sep.outputs['Y'], fr.inputs[0]); fr.inputs[1].default_value = -.05
        both = N_.new('ShaderNodeMath'); both.operation = 'MULTIPLY'; Lk(zp.outputs[0], both.inputs[0]); Lk(fr.outputs[0], both.inputs[1])
        darken(both.outputs[0], .3)                                   # front zip
    if kind == 'knit':
        wv = N_.new('ShaderNodeTexWave'); wv.wave_type = 'RINGS'; wv.inputs['Scale'].default_value = 1; Lk(at.outputs['Vector'], wv.inputs['Vector'])
        wv.inputs['Scale'].default_value = 180; darken(wv.outputs['Fac'], .75)
        darken(band(sep.outputs['Z'], .12, .012), .7)                 # stripes on the end
    Lk(out, bsdf.inputs['Base Color'])
    return m
NEUTRAL = (.8, .8, .8, 1)  # coat and scarf colours come from the runtime tint (townLife.json people.coats / scarves) through the mask vertex colour
coat.data.materials.append(fabric('parka', NEUTRAL, 'parka'))
if skirt: skirt.data.materials.append(coat.data.materials[0])
scarf.data.materials.append(fabric('scarf', NEUTRAL, 'knit'))
bpy.context.scene['tint'] = json.dumps(CFG['tint'])

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUTD, f'{WHO}_rigged.blend'))
print('SAVED')
