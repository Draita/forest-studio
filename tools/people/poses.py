# blender -b --python poses.py -- <pose packs dir> <out poses.json> [preview dir]
# Pose library for the rigged people (and imported rigs): every pose is stored as, per bone of the MakeHuman default
# skeleton, the world-space rotation that takes the bone from rest to posed (glTF frame: Y up, the figure faces +Z,
# its left hand on +X), plus the hip offset in hip heights. That is independent of bone rolls, so the browser can put
# it on the same skeleton exactly, or on another rig after lining that rig's rest pose up with this one (src/gen/pose.js).
# Sources: the CC0 MakeHuman pose packs (BVH files for the default skeleton) and the everyday poses authored below.
import bpy, sys, os, json, math, glob
from mathutils import Vector, Matrix, Quaternion
a = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = a[0], a[1]
PREV = a[2] if len(a) > 2 else None
bpy.ops.wm.read_factory_settings(use_empty=True)

# (file stem, label, category); packs: makehuman_system_poses, poses01 (sitting), poses03 (standing), all CC0
LIB = [
 ('standing01', 'Weight on one leg', 'Standing'), ('standing02', 'Hands on hips', 'Standing'), ('standing03', 'Relaxed', 'Standing'),
 ('standing04', 'Thinking', 'Standing'), ('standing05', 'Arms folded', 'Standing'), ('standing06', 'Casual', 'Standing'),
 ('callharvey3d_standingnatural', 'Natural', 'Standing'), ('callharvey3d_standingatease', 'At ease', 'Standing'),
 ('callharvey3d_standingdefault', 'Upright', 'Standing'), ('callharvey3d_standingmodest', 'Modest', 'Standing'),
 ('callharvey3d_standingmodestembarrassed', 'Shy', 'Standing'), ('callharvey3d_standingatattention', 'At attention', 'Standing'),
 ('callharvey3d_curious', 'Curious', 'Gestures'), ('callharvey3d_salute', 'Salute', 'Gestures'),
 ('anrico_standing10', 'Hip shift', 'Standing'), ('anrico_standing11', 'Easy stance', 'Standing'),
 ('sohh_standing1', 'Waiting', 'Standing'), ('sohh_standing2', 'Hand in hand behind', 'Standing'), ('sohh_sohh_embarrassed', 'Embarrassed', 'Gestures'),
 ('sohh_posing1', 'Posing 1', 'Posing'), ('sohh_posing2', 'Posing 2', 'Posing'), ('sohh_posing3', 'Posing 3', 'Posing'),
 ('sohh_posing4', 'Posing 4', 'Posing'), ('sohh_posing5', 'Posing 5', 'Posing'), ('sohh_posing6', 'Posing 6', 'Posing'),
 ('drednicolson_arms_akimbo', 'Arms akimbo', 'Standing'), ('gpedroso_standing_posing', 'Contrapposto', 'Posing'),
 ('gpedroso_peace_and_love', 'Peace sign', 'Gestures'), ('blindsaypatten_david', 'Statue', 'Posing'),
 ('elvs_super_him_standing_pose_1', 'Heroic', 'Posing'), ('elvs_super_him_standing_pose_2', 'Heroic 2', 'Posing'),
 ('elvs_epic_haute_couture_1', 'Catwalk', 'Posing'), ('elvs_epic_haute_couture_2', 'Catwalk 2', 'Posing'),
 ('punkduck_pd_fashion01', 'Fashion', 'Posing'), ('punkduck_pd_fashion02', 'Fashion 2', 'Posing'),
 ('punkduck_pd_fashion_handbag', 'Bag on the arm', 'Carrying'), ('mindfront_standing_holding_wine_glass', 'Holding a cup', 'Carrying'),
 ('punkduck_hand_on_shoulder_01', 'Hand on a shoulder', 'Together'), ('punkduck_hand_on_shoulder_02', 'Hand on a shoulder 2', 'Together'),
 ('punkduck_hand_on_shoulder_03', 'Hand on a shoulder 3', 'Together'), ('punkduck_train_departure', 'Waving goodbye', 'Gestures'),
 ('jjones_leaning_on_counter_hands_folded', 'Leaning, hands folded', 'Leaning'),
 ('sit01', 'Sitting', 'Sitting'), ('callharvey3d_sittingnatural', 'Sitting, natural', 'Sitting'), ('callharvey3d_sittingdefault', 'Sitting upright', 'Sitting'),
 ('callharvey3d_sittinglegscrossed', 'Legs crossed', 'Sitting'), ('anrico_sitting02', 'Perched', 'Sitting'), ('anrico_sitting03', 'Leaning forward', 'Sitting'),
 ('anrico_sitting04', 'Elbow on knee', 'Sitting'), ('anrico_sitting07', 'Leaning back', 'Sitting'), ('anrico_sitting10', 'Sitting sideways', 'Sitting'),
 ('milkman_sit_01a', 'On a bench', 'Sitting'), ('sweetan008_sitting-pose', 'Hands on lap', 'Sitting'),
 ('mindfront_sitting_in_armchair_holding_wine_glass', 'Armchair with a cup', 'Sitting'), ('elvs_what_have_i_done', 'Head in hands', 'Sitting'),
 ('callharvey3d_sittingfloor2', 'On the ground', 'On the ground'), ('callharvey3d_sittingfloorstretch2', 'Ground, legs out', 'On the ground'),
 ('wolgade_sit_on_ground_01', 'Ground, knees up', 'On the ground'), ('xhado84_sitting_floor_3', 'Ground, leaning back', 'On the ground'),
 ('callharvey3d_lotus', 'Cross-legged', 'On the ground'), ('run01', 'Running', 'Walking'),
]
FILES = {os.path.splitext(os.path.basename(p))[0]: p for p in glob.glob(os.path.join(SRC, '**', '*.bvh'), recursive=True)}

