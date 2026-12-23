#!/usr/bin/env python3
"""
Generate all stylized 3D assets, procedural PBR textures, GLB exports,
and EEVEE preview renders for Angry Birds 3D using Blender 5.3.1.

Run headless:
  /Applications/Blender.app/Contents/MacOS/Blender --background --factory-startup --python blender/generate_assets.py
"""

import math
import os
import sys
import numpy as np
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
TEX_DIR = os.path.join(ROOT_DIR, "blender", "textures")
MODEL_DIR = os.path.join(ROOT_DIR, "public", "models")
RENDER_DIR = os.path.join(ROOT_DIR, "renders")
BLEND_PATH = os.path.join(ROOT_DIR, "blender", "angry_birds_diorama.blend")

for d in (TEX_DIR, MODEL_DIR, RENDER_DIR):
    os.makedirs(d, exist_ok=True)


# ---------------------------------------------------------------------------
# Procedural texture generation (NumPy -> PNG saved via Blender)
# ---------------------------------------------------------------------------

def save_rgba_png(rgba: np.ndarray, path: str) -> str:
    """Save HxWx4 float32 array in [0,1] as PNG (top-to-bottom flipped for Blender)."""
    h, w, _ = rgba.shape
    arr = np.clip(rgba, 0.0, 1.0).astype(np.float32)
    arr_flipped = np.flipud(arr)
    img = bpy.data.images.new(os.path.basename(path), width=w, height=h, alpha=True)
    img.pixels.foreach_set(arr_flipped.ravel())
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    bpy.data.images.remove(img)
    return path


def value_noise(h: int, w: int, scale_y: int, scale_x: int, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    grid = rng.random((scale_y + 1, scale_x + 1), dtype=np.float32)
    grid[-1, :] = grid[0, :]
    grid[:, -1] = grid[:, 0]

    ys = np.linspace(0, scale_y, h, endpoint=False, dtype=np.float32)
    xs = np.linspace(0, scale_x, w, endpoint=False, dtype=np.float32)
    yi = np.floor(ys).astype(np.int32)
    xi = np.floor(xs).astype(np.int32)
    yf = (ys - yi)[:, None]
    xf = (xs - xi)[None, :]
    # smoothstep
    uy = yf * yf * (3.0 - 2.0 * yf)
    ux = xf * xf * (3.0 - 2.0 * xf)

    v00 = grid[yi[:, None], xi[None, :]]
    v10 = grid[yi[:, None], xi[None, :] + 1]
    v01 = grid[yi[:, None] + 1, xi[None, :]]
    v11 = grid[yi[:, None] + 1, xi[None, :] + 1]
    top = v00 * (1.0 - ux) + v10 * ux
    bot = v01 * (1.0 - ux) + v11 * ux
    return top * (1.0 - uy) + bot * uy


def fbm(h: int, w: int, base_y: int = 4, base_x: int = 4, octaves: int = 4, seed: int = 1) -> np.ndarray:
    total = np.zeros((h, w), dtype=np.float32)
    amp = 0.5
    norm = 0.0
    for i in range(octaves):
        sy = min(base_y * (2 ** i), h)
        sx = min(base_x * (2 ** i), w)
        total += value_noise(h, w, sy, sx, seed + i * 31) * amp
        norm += amp
        amp *= 0.5
    return total / norm


def draw_rect(img: np.ndarray, x0: int, y0: int, x1: int, y1: int, color):
    img[y0:y1, x0:x1, :3] = color[:3]
    if len(color) == 4:
        img[y0:y1, x0:x1, 3] = color[3]


def draw_circle(img: np.ndarray, cx: float, cy: float, r: float, color):
    h, w, _ = img.shape
    yy, xx = np.ogrid[:h, :w]
    mask = (xx - cx) ** 2 + (yy - cy) ** 2 <= r ** 2
    img[mask, :3] = color[:3]


FONT_5X7 = {
    "T": [
        "11111",
        "11111",
        "00100",
        "00100",
        "00100",
        "00100",
        "00100",
    ],
    "N": [
        "11001",
        "11101",
        "10111",
        "10011",
        "10011",
        "10001",
        "10001",
    ],
}


def generate_textures() -> dict:
    size = 512
    paths = {}

    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32) / size

    # Smooth warm oak planks with subtle natural grain
    n1 = fbm(size, size, 3, 2, 4, seed=10)
    n2 = fbm(size, size, 12, 4, 3, seed=25)
    grain = np.sin((yy * 14.0 + n1 * 1.9 + n2 * 0.55) * math.pi * 2.0) * 0.5 + 0.5
    grain = np.power(grain, 0.85)

    base_dark = np.array([0.46, 0.24, 0.08], dtype=np.float32)
    base_light = np.array([0.76, 0.48, 0.20], dtype=np.float32)
    wood_rgb = base_dark * (1.0 - grain[..., None]) + base_light * grain[..., None]
    wood_rgb *= (0.90 + 0.16 * n1[..., None])

    # Plank seams & warm edge bevel darkening
    seam_mask = np.zeros((size, size), dtype=np.float32)
    for row in (0.25, 0.50, 0.75):
        dist = np.abs(yy - row)
        seam_mask = np.maximum(seam_mask, np.clip(1.0 - dist / 0.011, 0.0, 1.0))
    edge_dist = np.minimum(np.minimum(xx, 1.0 - xx), np.minimum(yy, 1.0 - yy))
    border_ao = np.clip(edge_dist / 0.08, 0.72, 1.0)
    wood_rgb *= border_ao[..., None]
    wood_rgb = wood_rgb * (1.0 - 0.55 * seam_mask[..., None]) + np.array([0.24, 0.12, 0.04]) * (0.55 * seam_mask[..., None])

    # Subtle bronze nail heads near corners
    wood_rgba = np.ones((size, size, 4), dtype=np.float32)
    wood_rgba[..., :3] = wood_rgb
    for nx in (26, size - 26):
        for ny in (64, 192, 320, 448):
            draw_circle(wood_rgba, nx, ny, 7.5, (0.28, 0.19, 0.10))
            draw_circle(wood_rgba, nx - 1.5, ny - 1.5, 3.0, (0.55, 0.42, 0.28))

    paths["wood_albedo"] = save_rgba_png(wood_rgba, os.path.join(TEX_DIR, "wood_albedo.png"))

    wood_bump = np.clip(0.55 + (grain - 0.5) * 0.45 - seam_mask * 0.55, 0.0, 1.0)
    wb_rgba = np.ones((size, size, 4), dtype=np.float32)
    wb_rgba[..., :3] = wood_bump[..., None]
    paths["wood_bump"] = save_rgba_png(wb_rgba, os.path.join(TEX_DIR, "wood_bump.png"))

    # --- 2. Dark walnut wood for slingshot ---
    sg = np.sin((xx * 10.0 + n1 * 2.0 + n2 * 0.6) * math.pi * 2.0) * 0.5 + 0.5
    s_dark = np.array([0.19, 0.09, 0.035], dtype=np.float32)
    s_light = np.array([0.38, 0.20, 0.085], dtype=np.float32)
    s_rgb = s_dark * (1.0 - sg[..., None]) + s_light * sg[..., None]
    s_rgba = np.ones((size, size, 4), dtype=np.float32)
    s_rgba[..., :3] = s_rgb * (0.92 + 0.14 * n2[..., None])
    paths["slingshot_wood"] = save_rgba_png(s_rgba, os.path.join(TEX_DIR, "slingshot_wood.png"))

    # --- 3. Stone (dressed warm limestone) ---
    sn1 = fbm(size, size, 6, 6, 4, seed=42)
    sn2 = fbm(size, size, 24, 24, 3, seed=77)
    stone_base = np.array([0.52, 0.55, 0.58], dtype=np.float32)
    stone_warm = np.array([0.66, 0.67, 0.64], dtype=np.float32)
    stone_rgb = stone_base * (1.0 - sn1[..., None]) + stone_warm * sn1[..., None]
    stone_rgb += (sn2[..., None] - 0.5) * 0.14

    # Chiseled bevel border & subtle masonry joints
    s_edge = np.minimum(np.minimum(xx, 1.0 - xx), np.minimum(yy, 1.0 - yy))
    s_border = np.clip(s_edge / 0.055, 0.0, 1.0)
    stone_rgb *= (0.78 + 0.22 * s_border[..., None])
    highlight_band = np.exp(-((s_edge - 0.065) / 0.018) ** 2)
    stone_rgb += highlight_band[..., None] * 0.09

    # Subtle cracks
    crack = np.abs(sn1 - 0.5)
    crack_mask = np.clip(1.0 - crack / 0.016, 0.0, 1.0) * (sn2 > 0.52)
    stone_rgb *= (1.0 - 0.35 * crack_mask[..., None])

    stone_rgba = np.ones((size, size, 4), dtype=np.float32)
    stone_rgba[..., :3] = stone_rgb
    paths["stone_albedo"] = save_rgba_png(stone_rgba, os.path.join(TEX_DIR, "stone_albedo.png"))

    sb = np.clip(0.5 + (sn2 - 0.5) * 0.55 + (sn1 - 0.5) * 0.25 - crack_mask * 0.5, 0.0, 1.0)
    sb_rgba = np.ones((size, size, 4), dtype=np.float32)
    sb_rgba[..., :3] = sb[..., None]
    paths["stone_bump"] = save_rgba_png(sb_rgba, os.path.join(TEX_DIR, "stone_bump.png"))

    # --- 4. Ice (glacier cyan with crystalline frost streaks) ---
    in1 = fbm(size, size, 5, 5, 4, seed=99)
    in2 = fbm(size, size, 16, 16, 3, seed=133)
    streak = np.exp(-((np.sin((xx * 2.2 - yy * 1.4 + in1 * 0.35) * math.pi * 3.0)) / 0.16) ** 2)
    frost_edge = np.clip((0.14 - np.minimum(np.minimum(xx, 1.0 - xx), np.minimum(yy, 1.0 - yy))) / 0.14, 0.0, 1.0)

    ice_deep = np.array([0.36, 0.78, 0.96], dtype=np.float32)
    ice_bright = np.array([0.82, 0.96, 1.00], dtype=np.float32)
    mix_t = np.clip(0.32 * in1 + 0.42 * streak + 0.55 * frost_edge + 0.12 * in2, 0.0, 1.0)
    ice_rgb = ice_deep * (1.0 - mix_t[..., None]) + ice_bright * mix_t[..., None]
    ice_rgba = np.ones((size, size, 4), dtype=np.float32)
    ice_rgba[..., :3] = ice_rgb
    paths["ice_albedo"] = save_rgba_png(ice_rgba, os.path.join(TEX_DIR, "ice_albedo.png"))

    ice_rough = np.clip(0.06 + 0.24 * frost_edge + 0.16 * streak + 0.08 * in2, 0.04, 0.45)
    ir_rgba = np.ones((size, size, 4), dtype=np.float32)
    ir_rgba[..., :3] = ice_rough[..., None]
    paths["ice_rough"] = save_rgba_png(ir_rgba, os.path.join(TEX_DIR, "ice_rough.png"))

    # --- 5. TNT crate face (vivid red planks + dark frame + bold TNT label) ---
    tnt = np.ones((size, size, 4), dtype=np.float32)
    t_grain = np.sin((yy * 22.0 + n1 * 2.5) * math.pi * 2.0) * 0.5 + 0.5
    red_dark = np.array([0.58, 0.09, 0.07], dtype=np.float32)
    red_light = np.array([0.86, 0.18, 0.13], dtype=np.float32)
    tnt[..., :3] = red_dark * (1.0 - t_grain[..., None]) + red_light * t_grain[..., None]

    # Plank seams
    for row in (0.20, 0.40, 0.60, 0.80):
        dist = np.abs(yy - row)
        sm = np.clip(1.0 - dist / 0.008, 0.0, 1.0)
        tnt[..., :3] *= (1.0 - 0.5 * sm[..., None])

    # Outer dark walnut border
    b = 46
    wood_frame = (0.36, 0.21, 0.10)
    wood_hi = (0.50, 0.31, 0.15)
    draw_rect(tnt, 0, 0, size, b, wood_frame)
    draw_rect(tnt, 0, size - b, size, size, wood_frame)
    draw_rect(tnt, 0, 0, b, size, wood_frame)
    draw_rect(tnt, size - b, 0, size, size, wood_frame)
    draw_rect(tnt, b - 8, b - 8, size - b + 8, b, wood_hi)
    draw_rect(tnt, b - 8, size - b, size - b + 8, size - b + 8, wood_hi)

    # Cream placard band across center
    draw_rect(tnt, b + 8, 178, size - b - 8, 334, (0.20, 0.10, 0.06))
    draw_rect(tnt, b + 16, 186, size - b - 16, 326, (0.96, 0.90, 0.74))
    draw_rect(tnt, b + 24, 194, size - b - 24, 200, (0.78, 0.22, 0.14))
    draw_rect(tnt, b + 24, 312, size - b - 24, 318, (0.78, 0.22, 0.14))

    # Draw crisp bold "TNT"
    word = "TNT"
    px = 16
    char_w = 5 * px
    gap = 22
    total_w = 3 * char_w + 2 * gap
    start_x = (size - total_w) // 2
    start_y = (size - 7 * px) // 2 + 2
    for idx, ch in enumerate(word):
        glyph = FONT_5X7[ch]
        ox = start_x + idx * (char_w + gap)
        for ry, row_str in enumerate(glyph):
            for rx, bit in enumerate(row_str):
                if bit == "1":
                    x0 = ox + rx * px
                    y0 = start_y + ry * px
                    # shadow
                    draw_rect(tnt, x0 + 4, y0 + 4, x0 + px + 4, y0 + px + 4, (0.45, 0.12, 0.08))
                    # bold dark ink
                    draw_rect(tnt, x0, y0, x0 + px, y0 + px, (0.14, 0.08, 0.06))

    # Brass corner rivets
    for cx, cy in ((23, 23), (size - 23, 23), (23, size - 23), (size - 23, size - 23)):
        draw_circle(tnt, cx, cy, 11.0, (0.68, 0.52, 0.22))
        draw_circle(tnt, cx - 2.5, cy - 2.5, 4.5, (0.95, 0.82, 0.45))

    paths["tnt_albedo"] = save_rgba_png(tnt, os.path.join(TEX_DIR, "tnt_albedo.png"))
    return paths


