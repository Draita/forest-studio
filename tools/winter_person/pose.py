# blender -b rigged.blend --python pose.py -- stand|walk  -> posed_<pose>.blend (feet on the ground)
import bpy, sys, os
from mathutils import Vector, Matrix
S = os.path.dirname(os.path.abspath(__file__))
pose = sys.argv[sys.argv.index('--') + 1]
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
vl = bpy.context.view_layer
def aim(name, d):
    pb = rig.pose.bones.get(name)
    if pb is None: print('NOBONE', name); return
    vl.update()
    cur = (pb.tail - pb.head).normalized(); d = Vector(d).normalized()
    q = cur.rotation_difference(d)
    M = pb.matrix.copy(); h = M.to_translation()
    pb.matrix = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ M
    vl.update()
def both(chain, d, mirror=True):
    for side in ('L', 'R'):
        dd = Vector(d) if side == 'L' else Vector((-d[0], d[1], d[2]))
        for n in chain: aim(f'{n}.{side}', dd)
ARM, FORE = ('upperarm01', 'upperarm02'), ('lowerarm01', 'lowerarm02')
THIGH, SHIN = ('upperleg01', 'upperleg02'), ('lowerleg01', 'lowerleg02')
if pose == 'stand':
    both(ARM, (.16, .03, -1)); both(FORE, (.06, -.22, -1)); both(('wrist',), (.02, -.18, -1))
    both(THIGH, (.045, 0, -1)); both(SHIN, (.01, .02, -1))
elif pose == 'walk':
    for n in THIGH: aim(n + '.L', (.03, -.42, -1))
    for n in SHIN: aim(n + '.L', (.01, -.16, -1))
    aim('foot.L', (0, -1, .2))
    for n in THIGH: aim(n + '.R', (-.03, .30, -1))
    for n in SHIN: aim(n + '.R', (-.01, .66, -1))
    aim('foot.R', (0, -1, -.75))
    for n in ARM: aim(n + '.L', (.14, .32, -1))
    for n in FORE: aim(n + '.L', (.1, .1, -1))
    aim('wrist.L', (.06, .1, -1))
    for n in ARM: aim(n + '.R', (-.14, -.3, -1))
    for n in FORE: aim(n + '.R', (-.08, -.62, -1))
    aim('wrist.R', (-.05, -.6, -1))
vl.update()
dg = bpy.context.evaluated_depsgraph_get()
zmin = min((o.matrix_world @ v.co).z for o in bpy.data.objects if o.type == 'MESH' for v in o.evaluated_get(dg).to_mesh().vertices)
rig.location.z -= zmin
print('ZMIN', zmin)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(S, f'posed_{pose}.blend'))
