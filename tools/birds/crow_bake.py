# blender -b --factory-startup -P crow_bake.py -- <crow.fbx> <BaseColor.png> <out.glb> [preview_dir]
# Bakes the rigged "game ready crow" (user-supplied, stylised, licence unknown: keep the output out of git, see assets/local/) into static poses for the browser:
# one skinned-by-hand mesh per LOD (~2000 / ~500 / ~130 tris), every pose a glTF morph target of that mesh (the page copies each target into its own geometry,
# so each pose is one shared geometry = one BLAS in the path tracer). Poses: 16 wingbeat phases, glide, perched. The FBX's own animation is a landing, so the poses are posed here:
# linear blend skinning over the DEF-* vertex groups with a hand-built chain (shoulder, elbow, wrist, hip, knee, ankle, tail halves).
# Forward is Blender -y, up +z, left +x; the glTF exporter maps it to forward +z, up +y, left +x (what birds.js expects). Real size: ~0.47 m beak to tail tip.
import bpy, sys, os, math
import numpy as np
from mathutils import Matrix, Vector

A = sys.argv[sys.argv.index('--') + 1:]
FBX, TEX, OUT = A[0], A[1], A[2]
PREV = A[3] if len(A) > 3 else None
NPH = 16
LODS = [(2000, 90), (520, 28), (130, 0)]  # (body tris, eye tris)
SCALE = 0.077  # 6.1 units beak to tail tip -> 0.47 m
CEN = np.array([0.0, 0.8, 1.9])  # body centre in the FBX (feet are 1.9 below it)
WINGS = 0.8  # real crow span ~0.9 m against 2.3x body length here

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=FBX)
sc = bpy.context.scene
rig = bpy.data.objects['rig']
rig.animation_data_clear()
rig.data.pose_position = 'REST'
bpy.context.view_layer.update()
cube, sph = bpy.data.objects['Cube'], bpy.data.objects['Sphere']
vgn = [g.name for g in cube.vertex_groups]

# ---------- pose matrices ----------
def T(p): return Matrix.Translation(Vector(p))
def Tr(P, R): return T(P) @ R @ T(-Vector(P))
def Rx(a): return Matrix.Rotation(a, 4, 'X')
def Ry(a): return Matrix.Rotation(a, 4, 'Y')
def Rz(a): return Matrix.Rotation(a, 4, 'Z')
MX = Matrix.Diagonal((-1, 1, 1, 1))
P_SH, P_EL, P_WR = (0.63, -0.45, 3.29), (2.05, -0.64, 3.34), (3.23, -1.16, 3.51)
P_HIP, P_KNEE, P_ANK, P_TAIL = (0.34, 0.08, 1.47), (0.30, -0.04, 0.98), (0.35, -0.40, 0.26), (0.0, 1.6, 1.3)
D = math.radians
sm = lambda x: x * x * (3 - 2 * x)
PERCH = {  # wings are always folded the same way; the variants differ in body lean and head
    'perch': dict(pitch=D(-14), tail=(D(16), D(48)), head=(D(-6), D(0)), hs=.66),
    'perch1': dict(pitch=D(24), tail=(D(4), D(48)), head=(D(52), D(14)), hs=.66),
    'perch2': dict(pitch=D(-8), tail=(D(14), D(48)), head=(D(-2), D(72)), hs=.66),
}

def pose_params(i):
    # wing: sh = (up angle, sweep back, roll), el / wr = (sweep, pitch); leg = (hip, knee, ankle) about x; tail spread
    if i == 'glide':
        return dict(sh=(D(8), D(6), 0), el=(D(-4), 0), wr=(D(3), D(-4)), leg=(D(74), D(34), D(-20)), tail=D(24), lift=0)
    if isinstance(i, str) and i.startswith('perch'):
        # pitch = body about the hip (- = head up), tail = (pitch up, spread closed), head = (pitch down +, yaw to the left +), hs = hand length
        return dict(PERCH[i])
    ph = i / NPH  # downstroke (fast) 0..0.4, upstroke 0.4..1
    if ph < .4:
        u = ph / .4; th = D(48) - D(78) * sm(u); vel = -1.0 * (6 * u * (1 - u))  # d(sm)/du peaks at 1.5
        fl = 0.0
    else:
        v = (ph - .4) / .6; th = D(-42) + D(78) * sm(v); vel = 1.0 * (6 * v * (1 - v)) * .67
        fl = math.sin(math.pi * v) ** 1.2
    lag = -vel * D(24)
    return dict(sh=(th, D(10) + D(10) * fl, 0), el=(D(8) + D(44) * fl, .3 * lag), wr=(D(-6) - D(20) * fl, lag), leg=(D(74), D(34), D(-20)), tail=D(14 + 6 * math.sin(ph * 6.2832)), lift=0)