# ---------------------------------------------------------------------------
# Scene & Material helpers (Blender 5.3.1 safe)
# ---------------------------------------------------------------------------

def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def set_smooth(obj, smooth: bool = True):
    mesh = obj.data
    vals = [smooth] * len(mesh.polygons)
    mesh.polygons.foreach_set("use_smooth", vals)
    mesh.update()


def set_bevel_smooth(obj):
    """Keep flat cardinal faces crisp and smooth chamfered bevel edges."""
    mesh = obj.data
    for poly in mesh.polygons:
        n = poly.normal
        is_cardinal = max(abs(n.x), abs(n.y), abs(n.z)) > 0.94
        poly.use_smooth = not is_cardinal
    mesh.update()


def add_subsurf(obj, levels: int = 2):
    mod = obj.modifiers.new(name="Subsurf", type="SUBSURF")
    mod.levels = levels
    mod.render_levels = levels
    return mod


def apply_modifiers(obj):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    for mod in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)


def make_mat(
    name: str,
    color=(1.0, 1.0, 1.0, 1.0),
    roughness: float = 0.45,
    metallic: float = 0.0,
    specular: float = 0.5,
    coat: float = 0.0,
    coat_roughness: float = 0.15,
    subsurface: float = 0.0,
    transmission: float = 0.0,
    ior: float = 1.45,
    emission=None,
    emission_strength: float = 0.0,
    alpha: float = 1.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = color if len(color) == 4 else (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Specular IOR Level"].default_value = specular
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["Coat Roughness"].default_value = coat_roughness
    bsdf.inputs["Subsurface Weight"].default_value = subsurface
    if subsurface > 0.0:
        bsdf.inputs["Subsurface Scale"].default_value = 0.08
    bsdf.inputs["Transmission Weight"].default_value = transmission
    bsdf.inputs["IOR"].default_value = ior
    bsdf.inputs["Alpha"].default_value = alpha
    if emission is not None and emission_strength > 0.0:
        bsdf.inputs["Emission Color"].default_value = emission if len(emission) == 4 else (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def make_textured_mat(
    name: str,
    albedo_path: str,
    bump_path: str = None,
    rough_path: str = None,
    roughness: float = 0.65,
    metallic: float = 0.0,
    coat: float = 0.0,
    transmission: float = 0.0,
    ior: float = 1.45,
    bump_strength: float = 0.22,
    alpha: float = 1.0,
):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["Transmission Weight"].default_value = transmission
    bsdf.inputs["IOR"].default_value = ior
    bsdf.inputs["Alpha"].default_value = alpha

    img_albedo = bpy.data.images.load(albedo_path, check_existing=True)
    tex_albedo = nt.nodes.new("ShaderNodeTexImage")
    tex_albedo.image = img_albedo
    tex_albedo.location = (-360, 260)
    nt.links.new(tex_albedo.outputs["Color"], bsdf.inputs["Base Color"])

    if rough_path:
        img_r = bpy.data.images.load(rough_path, check_existing=True)
        img_r.colorspace_settings.name = "Non-Color"
        tex_r = nt.nodes.new("ShaderNodeTexImage")
        tex_r.image = img_r
        tex_r.location = (-360, -20)
        nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

    if bump_path:
        img_b = bpy.data.images.load(bump_path, check_existing=True)
        img_b.colorspace_settings.name = "Non-Color"
        tex_b = nt.nodes.new("ShaderNodeTexImage")
        tex_b.image = img_b
        tex_b.location = (-560, -280)
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.02
        bump.location = (-240, -260)
        nt.links.new(tex_b.outputs["Color"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    return mat


def assign_mat(obj, mat):
    if obj.data.materials:
        obj.data.materials[0] = mat
    else:
        obj.data.materials.append(mat)


def add_sphere(name, radius, loc=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), segments=32, rings=20, mat=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=radius, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    set_smooth(obj, True)
    if mat:
        assign_mat(obj, mat)
    return obj


def add_cone(name, r1, r2, depth, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), verts=24, mat=None):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    set_smooth(obj, True)
    if mat:
        assign_mat(obj, mat)
    return obj


def add_cylinder(name, radius, depth, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), verts=24, mat=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    set_smooth(obj, True)
    if mat:
        assign_mat(obj, mat)
    return obj


def add_box(name, size_xyz, loc=(0, 0, 0), rot=(0, 0, 0), bevel_width=0.032, bevel_segs=2, mat=None, uv_scale=(1.0, 1.0, 1.0), fit_uv_full=False):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    sx, sy, sz = size_xyz
    obj.scale = (sx, sy, sz)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

    # Box UV mapping so wood/stone textures never stretch awkwardly
    mesh = obj.data
    uv_layer = mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")
    for poly in mesh.polygons:
        n = poly.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for li in poly.loop_indices:
            v = mesh.vertices[mesh.loops[li].vertex_index].co
            if fit_uv_full:
                if ax >= ay and ax >= az:
                    u = (v.y / sy) + 0.5
                    vv = (v.z / sz) + 0.5
                elif ay >= ax and ay >= az:
                    u = (v.x / sx) + 0.5
                    vv = (v.z / sz) + 0.5
                else:
                    u = (v.x / sx) + 0.5
                    vv = (v.y / sy) + 0.5
            else:
                if ax >= ay and ax >= az:
                    u = v.y * 0.55 * uv_scale[1] + 0.5
                    vv = v.z * 0.55 * uv_scale[2] + 0.5
                elif ay >= ax and ay >= az:
                    u = v.x * 0.55 * uv_scale[0] + 0.5
                    vv = v.z * 0.55 * uv_scale[2] + 0.5
                else:
                    u = v.x * 0.55 * uv_scale[0] + 0.5
                    vv = v.y * 0.55 * uv_scale[1] + 0.5
            uv_layer.data[li].uv = (u, vv)

    if bevel_width > 0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel_width
        mod.segments = bevel_segs
        mod.use_clamp_overlap = True
        apply_modifiers(obj)
        set_bevel_smooth(obj)
    if mat:
        assign_mat(obj, mat)
    return obj


def join_objects(objs, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join()
    res = bpy.context.active_object
    res.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    return res


def export_current_glb(filename: str):
    path = os.path.join(MODEL_DIR, filename)
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
    )
    size_kb = os.path.getsize(path) / 1024.0
    print(f"[EXPORT] {filename} ({size_kb:.1f} KB)")


def add_eye_pair(pos_x, y_spread, z_pos, r_eye, pupil_r, pupil_offset_y=0.0, pupil_offset_z=0.0, mat_white=None, mat_pupil=None, mat_hi=None, cross_eyed=False):
    parts = []
    for side in (-1, 1):
        ey = side * y_spread
        eye = add_sphere(f"eye_{side}", r_eye, loc=(pos_x, ey, z_pos), scale=(0.76, 1.0, 1.04), segments=24, rings=16, mat=mat_white)
        parts.append(eye)
        po = (-side * 0.035) if cross_eyed else (pupil_offset_y * side)
        pupil = add_sphere(
            f"pupil_{side}",
            pupil_r,
            loc=(pos_x + r_eye * 0.64, ey + po, z_pos + pupil_offset_z),
            scale=(0.55, 1.0, 1.0),
            segments=18,
            rings=12,
            mat=mat_pupil,
        )
        parts.append(pupil)
        hi = add_sphere(
            f"hi_{side}",
            pupil_r * 0.42,
            loc=(pos_x + r_eye * 0.77, ey + po + side * (-pupil_r * 0.25), z_pos + pupil_offset_z + pupil_r * 0.35),
            scale=(0.5, 1.0, 1.0),
            segments=12,
            rings=8,
            mat=mat_hi,
        )
        parts.append(hi)
    return parts


# ---------------------------------------------------------------------------
# Asset Builders (All characters face +X, centered at origin)
# ---------------------------------------------------------------------------

def build_bird_red(export=True):
    r = 0.55
    m_red = make_mat("RedBody", (0.76, 0.03, 0.03, 1.0), roughness=0.38, coat=0.22, subsurface=0.05)
    m_belly = make_mat("RedBelly", (0.94, 0.83, 0.67, 1.0), roughness=0.60)
    m_dark_red = make_mat("RedSpot", (0.45, 0.02, 0.03, 1.0), roughness=0.45)
    m_white = make_mat("EyeWhite", (0.99, 0.99, 1.0, 1.0), roughness=0.10, coat=0.60)
    m_black = make_mat("BirdBlack", (0.02, 0.02, 0.025, 1.0), roughness=0.28, coat=0.28)
    m_beak = make_mat("BirdBeak", (0.98, 0.58, 0.02, 1.0), roughness=0.26, coat=0.38)
    m_hi = make_mat("EyeHi", (1.0, 1.0, 1.0, 1.0), roughness=0.05, emission=(1, 1, 1), emission_strength=1.5)

    parts = []
    # Main plump body
    body = add_sphere("body", r, scale=(1.03, 0.98, 0.97), segments=36, rings=24, mat=m_red)
    parts.append(body)

    # Cream belly patch (cleanly emerging on lower chest)
    belly = add_sphere("belly", r * 0.78, loc=(r * 0.24, 0, -r * 0.34), scale=(0.90, 0.92, 0.74), mat=m_belly)
    parts.append(belly)

    # Cheek spots for Pixar charm
    for s in (-1, 1):
        spot = add_sphere(f"spot_{s}", 0.11, loc=(r * 0.36, s * r * 0.78, -0.02), scale=(0.85, 0.40, 0.72), mat=m_dark_red)
        parts.append(spot)

    # Big iconic close-set eyes
    parts += add_eye_pair(r * 0.85, 0.145, 0.11, 0.155, 0.072, pupil_offset_z=-0.015, mat_white=m_white, mat_pupil=m_black, mat_hi=m_hi, cross_eyed=True)

    # Bold V-shaped angry eyebrows (outer ends tilted UP for fierce Angry Birds look)
    for s in (-1, 1):
        brow = add_box(
            f"brow_{s}",
            (0.11, 0.33, 0.105),
            loc=(r * 0.90, s * 0.15, 0.27),
            rot=(s * 0.42, 0.0, s * -0.18),
            bevel_width=0.026,
            bevel_segs=2,
            mat=m_black,
        )
        parts.append(brow)

    # Two-part sharp curved beak
    upper = add_cone("beak_up", 0.165, 0.02, 0.36, loc=(r * 1.07, 0, -0.01), rot=(0, math.radians(102), 0), scale=(0.82, 1.05, 1.0), mat=m_beak)
    lower = add_cone("beak_lo", 0.125, 0.02, 0.26, loc=(r * 1.02, 0, -0.10), rot=(0, math.radians(118), 0), scale=(0.76, 0.95, 1.0), mat=m_beak)
    parts += [upper, lower]

    # Top curved crest feathers
    c1 = add_sphere("crest1", 0.14, loc=(-0.02, 0, r * 1.07), scale=(1.55, 0.55, 0.65), rot=(0, -0.45, 0), mat=m_red)
    c2 = add_sphere("crest2", 0.11, loc=(-0.18, 0, r * 0.99), scale=(1.45, 0.50, 0.58), rot=(0, -0.82, 0), mat=m_red)
    parts += [c1, c2]

    # Three splayed black tail feathers
    for idx, (ang_z, ang_y, ln) in enumerate(((0, -0.25, 0.34), (0.34, -0.58, 0.26), (-0.34, 0.16, 0.26))):
        t = add_cone(f"tail_{idx}", 0.068, 0.016, ln, loc=(-r * 1.05, ang_z * 0.18, -0.02 + ang_y * 0.10), rot=(ang_z * 0.7, -math.pi / 2 + ang_y * 0.5, 0), mat=m_black)
        parts.append(t)

    obj = join_objects(parts, "BirdRed")
    if export:
        export_current_glb("bird_red.glb")
    return obj


def build_bird_yellow(export=True):
    r = 0.55
    m_yel = make_mat("YellowBody", (0.98, 0.72, 0.01, 1.0), roughness=0.35, coat=0.24, subsurface=0.05)
    m_belly = make_mat("YellowBelly", (0.98, 0.93, 0.68, 1.0), roughness=0.58)
    m_brow = make_mat("YellowBrow", (0.36, 0.12, 0.03, 1.0), roughness=0.40)
    m_white = make_mat("EyeWhiteY", (0.98, 0.98, 0.99, 1.0), roughness=0.12, coat=0.55)
    m_black = make_mat("BlackY", (0.05, 0.05, 0.06, 1.0), roughness=0.32, coat=0.22)
    m_beak = make_mat("BeakY", (0.98, 0.56, 0.05, 1.0), roughness=0.26, coat=0.38)
    m_hi = make_mat("EyeHiY", (1.0, 1.0, 1.0, 1.0), roughness=0.05, emission=(1, 1, 1), emission_strength=1.5)

    parts = []
    # Sculpted rounded triangular wedge body (unmistakably Chuck)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=36, ring_count=24, radius=r)
    body = bpy.context.active_object
    body.name = "body"
    for v in body.data.vertices:
        t = max(0.0, min(1.0, (v.co.z + r) / (2.0 * r)))  # 0 bottom -> 1 top
        pinch = 1.0 - 0.68 * (t ** 1.45)
        widen_base = 1.18 - 0.35 * t
        v.co.x *= (pinch * 1.10)
        v.co.y *= (pinch * 1.02)
        v.co.z = v.co.z * 1.12 + 0.06
        if v.co.z < -0.25 * r:
            v.co.z = -0.25 * r + (v.co.z + 0.25 * r) * 0.62
        v.co.x += 0.04 * (1.0 - t)
        v.co.y *= widen_base * 0.92
    set_smooth(body, True)
    assign_mat(body, m_yel)
    parts.append(body)

    belly = add_sphere("belly", r * 0.68, loc=(0.24, 0, -0.24), scale=(0.86, 0.85, 0.52), mat=m_belly)
    parts.append(belly)

    # Wide-set focused eyes
    parts += add_eye_pair(0.45, 0.165, 0.04, 0.132, 0.062, pupil_offset_z=-0.01, mat_white=m_white, mat_pupil=m_black, mat_hi=m_hi, cross_eyed=False)

    # Thick brown angled eyebrows (outer ends UP)
    for s in (-1, 1):
        brow = add_box(
            f"brow_{s}",
            (0.095, 0.29, 0.09),
            loc=(0.48, s * 0.17, 0.19),
            rot=(s * 0.38, 0.0, s * -0.26),
            bevel_width=0.022,
            mat=m_brow,
        )
        parts.append(brow)

    # Sleek pointy beak
    upper = add_cone("beak_up", 0.145, 0.018, 0.42, loc=(0.66, 0, -0.05), rot=(0, math.radians(96), 0), scale=(0.74, 0.92, 1.0), mat=m_beak)
    lower = add_cone("beak_lo", 0.105, 0.015, 0.30, loc=(0.60, 0, -0.14), rot=(0, math.radians(114), 0), scale=(0.68, 0.86, 1.0), mat=m_beak)
    parts += [upper, lower]

    # Black spikey crest at apex
    for idx, (ox, oz, ry, ln) in enumerate(((0.02, 0.72, -0.28, 0.30), (-0.11, 0.66, -0.70, 0.25), (-0.18, 0.58, -1.05, 0.20))):
        c = add_cone(f"crest_{idx}", 0.062, 0.012, ln, loc=(ox, 0, oz), rot=(0, ry, 0), mat=m_black)
        parts.append(c)

    # Tail feathers
    for idx, (oy, oz, ry) in enumerate(((0.0, -0.14, -math.pi / 2), (0.14, -0.11, -math.pi / 2 + 0.28), (-0.14, -0.11, -math.pi / 2 - 0.28))):
        t = add_cone(f"tail_{idx}", 0.06, 0.014, 0.32, loc=(-0.58, oy, oz), rot=(0.0, ry, oy * 1.4), mat=m_black)
        parts.append(t)

    obj = join_objects(parts, "BirdYellow")
    if export:
        export_current_glb("bird_yellow.glb")
    return obj


def build_bird_black(export=True):
    r = 0.68
    m_blk = make_mat("BombBody", (0.04, 0.045, 0.055, 1.0), roughness=0.38, coat=0.28)
    m_grey = make_mat("BombGrey", (0.24, 0.26, 0.29, 1.0), roughness=0.52)
    m_patch = make_mat("BombPatch", (0.50, 0.52, 0.56, 1.0), roughness=0.50)
    m_white = make_mat("EyeWhiteB", (0.98, 0.98, 0.99, 1.0), roughness=0.12, coat=0.55)
    m_pupil = make_mat("PupilB", (0.04, 0.04, 0.05, 1.0), roughness=0.25)
    m_beak = make_mat("BeakB", (0.98, 0.68, 0.08, 1.0), roughness=0.28, coat=0.35)
    m_fuse = make_mat("FuseRope", (0.72, 0.56, 0.32, 1.0), roughness=0.88)
    m_spark = make_mat("FuseSpark", (1.0, 0.62, 0.08, 1.0), roughness=0.15, emission=(1.0, 0.48, 0.05), emission_strength=6.5)
    m_hi = make_mat("EyeHiB", (1.0, 1.0, 1.0, 1.0), roughness=0.05, emission=(1, 1, 1), emission_strength=1.5)

    parts = []
    body = add_sphere("body", r, scale=(1.0, 1.0, 1.02), segments=38, rings=26, mat=m_blk)
    parts.append(body)

    belly = add_sphere("belly", r * 0.72, loc=(r * 0.28, 0, -r * 0.38), scale=(0.82, 0.88, 0.62), mat=m_grey)
    parts.append(belly)

    # Signature pale forehead spot & eye circles
    fore = add_sphere("fore_spot", 0.16, loc=(r * 0.72, 0, r * 0.48), scale=(0.55, 0.95, 0.72), rot=(0, -0.58, 0), mat=m_patch)
    parts.append(fore)

    for s in (-1, 1):
        ring = add_sphere(f"eye_ring_{s}", 0.195, loc=(r * 0.79, s * 0.21, 0.10), scale=(0.40, 1.0, 1.0), mat=m_patch)
        parts.append(ring)

    parts += add_eye_pair(r * 0.85, 0.21, 0.10, 0.155, 0.070, mat_white=m_white, mat_pupil=m_pupil, mat_hi=m_hi, cross_eyed=False)

    # Thick heavy brows (outer ends UP for intense look)
    for s in (-1, 1):
        brow = add_box(
            f"brow_{s}",
            (0.11, 0.36, 0.11),
            loc=(r * 0.90, s * 0.21, 0.29),
            rot=(s * 0.32, 0.0, s * -0.22),
            bevel_width=0.025,
            mat=m_pupil,
        )
        parts.append(brow)

    # Chunky bomb beak
    upper = add_cone("beak_up", 0.165, 0.025, 0.33, loc=(r * 1.05, 0, -0.06), rot=(0, math.radians(104), 0), scale=(0.82, 1.05, 1.0), mat=m_beak)
    lower = add_cone("beak_lo", 0.125, 0.022, 0.25, loc=(r * 0.99, 0, -0.15), rot=(0, math.radians(122), 0), scale=(0.74, 0.95, 1.0), mat=m_beak)
    parts += [upper, lower]

    # Top curved fuse + glowing spark star
    for i in range(6):
        t = i / 5.0
        fx = -0.06 - t * 0.22
        fz = r * 1.02 + math.sin(t * 2.1) * 0.22 + t * 0.16
        seg = add_sphere(f"fuse_{i}", 0.055 * (1.0 - 0.12 * t), loc=(fx, 0, fz), scale=(1.1, 1.0, 1.25), mat=m_fuse)
        parts.append(seg)

    spark_loc = (-0.30, 0, r * 1.02 + math.sin(2.1) * 0.22 + 0.19)
    spark = add_sphere("spark", 0.11, loc=spark_loc, segments=16, rings=12, mat=m_spark)
    parts.append(spark)
    for k in range(3):
        ray = add_cone(f"ray_{k}", 0.05, 0.008, 0.28, loc=spark_loc, rot=(k * 1.05, 0.65 + k * 0.7, k * 0.8), mat=m_spark)
        parts.append(ray)

    obj = join_objects(parts, "BirdBlack")
    if export:
        export_current_glb("bird_black.glb")
    return obj


def _build_pig_base(r: float, prefix: str, big_grin: bool = False):
    m_green = make_mat(f"{prefix}Green", (0.24, 0.72, 0.08, 1.0), roughness=0.35, coat=0.24, subsurface=0.06)
    m_snout = make_mat(f"{prefix}Snout", (0.45, 0.85, 0.20, 1.0), roughness=0.38, coat=0.18, subsurface=0.06)
    m_dark_g = make_mat(f"{prefix}DarkG", (0.09, 0.28, 0.04, 1.0), roughness=0.56)
    m_brow = make_mat(f"{prefix}Brow", (0.12, 0.36, 0.05, 1.0), roughness=0.48)
    m_white = make_mat(f"{prefix}White", (0.99, 0.99, 0.99, 1.0), roughness=0.10, coat=0.60)
    m_pupil = make_mat(f"{prefix}Pupil", (0.04, 0.05, 0.04, 1.0), roughness=0.22)
    m_hi = make_mat(f"{prefix}Hi", (1.0, 1.0, 1.0, 1.0), roughness=0.05, emission=(1, 1, 1), emission_strength=1.5)
    m_mouth = make_mat(f"{prefix}Mouth", (0.26, 0.08, 0.08, 1.0), roughness=0.65)
    m_tongue = make_mat(f"{prefix}Tongue", (0.92, 0.40, 0.44, 1.0), roughness=0.45)

    parts = []
    # Plump slightly wide pig body
    body = add_sphere(f"{prefix}_body", r, scale=(0.98, 1.06, 0.96), segments=36, rings=24, mat=m_green)
    parts.append(body)

    # Big cute oval protruding snout facing +X
    snout = add_sphere(f"{prefix}_snout", r * 0.46, loc=(r * 0.88, 0, -r * 0.03), scale=(0.56, 1.12, 0.86), segments=28, rings=18, mat=m_snout)
    parts.append(snout)
    for s in (-1, 1):
        nostril = add_sphere(f"{prefix}_nos_{s}", r * 0.115, loc=(r * 1.11, s * r * 0.175, -r * 0.01), scale=(0.45, 0.82, 1.12), rot=(s * 0.25, 0, 0), mat=m_dark_g)
        parts.append(nostril)

    # Wide-set goofy eyes flanking the snout
    for s in (-1, 1):
        ey = s * r * 0.56
        eye = add_sphere(f"{prefix}_eye_{s}", r * 0.23, loc=(r * 0.72, ey, r * 0.20), scale=(0.76, 1.0, 1.0), mat=m_white)
        # Slightly quirky outward gaze
        pupil = add_sphere(f"{prefix}_pup_{s}", r * 0.088, loc=(r * 0.87, ey + s * r * 0.035, r * 0.20), scale=(0.55, 1.0, 1.0), mat=m_pupil)
        hi = add_sphere(f"{prefix}_hi_{s}", r * 0.038, loc=(r * 0.91, ey + s * r * 0.01, r * 0.24), scale=(0.5, 1.0, 1.0), mat=m_hi)
        brow = add_box(
            f"{prefix}_brow_{s}",
            (r * 0.12, r * 0.34, r * 0.10),
            loc=(r * 0.73, ey, r * 0.45),
            rot=(s * (-0.22 if not big_grin else 0.26), 0, s * -0.26),
            bevel_width=r * 0.028,
            mat=m_brow,
        )
        parts += [eye, pupil, hi, brow]

    # Cheeky pig ears
    for s in (-1, 1):
        ear = add_sphere(f"{prefix}_ear_{s}", r * 0.21, loc=(-r * 0.08, s * r * 0.66, r * 0.82), scale=(0.68, 0.90, 1.15), rot=(s * -0.45, -0.25, 0), mat=m_green)
        inner = add_sphere(f"{prefix}_ear_in_{s}", r * 0.125, loc=(-r * 0.01, s * r * 0.67, r * 0.83), scale=(0.40, 0.75, 0.90), rot=(s * -0.45, -0.25, 0), mat=m_dark_g)
        parts += [ear, inner]

    # Goofy smile / grin
    mouth_w = r * (0.58 if big_grin else 0.42)
    mouth_h = r * (0.22 if big_grin else 0.13)
    mouth = add_sphere(f"{prefix}_mouth", 1.0, loc=(r * 0.74, 0, -r * 0.45), scale=(r * 0.24, mouth_w, mouth_h), mat=m_mouth)
    parts.append(mouth)
    tongue = add_sphere(f"{prefix}_tongue", 1.0, loc=(r * 0.80, 0, -r * 0.51), scale=(r * 0.18, mouth_w * 0.52, mouth_h * 0.55), mat=m_tongue)
    parts.append(tongue)

    if big_grin:
        for s in (-1, 1):
            tooth = add_box(f"{prefix}_tooth_{s}", (r * 0.09, r * 0.15, r * 0.11), loc=(r * 0.88, s * r * 0.16, -r * 0.37), bevel_width=r * 0.02, mat=m_white)
            parts.append(tooth)

    return parts


def build_pig_minion(export=True):
    parts = _build_pig_base(0.52, "Minion", big_grin=False)
    obj = join_objects(parts, "PigMinion")
    if export:
        export_current_glb("pig_minion.glb")
    return obj


def build_pig_helmet(export=True):
    r = 0.60
    parts = _build_pig_base(r, "Helmet", big_grin=False)
    body_obj = join_objects(parts, "PigHelmetBody")

    # Separate named HelmetMesh so Three.js can pop it off on heavy damage!
    m_steel = make_mat("HelmetSteel", (0.28, 0.35, 0.23, 1.0), roughness=0.34, metallic=0.52, coat=0.25)
    m_brass = make_mat("HelmetBrass", (0.86, 0.68, 0.24, 1.0), roughness=0.28, metallic=0.82)
    m_strap = make_mat("HelmetStrap", (0.28, 0.16, 0.08, 1.0), roughness=0.72)

    h_parts = []
    # Dome cap cut from UV sphere
    bpy.ops.mesh.primitive_uv_sphere_add(segments=34, ring_count=20, radius=r * 1.08, location=(0, 0, r * 0.16))
    dome = bpy.context.active_object
    dome.name = "helmet_dome"
    bm = bmesh.new()
    bm.from_mesh(dome.data)
    to_del = [v for v in bm.verts if v.co.z < r * 0.14]
    bmesh.ops.delete(bm, geom=to_del, context="VERTS")
    bm.to_mesh(dome.data)
    bm.free()
    # Solidify slightly for thickness
    sol = dome.modifiers.new("Solid", "SOLIDIFY")
    sol.thickness = 0.055
    apply_modifiers(dome)
    set_smooth(dome, True)
    assign_mat(dome, m_steel)
    h_parts.append(dome)

    # Flared rim torus
    bpy.ops.mesh.primitive_torus_add(major_radius=r * 1.05, minor_radius=0.058, major_segments=34, minor_segments=12, location=(0, 0, r * 0.30))
    brim = bpy.context.active_object
    brim.name = "helmet_brim"
    brim.scale = (1.03, 1.08, 0.85)
    bpy.ops.object.transform_apply(scale=True)
    set_smooth(brim, True)
    assign_mat(brim, m_steel)
    h_parts.append(brim)

    # Brass rim rivets
    for k in range(8):
        ang = k * (math.pi * 2.0 / 8.0)
        rx = math.cos(ang) * r * 1.07
        ry = math.sin(ang) * r * 1.11
        rv = add_sphere(f"riv_{k}", 0.045, loc=(rx, ry, r * 0.34), mat=m_brass)
        h_parts.append(rv)

    # Leather strap hugging cheeks tightly
    bpy.ops.mesh.primitive_torus_add(major_radius=r * 0.92, minor_radius=0.032, major_segments=32, minor_segments=10, location=(0.06, 0, 0.02), rotation=(0, math.radians(78), 0))
    strap = bpy.context.active_object
    strap.name = "chin_strap"
    strap.scale = (0.98, 1.06, 0.72)
    bpy.ops.object.transform_apply(scale=True)
    set_smooth(strap, True)
    assign_mat(strap, m_strap)
    h_parts.append(strap)

    helmet_obj = join_objects(h_parts, "HelmetMesh")
    # Slight cool tilt on the helmet
    helmet_obj.rotation_euler = Euler((0.0, -0.10, 0.0))
    bpy.ops.object.select_all(action="DESELECT")
    helmet_obj.select_set(True)
    bpy.context.view_layer.objects.active = helmet_obj
    bpy.ops.object.transform_apply(rotation=True)

    if export:
        export_current_glb("pig_helmet.glb")
    return [body_obj, helmet_obj]


def build_pig_king(export=True):
    r = 0.78
    parts = _build_pig_base(r, "King", big_grin=True)

    # Grand golden five-point crown
    m_gold = make_mat("CrownGold", (0.99, 0.78, 0.14, 1.0), roughness=0.20, metallic=0.90, coat=0.35)
    m_velvet = make_mat("CrownVelvet", (0.64, 0.06, 0.10, 1.0), roughness=0.78)
    m_ruby = make_mat("CrownRuby", (0.92, 0.08, 0.18, 1.0), roughness=0.08, coat=0.80, emission=(0.7, 0.02, 0.08), emission_strength=0.4)
    m_sapph = make_mat("CrownSapph", (0.10, 0.44, 0.96, 1.0), roughness=0.08, coat=0.80, emission=(0.05, 0.2, 0.7), emission_strength=0.35)

    c_parts = []
    velvet = add_sphere("velvet", r * 0.48, loc=(0, 0, 0.20), scale=(1.0, 1.0, 0.70), mat=m_velvet)
    c_parts.append(velvet)

    # Golden crown band
    bpy.ops.mesh.primitive_torus_add(major_radius=r * 0.54, minor_radius=0.105, major_segments=32, minor_segments=12, location=(0, 0, 0.06))
    band = bpy.context.active_object
    band.name = "crown_band"
    band.scale = (1.0, 1.0, 1.45)
    bpy.ops.object.transform_apply(scale=True)
    set_smooth(band, True)
    assign_mat(band, m_gold)
    c_parts.append(band)

    # Five golden spires with balls & gems
    num_pts = 5
    for k in range(num_pts):
        ang = k * (math.pi * 2.0 / num_pts) + math.radians(18)
        cx = math.cos(ang) * r * 0.52
        cy = math.sin(ang) * r * 0.52
        spire = add_cone(f"spire_{k}", 0.17, 0.04, 0.42, loc=(cx, cy, 0.34), rot=(math.sin(ang) * 0.22, -math.cos(ang) * 0.22, 0), verts=16, mat=m_gold)
        orb = add_sphere(f"orb_{k}", 0.072, loc=(cx * 1.12, cy * 1.12, 0.56), mat=m_gold)
        gem_mat = m_ruby if k % 2 == 0 else m_sapph
        gem = add_sphere(f"gem_{k}", 0.078, loc=(cx * 1.18, cy * 1.18, 0.09), scale=(0.65, 1.0, 1.15), rot=(0, 0, ang), segments=12, rings=8, mat=gem_mat)
        c_parts += [spire, orb, gem]

    crown = join_objects(c_parts, "KingCrown")
    crown.location = (-0.06, 0.0, r * 0.88)
    crown.rotation_euler = Euler((0.06, -0.18, 0.0))
    bpy.ops.object.select_all(action="DESELECT")
    crown.select_set(True)
    bpy.context.view_layer.objects.active = crown
    bpy.ops.object.transform_apply(location=True, rotation=True)
    parts.append(crown)

    obj = join_objects(parts, "PigKing")
    if export:
        export_current_glb("pig_king.glb")
    return obj


# ---------------------------------------------------------------------------
# Slingshot & Pouch (Fork tips strictly at Blender (0, ±0.72, 3.15))
# ---------------------------------------------------------------------------

def build_slingshot(tex, export=True):
    m_wood = make_textured_mat("SlingshotWood", tex["slingshot_wood"], bump_path=tex["wood_bump"], roughness=0.58, bump_strength=0.30)
    m_twine = make_mat("Twine", (0.76, 0.62, 0.40, 1.0), roughness=0.88)
    m_brass = make_mat("RingBrass", (0.85, 0.68, 0.25, 1.0), roughness=0.28, metallic=0.85)
    m_base = make_mat("BaseBark", (0.28, 0.16, 0.08, 1.0), roughness=0.82)

    parts = []
    # Sturdy rustic wooden base stump pedestal (bottom at z=0)
    ped = add_cylinder("pedestal", 0.56, 0.34, loc=(0, 0, 0.17), verts=18, mat=m_base)
    parts.append(ped)
    collar = add_cylinder("collar", 0.36, 0.24, loc=(0, 0, 0.38), verts=18, mat=m_wood)
    parts.append(collar)

    # Central thick trunk rising from z=0.28 to z=1.72
    trunk = add_cylinder("trunk", 0.26, 1.48, loc=(0, 0, 1.06), verts=20, mat=m_wood)
    parts.append(trunk)

    # Two smooth curved Y-arms lofted via bmesh to exact fork tips (0, ±0.72, 3.15)
    def build_arm(side):
        arm_parts = []
        segs = 18
        ring_verts = 20
        bm = bmesh.new()
        rings = []
        for i in range(segs + 1):
            t = i / segs
            y = side * (0.04 + 0.68 * math.sin(t * math.pi * 0.5))
            z = 1.48 + t * 1.67
            x = -0.05 * math.sin(t * math.pi)
            r_arm = 0.23 * (1.0 - 0.33 * t)
            center = Vector((x, y, z))
            # Estimate tangent
            dt_step = 0.02
            t2 = min(1.0, t + dt_step)
            t1 = max(0.0, t - dt_step)
            p2 = Vector((-0.05 * math.sin(t2 * math.pi), side * (0.04 + 0.68 * math.sin(t2 * math.pi * 0.5)), 1.48 + t2 * 1.67))
            p1 = Vector((-0.05 * math.sin(t1 * math.pi), side * (0.04 + 0.68 * math.sin(t1 * math.pi * 0.5)), 1.48 + t1 * 1.67))
            tang = (p2 - p1).normalized()
            n1 = Vector((1, 0, 0))
            n2 = tang.cross(n1).normalized()
            n1 = n2.cross(tang).normalized()
            ring = []
            for j in range(ring_verts):
                ang = j * (math.pi * 2.0 / ring_verts)
                pt = center + (n1 * math.cos(ang) + n2 * math.sin(ang)) * r_arm
                ring.append(bm.verts.new(pt))
            rings.append(ring)

        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(ring_verts):
                jn = (j + 1) % ring_verts
                bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))
        # Cap top and bottom
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])

        mesh = bpy.data.meshes.new(f"arm_mesh_{side}")
        bm.to_mesh(mesh)
        bm.free()
        # Clean cylindrical UV so walnut grain runs smoothly along arm
        uv_layer = mesh.uv_layers.new(name="UVMap")
        for poly in mesh.polygons:
            for li in poly.loop_indices:
                v = mesh.vertices[mesh.loops[li].vertex_index].co
                u = (math.atan2(v.x, (v.y - side * 0.35)) / (2.0 * math.pi)) + 0.5
                vv = (v.z - 1.48) * 0.55
                uv_layer.data[li].uv = (u, vv)

        arm_obj = bpy.data.objects.new(f"arm_{side}", mesh)
        bpy.context.collection.objects.link(arm_obj)
        set_smooth(arm_obj, True)
        assign_mat(arm_obj, m_wood)
        arm_parts.append(arm_obj)

        # Rounded dome tip cap
        arm_parts.append(add_sphere(f"tip_cap_{side}", 0.155, loc=(0.0, side * 0.72, 3.15), segments=20, rings=14, mat=m_wood))
        # Wrapped hemp twine near fork tip
        for k in range(3):
            bpy.ops.mesh.primitive_torus_add(major_radius=0.165, minor_radius=0.028, location=(0.0, side * 0.715, 2.94 + k * 0.055), rotation=(side * -0.04, 0, 0))
            tw = bpy.context.active_object
            set_smooth(tw, True)
            assign_mat(tw, m_twine)
            arm_parts.append(tw)
        # Brass band-anchor ring pointing outward
        bpy.ops.mesh.primitive_torus_add(major_radius=0.092, minor_radius=0.024, location=(0.0, side * 0.80, 3.15), rotation=(0, math.pi / 2, 0))
        rg = bpy.context.active_object
        set_smooth(rg, True)
        assign_mat(rg, m_brass)
        arm_parts.append(rg)
        return arm_parts

    parts += build_arm(1)
    parts += build_arm(-1)

    # Hemp twine lashing at the Y-crotch
    for k in range(4):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.255, minor_radius=0.034, location=(0, 0, 1.38 + k * 0.065), rotation=(0.06 * (k % 2 - 0.5), 0, 0))
        tw = bpy.context.active_object
        set_smooth(tw, True)
        assign_mat(tw, m_twine)
        parts.append(tw)

    obj = join_objects(parts, "Slingshot")
    if export:
        export_current_glb("slingshot.glb")
    return obj


