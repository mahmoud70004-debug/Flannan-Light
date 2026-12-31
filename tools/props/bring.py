"""Brings furniture, tools and stones from Poly Haven (CC0) into the light: public/assets/models/props.glb and
public/assets/textures/props.webp.  python bring.py <downloaded models> <public/assets>

Every one is thinned to what a small screen can show, stood on the floor at its own middle, and painted from one shared
picture, which holds no colour, only how light a thing is: the lamp and the sea give it the rest, as they do everything
else here. `mean` is that lightness; it is what makes a scanned chair and a scanned barrel come from the same house.
"""
import glob
import os
import re
import sys

import bpy
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'below'))
from kit import F, write_glb  # noqa: E402

src, out = sys.argv[1:3]
SIZE = 2048
# name: model, objects, triangles, side of its square, mean, spread, turn about the upright (degrees)
P = {
    'crate': ('wooden_crate_01', '', 1500, 384, .40, .12, 0),
    'box': ('wooden_crate_02', '', 900, 256, .42, .12, 90),
    'table': ('wooden_table_02', '', 196, 384, .44, .11, 0),
    'desk': ('small_wooden_table_01', '', 1100, 384, .42, .11, 0),
    'chair': ('painted_wooden_chair_01', '', 724, 256, .36, .10, 0),
    'nightstand': ('painted_wooden_nightstand', '', 470, 256, .42, .12, 0),
    'stool': ('wooden_stool_01', '', 700, 192, .42, .12, 0),
    'trestle': ('folding_wooden_stool', '', 900, 192, .42, .12, 0),
    'shelves': ('wooden_bookshelf_worn', '', 700, 384, .42, .11, 0),
    'drawers': ('vintage_wooden_drawer_01', '', 1100, 384, .38, .11, 0),
    'book': ('book_encyclopedia_set_01', '_book(01|05|13|17|09)$', 900, 192, .40, .13, 0),
    'jug': ('jug_01', '', 700, 128, .66, .05, 0),
    'cup': ('tea_set_01', 'cup_small_01$', 320, 96, .62, .06, 0),
    'teapot': ('tea_set_01', 'teapot', 700, 96, .60, .06, 0),
    'plate': ('tea_set_01', 'plate_large_circ', 200, 96, .64, .06, 0),
    'candle': ('brass_candleholders', 'holder_01$', 420, 128, .50, .12, 0),
    'picture': ('fancy_picture_frame_01', '', 300, 256, .40, .13, 0),
    'boots': ('rubber_boots', 'dirt', 900, 192, .28, .08, 0),
    'hat': ('fishermans_hat', '', 500, 128, .42, .08, 0),
    'basket': ('wicker_basket_01', '', 1500, 192, .42, .13, 0),
    'broom': ('wooden_broom', '', 800, 128, .42, .11, 0),
    'compass': ('seadogs_compass', '', 700, 128, .46, .14, 0),
    'glasses': ('vintage_binocular', '', 900, 128, .28, .10, 0),
    'storm': ('Lantern_01', 'Lantern_01$', 1500, 192, .36, .13, 0),
    'cask': ('wine_barrel_01', '', 900, 384, .42, .13, 0),
    'toolbox': ('metal_toolbox', '', 1100, 256, .36, .10, 0),
    'vice': ('bench_vice_01', 'vice', 900, 128, .32, .11, 0),
    'wrench': ('pipe_wrench', '', 500, 128, .36, .12, 0),
    'hammer': ('cross_pein_hammer', '', 300, 128, .42, .13, 0),
    'bucket': ('wooden_bucket_01', '', 1000, 192, .42, .13, 0),
    'tin': ('oil_tin', '', 500, 192, .34, .11, 0),
    'churn': ('metal_jug', '', 700, 192, .50, .09, 0),
    'oiler': ('small_oil_can_01', '', 900, 128, .40, .11, 0),
    'pot': ('brass_pot_01', '', 600, 128, .46, .12, 0),
    'clock': ('mantel_clock_01', '01$', 700, 192, .38, .13, 0),
    'pick': ('picke_dirty_01', '', 500, 128, .38, .12, 0),
    'spade': ('rusted_spade_01', '', 500, 128, .38, .12, 0),
    'ladder': ('wooden_ladder', '', 900, 192, .44, .11, 0),
    'wreck': ('wooden_barrels_01', 'piece01$', 800, 192, .42, .13, 0),
    'staves': ('wooden_barrels_01', 'piece03$', 700, 192, .42, .13, 0),
    'driftwood': ('dead_tree_trunk', '', 700, 256, .52, .11, 0),
    'rock1': ('rock_moss_set_01', 'rock01$', 420, 256, .46, .12, 0),
    'rock2': ('rock_moss_set_01', 'rock04$', 420, 0, .46, .12, 0),
    'rock3': ('rock_moss_set_01', 'rock05$', 420, 0, .46, .12, 0),
    'rock4': ('rock_moss_set_02', 'rock08$', 300, 256, .46, .12, 0),
    'rock5': ('rock_moss_set_02', 'rock10$', 360, 0, .46, .12, 0),
    'rock6': ('rock_moss_set_02', 'rock12$', 360, 0, .46, .12, 0),
    'boulder': ('boulder_01', '', 900, 384, .46, .12, 0),
    # the same, for the many small ones and for what is far off
    'pock1': ('rock_moss_set_01', 'rock01$', 72, 0, .46, .12, 0),
    'pock2': ('rock_moss_set_02', 'rock08$', 90, 0, .46, .12, 0),
    'pock3': ('rock_moss_set_01', 'rock05$', 72, 0, .46, .12, 0),
    'pock4': ('rock_moss_set_02', 'rock08$', 72, 0, .46, .12, 0),
    'pock5': ('rock_moss_set_02', 'rock10$', 72, 0, .46, .12, 0),
    'pock6': ('rock_moss_set_02', 'rock12$', 72, 0, .46, .12, 0),
}
only = os.environ.get('ONLY', '').split(',') if os.environ.get('ONLY') else None