def chain(p):
    th, sw, roll = p['sh']
    # perched sweeps first and folds down after; flying lifts about the body axis
    Rs = Ry(p.get('tuck', 0)) @ Rx(p.get('pit', 0)) @ Ry(-th) @ Rz(sw) @ Rx(roll)
    S = Matrix.Diagonal((WINGS, 1, 1, 1))
    M1 = T(P_SH) @ Rs @ S @ T(-Vector(P_SH))
    M2 = M1 @ Tr(P_EL, Rz(p['el'][0]) @ Ry(-p['el'][1]))
    M3 = M2 @ Tr(P_WR, Rz(p['wr'][0]) @ Ry(-p['wr'][1]) @ Matrix.Diagonal((p.get('hs', 1), 1, 1, 1)))
    return M1, M2, M3

def frame(d, l):
    d = Vector(d).normalized(); l = Vector(l); l = (l - d * l.dot(d)).normalized(); n = d.cross(l)
    return Matrix(((d.x, l.x, n.x), (d.y, l.y, n.y), (d.z, l.z, n.z)))
def aim(d0, d1, l1): return (frame(d1, l1) @ frame(d0, (0, -1, 0)).transposed()).to_4x4()
# folded wing (left, absolute directions in the rest body frame): upper arm back and down, forearm folded forward along it, hand back along the flank, leading edge up
FW = dict(a=((.03, .8, -.5), (.3, 0, .95)), f=((-.02, -.8, .55), (.3, 0, .95)), h=((-.05, .84, -.5), (.2, 0, .98)))
P_NK = (0.0, -0.98, 3.16)
def perch_mats(p):
    M = {}
    Gm = Tr(P_HIP, Rx(p['pitch']))
    A0, F0, H0 = Vector(P_EL) - Vector(P_SH), Vector(P_WR) - Vector(P_EL), Vector((2.8, .27, -.07))
    M1 = T(P_SH) @ aim(A0, *FW['a']) @ T(-Vector(P_SH)); E = M1 @ Vector(P_EL)
    M2 = T(E) @ aim(F0, *FW['f']) @ T(-Vector(P_EL)); W = M2 @ Vector(P_WR)
    d0 = H0.normalized(); Sd = Matrix.Identity(3) + (p['hs'] - 1) * Matrix(tuple(tuple(d0[i] * d0[j] for j in range(3)) for i in range(3)))
    M3 = T(W) @ aim(H0, *FW['h']) @ Sd.to_4x4() @ T(-Vector(P_WR))
    tp, ts = p['tail']; Mt = Gm @ Tr((0.0, 0.96, 1.78), Rx(tp))
    hp, hy = p['head']; Hd = lambda f: Gm @ Tr(P_NK, Rz(hy * f) @ Rx(hp * f))
    for s, mx in (('L', Matrix.Identity(4)), ('R', MX)):
        c = lambda m: mx @ m @ mx
        for n, m in (('DEF-Wing.', M1), ('DEF-Wing.001.', M2), ('DEF-Wing.002.', M3), ('DEF-w_feather.004.', M1), ('DEF-w_feather.003.', M2), ('DEF-w_feather.002.', M3), ('DEF-w_feather.001.', M3)):
            M[n + s] = c(Gm @ m)
        M['DEF-shoulder.' + s] = c(Gm); M['DEF-pelvis.' + s] = c(Gm)
        M['DEF-t_feather.' + s] = c(Mt @ Tr((0.0, 1.6, 1.3), Rz(-ts) @ Matrix.Diagonal((.6, 1, 1, 1))))
        I = Matrix.Identity(4)
        for nm in ('thigh.', 'thigh.%s.001', 'shin.', 'shin.%s.001', 'foot.', 'foot.%s.001', 'toe.', 'toe.%s_end'):
            M['DEF-' + (nm % s if '%s' in nm else nm + s)] = I
        for t in ('index', 'middle', 'ring'):
            for j in '123': M[f'DEF-t_{t}.00{j}.{s}'] = I
        for j in '12': M[f'DEF-t_thumb.00{j}.{s}'] = I
        for e in ('topeye', 'bottomeye'): M[f'{e}.{s}'] = Hd(1)
    for n in ('DEF-spine.003', 'DEF-spine.004', 'DEF-spine.005', 'DEF-spine.006'): M[n] = Gm
    for n, k in (('DEF-spine', .5), ('DEF-spine.001', .7), ('DEF-spine.002', 1)): M[n] = Mt @ Tr((0.0, 1.6, 1.3), Matrix.Diagonal((k, 1, 1, 1)))
    M['DEF-neck.001'] = Hd(.35); M['DEF-neck.002'] = Hd(.7)
    for n in ('DEF-head', 'DEF-beak.001.T', 'DEF-beak.002.T', 'DEF-beak_001.B', 'DEF-beak.002.B'): M[n] = Hd(1)
    return {k: np.array(v) for k, v in M.items()}