def build_slingshot_pouch(export=True):
    m_leather = make_mat("PouchLeather", (0.34, 0.16, 0.07, 1.0), roughness=0.68, coat=0.08)
    m_stitch = make_mat("PouchStitch", (0.86, 0.74, 0.54, 1.0), roughness=0.80)
    parts = []
    # Curved cradle cup sitting behind bird (open toward +X)
    cup = add_box("cup", (0.14, 0.72, 0.56), loc=(0, 0, 0), bevel_width=0.045, bevel_segs=3, mat=m_leather)
    # Curve slightly around bird
    for v in cup.data.vertices:
        v.co.x += 0.18 * (v.co.y / 0.36) ** 2 + 0.08 * (v.co.z / 0.28) ** 2
    set_smooth(cup, True)
    parts.append(cup)

    for s in (-1, 1):
        peg = add_sphere(f"peg_{s}", 0.07, loc=(0.18, s * 0.36, 0.0), mat=m_stitch)
        parts.append(peg)

    obj = join_objects(parts, "SlingshotPouch")
    if export:
        export_current_glb("slingshot_pouch.glb")
    return obj


# ---------------------------------------------------------------------------
# Blocks (Three.js size (W, H, D) -> Blender size (W, D, H))
# ---------------------------------------------------------------------------