def pixels(img, side):
    a = Image.open(bpy.path.abspath(img.filepath)).convert('RGB')
    return np.asarray(a.resize((side, side), Image.LANCZOS), float) / 255


def feeds(mat, wanted):
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image and re.search(wanted, os.path.basename(n.image.filepath), re.I):
            return n.image


sheet = np.full((SIZE, SIZE), .4)
tiles = {}  # picture -> (x, y, side)
queue = []
got = {}
for name, (model, pick, tris, side, mean, spread, turn) in P.items():
    if only and name not in only:
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=glob.glob(os.path.join(src, model, '*.gltf'))[0])
    obs = [o for o in bpy.data.objects if o.type == 'MESH' and o.data.materials and re.search(pick, o.name)]
    full = sum(len(o.data.polygons) for o in obs)
    V_, N_, U_, F_, m = [], [], [], [], 0
    for o in obs:
        bpy.ops.object.select_all(action='DESELECT')
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        if full > tris:
            w = o.modifiers.new('w', 'WELD')
            w.merge_threshold = .0002
            bpy.ops.object.modifier_apply(modifier='w')
            d = o.modifiers.new('d', 'DECIMATE')
            d.ratio = tris / full
            d.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier='d')
        me = o.data
        if not me.has_custom_normals or full > tris * 2:
            me.shade_smooth()
            try:
                me.set_sharp_from_angle(angle=.75)
            except Exception:
                pass
        me.calc_loop_triangles()
        R = np.array(o.matrix_world)
        co = np.empty(len(me.vertices) * 3)
        me.vertices.foreach_get('co', co)
        co = co.reshape(-1, 3) @ R[:3, :3].T + R[:3, 3]
        no = np.empty(len(me.loops) * 3)
        me.corner_normals.foreach_get('vector', no)
        no = no.reshape(-1, 3) @ np.linalg.inv(R[:3, :3])
        uv = np.empty(len(me.loops) * 2)
        me.uv_layers[0].data.foreach_get('uv', uv)
        uv = uv.reshape(-1, 2)
        lv = np.empty(len(me.loops), int)
        me.loops.foreach_get('vertex_index', lv)
        # Each kind of stuff on it has a square of its own in the sheet
        for i, mat in enumerate(me.materials):
            t = [x for x in me.loop_triangles if x.material_index == i]
            if not t:
                continue
            tl = np.array([x.loops for x in t]).reshape(-1)
            img = feeds(mat, 'diff')
            if img is None or re.search('glass', mat.name):
                continue
            key = (model, os.path.basename(img.filepath))
            if key not in tiles:
                arm = feeds(mat, '_arm|_ao|_orm')
                s = side if i == 0 else max(64, side // 2)
                p = pixels(img, s) @ [.3, .59, .11]
                if arm:
                    p = p * (.35 + .65 * pixels(arm, s)[..., 0])
                tiles[key] = (s, p, mean, spread)
            u = uv[tl]
            u = u - np.floor(u.mean(0))
            q = np.column_stack([co[lv[tl]], no[tl], np.clip(u, 0.004, .996)])
            r, inv = np.unique(np.round(q, 5), axis=0, return_inverse=True)
            V_.append(r[:, :3]), N_.append(r[:, 3:6]), U_.append((key, r[:, 6:8])), F_.append(inv.reshape(-1, 3) + m)
            m += len(r)
    v, n, f = np.concatenate(V_), np.concatenate(N_), np.concatenate(F_)
    v, n = np.column_stack([v[:, 0], v[:, 2], -v[:, 1]]), np.column_stack([n[:, 0], n[:, 2], -n[:, 1]])
    a = np.radians(turn)
    M = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
    v, n = v @ M.T, n @ M.T
    lo, hi = v.min(0), v.max(0)
    v = v - [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    got[name] = (v, n, U_, f)
    print(name, len(f), 'triangles', np.round(hi - lo, 2))

# The sheet: big squares first, each on the next free place of its own size
order = sorted(tiles, key=lambda k: -tiles[k][0])
free = [(0, 0, SIZE)]
place = {}
for k in order:
    s = tiles[k][0]
    s2 = 64
    while s2 < s:
        s2 *= 2
    i = min((i for i, c in enumerate(free) if c[2] >= s2), key=lambda i: (free[i][2], free[i][1], free[i][0]))
    x, y, c = free.pop(i)
    while c > s2:
        c //= 2
        free += [(x + c, y, c), (x, y + c, c), (x + c, y + c, c)]
    place[k] = (x, y, c)
    _, p, mean, spread = tiles[k]
    p = np.asarray(Image.fromarray((np.clip(p, 0, 1) * 255).astype(np.uint8)).resize((c, c), Image.LANCZOS), float) / 255
    p = (p - np.median(p)) / max(p.std(), 1e-3)
    sheet[y:y + c, x:x + c] = np.clip(mean + spread * np.tanh(p / 2.4) * 2.4, .04, 1)
Image.fromarray((sheet * 255).astype(np.uint8)).convert('RGB').save(os.path.join(out, 'textures', 'props.webp'), quality=84, method=6)

parts = []
for name, (v, n, U_, f) in got.items():
    uv = np.concatenate([np.column_stack([(place[k][0] + 1 + u[:, 0] * (place[k][2] - 2)) / SIZE, (place[k][1] + 1 + (1 - u[:, 1]) * (place[k][2] - 2)) / SIZE]) for k, u in U_])
    parts.append((name, v.astype(F), f, None, n, uv.astype(F)))
write_glb(os.path.join(out, 'models', 'props.glb'), parts)
print(sum(len(p[2]) for p in parts), 'triangles;', os.path.getsize(os.path.join(out, 'textures', 'props.webp')) // 1024, 'KB sheet')