def load(stem):
    bpy.ops.import_anim.bvh(filepath=FILES[stem], axis_forward='Y', axis_up='Z', rotate_mode='XYZ')
    o = bpy.context.object; bpy.context.scene.frame_set(1); bpy.context.view_layer.update(); return o
# body bones only: the face rig rides on the head
base = load('callharvey3d_standingnatural')  # pack files differ a little (some add metatarsals); this skeleton is the common one
def under_head(b):
    p = b.parent
    while p:
        if p.name == 'head': return True
        p = p.parent
    return False
BONES = [b.name for b in base.data.bones if not under_head(b)]  # bones are listed parents first
PAR = [BONES.index(base.data.bones[n].parent.name) if base.data.bones[n].parent else -1 for n in BONES]
C = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))  # Blender (Z up, faces -Y) -> glTF (Y up, faces +Z)
g = lambda v: C @ Vector(v)
def gq(q): return (q.x, q.z, -q.y, q.w)
rh = lambda o, n: o.matrix_world @ o.data.bones[n].head_local
R0 = rh(base, 'root'); GROUND = min(rh(base, n).z for n in BONES if n.startswith(('foot', 'toe')))
H = R0.z - GROUND
REST = [[round(x, 4) for x in g((rh(base, n) - R0) / H)] for n in BONES]
print('BONES', len(BONES), 'H', H)

def extract(o):
    out = {}; W = {}
    for i, n in enumerate(BONES):
        b = o.data.bones.get(n); pb = o.pose.bones.get(n)
        if b is None: W[i] = W.get(PAR[i], Quaternion()); continue
        Rr = (o.matrix_world @ b.matrix_local).to_3x3().normalized(); Rp = (o.matrix_world @ pb.matrix).to_3x3().normalized()
        d = (Rp @ Rr.inverted()).to_quaternion().normalized(); W[i] = d
        p = PAR[i]; same = p >= 0 and d.rotation_difference(W[p]).angle < 2e-3 or p < 0 and d.angle < 2e-3
        if not same: out[i] = [round(x, 4) for x in gq(d)]
    hip = g((o.matrix_world @ o.pose.bones['root'].head - rh(o, 'root')) / H)
    return out, [round(x, 4) for x in hip]

POSES = []
def add(name, label, cat, o, src):
    q, hip = extract(o); POSES.append({'id': name, 'name': label, 'cat': cat, 'src': src, 'q': {str(k): v for k, v in q.items()}, 'hip': hip})
    print('POSE', name, len(q))

for stem, label, cat in LIB:
    if stem not in FILES: print('MISSING', stem); continue
    o = load(stem); add(stem, label, cat, o, 'MakeHuman CC0'); bpy.data.objects.remove(o)