def build_block_wood(filename, name, three_whd, tex, add_caps=False, export=True):
    w, h, d = three_whd
    bx, by, bz = w, d, h
    m_wood = make_textured_mat("WoodBlock", tex["wood_albedo"], bump_path=tex["wood_bump"], roughness=0.62, bump_strength=0.28)
    m_iron = make_mat("WoodIron", (0.24, 0.23, 0.22, 1.0), roughness=0.45, metallic=0.68)

    parts = [add_box(name, (bx, by, bz), bevel_width=min(0.032, min(bx, by, bz) * 0.09), bevel_segs=2, mat=m_wood)]
    if add_caps:
        # Subtle metallic reinforcement straps near ends of planks/pillars
        if bx >= bz and bx >= 2.0:
            for s in (-1, 1):
                parts.append(add_box(f"strap_{s}", (0.14, by + 0.025, bz + 0.025), loc=(s * (bx * 0.42), 0, 0), bevel_width=0.015, mat=m_iron))
        elif bz >= bx and bz >= 2.0:
            for s in (-1, 1):
                parts.append(add_box(f"strap_{s}", (bx + 0.025, by + 0.025, 0.14), loc=(0, 0, s * (bz * 0.42)), bevel_width=0.015, mat=m_iron))

    obj = join_objects(parts, name)
    if export:
        export_current_glb(filename)
    return obj