def bone_mats(p):
    if 'pitch' in p: return perch_mats(p)
    M = {}
    M1, M2, M3 = chain(p)
    for s, mx in (('L', Matrix.Identity(4)), ('R', MX)):
        c = lambda m: mx @ m @ mx
        M['DEF-Wing.' + s] = c(M1); M['DEF-Wing.001.' + s] = c(M2); M['DEF-Wing.002.' + s] = c(M3)
        M['DEF-w_feather.004.' + s] = c(M1); M['DEF-w_feather.003.' + s] = c(M2); M['DEF-w_feather.002.' + s] = c(M3); M['DEF-w_feather.001.' + s] = c(M3)
        h, k, a = p['leg']
        LA = Tr(P_HIP, Rx(h)); LB = LA @ Tr(P_KNEE, Rx(k)); LC = LB @ Tr(P_ANK, Rx(a))
        for n in ('thigh', 'thigh.001'): pass
        for nm, m in (('DEF-thigh.' + s, LA), ('DEF-thigh.' + s + '.001', LA), ('DEF-shin.' + s, LB), ('DEF-shin.' + s + '.001', LB), ('DEF-foot.' + s, LC), ('DEF-foot.' + s + '.001', LC), ('DEF-toe.' + s, LC), ('DEF-toe.' + s + '_end', LC)):
            M[nm] = c(m)
        for t in ('index', 'middle', 'ring'):
            for j in '123': M[f'DEF-t_{t}.00{j}.{s}'] = c(LC)
        for j in '12': M[f'DEF-t_thumb.00{j}.{s}'] = c(LC)
        M['DEF-t_feather.' + s] = c(Tr(P_TAIL, Rz(-p['tail'])))
    # the mapping above is for the left side; the mirror conjugation already turned the right tail spread the right way
    return {k: np.array(v) for k, v in M.items()}

