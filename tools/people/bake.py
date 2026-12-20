# blender -b <who>_rigged.blend --python bake.py -- <out.glb> <tri_target>
# one skinned mesh on the MakeHuman default skeleton, one material, one 1024 albedo atlas (diffuse colour x baked AO),
# in the rest pose; the browser poses it (src/gen/pose.js)
import bpy, bmesh, sys, os, math, json
import numpy as np
a = sys.argv[sys.argv.index('--') + 1:]
OUT, TARGET = a[0], int(a[1])
NAME = os.path.splitext(os.path.basename(OUT))[0]
TINT = json.loads(bpy.context.scene.get('tint', '{}'))  # object-name fragment -> saturation, rgb multiply (set by build.py)
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); rig.data.pose_position = 'REST'; bpy.context.view_layer.update()
BONES = {b.name for b in rig.data.bones}; HEADZ = (rig.matrix_world @ rig.data.bones['neck02'].head_local).z
dg = bpy.context.evaluated_depsgraph_get()
objs = []
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    me.transform(o.matrix_world)
    # runtime tint mask in the vertex colours: R = coat (parka + skirt), G = scarf; the atlas holds those two as a pale neutral pattern
    ca = me.color_attributes.new('mask', 'FLOAT_COLOR', 'POINT'); mk = (1, 0, 0, 1) if o.name in ('parka', 'skirt') else (0, 1, 0, 1) if o.name == 'scarf' else (0, 0, 0, 1)
    ca.data.foreach_set('color', np.tile(mk, len(me.vertices)).astype(np.float32)); me.color_attributes.active_color = ca; me.color_attributes.render_color_index = list(me.color_attributes).index(ca)
    n = bpy.data.objects.new(o.name + '_f', me); bpy.context.collection.objects.link(n); objs.append(n)
    for k, t in TINT.items():
        if k in o.name:
            for m in me.materials:
                if not m or not m.use_nodes: continue
                nt = m.node_tree; bs = next(x for x in nt.nodes if x.type == 'BSDF_PRINCIPLED'); inp = bs.inputs['Base Color']
                mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs['Factor'].default_value = 1
                if inp.links: nt.links.new(inp.links[0].from_socket, mx.inputs['A'])
                else: mx.inputs['A'].default_value = inp.default_value
                mx.inputs['B'].default_value = (*t[1:], 1)
                hs = nt.nodes.new('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value = t[0]
                nt.links.new(mx.outputs['Result'], hs.inputs['Color']); nt.links.new(hs.outputs['Color'], inp)
for o in [o for o in bpy.data.objects if o not in objs and o is not rig]: bpy.data.objects.remove(o)
# every piece needs a source UV called UVMap (procedural ones read the 'rest' attribute, so any UV will do)
for o in objs:
    uv = o.data.uv_layers
    if not uv: uv.new(name='UVMap')
    uv[0].name = 'UVMap'
    while len(uv) > 1: uv.remove(uv[1])
bpy.ops.object.select_all(action='DESELECT')
for o in objs: o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.join(); ob = bpy.context.active_object; ob.name = NAME
for v in [v for v in ob.vertex_groups if v.name not in BONES]: ob.vertex_groups.remove(v)  # keep the skin weights only
print('TRIS_HI', sum(len(p.vertices) - 2 for p in ob.data.polygons))
# atlas UV: smart project, face and hands get extra texels
at = ob.data.uv_layers.new(name='atlas'); ob.data.uv_layers.active = at; at.active_render = False; ob.data.uv_layers['UVMap'].active_render = True
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.004, area_weight=0)
bpy.ops.object.mode_set(mode='OBJECT')
mats = ob.data.materials
skin = {i for i, m in enumerate(mats) if m and m.name in ('Human.body', 'Human.skin')}  # bare skin only
HGEAR = {i for i, m in enumerate(mats) if m and m.name.startswith('Human.') and i not in skin}  # hair, hats, eyes, brows, lashes, gloves, clothes
print('MATS', [m.name for m in mats], 'SKIN', skin)
# skin mask for the runtime (B of the 'mask' vertex colour): skin gets a lower roughness and a warm wrap in the browser
mk = ob.data.color_attributes['mask']; mv = np.zeros(len(ob.data.vertices) * 4, np.float32); mk.data.foreach_get('color', mv); mv = mv.reshape(-1, 4)
for p_ in ob.data.polygons:
    if p_.material_index in skin: mv[list(p_.vertices), 2] = 1