def build_block_ice(filename, name, three_whd, tex, export=True):
    w, h, d = three_whd
    bx, by, bz = w, d, h
    m_ice = make_textured_mat(
        "IceBlock",
        tex["ice_albedo"],
        rough_path=tex["ice_rough"],
        roughness=0.10,
        coat=0.65,
        transmission=0.45,
        ior=1.31,
        alpha=0.84,
    )
    obj = add_box(name, (bx, by, bz), bevel_width=min(0.042, min(bx, by, bz) * 0.11), bevel_segs=3, mat=m_ice, fit_uv_full=True)
    if export:
        export_current_glb(filename)
    return obj


def build_block_stone(filename, name, three_whd, tex, plinth=False, export=True):
    w, h, d = three_whd
    bx, by, bz = w, d, h
    m_stone = make_textured_mat("StoneBlock", tex["stone_albedo"], bump_path=tex["stone_bump"], roughness=0.78, bump_strength=0.35)
    parts = [add_box(name, (bx, by, bz), bevel_width=min(0.036, min(bx, by, bz) * 0.10), bevel_segs=2, mat=m_stone)]
    if plinth:
        for s in (-1, 1):
            parts.append(add_box(f"plinth_{s}", (bx + 0.04, by + 0.04, 0.16), loc=(0, 0, s * (bz * 0.5 - 0.08)), bevel_width=0.025, mat=m_stone))
    obj = join_objects(parts, name)
    if export:
        export_current_glb(filename)
    return obj