# ---- authored everyday poses on the same skeleton (Blender frame: the figure faces -Y, its left is +X)
o = base; vl = bpy.context.view_layer
o.animation_data_clear()
def reset():
    for pb in o.pose.bones: pb.matrix_basis = Matrix()
    vl.update()
def aim(n, d):
    pb = o.pose.bones[n]; vl.update()
    q = (pb.tail - pb.head).normalized().rotation_difference(Vector(d).normalized())
    M = pb.matrix.copy(); h = M.to_translation(); pb.matrix = Matrix.Translation(h) @ q.to_matrix().to_4x4() @ Matrix.Translation(-h) @ M; vl.update()
def turn(n, axis, deg):  # rotate a bone (and what hangs off it) about a world axis through its head
    pb = o.pose.bones[n]; vl.update()
    M = pb.matrix.copy(); h = M.to_translation(); pb.matrix = Matrix.Translation(h) @ Matrix.Rotation(math.radians(deg), 4, axis) @ Matrix.Translation(-h) @ M; vl.update()
def side(chain, d, s):
    for n in chain: aim(f'{n}.{s}', d if s == 'L' else (-d[0], d[1], d[2]))
ARM, FORE, THIGH, SHIN = ('upperarm01', 'upperarm02'), ('lowerarm01', 'lowerarm02'), ('upperleg01', 'upperleg02'), ('lowerleg01', 'lowerleg02')
def curl(s, amt):  # relaxed fingers
    for f in range(2, 6):
        for k in (1, 2, 3):
            n = f'finger{f}-{k}.{s}'; vl.update(); turn(n, (o.matrix_world.to_3x3() @ o.pose.bones[n].matrix.to_3x3().col[0]).normalized(), amt * (1.2 if k == 1 else 1))
def legs():
    for s in 'LR': side(THIGH, (.045, 0, -1), s); side(SHIN, (.01, .02, -1), s)
def arm_down(s):
    side(ARM, (.16, .03, -1), s); side(FORE, (.06, -.22, -1), s); side(('wrist',), (.02, -.18, -1), s); curl(s, 22)
def stand():
    reset(); legs(); arm_down('L'); arm_down('R')
def walk():
    reset()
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
    aim('wrist.R', (-.05, -.6, -1)); curl('L', 22); curl('R', 22)
    turn('root', (0, 0, 1), -4)
def hold(s):  # reach out to the side for a partner's hand
    side(ARM, (.42, -.08, -1), s); side(FORE, (.55, -.22, -1), s); side(('wrist',), (.6, -.25, -1), s); curl(s, 35)
def head(pitch=0, yaw=0):
    for n, f in (('neck01', .35), ('neck02', .3), ('head', .35)):
        if pitch: turn(n, (1, 0, 0), -pitch * f)
        if yaw: turn(n, (0, 0, 1), yaw * f)
AUTH = []
def pose(i, label, cat):
    def deco(fn): AUTH.append((i, label, cat, fn)); return fn
    return deco
@pose('stand', 'Standing', 'Everyday')
def _(): stand()
@pose('walk', 'Walking', 'Walking')
def _(): walk()
@pose('lookup', 'Looking up', 'Everyday')
def _(): stand(); turn('spine03', (1, 0, 0), -6); head(pitch=42)
@pose('lookback', 'Looking back', 'Everyday')
def _(): stand(); turn('spine03', (0, 0, 1), 14); turn('spine01', (0, 0, 1), 14); head(yaw=55)
@pose('point', 'Pointing', 'Gestures')
def _():
    stand(); side(ARM, (.25, -1, .32), 'R'); side(FORE, (.2, -1, .36), 'R'); side(('wrist',), (.2, -1, .3), 'R'); head(yaw=-8, pitch=6)
@pose('clasp', 'Hands clasped', 'Everyday')
def _():
    stand(); side(ARM, (.12, -.3, -1), 'L'); side(ARM, (.12, -.3, -1), 'R'); side(FORE, (-.75, -.55, -.35), 'L'); side(FORE, (-.75, -.55, -.35), 'R')
    side(('wrist',), (-.8, -.4, -.4), 'L'); side(('wrist',), (-.8, -.4, -.4), 'R'); curl('L', 45); curl('R', 45)
