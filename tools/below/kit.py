"""Shared by carve.py and sitter.py: distance-field helpers, meshing, thinning and a small GLB writer.

Units are metres, Y is up. Needs: pip install bpy scikit-image scipy   (Blender 5.x as a Python module)
"""
import json
import os
import struct
import sys

import bpy
import numpy as np
from skimage.measure import marching_cubes

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'figures'))
from sculpt import F, V, box, cap, ell, fbm, noise, rot, sd, ss, su, unit  # noqa: E402,F401


def mesh(dist, lo, hi, voxel, chunk=400000):
    """Surface of dist() == 0, measured finely only near the surface."""
    lo, hi = np.asarray(lo, F), np.asarray(hi, F)
    n = np.ceil((hi - lo) / voxel).astype(int) + 1
    k = 3
    m = n // k + 2
    ax = [lo[i] + np.arange(m[i]) * voxel * k for i in range(3)]
    q = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3).astype(F)
    rough = np.concatenate([dist(q[i:i + chunk]) for i in range(0, len(q), chunk)]).reshape(m)
    big = np.repeat(np.repeat(np.repeat(rough, k, 0), k, 1), k, 2)[:n[0], :n[1], :n[2]].astype(F)
    at = np.argwhere(np.abs(big) < voxel * k * 2.6 + 0.12)
    for i in range(0, len(at), chunk):
        c = at[i:i + chunk]
        big[tuple(c.T)] = dist((lo + c * voxel).astype(F))
    v, f, _, _ = marching_cubes(np.pad(big, 1, constant_values=0.5), 0)
    return (v - 1) * voxel + lo, f


def thin(v, f, tris, keep_flat=False):
    """Collapses a mesh to about `tris` triangles and drops loose crumbs."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    me = bpy.data.meshes.new('m')
    me.from_pydata(v.tolist(), [], f.tolist())
    o = bpy.data.objects.new('m', me)
    bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    mod = o.modifiers.new('d', 'DECIMATE')
    mod.ratio = min(1.0, tris / max(1, len(f)))
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='d')
    me = o.data
    a = np.empty(len(me.vertices) * 3, F)
    me.vertices.foreach_get('co', a)
    me.calc_loop_triangles()
    t = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get('vertices', t)
    return a.reshape(-1, 3), t.reshape(-1, 3)


def crumbs(v, f, least):
    """Keeps only connected pieces with at least `least` triangles."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]]])
    _, lab = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(len(v), len(v))), directed=False)
    fl = lab[f[:, 0]]
    ok = np.bincount(fl, minlength=lab.max() + 1)[fl] >= least
    return pack(v, f[ok])


def pack(v, f, *per):
    used = np.unique(f)
    to = np.full(len(v), -1)
    to[used] = np.arange(len(used))
    out = (v[used], to[f])
    return out + tuple(p[used] for p in per)


def grad(dist, p, e=0.02):
    g = np.stack([dist(p + V(*(e * np.eye(3)[i]))) - dist(p - V(*(e * np.eye(3)[i]))) for i in range(3)], 1)
    return g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)


def openness(dist, p, n, reach, steps=5):
    """1 on an open face, toward 0 down in a fold: how far the field really is, along the normal, against how far it should be."""
    o = np.zeros(len(p), F)
    w = 0
    for i in range(1, steps + 1):
        h = reach * (i / steps) ** 1.4
        k = 0.8 ** i
        o += k * np.clip(dist((p + n * h).astype(F)) / h, 0, 1)
        w += k
    return o / w


def write_glb(path, parts, empties=()):
    """parts: (name, vertices, faces, rgba 0..1, normals or None[, uv]). empties: (name, position)."""
    blob = b''
    views, acc, meshes, nodes = [], [], [], []

    def put(a, kind, comp, target, lim=False, norm=False):
        nonlocal blob
        raw = a.tobytes()
        views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(raw), 'target': target})
        blob += raw + b'\0' * (-len(raw) % 4)
        d = {'bufferView': len(views) - 1, 'componentType': comp, 'count': len(a), 'type': kind}
        if lim:
            d['min'], d['max'] = a.min(0).tolist(), a.max(0).tolist()
        if norm:
            d['normalized'] = True
        acc.append(d)
        return len(acc) - 1

    for name, v, f, c, n, *rest in parts:
        at = {'POSITION': put(v.astype('<f4'), 'VEC3', 5126, 34962, lim=True)}
        if n is not None:
            b = np.zeros((len(n), 4), np.int8)
            b[:, :3] = np.round(n * 127)
            i = put(b, 'VEC3', 5120, 34962, norm=True)
            views[acc[i]['bufferView']]['byteStride'] = 4
            at['NORMAL'] = i
        if c is not None:
            at['COLOR_0'] = put(np.round(np.clip(c, 0, 1) * 255).astype(np.uint8), 'VEC4', 5121, 34962, norm=True)
        if rest:
            at['TEXCOORD_0'] = put(rest[0].astype('<f4'), 'VEC2', 5126, 34962)
        f = f.reshape(-1)
        idx = put(f.astype('<u2') if len(v) < 65535 else f.astype('<u4'), 'SCALAR', 5123 if len(v) < 65535 else 5125, 34963)
        meshes.append({'name': name, 'primitives': [{'attributes': at, 'indices': idx}]})
        nodes.append({'name': name, 'mesh': len(meshes) - 1})
        print(f'  {name}: {len(v)} vertices, {len(f) // 3} triangles')
    for name, p in empties:
        nodes.append({'name': name, 'translation': [float(x) for x in p]})
    doc = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': list(range(len(nodes)))}], 'nodes': nodes, 'meshes': meshes,
           'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': len(blob)}]}
    if any(x[4] is not None for x in parts):
        doc['extensionsUsed'] = doc['extensionsRequired'] = ['KHR_mesh_quantization']
    j = json.dumps(doc, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    with open(path, 'wb') as o:
        o.write(struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(j) + 8 + len(blob)))
        o.write(struct.pack('<II', len(j), 0x4E4F534A) + j)
        o.write(struct.pack('<II', len(blob), 0x004E4942) + blob)
    print(path, os.path.getsize(path) // 1024, 'KB')