def build_block_tnt(tex, export=True):
    s = 1.05
    m_tnt = make_textured_mat("TNTCrate", tex["tnt_albedo"], bump_path=tex["wood_bump"], roughness=0.48, coat=0.18, bump_strength=0.22)
    m_frame = make_mat("TNTFrame", (0.28, 0.14, 0.06, 1.0), roughness=0.68)
    m_brass = make_mat("TNTBrass", (0.86, 0.68, 0.24, 1.0), roughness=0.32, metallic=0.82)

    parts = [add_box("tnt_core", (s, s, s), bevel_width=0.03, bevel_segs=2, mat=m_tnt, fit_uv_full=True)]
    # 3D raised edge rails & brass rivets for chunky game-prop silhouette
    e = s * 0.5
    bar = 0.075
    for sy in (-1, 1):
        for sz in (-1, 1):
            parts.append(add_box("rail_x", (s + 0.02, bar, bar), loc=(0, sy * (e - bar * 0.3), sz * (e - bar * 0.3)), bevel_width=0.012, mat=m_frame))
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts.append(add_box("rail_y", (bar, s + 0.02, bar), loc=(sx * (e - bar * 0.3), 0, sz * (e - bar * 0.3)), bevel_width=0.012, mat=m_frame))
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(add_box("rail_z", (bar, bar, s + 0.02), loc=(sx * (e - bar * 0.3), sy * (e - bar * 0.3), 0), bevel_width=0.012, mat=m_frame))
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                parts.append(add_sphere("stud", 0.038, loc=(sx * e, sy * e, sz * e), segments=10, rings=8, mat=m_brass))

    obj = join_objects(parts, "BlockTNT")
    if export:
        export_current_glb("block_tnt.glb")
    return obj


# ---------------------------------------------------------------------------
# Environment Props (Bottom at z=0)
# ---------------------------------------------------------------------------

def build_prop_tree_pine(export=True):
    m_trunk = make_mat("PineTrunk", (0.28, 0.15, 0.06, 1.0), roughness=0.88)
    m_leaf1 = make_mat("PineLeaf1", (0.06, 0.26, 0.08, 1.0), roughness=0.72)
    m_leaf2 = make_mat("PineLeaf2", (0.09, 0.34, 0.11, 1.0), roughness=0.70)
    m_leaf3 = make_mat("PineLeaf3", (0.14, 0.42, 0.14, 1.0), roughness=0.68)

    parts = [add_cone("trunk", 0.34, 0.18, 2.2, loc=(0, 0, 1.1), verts=14, mat=m_trunk)]
    tiers = [
        (1.65, 0.18, 2.3, 2.4, m_leaf1),
        (1.28, 0.14, 2.0, 3.65, m_leaf2),
        (0.86, 0.04, 1.75, 4.75, m_leaf3),
    ]
    for idx, (r1, r2, dp, zc, mat) in enumerate(tiers):
        cone = add_cone(f"tier_{idx}", r1, r2, dp, loc=(0, 0, zc), verts=12, mat=mat)
        # Organic scallop wave on bottom edge
        for v in cone.data.vertices:
            if v.co.z < -dp * 0.2:
                ang = math.atan2(v.co.y, v.co.x)
                wob = 1.0 + 0.11 * math.sin(ang * 6.0 + idx)
                v.co.x *= wob
                v.co.y *= wob
        parts.append(cone)

    obj = join_objects(parts, "PropTreePine")
    if export:
        export_current_glb("prop_tree_pine.glb")
    return obj


def build_prop_tree_round(export=True):
    m_trunk = make_mat("OakTrunk", (0.30, 0.16, 0.07, 1.0), roughness=0.86)
    m_leaf1 = make_mat("OakLeaf1", (0.12, 0.38, 0.08, 1.0), roughness=0.68)
    m_leaf2 = make_mat("OakLeaf2", (0.19, 0.50, 0.11, 1.0), roughness=0.66)
    m_leaf3 = make_mat("OakLeaf3", (0.30, 0.60, 0.14, 1.0), roughness=0.64)

    parts = [
        add_cone("trunk", 0.44, 0.22, 2.4, loc=(0, 0, 1.2), verts=14, mat=m_trunk),
        add_cylinder("branch1", 0.14, 1.1, loc=(0.35, 0.15, 2.3), rot=(0.2, 0.65, 0.3), verts=10, mat=m_trunk),
    ]
    blobs = [
        (0.0, 0.0, 3.35, 1.28, m_leaf2),
        (0.82, 0.32, 2.95, 0.90, m_leaf3),
        (-0.78, -0.22, 3.05, 0.96, m_leaf1),
        (0.28, -0.78, 3.00, 0.88, m_leaf1),
        (-0.32, 0.76, 3.12, 0.86, m_leaf2),
        (0.18, 0.14, 4.18, 0.92, m_leaf3),
    ]
    for i, (x, y, z, rad, mat) in enumerate(blobs):
        parts.append(add_sphere(f"foliage_{i}", rad, loc=(x, y, z), scale=(1.05, 1.02, 0.88), segments=18, rings=14, mat=mat))

    obj = join_objects(parts, "PropTreeRound")
    if export:
        export_current_glb("prop_tree_round.glb")
    return obj


def build_prop_rock(export=True):
    m_rock = make_mat("MeadowRock", (0.48, 0.50, 0.52, 1.0), roughness=0.88)
    m_moss = make_mat("RockMoss", (0.34, 0.58, 0.24, 1.0), roughness=0.82)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.0, location=(0, 0, 0.55))
    rock = bpy.context.active_object
    rock.name = "rock_main"
    rng = np.random.default_rng(7)
    for v in rock.data.vertices:
        n = 0.86 + 0.26 * float(rng.random())
        v.co.x *= 1.25 * n
        v.co.y *= 1.02 * n
        v.co.z *= 0.72 * n
        if v.co.z < -0.45:
            v.co.z = -0.52
    assign_mat(rock, m_rock)
    set_smooth(rock, False)

    moss = add_sphere("moss", 0.58, loc=(0.1, 0.05, 0.98), scale=(1.2, 0.95, 0.30), segments=14, rings=10, mat=m_moss)
    obj = join_objects([rock, moss], "PropRock")
    if export:
        export_current_glb("prop_rock.glb")
    return obj