@pose('hold_r', 'Holding a hand (right)', 'Together')
def _(): stand(); hold('R')
@pose('talk', 'Talking', 'Gestures')
def _():
    stand(); side(ARM, (.18, -.32, -1), 'R'); side(FORE, (.25, -1, .15), 'R'); side(('wrist',), (.3, -1, .35), 'R'); curl('R', 15); head(yaw=-6, pitch=-4)
@pose('walk_hold_r', 'Walking hand in hand (right)', 'Together')
def _(): walk(); hold('R')
@pose('wave', 'Waving', 'Gestures')
def _():
    stand(); side(ARM, (.75, -.15, .55), 'R'); side(FORE, (.15, -.1, 1), 'R'); side(('wrist',), (.1, -.05, 1), 'R'); curl('R', 5); head(yaw=-5, pitch=4)
@pose('pockets', 'Hands in pockets', 'Everyday')
def _():
    stand()
    for s in 'LR': side(ARM, (.2, .1, -1), s); side(FORE, (.18, -.75, -.7), s); side(('wrist',), (.05, -.55, -1), s); curl(s, 50)
@pose('arms_crossed', 'Arms crossed', 'Everyday')
def _():
    stand(); side(ARM, (.22, -.35, -1), 'L'); side(ARM, (.22, -.4, -1), 'R'); side(FORE, (-1, -.35, .12), 'L'); side(FORE, (-1, -.2, .2), 'R')
    side(('wrist',), (-1, -.1, .1), 'L'); side(('wrist',), (-1, .1, .15), 'R'); curl('L', 30); curl('R', 30)
@pose('photo', 'Taking a photo', 'Gestures')
def _():
    stand()
    for s in 'LR': side(ARM, (.12, -.6, -.75), s); side(FORE, (-.35, -.55, .75), s); side(('wrist',), (-.3, -.6, .6), s); curl(s, 30)
    head(pitch=-6)
@pose('crouch', 'Crouching', 'On the ground')
def _():
    reset()  # the browser stands every pose on the ground, so the hips needn't drop here
    for s in 'LR': side(THIGH, (.2, -1, .15), s); side(SHIN, (.05, .25, -1), s); side(('foot',), (0, -1, -.15), s)
    turn('spine05', (1, 0, 0), 25); turn('spine02', (1, 0, 0), 10); head(pitch=-12)
    for s in 'LR': side(ARM, (.2, -.5, -1), s); side(FORE, (.1, -1, -.35), s); curl(s, 25)
@pose('sit_log', 'Sitting on a log', 'Sitting')
def _():
    stand()
    for s in 'LR': side(THIGH, (.12, -1, -.05), s); side(SHIN, (.04, -.1, -1), s); side(('foot',), (0, -1, -.3), s)
    turn('spine05', (1, 0, 0), 10); head(pitch=-8)
    for s in 'LR': side(ARM, (.15, -.35, -1), s); side(FORE, (.0, -1, -.25), s); curl(s, 30)

for i, label, cat, fn in AUTH:
    fn(); add(i, label, cat, o, 'authored')
# mirrored partners for the hand-in-hand pair (left hand)
def mirror(p, i, label):
    idx = {n: k for k, n in enumerate(BONES)}
    sw = lambda n: n[:-2] + ('.R' if n.endswith('.L') else '.L') if n[-2:] in ('.L', '.R') else n
    q = {}
    for k, v in p['q'].items(): q[str(idx[sw(BONES[int(k)])])] = [v[0], -v[1], -v[2], v[3]]
    return {**p, 'id': i, 'name': label, 'q': q, 'hip': [-p['hip'][0], *p['hip'][1:]]}
by = {p['id']: p for p in POSES}
POSES.insert(POSES.index(by['hold_r']) + 1, mirror(by['hold_r'], 'hold_l', 'Holding a hand (left)'))
POSES.insert(POSES.index(by['walk_hold_r']) + 1, mirror(by['walk_hold_r'], 'walk_hold_l', 'Walking hand in hand (left)'))
# authored first, so the defaults lead each category
POSES.sort(key=lambda p: p['src'] != 'authored')
json.dump({'bones': BONES, 'parent': PAR, 'rest': REST, 'poses': POSES}, open(OUT, 'w'), separators=(',', ':'))
print('WROTE', OUT, len(POSES), os.path.getsize(OUT))