mk.data.foreach_set('color', mv.ravel())
# layout: the face keeps its own contiguous MakeHuman UVs in a dedicated HEADPX x HEADPX block (top left); eyes, brows and lashes are small meshes, enlarged so the iris has texels;
# everything else is smart-projected and packed into the lower 1024 x 1024 of the tall atlas
EYEM = {i for i, m in enumerate(mats) if m and any(k in m.name for k in ('low-poly', 'eyebrow', 'eyelash'))}
b = bmesh.new(); b.from_mesh(ob.data); uvl = b.loops.layers.uv['atlas']; ouv = b.loops.layers.uv['UVMap']
CAND = {f.index for f in b.faces if f.material_index in skin and f.calc_center_median().z > HEADZ}
b.faces.ensure_lookup_table()
def uvof(f, v): return next(l[ouv].uv for l in f.loops if l.vert == v)
seen_, isl = set(), []  # the face is the biggest UV island of the head skin (ears, mouth parts and other bits are packed with the body)
for i0 in CAND:
    if i0 in seen_: continue
    comp, st = set(), [i0]
    while st:
        i = st.pop()
        if i in comp: continue
        comp.add(i)
        for e in b.faces[i].edges:
            for g in e.link_faces:
                if g.index in CAND and g.index not in comp and all((uvof(g, v) - uvof(b.faces[i], v)).length < 1e-5 for v in e.verts): st.append(g.index)
    seen_ |= comp; isl.append(comp)
HEAD = max(isl, key=len); print('HEADISLAND', len(HEAD), 'of', len(CAND))
for f in b.faces:
    if f.index not in HEAD and f.material_index in HGEAR and f.calc_center_median().z > HEADZ:
        for l in f.loops: l[uvl].uv *= 8 if f.material_index in EYEM else 4.5
us = np.array([l[ouv].uv[:] for f in b.faces if f.index in HEAD for l in f.loops]); lo, hi = us.min(0), us.max(0)
b.to_mesh(ob.data)
for p_ in ob.data.polygons: p_.select = p_.index not in HEAD
bpy.context.scene.tool_settings.use_uv_select_sync = True
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.uv.pack_islands(rotate=True, margin=.004)
bpy.ops.object.mode_set(mode='OBJECT')
b.free(); b = bmesh.new(); b.from_mesh(ob.data); uvl = b.loops.layers.uv['atlas']; ouv = b.loops.layers.uv['UVMap']
HEADPX = 512; W = 1024; H = 1024 + HEADPX; HV = HEADPX / H
for f in b.faces:
    for l in f.loops:
        if f.index in HEAD:
            t = (np.array(l[ouv].uv[:]) - lo) / (hi - lo)
            l[uvl].uv = (.002 + t[0] * (HEADPX / W - .004), 1 - HV + .002 + t[1] * (HV - .004))
        else: l[uvl].uv = (l[uvl].uv[0], l[uvl].uv[1] * (1 - HV))
b.to_mesh(ob.data); b.free()
# bake
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 16
def bake(kind, samples):
    img = bpy.data.images.new(kind, W, H, alpha=False)
    for m in mats:
        nt = m.node_tree; t = nt.nodes.new('ShaderNodeTexImage'); t.image = img; t.name = 'BAKE'
        for x in nt.nodes: x.select = False
        t.select = True; nt.nodes.active = t
    sc.cycles.samples = samples
    if kind == 'DIFFUSE':
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, margin=6, use_clear=True)
    else:
        bpy.ops.object.bake(type='AO', margin=6, use_clear=True)
    for m in mats: m.node_tree.nodes.remove(m.node_tree.nodes['BAKE'])
    return np.array(img.pixels[:]).reshape(H, W, 4)