def build_prop_cloud(export=True):
    m_cloud = make_mat("CloudWhite", (0.97, 0.98, 1.0, 1.0), roughness=0.88, emission=(0.95, 0.97, 1.0), emission_strength=0.18)
    blobs = [
        (0.0, 0.0, 0.75, 1.15),
        (-1.25, 0.1, 0.52, 0.88),
        (1.28, -0.05, 0.55, 0.92),
        (-2.05, 0.0, 0.35, 0.58),
        (2.10, 0.05, 0.38, 0.62),
        (0.45, 0.48, 0.62, 0.72),
    ]
    parts = [add_sphere(f"c_{i}", r, loc=(x, y, z), scale=(1.1, 0.82, 0.72), segments=20, rings=14, mat=m_cloud) for i, (x, y, z, r) in enumerate(blobs)]
    obj = join_objects(parts, "PropCloud")
    if export:
        export_current_glb("prop_cloud.glb")
    return obj


def build_prop_fence(export=True):
    m_wood = make_mat("FenceWood", (0.58, 0.38, 0.19, 1.0), roughness=0.80)
    parts = [
        add_box("post_l", (0.20, 0.20, 1.25), loc=(-1.25, 0, 0.625), bevel_width=0.028, mat=m_wood),
        add_box("post_r", (0.20, 0.20, 1.25), loc=(1.25, 0, 0.625), bevel_width=0.028, mat=m_wood),
        add_cone("cap_l", 0.15, 0.02, 0.18, loc=(-1.25, 0, 1.33), verts=4, rot=(0, 0, math.pi / 4), mat=m_wood),
        add_cone("cap_r", 0.15, 0.02, 0.18, loc=(1.25, 0, 1.33), verts=4, rot=(0, 0, math.pi / 4), mat=m_wood),
        add_box("rail_top", (2.85, 0.10, 0.18), loc=(0, 0.09, 0.96), rot=(0, 0.015, 0), bevel_width=0.02, mat=m_wood),
        add_box("rail_bot", (2.85, 0.10, 0.18), loc=(0, 0.09, 0.46), rot=(0, -0.012, 0), bevel_width=0.02, mat=m_wood),
    ]
    obj = join_objects(parts, "PropFence")
    if export:
        export_current_glb("prop_fence.glb")
    return obj


def build_prop_flower_tuft(export=True):
    m_grass = make_mat("TuftGrass", (0.28, 0.66, 0.18, 1.0), roughness=0.65)
    m_gold = make_mat("FlowerGold", (0.98, 0.80, 0.14, 1.0), roughness=0.45)
    m_petals = [
        make_mat("PetalYellow", (1.0, 0.88, 0.18, 1.0), roughness=0.42),
        make_mat("PetalCoral", (0.98, 0.34, 0.30, 1.0), roughness=0.42),
        make_mat("PetalWhite", (0.99, 0.98, 0.94, 1.0), roughness=0.40),
    ]
    parts = []
    for k in range(7):
        ang = k * (math.pi * 2.0 / 7.0)
        b = add_cone(f"blade_{k}", 0.08, 0.012, 0.52 + (k % 2) * 0.14, loc=(math.cos(ang) * 0.16, math.sin(ang) * 0.16, 0.24), rot=(math.sin(ang) * 0.35, -math.cos(ang) * 0.35, 0), verts=6, mat=m_grass)
        parts.append(b)
    for fi, (fx, fy, fz) in enumerate(((0.18, 0.12, 0.46), (-0.18, -0.10, 0.38), (0.04, -0.22, 0.42))):
        pm = m_petals[fi % len(m_petals)]
        parts.append(add_sphere(f"fc_{fi}", 0.06, loc=(fx, fy, fz), mat=m_gold))
        for p in range(5):
            pa = p * (math.pi * 2.0 / 5.0)
            parts.append(add_sphere(f"fp_{fi}_{p}", 0.065, loc=(fx + math.cos(pa) * 0.09, fy + math.sin(pa) * 0.09, fz), scale=(1.1, 0.78, 0.38), mat=pm))
    obj = join_objects(parts, "PropFlowerTuft")
    if export:
        export_current_glb("prop_flower_tuft.glb")
    return obj


# ---------------------------------------------------------------------------
# Debris Shards (Centered at origin)
# ---------------------------------------------------------------------------

def build_debris_wood(tex, export=True):
    m_wood = make_textured_mat("DebrisWood", tex["wood_albedo"], roughness=0.70)
    obj = add_box("debris_wood", (0.58, 0.16, 0.11), bevel_width=0.015, mat=m_wood)
    for v in obj.data.vertices:
        if v.co.x > 0.15:
            v.co.y *= 0.30
            v.co.z *= 0.42
        elif v.co.x < -0.15:
            v.co.y *= 0.75
    if export:
        export_current_glb("debris_wood.glb")
    return obj


def build_debris_ice(tex, export=True):
    m_ice = make_textured_mat("DebrisIce", tex["ice_albedo"], roughness=0.08, coat=0.75, transmission=0.55, ior=1.31, alpha=0.88)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.22)
    obj = bpy.context.active_object
    obj.name = "debris_ice"
    obj.scale = (1.55, 0.75, 0.38)
    bpy.ops.object.transform_apply(scale=True)
    set_smooth(obj, False)
    assign_mat(obj, m_ice)
    if export:
        export_current_glb("debris_ice.glb")
    return obj


def build_debris_stone(tex, export=True):
    m_stone = make_textured_mat("DebrisStone", tex["stone_albedo"], roughness=0.86)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.20)
    obj = bpy.context.active_object
    obj.name = "debris_stone"
    rng = np.random.default_rng(19)
    for v in obj.data.vertices:
        v.co *= 0.8 + 0.42 * float(rng.random())
    obj.scale = (1.25, 0.92, 0.78)
    bpy.ops.object.transform_apply(scale=True)
    set_smooth(obj, False)
    assign_mat(obj, m_stone)
    if export:
        export_current_glb("debris_stone.glb")
    return obj


def build_debris_feather(export=True):
    # Pure white neutral feather so Three.js cleanly tints per bird color
    m_f = make_mat("FeatherWhite", (0.98, 0.98, 0.98, 1.0), roughness=0.55)
    f = add_sphere("feather", 0.22, scale=(1.65, 0.46, 0.14), segments=16, rings=10, mat=m_f)
    for v in f.data.vertices:
        v.co.z += 0.08 * (v.co.x ** 2)
    if export:
        export_current_glb("debris_feather.glb")
    return f


# ---------------------------------------------------------------------------
# EEVEE Rendering Helpers (Diorama & Character Lineup)
# ---------------------------------------------------------------------------

def setup_world_sky(bright_studio=False):
    world = bpy.data.worlds.new("SkyWorld")
    bpy.context.scene.world = world
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    if bright_studio:
        bg.inputs["Color"].default_value = (0.91, 0.94, 0.97, 1.0)
        bg.inputs["Strength"].default_value = 0.85
    else:
        tex_coord = nt.nodes.new("ShaderNodeTexCoord")
        sep = nt.nodes.new("ShaderNodeSeparateXYZ")
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.0
        ramp.color_ramp.elements[0].color = (0.88, 0.94, 0.99, 1.0)
        e_mid = ramp.color_ramp.elements.new(0.22)
        e_mid.color = (0.48, 0.78, 0.98, 1.0)
        ramp.color_ramp.elements[-1].position = 0.72
        ramp.color_ramp.elements[-1].color = (0.16, 0.48, 0.92, 1.0)
        nt.links.new(tex_coord.outputs["Generated"], sep.inputs["Vector"])
        nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
        bg.inputs["Strength"].default_value = 1.1
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def setup_render(width, height, samples=32):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = width
    sc.render.resolution_y = height
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    if hasattr(sc.eevee, "taa_render_samples"):
        sc.eevee.taa_render_samples = samples
    try:
        sc.view_settings.view_transform = "AgX"
        sc.view_settings.look = "AgX - High Contrast"
    except Exception:
        sc.view_settings.view_transform = "Standard"
    sc.view_settings.exposure = -0.65


def add_camera(loc, target, lens=42):
    bpy.ops.object.camera_add(location=loc)
    cam = bpy.context.active_object
    cam.data.lens = lens
    direction = Vector(target) - Vector(loc)
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam
    return cam


def add_sun(energy=3.8, rot=(math.radians(52), math.radians(-16), math.radians(32)), color=(1.0, 0.95, 0.84)):
    bpy.ops.object.light_add(type="SUN", location=(0, 0, 12), rotation=rot)
    sun = bpy.context.active_object
    sun.data.energy = energy
    sun.data.color = color
    sun.data.angle = math.radians(1.5)
    return sun


def add_area_light(loc, target, energy=220, size=6.0, color=(1.0, 0.98, 0.95)):
    bpy.ops.object.light_add(type="AREA", location=loc)
    lt = bpy.context.active_object
    lt.data.energy = energy
    lt.data.size = size
    lt.data.color = color
    direction = Vector(target) - Vector(loc)
    lt.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return lt


