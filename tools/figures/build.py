"""Builds public/assets/models/martin_<pose>.glb and hand.glb and other.glb.  python build.py stand|row|hand|other <out dir>

Needs: pip install bpy scikit-image scipy pillow   (Blender 5.x as a Python module)
Each part is meshed from its distance field and thinned out. Its textures are then read straight from the field:
every texel is dropped on to the true surface and asked for its normal, its stuff and how much sky it can see.
"""
import os
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import bpy
import numpy as np
from scipy import ndimage
from skimage.measure import marching_cubes

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sculpt  # noqa: E402

pose, out = sys.argv[1], sys.argv[2]
SIZE = int(os.environ.get('SIZE', 1024))
FINE = float(os.environ.get('FINE', 1.0))
seated = pose == 'row'
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
J, parts = sculpt.martin(pose)
T0 = time.time()
say = lambda *a: print(f'[{time.time() - T0:5.1f}]', *a, flush=True)


def field_mesh(P, voxel, name):
    n = np.ceil((P.hi - P.lo) / voxel).astype(int) + 1
    # Only the shell round the surface matters: find it on a coarse grid, then measure just that finely.
    k = 4
    m = n // k + 2
    ax = [P.lo[i] + np.arange(m[i]) * voxel * k for i in range(3)]
    rough = P.dist(np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3).astype(np.float32)).reshape(m)
    d = np.repeat(np.repeat(np.repeat(rough, k, 0), k, 1), k, 2)[:n[0], :n[1], :n[2]].astype(np.float32)
    near = ndimage.minimum_filter(np.abs(rough), 3) < 0.012 + voxel * k
    at = np.argwhere(np.repeat(np.repeat(np.repeat(near, k, 0), k, 1), k, 2)[:n[0], :n[1], :n[2]])
    for i in range(0, len(at), 300000):
        q = at[i:i + 300000]
        d[tuple(q.T)] = P.dist((P.lo + q * voxel).astype(np.float32))
    vs, fs, _, _ = marching_cubes(np.pad(d, 1, constant_values=0.05), 0)
    vs = (vs - 1) * voxel + P.lo
    me = bpy.data.meshes.new(name)
    me.from_pydata(np.stack([vs[:, 0], -vs[:, 2], vs[:, 1]], 1).tolist(), [], fs.tolist())
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    o = bpy.data.objects.new(name, me)
    sc.collection.objects.link(o)
    return o


def verts(o):
    a = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get('co', a)
    a = a.reshape(-1, 3)
    return np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)


def pick(active, others=()):
    bpy.ops.object.select_all(action='DESELECT')
    for o in others:
        o.select_set(True)
    active.select_set(True)
    bpy.context.view_layer.objects.active = active