# ---------- meshes ----------
img = bpy.data.images.load(TEX)
img.scale(512, 512)
px = np.array(img.pixels[:]).reshape(-1, 4)[:, :3]
lum = px @ np.array([.3, .6, .1])
w = 512
dark = int(np.argsort(lum)[len(lum) // 4000])  # a dark-ish texel (not the very darkest: border pixels) for the eyes
EYE_UV = ((dark % w + .5) / w, (dark // w + .5) / w)

def decimated(src, tris, xf=None):
    me = src.data.copy()
    if xf is not None: me.transform(xf)
    ob = bpy.data.objects.new('t', me); bpy.context.collection.objects.link(ob)
    for n in vgn: ob.vertex_groups.new(name=n)
    nt = sum(len(p.vertices) - 2 for p in me.polygons)
    if tris < nt:
        d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = max(.01, tris / nt)
    dg = bpy.context.evaluated_depsgraph_get()
    m2 = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    o2 = bpy.data.objects.new('d', m2); bpy.context.collection.objects.link(o2)
    for n in vgn: o2.vertex_groups.new(name=n)
    return o2

def build_lod(li, nb, ne):
    body = decimated(cube, nb)
    objs = [body]
    if ne:
        eye = decimated(sph, ne, sph.matrix_world)
        eye.vertex_groups['DEF-head'].add(list(range(len(eye.data.vertices))), 1.0, 'REPLACE')
        uv = eye.data.uv_layers[0] if eye.data.uv_layers else eye.data.uv_layers.new(name='UVMap')
        for lp in eye.data.loops: uv.data[lp.index].uv = EYE_UV
        uv.name = 'UVMap'
        objs.append(eye)
    body.data.uv_layers[0].name = 'UVMap'
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = body
    if len(objs) > 1: bpy.ops.object.join()
    ob = bpy.context.active_object
    ob.name = f'lod{li}'
    for k in list(ob.data.attributes.keys()):
        if k not in ('position', 'sharp_face', 'material_index', 'UVMap') and not k.startswith('.'):
            try: ob.data.attributes.remove(ob.data.attributes[k])
            except Exception: pass
    return ob

def coords_for(ob, mats):
    me = ob.data
    n = len(me.vertices)
    rest = np.empty(n * 3); me.vertices.foreach_get('co', rest); rest = rest.reshape(n, 3)
    names = [g.name for g in ob.vertex_groups]
    out = np.empty((len(mats), n, 3))
    um = {}
    for v in me.vertices:
        for g in v.groups:
            if names[g.group] not in mats[0] and g.weight > .2: um[names[g.group]] = um.get(names[g.group], 0) + 1
    H = np.concatenate([rest, np.ones((n, 1))], 1)
    for pi, M in enumerate(mats):
        for vi, v in enumerate(me.vertices):
            acc = np.zeros((4, 4)); ws = 0.0
            for g in v.groups:
                m = M.get(names[g.group])
                if m is not None and g.weight > 0:
                    acc += g.weight * m; ws += g.weight
            tot = sum(g.weight for g in v.groups)
            if ws == 0: acc = np.eye(4)
            else: acc += (max(0.0, tot - ws)) * np.eye(4); acc /= max(tot, ws)
            out[pi, vi] = (acc @ H[vi])[:3]
    return rest, out

mat = bpy.data.materials.new('crow'); mat.use_nodes = True
bs = mat.node_tree.nodes['Principled BSDF']
tn = mat.node_tree.nodes.new('ShaderNodeTexImage'); tn.image = img
mat.node_tree.links.new(tn.outputs['Color'], bs.inputs['Base Color'])
bs.inputs['Roughness'].default_value = .45

names = [f'p{i:02d}' for i in range(NPH)] + ['glide', 'perch', 'perch1', 'perch2']
if os.environ.get('ONLY'): names = names[NPH + 1:]; NPH = 0
mats = [bone_mats(pose_params(i)) for i in range(NPH)] + [bone_mats(pose_params(n)) for n in names[NPH:]]
xf = lambda a: (a - CEN) * SCALE
made = []
for li, (nb, ne) in enumerate(LODS):
    ob = build_lod(li, nb, ne)
    rest, P = coords_for(ob, mats)
    # rest = the FBX's spread-wing T pose; the basis is the glide pose so the static mesh is already a believable bird
    ob.data.materials.clear(); ob.data.materials.append(mat)
    for p in ob.data.polygons: p.material_index = 0; p.use_smooth = True
    ob.shape_key_add(name='Basis')
    for pi, nm in enumerate(names):
        k = ob.shape_key_add(name=nm)
        k.data.foreach_set('co', xf(P[pi]).ravel())
    ob.data.shape_keys.key_blocks['Basis'].data.foreach_set('co', xf(rest).ravel())
    ob.vertex_groups.clear()
    made.append(ob)

for o in [o for o in bpy.data.objects if o not in made]: bpy.data.objects.remove(o)

if PREV:
    os.makedirs(PREV, exist_ok=True)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.type = 'ORTHO'; cam.data.ortho_scale = 0.9
    sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'
    sc.render.resolution_x = 450; sc.render.resolution_y = 450
    for o in made[1:]: o.hide_render = True
    ob = made[0]
    kb = ob.data.shape_keys.key_blocks
    for view in ('side', 'top', 'front'):
        for nm in names:
            for k in kb: k.value = 1.0 if k.name == nm else 0.0
            if view == 'side': cam.location = (3, 0, 0); cam.rotation_euler = (1.5708, 0, 1.5708)
            elif view == 'top': cam.location = (0, 0, 3); cam.rotation_euler = (0, 0, 0)
            else: cam.location = (0, -3, 0); cam.rotation_euler = (1.5708, 0, 0)
            sc.render.filepath = os.path.join(PREV, f'{view}_{nm}.png'); bpy.ops.render.render(write_still=True)
    for k in kb: k.value = 0.0

bpy.ops.object.select_all(action='DESELECT')
for o in made: o.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_image_format='WEBP', export_image_quality=80,
                          export_animations=False, export_skins=False, export_morph=True, export_morph_normal=False, export_morph_tangent=False, export_extras=True, export_yup=True,
                          export_apply=False)
print('EXPORTED', OUT, os.path.getsize(OUT))