sc.world = sc.world or bpy.data.worlds.new('w')
for m in mats:  # metallic/transmission would bake black; the scans are plain albedo
    bs = next((x for x in m.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'), None)
    if bs:
        for k in ('Metallic', 'Transmission Weight', 'Alpha'):
            s = bs.inputs.get(k)
            if s and not s.links: s.default_value = 1.0 if k == 'Alpha' else 0.0
col = bake('DIFFUSE', 1)
sc.world.light_settings.distance = .25
ao = bake('AO', 160)
px = col.copy(); px[..., :3] = col[..., :3] * (ao[..., :1] ** .7)
# faint lip tint: the mouth sits a fixed distance under the eye line; paint its faces in the head block a little redder (the face has no lips of its own in the skin texture)
try:
    me_ = ob.data; ue = me_.uv_layers['atlas'].data
    eyez = np.mean([np.mean([me_.vertices[v].co.z for v in p_.vertices]) for p_ in me_.polygons if p_.material_index in EYEM and p_.index not in HEAD and np.mean([me_.vertices[v].co.z for v in p_.vertices]) > HEADZ])
    mz = eyez - .068 * HEADZ / 1.52
    cand = [p_ for p_ in me_.polygons if p_.index in HEAD and abs(p_.center.z - mz) < .008 and abs(p_.center.x) < .024]
    if cand:
        fy = min(p_.center.y for p_ in cand); n_ = 0
        for p_ in cand:
            if p_.center.y > fy + .014: continue
            uv = np.array([ue[l].uv[:] for l in p_.loop_indices]) * (W, H)
            for k in range(1, len(uv) - 1):
                tri = np.array([uv[0], uv[k], uv[k + 1]]); x0, y0 = np.floor(tri.min(0)).astype(int); x1, y1 = np.ceil(tri.max(0)).astype(int)
                for yy in range(max(y0, 0), min(y1 + 1, H)):
                    for xx in range(max(x0, 0), min(x1 + 1, W)):
                        pt = np.array([xx + .5, yy + .5]); d = np.cross(tri[1] - tri[0], tri[2] - tri[0])
                        a_ = np.cross(tri[1] - pt, tri[2] - pt) / d; b_ = np.cross(tri[2] - pt, tri[0] - pt) / d
                        if a_ >= 0 and b_ >= 0 and a_ + b_ <= 1: px[yy, xx, :3] *= (1, .8, .78)
            n_ += 1
        print('LIPS', n_)
except Exception as e: print('LIPS FAILED', e)
out = bpy.data.images.new(NAME + '_dif', W, H, alpha=False); out.pixels = px.ravel()
out.file_format = 'JPEG'; out.filepath_raw = os.path.join(bpy.app.tempdir, NAME + '_dif.jpg'); out.save()
# single material
mat = bpy.data.materials.new(NAME); mat.use_nodes = True; nt = mat.node_tree; bs = nt.nodes['Principled BSDF']
bs.inputs['Roughness'].default_value = .9
t = nt.nodes.new('ShaderNodeTexImage'); t.image = out; nt.links.new(t.outputs['Color'], bs.inputs['Base Color'])
ob.data.materials.clear(); ob.data.materials.append(mat)
for p in ob.data.polygons: p.material_index = 0
ob.data.uv_layers.remove(ob.data.uv_layers['UVMap']); ob.data.uv_layers['atlas'].active_render = True
for a_ in [a_.name for a_ in ob.data.attributes if not a_.name.startswith('.') and a_.name not in ('position', 'sharp_face', 'material_index', 'atlas', 'mask')]:
    try: ob.data.attributes.remove(ob.data.attributes[a_])
    except Exception: pass
# decimate to the budget, keeping UV seams
tris = sum(len(p.vertices) - 2 for p in ob.data.polygons)
d = ob.modifiers.new('dec', 'DECIMATE'); d.ratio = min(1, TARGET / tris); d.delimit = {'UV'}
bpy.ops.object.modifier_apply(modifier='dec')
ob.data.shade_smooth()
ob.data.polygons.foreach_set('use_smooth', [True] * len(ob.data.polygons))
print('TRIS', sum(len(p.vertices) - 2 for p in ob.data.polygons))
print('GROUPS', len(ob.vertex_groups), 'WEIGHTED', sum(1 for v in ob.data.vertices if v.groups))
ob.parent = rig; ob.matrix_parent_inverse = rig.matrix_world.inverted()  # mesh is already in world space
am = ob.modifiers.new('Armature', 'ARMATURE'); am.object = rig
bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); rig.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', use_selection=True, export_image_format='JPEG', export_jpeg_quality=88,
                          export_animations=False, export_skins=True, export_all_influences=False, export_rest_position_armature=True,
                          export_morph=False, export_attributes=False, export_vertex_color='ACTIVE', export_extras=False, export_yup=True)
print('EXPORTED', OUT)