def render_character_lineup(tex):
    clear_scene()
    setup_world_sky(bright_studio=True)
    setup_render(1280, 640, samples=32)

    # Smooth warm cream studio sweep floor
    m_floor = make_mat("StudioFloor", (0.93, 0.91, 0.86, 1.0), roughness=0.72)
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
    assign_mat(bpy.context.active_object, m_floor)

    def place(obj_or_list, loc, rot_z=0.0):
        objs = obj_or_list if isinstance(obj_or_list, list) else [obj_or_list]
        for o in objs:
            o.location = (o.location.x + loc[0], o.location.y + loc[1], o.location.z + loc[2])
            o.rotation_euler = (o.rotation_euler.x, o.rotation_euler.y, o.rotation_euler.z + rot_z)

    # Front row: 3 Birds & 3 Pigs facing camera (around -Y, so rotate ~ -pi/2 with slight 3/4 turn)
    face_cam = math.radians(-105)
    place(build_bird_red(export=False), (-4.2, -0.4, 0.55), face_cam + 0.25)
    place(build_bird_yellow(export=False), (-2.6, -0.35, 0.55), face_cam + 0.18)
    place(build_bird_black(export=False), (-0.9, -0.25, 0.68), face_cam + 0.10)
    place(build_pig_minion(export=False), (1.0, -0.35, 0.52), face_cam - 0.12)
    place(build_pig_helmet(export=False), (2.6, -0.30, 0.60), face_cam - 0.20)
    place(build_pig_king(export=False), (4.4, -0.25, 0.78), face_cam - 0.28)

    # Back row: Slingshot & Blocks (Wood, Ice, Stone, TNT)
    place(build_slingshot(tex, export=False), (-4.0, 2.5, 0.0), math.radians(-70))
    place(build_block_wood("x", "WPlank", (3.2, 0.42, 0.85), tex, add_caps=True, export=False), (-0.6, 2.4, 0.21), 0.1)
    place(build_block_ice("x", "ICube", (0.90, 0.90, 0.90), tex, export=False), (1.8, 2.4, 0.45), -0.25)
    place(build_block_stone("x", "SCube", (1.0, 1.0, 1.0), tex, export=False), (3.1, 2.4, 0.50), 0.20)
    place(build_block_tnt(tex, export=False), (4.5, 2.4, 0.525), -0.30)

    add_area_light((-5, -8, 8), (0, 0.5, 0.8), energy=520, size=7.0, color=(1.0, 0.96, 0.88))
    add_area_light((6, -6, 5), (0, 0.5, 0.8), energy=260, size=6.0, color=(0.82, 0.92, 1.0))
    add_area_light((0, 7, 6), (0, 0.5, 0.8), energy=320, size=8.0, color=(1.0, 0.99, 0.95))
    add_camera((0.1, -14.4, 3.8), (0.1, 0.6, 1.05), lens=42)

    bpy.context.scene.render.filepath = os.path.join(RENDER_DIR, "character_lineup.png")
    bpy.ops.render.render(write_still=True)
    print("[RENDER] renders/character_lineup.png")


def render_hero_diorama(tex):
    clear_scene()
    setup_world_sky(bright_studio=False)
    setup_render(1280, 720, samples=36)

    # Richer lush meadow grass
    m_grass = make_mat("MeadowGrass", (0.18, 0.48, 0.09, 1.0), roughness=0.86)
    m_path = make_mat("DirtPath", (0.56, 0.41, 0.22, 1.0), roughness=0.92)
    bpy.ops.mesh.primitive_plane_add(size=120, location=(0, 0, 0))
    assign_mat(bpy.context.active_object, m_grass)
    # Battle strip
    add_box("battle_strip", (26.0, 4.2, 0.04), loc=(0.5, 0, 0.01), bevel_width=0.01, mat=m_path)

    def place(obj_or_list, loc, rot_z=0.0):
        objs = obj_or_list if isinstance(obj_or_list, list) else [obj_or_list]
        for o in objs:
            o.location = (o.location.x + loc[0], o.location.y + loc[1], o.location.z + loc[2])
            o.rotation_euler = (o.rotation_euler.x, o.rotation_euler.y, o.rotation_euler.z + rot_z)

    # Slingshot & Bird squad on left
    place(build_slingshot(tex, export=False), (-5.8, 0.0, 0.0), 0.0)
    place(build_bird_red(export=False), (-5.75, 0.0, 3.10), -0.18)
    place(build_bird_yellow(export=False), (-7.6, -0.55, 0.55), -0.22)
    place(build_bird_black(export=False), (-8.9, 0.50, 0.68), -0.28)

    # Castle on right
    cx = 4.2
    # Level 1 stone base pillars
    place(build_block_stone("x", "SP1", (0.58, 2.4, 0.58), tex, plinth=True, export=False), (cx - 1.35, -0.8, 1.2))
    place(build_block_stone("x", "SP2", (0.58, 2.4, 0.58), tex, plinth=True, export=False), (cx + 1.35, -0.8, 1.2))
    place(build_block_stone("x", "SP3", (0.58, 2.4, 0.58), tex, plinth=True, export=False), (cx - 1.35, 0.8, 1.2))
    place(build_block_stone("x", "SP4", (0.58, 2.4, 0.58), tex, plinth=True, export=False), (cx + 1.35, 0.8, 1.2))
    place(build_block_stone("x", "SPl1", (3.2, 0.50, 0.90), tex, export=False), (cx, -0.8, 2.65))
    place(build_block_stone("x", "SPl2", (3.2, 0.50, 0.90), tex, export=False), (cx, 0.8, 2.65))
    place(build_pig_minion(export=False), (cx - 0.55, -0.1, 0.52), math.radians(-140))
    place(build_block_tnt(tex, export=False), (cx + 0.55, 0.05, 0.525), 0.15)

    # Level 2 wood & ice tower
    place(build_block_wood("x", "WP1", (0.48, 2.4, 0.48), tex, add_caps=True, export=False), (cx - 1.1, 0, 4.10))
    place(build_block_wood("x", "WP2", (0.48, 2.4, 0.48), tex, add_caps=True, export=False), (cx + 1.1, 0, 4.10))
    place(build_block_ice("x", "IC1", (0.90, 0.90, 0.90), tex, export=False), (cx - 2.4, 0.0, 0.45), 0.25)
    place(build_block_ice("x", "IC2", (0.90, 0.90, 0.90), tex, export=False), (cx - 2.4, 0.0, 1.35), 0.10)
    place(build_block_wood("x", "WPl1", (3.2, 0.42, 0.85), tex, add_caps=True, export=False), (cx, 0, 5.51))
    place(build_pig_helmet(export=False), (cx, -0.08, 3.50), math.radians(-155))
    place(build_pig_king(export=False), (cx, 0, 6.50), math.radians(-150))

    # Scenic backdrop props
    for tx, ty, s in ((-11.5, 6.2, 1.15), (-4.0, 7.6, 1.0), (8.2, 6.8, 1.35), (12.0, 2.8, 0.95)):
        t = build_prop_tree_pine(export=False)
        t.location = (tx, ty, 0)
        t.scale = (s, s, s)
    for tx, ty, s in ((-1.2, 8.8, 1.15), (9.8, -4.5, 0.92), (-9.2, -5.0, 0.88)):
        t = build_prop_tree_round(export=False)
        t.location = (tx, ty, 0)
        t.scale = (s, s, s)
    for fx in (-8.0, -5.1, -2.2, 0.7, 3.6, 6.5):
        f = build_prop_fence(export=False)
        f.location = (fx, 3.8, 0)
    for rx, ry, rs in ((-4.2, -2.8, 0.85), (7.6, -2.4, 1.05), (1.2, 5.2, 0.7)):
        rk = build_prop_rock(export=False)
        rk.location = (rx, ry, 0)
        rk.scale = (rs, rs, rs)
    for flx, fly in ((-4.8, 1.9), (-2.1, -2.1), (2.4, -2.6), (6.5, 1.9)):
        fl = build_prop_flower_tuft(export=False)
        fl.location = (flx, fly, 0)
        fl.scale = (1.3, 1.3, 1.3)
    for clx, cly, clz, cls in ((-5.5, 12.0, 9.5, 1.1), (4.5, 15.0, 10.8, 1.35), (11.5, 13.0, 8.6, 0.95)):
        cl = build_prop_cloud(export=False)
        cl.location = (clx, cly, clz)
        cl.scale = (cls, cls, cls)

    add_sun(energy=3.8, rot=(math.radians(52), math.radians(-18), math.radians(36)), color=(1.0, 0.93, 0.80))
    add_area_light((-8, -12, 9), (0, 0, 2.5), energy=300, size=10.0, color=(0.82, 0.91, 1.0))
    add_camera((-1.6, -21.8, 6.2), (-0.4, 0.2, 2.75), lens=36)

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    bpy.context.scene.render.filepath = os.path.join(RENDER_DIR, "hero_diorama.png")
    bpy.ops.render.render(write_still=True)
    print("[RENDER] renders/hero_diorama.png")


# ---------------------------------------------------------------------------
# Main Export Pipeline
# ---------------------------------------------------------------------------

def main():
    print("=== Angry Birds 3D — Blender 5.3.1 Asset Generator ===")
    clear_scene()
    tex = generate_textures()
    print(f"[TEX] Generated {len(tex)} procedural PBR textures")

    builders = [
        lambda: build_bird_red(True),
        lambda: build_bird_yellow(True),
        lambda: build_bird_black(True),
        lambda: build_pig_minion(True),
        lambda: build_pig_helmet(True),
        lambda: build_pig_king(True),
        lambda: build_slingshot(tex, True),
        lambda: build_slingshot_pouch(True),
        lambda: build_block_wood("block_wood_plank.glb", "BlockWoodPlank", (3.2, 0.42, 0.85), tex, add_caps=True, export=True),
        lambda: build_block_wood("block_wood_pillar.glb", "BlockWoodPillar", (0.48, 2.4, 0.48), tex, add_caps=True, export=True),
        lambda: build_block_wood("block_wood_cube.glb", "BlockWoodCube", (0.95, 0.95, 0.95), tex, add_caps=False, export=True),
        lambda: build_block_ice("block_ice_plank.glb", "BlockIcePlank", (2.8, 0.38, 0.80), tex, export=True),
        lambda: build_block_ice("block_ice_cube.glb", "BlockIceCube", (0.90, 0.90, 0.90), tex, export=True),
        lambda: build_block_stone("block_stone_plank.glb", "BlockStonePlank", (3.2, 0.50, 0.90), tex, plinth=False, export=True),
        lambda: build_block_stone("block_stone_pillar.glb", "BlockStonePillar", (0.58, 2.4, 0.58), tex, plinth=True, export=True),
        lambda: build_block_stone("block_stone_cube.glb", "BlockStoneCube", (1.0, 1.0, 1.0), tex, plinth=False, export=True),
        lambda: build_block_tnt(tex, True),
        lambda: build_prop_tree_pine(True),
        lambda: build_prop_tree_round(True),
        lambda: build_prop_rock(True),
        lambda: build_prop_cloud(True),
        lambda: build_prop_fence(True),
        lambda: build_prop_flower_tuft(True),
        lambda: build_debris_wood(tex, True),
        lambda: build_debris_ice(tex, True),
        lambda: build_debris_stone(tex, True),
        lambda: build_debris_feather(True),
    ]

    for fn in builders:
        clear_scene()
        fn()

    # Render showcase previews for visual QA
    render_character_lineup(tex)
    render_hero_diorama(tex)
    print(f"=== DONE: {len(builders)} GLB models + 2 EEVEE renders ===")


if __name__ == "__main__":
    main()