def drop_crumbs(o, least):
    """Loose specks left by the marching cubes are not worth a triangle."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(o.data)
    seen, dead = set(), []
    for v in bm.verts:
        if v in seen:
            continue
        isle, todo = [], [v]
        seen.add(v)
        while todo:
            u = todo.pop()
            isle.append(u)
            for e in u.link_edges:
                w = e.other_vert(u)
                if w not in seen:
                    seen.add(w)
                    todo.append(w)
        if len(isle) < least:
            dead += isle
    bmesh.ops.delete(bm, geom=dead, context='VERTS')
    bm.to_mesh(o.data)
    bm.free()


def everything(p, skip=None):
    """Distance to the whole man, or to all of him but one part. Parts far from a point are not asked."""
    d = np.full(len(p), 1.0, np.float32)
    for Q in parts:
        if Q is skip:
            continue
        near = np.all((p > Q.lo - 0.02) & (p < Q.hi + 0.02), axis=1)
        if near.any():
            d[near] = np.minimum(d[near], Q.dist(p[near]))
    return d


lows = {}
for P in parts:
    lo = field_mesh(P, P.voxel * 1.7 * FINE, P.name)
    drop_crumbs(lo, 150)
    # what is buried in another part is never seen
    v = verts(lo)
    deep = everything(v, P) < -0.014
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(lo.data)
    bm.verts.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if all(deep[w.index] for w in f.verts)], context='FACES')
    bm.to_mesh(lo.data)
    bm.free()
    n0 = len(lo.data.polygons)
    pick(lo)
    mod = lo.modifiers.new('d', 'DECIMATE')
    mod.ratio = min(1.0, P.tris / n0)
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='d')
    drop_crumbs(lo, 6)
    lo.data.polygons.foreach_set('use_smooth', [True] * len(lo.data.polygons))
    lows[P.name] = lo
    say(P.name, n0, '->', len(lo.data.polygons))


def chart(o, least):
    """Cuts a mesh into a few broad charts by the way its surface faces, and marks the seams between them."""
    me = o.data
    nf = len(me.polygons)
    nrm = np.empty(nf * 3, np.float32)
    me.polygons.foreach_get('normal', nrm)
    nrm = nrm.reshape(-1, 3)
    area = np.empty(nf, np.float32)
    me.polygons.foreach_get('area', area)
    owner = {}
    for f in me.polygons:
        for e in f.edge_keys:
            owner.setdefault(e, []).append(f.index)
    pairs = np.array([w for w in owner.values() if len(w) == 2])
    sm = nrm * area[:, None]
    for _ in range(5):
        add = sm.copy()
        np.add.at(add, pairs[:, 0], sm[pairs[:, 1]])
        np.add.at(add, pairs[:, 1], sm[pairs[:, 0]])
        sm = add
    sm /= np.maximum(np.linalg.norm(sm, axis=1, keepdims=True), 1e-12)
    dirs = np.array([(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, 1), (0, 0, -1)], np.float32)
    kind = np.argmax(sm @ dirs.T + 0.25 * (nrm @ dirs.T), axis=1)
    near = [[] for _ in range(nf)]
    for x, y in pairs:
        near[x].append(y)
        near[y].append(x)
    for _ in range(40):
        label, sizes = np.full(nf, -1), []
        for f in range(nf):
            if label[f] >= 0:
                continue
            todo, label[f], count = [f], len(sizes), 0
            while todo:
                g = todo.pop()
                count += 1
                for h in near[g]:
                    if label[h] < 0 and kind[h] == kind[g]:
                        label[h] = len(sizes)
                        todo.append(h)
            sizes.append(count)
        small = [i for i, n in enumerate(sizes) if n < least]
        moved = False
        for i in small:
            votes = {}
            mine = np.nonzero(label == i)[0]
            for g in mine:
                for h in near[g]:
                    if label[h] != i:
                        votes[kind[h]] = votes.get(kind[h], 0) + sizes[label[h]]
            if votes:
                kind[mine] = max(votes, key=votes.get)
                moved = True
        if not moved:
            break
    for e in me.edges:
        w = owner.get(e.key, [])
        e.use_seam = bool(len(w) != 2 or label[w[0]] != label[w[1]])
    return label, kind


def rescue(o, label, kind):
    """A chart with a tunnel in it (an eyelid, a nostril) can defeat the solver. Lay those flat from the front instead."""
    me = o.data
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 3, 2)
    vi = np.empty(len(me.loops), np.int32)
    me.loops.foreach_get('vertex_index', vi)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', co)
    p = co.reshape(-1, 3)[vi].reshape(-1, 3, 3)
    a, b = uv[:, 1] - uv[:, 0], uv[:, 2] - uv[:, 0]
    flat = np.abs(a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0])
    true = np.linalg.norm(np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]), axis=1)
    ratio = np.array([flat[label == c].sum() / max(true[label == c].sum(), 1e-12) for c in range(label.max() + 1)])
    # collapsed as a whole, or so uneven that much of it is collapsed
    bad = []
    for c in range(label.max() + 1):
        m = label == c
        local = flat[m] / np.maximum(true[m], 1e-12)
        if ratio[c] < 1e-6 or true[m][local < ratio[c] * 0.08].sum() > 0.12 * true[m].sum():
            bad.append(c)
            axis = np.bincount(kind[m]).argmax() // 2
            keep = [k for k in range(3) if k != axis]
            q = p[m][..., keep]
            uv[m] = q - q.min((0, 1))
    me.uv_layers.active.data.foreach_set('uv', uv.ravel())
    return len(bad)


# ---- unwrap: the face gets the most texels, the boots the fewest
share = {'head': 2.0, 'cap': 1.1, 'coat': 0.95, 'handL': 1.4, 'handR': 1.4, 'legs': 0.75, 'sleeve': 0.8, 'body': 0.8}
for n, o in lows.items():
    label, kind = chart(o, 24)
    pick(o)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.unwrap(method='MINIMUM_STRETCH', iterations=30, margin=0.0)
    bpy.ops.object.mode_set(mode='OBJECT')
    say(n, label.max() + 1, 'charts,', rescue(o, label, kind), 'laid flat')
allow = list(lows.values())
pick(allow[0], allow)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.average_islands_scale()
bpy.ops.object.mode_set(mode='OBJECT')
for n, o in lows.items():
    uv = o.data.uv_layers.active.data
    a = np.empty(len(uv) * 2, np.float32)
    uv.foreach_get('uv', a)
    uv.foreach_set('uv', a * share[n])
pick(allow[0], allow)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(margin=0.004, rotate=True, shape_method='CONVEX')
bpy.ops.object.mode_set(mode='OBJECT')
say('unwrapped')

# ---- textures
col = np.zeros((SIZE, SIZE, 3), np.float32)
rgh = np.zeros((SIZE, SIZE, 1), np.float32)
nrm = np.zeros((SIZE, SIZE, 3), np.float32)
nrm[..., 2] = 1
sky = np.ones((SIZE, SIZE, 1), np.float32)
have = np.zeros((SIZE, SIZE), bool)


def texels(o):
    """Every texel of a mesh: where it is in the image, where on the man, and the frame the shader will use there."""
    me = o.data
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    vi, li = np.empty(nt * 3, np.int32), np.empty(nt * 3, np.int32)
    me.loop_triangles.foreach_get('vertices', vi)
    me.loop_triangles.foreach_get('loops', li)
    uv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get('uv', uv)
    vn = np.empty(len(me.vertices) * 3, np.float32)
    me.vertex_normals.foreach_get('vector', vn)
    vn = vn.reshape(-1, 3)
    vn = np.stack([vn[:, 0], vn[:, 2], -vn[:, 1]], 1)
    p3, n3, u3 = verts(o)[vi].reshape(-1, 3, 3), vn[vi].reshape(-1, 3, 3), uv.reshape(-1, 2)[li].reshape(-1, 3, 2)
    px, bc, ti = [], [], []
    for t in range(nt):
        q = u3[t] * SIZE - 0.5
        x0, y0 = np.floor(q.min(0)).astype(int)
        x1, y1 = np.ceil(q.max(0)).astype(int)
        e0, e1 = q[1] - q[0], q[2] - q[0]
        det = e0[0] * e1[1] - e0[1] * e1[0]
        if abs(det) < 1e-9:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1), np.arange(y0, y1 + 1))
        dx, dy = gx.ravel() - q[0, 0], gy.ravel() - q[0, 1]
        b1 = (dx * e1[1] - dy * e1[0]) / det
        b2 = (e0[0] * dy - e0[1] * dx) / det
        ok = (b1 >= -1e-4) & (b2 >= -1e-4) & (b1 + b2 <= 1 + 1e-4)
        ok &= (gx.ravel() >= 0) & (gy.ravel() >= 0) & (gx.ravel() < SIZE) & (gy.ravel() < SIZE)
        if ok.any():
            px.append(np.stack([gy.ravel()[ok], gx.ravel()[ok]], 1))
            bc.append(np.stack([1 - b1[ok] - b2[ok], b1[ok], b2[ok]], 1))
            ti.append(np.full(ok.sum(), t))
    px, bc, ti = np.concatenate(px), np.concatenate(bc).astype(np.float32), np.concatenate(ti)
    p = (p3[ti] * bc[..., None]).sum(1)
    n = (n3[ti] * bc[..., None]).sum(1)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    # the same tangent frame three.js derives from the screen derivatives of position and uv
    e1, e2 = (p3[:, 1] - p3[:, 0])[ti], (p3[:, 2] - p3[:, 0])[ti]
    d1, d2 = (u3[:, 1] - u3[:, 0])[ti], (u3[:, 2] - u3[:, 0])[ti]
    det = d1[:, 0] * d2[:, 1] - d1[:, 1] * d2[:, 0]
    sgn = np.where(det < 0, -1, 1)[:, None]
    jac = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) / np.where(np.abs(det) < 1e-12, 1e-12, det)[:, None] / SIZE
    tan = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * sgn
    bit = (e2 * d1[:, 0:1] - e1 * d2[:, 0:1]) * sgn
    for v in (tan, bit):
        v -= n * (v * n).sum(1, keepdims=True)
        v /= np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-12)
    return px, p, n, tan, bit, jac


CORNERS = np.array([(1, -1, -1), (-1, -1, 1), (-1, 1, -1), (1, 1, 1)], np.float32)


def slope(f, p, e):
    g = sum(c * f(p + c * e)[:, None] for c in CORNERS)
    size = np.linalg.norm(g, axis=1, keepdims=True)
    return g / np.maximum(size, 1e-9), size[:, 0] / (4 * e)


def paint(P, p0, n0):
    """Normal, colour, roughness and open sky of the points on the true surface nearest to p0."""
    p = p0.astype(np.float32)
    e = np.float32(P.voxel * 0.4)
    g, size = slope(P.dist, p, e)
    for _ in range(2):
        p = p - g * np.clip(P.dist(p) / np.maximum(size, 0.35), -0.006, 0.006)[:, None]
    g, _ = slope(P.dist, p, e)
    astray = ((g * n0).sum(1) < 0.15) | (np.linalg.norm(p - p0, axis=1) > 0.014)
    g[astray], p[astray] = n0[astray], p0[astray]
    c, r = sculpt.colour(P, p.astype(np.float32), J['head'])
    see = np.zeros(len(p), np.float32)
    for reach, w in ((0.004, 0.24), (0.013, 0.28), (0.036, 0.26), (0.10, 0.22)):
        q = (p + n0 * reach * 0.35 + g * reach * 0.65).astype(np.float32)
        see += w * np.clip(everything(q) / reach, 0, 1)
    return g, c, r, see, astray


pool = ThreadPoolExecutor(4)
for P in parts:
    px, p0, n0, tan, bit, jac = texels(lows[P.name])
    bits = range(0, len(p0), 16384)
    done = list(pool.map(lambda i: paint(P, p0[i:i + 16384], n0[i:i + 16384]), bits))
    g, c, r, see, astray = (np.concatenate(x) for x in zip(*done))
    dens = 1 / np.maximum(np.linalg.norm(jac, axis=1), 1e-9)
    at = tuple(px.T)
    clash = have[at].mean()
    col[at], rgh[at], sky[at], have[at] = c, r[:, None], see[:, None], True
    nrm[at] = np.stack([(g * tan).sum(1), (g * bit).sum(1), np.maximum((g * n0).sum(1), 0.05)], 1)
    if len(px) and not np.isfinite(dens).all():
        raise SystemExit('bad texel density')
    say('painted', P.name, len(px), 'texels', f'at {np.percentile(dens, 2):.0f}/{np.median(dens):.0f} a metre,', f'{astray.mean() * 100:.1f}% astray, {clash * 100:.1f}% over another part')

nrm /= np.linalg.norm(nrm, axis=-1, keepdims=True)
# bleed past the edges of the charts, so that mipmaps have no seams
near = ndimage.distance_transform_edt(~have, return_distances=False, return_indices=True)
col, rgh, sky, nrm = (m[tuple(near)] for m in (col, rgh, sky, nrm))
say(f'{have.mean() * 100:.0f}% of the texture used')
skin = bpy.data.materials.new('martin')
skin.use_nodes = True
nt = skin.node_tree
for o in allow:
    o.data.materials.clear()
    o.data.materials.append(skin)
from PIL import Image  # noqa: E402


def write(name, arr, size, q):
    im = Image.fromarray((np.clip(arr[::-1], 0, 1) * 255 + 0.5).astype(np.uint8)).resize((size, size), Image.LANCZOS)
    path = os.path.join(out, name)
    im.save(path, quality=q, subsampling=0 if 'nrm' in name else 2)
    return bpy.data.images.load(os.path.abspath(path))


col = write(f'{pose}_col.jpg', col * (0.42 + 0.58 * sky), SIZE, 88)
nrm = write(f'{pose}_nrm.jpg', nrm * 0.5 + 0.5, SIZE, 90)
orm = write(f'{pose}_orm.jpg', np.concatenate([np.ones_like(sky), rgh, np.zeros_like(sky)], -1), SIZE // 2, 80)
nrm.colorspace_settings.name = orm.colorspace_settings.name = 'Non-Color'

bsdf = nt.nodes['Principled BSDF']


def image(im):
    t = nt.nodes.new('ShaderNodeTexImage')
    t.image = im
    return t.outputs['Color']


nt.links.new(image(col), bsdf.inputs['Base Color'])
nm = nt.nodes.new('ShaderNodeNormalMap')
nt.links.new(image(nrm), nm.inputs['Color'])
nt.links.new(nm.outputs[0], bsdf.inputs['Normal'])
sep = nt.nodes.new('ShaderNodeSeparateColor')
nt.links.new(image(orm), sep.inputs[0])
nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])

# ---- rig
if pose == 'hand':
    pick(allow[0], allow)
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    body.name = 'hand'
else:
    arm = bpy.data.objects.new('rig', bpy.data.armatures.new('rig'))
    sc.collection.objects.link(arm)
    pick(arm)
    bpy.ops.object.mode_set(mode='EDIT')
    used = [b for b in sculpt.BONES if not (seated and b[:4] in ('thig', 'shin'))]
    if pose == 'other':
        used = ['hips', 'head', 'upperArmL', 'upperArmR']
    for b in used:
        p = sculpt.bone_at(b, J)
        e = arm.data.edit_bones.new(b)
        e.head = (p[0], -p[2], p[1])
        e.tail = (p[0], -p[2], p[1] + 0.05)
        parent = sculpt.BONES[b][0] if pose != 'other' or b == 'hips' else 'hips'
        if parent:
            e.parent = arm.data.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    by_name = {P.name: P for P in parts}
    for n, o in lows.items():
        for b, w in sculpt.weights(by_name[n], verts(o), J, seated).items():
            g = o.vertex_groups.new(name=b)
            for i in np.nonzero(w > 0.004)[0]:
                g.add([int(i)], float(w[i]), 'REPLACE')
    pick(allow[0], allow)
    bpy.ops.object.join()
    body = bpy.context.view_layer.objects.active
    body.name = 'martin'
    pick(body)
    bpy.ops.object.vertex_group_limit_total(limit=4)
    bpy.ops.object.vertex_group_normalize_all(lock_active=False)
    body.parent = arm
    body.modifiers.new('rig', 'ARMATURE').object = arm
    pick(arm, [body])
path = os.path.join(out, {'hand': 'hand.glb', 'other': 'other.glb'}.get(pose, f'martin_{pose}.glb'))
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_skins=True,
                          export_animations=False, export_image_format='AUTO', export_jpeg_quality=88, export_tangents=False)
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(os.path.join(out, f'{pose}.blend')))
say('done', len(body.data.polygons), 'tris', os.path.getsize(path) // 1024, 'KB')
