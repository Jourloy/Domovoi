# Measures a model sheet, the key art, the size from the card and a finished model against each other, so that nobody has to
# judge proportions by eye. Runs inside Blender, whose Python has numpy, and reads what to compare from a JSON file:
#
#   blender --background --factory-startup [MODEL.blend] --python-exit-code 1 --python match.py -- match.json
#
# {
#   "size": [0.42, 0.32, 0.46],      width, depth and height in metres from the card; leave out what nobody has fixed
#   "front": "-Y",                   where the front of the model looks: X, -X, Y or -Y
#   "skip": ["Ground"],              objects of the .blend that are not the model
#   "views": {                       the drawn views, each with a rough box around it in pixels: left, top, right, bottom
#     "front": {"image": "model-sheet.png", "box": [20, 200, 345, 600]},
#     "right": {...}, "left": {...}  a side view, by where the front of the object points in the picture
#     "back": {...}, "top": {...}    the top view has the front at the bottom
#   },
#   "key": "key-art.png",
#   "points": {                      corners that can be found exactly, at least 8, not all on one face
#     "shell, lower front left": {"key": [500, 1145], "front": [107, 488], "right": [572, 488], "model": [-0.1, -0.2, 0.1]}
#   }
# }
#
# Without a .blend it compares the drawings and the size alone. Pictures are found next to the JSON file, and the overlays
# match-<view>.png are written there, the drawing with the outline of the model in red, and the report as match.txt.
import json
import os
import sys

import bpy
import numpy as np
from mathutils import Matrix

LIMIT = 0.03  # of the object's size: more than this is seen with the two pictures side by side
# What goes right and up in the picture of each view. x: to the right of whoever looks at the front, y: away from them, z: up.
AXES = {
    'front': ((1, 0, 0), (0, 0, 1)),
    'back': ((-1, 0, 0), (0, 0, 1)),
    'right': ((0, -1, 0), (0, 0, 1)),
    'left': ((0, 1, 0), (0, 0, 1)),
    'top': ((1, 0, 0), (0, 1, 0)),
}
NAMES = ('width', 'depth', 'height')

source = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
folder = os.path.dirname(source)
with open(source, encoding='utf-8') as f:
    task = json.load(f)
views = task.get('views', {})
points = task.get('points', {})
lines, faults = [], []


def say(text, off=0):
    bad = abs(off) > LIMIT
    if bad:
        faults.append(text)
    lines.append(f'{"OFF  " if bad else "     "}{text}')


def load(name):
    image = bpy.data.images.load(os.path.join(folder, name))
    image.colorspace_settings.name = 'Non-Color'  # the values as they are in the file
    w, h = image.size
    pixels = np.empty(w * h * 4, np.float32)
    image.pixels.foreach_get(pixels)
    return pixels.reshape(h, w, 4)[::-1].copy()  # the first row on top


def save(pixels, name):
    h, w = pixels.shape[:2]
    image = bpy.data.images.new(name, w, h, alpha=True)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(pixels[::-1].astype(np.float32).ravel())
    image.filepath_raw = os.path.join(folder, name)
    image.file_format = 'PNG'
    image.save()


def extent(mask):  # left, top, right, bottom; a stray pixel or two are not the object
    x, y = np.flatnonzero(mask.sum(0) > 2), np.flatnonzero(mask.sum(1) > 2)
    if not len(x) or not len(y):
        raise SystemExit('Nothing found in a view: check its box.')
    return np.array([x[0], y[0], x[-1] + 1, y[-1] + 1])


def drawn(view):  # the object in its view
    pixels = load(view['image'])
    l, t, r, b = (int(v) for v in view['box'])
    part = pixels[t:b, l:r, :3]
    edge = np.concatenate([part[0], part[-1], part[:, 0], part[:, -1]])
    plain = np.abs(part - np.median(edge, 0)).max(2) < 0.08
    # A white part of the object is as plain as the background: only what is joined to the edge of the box is outside.
    outside, now = np.zeros_like(plain), plain.copy()
    now[1:-1, 1:-1] = False
    while (now & ~outside).any():
        outside = now
        now = outside.copy()
        now[1:] |= outside[:-1]
        now[:-1] |= outside[1:]
        now[:, 1:] |= outside[:, :-1]
        now[:, :-1] |= outside[:, 1:]
        now &= plain
    mask = np.zeros(pixels.shape[:2], bool)
    mask[t:b, l:r] = ~outside
    return pixels, mask, extent(mask)


# The size of the object: from every drawn view what it shows of it, in units of the width.
def measured(boxes):
    found = {n: {} for n in NAMES}
    for name, (l, t, r, b) in boxes.items():
        for axis, length in zip(AXES[name], (r - l, b - t)):
            found[NAMES[int(np.flatnonzero(axis)[0])]][name] = float(length)
    return found


def report_sheet(found):
    for name, by in found.items():
        if len(by) > 1:
            low, high = min(by, key=by.get), max(by, key=by.get)
            off = by[high] / by[low] - 1
            say(f'sheet: {name} is {off:.0%} larger in the {high} view than in the {low} view', off)
    if any(not by for by in found.values()):
        return None
    return np.array([np.mean(list(found[n].values())) for n in NAMES])


def compare(name, one, other, what, than):
    # The two are brought to one scale first, so that only the proportions count.
    ratio = np.asarray(one, float) / np.asarray(other, float)
    ratio = ratio / np.exp(np.log(ratio).mean())
    shown = lambda v: ' : '.join(f'{x:.2f}' for x in np.asarray(v, float) / v[0])
    say(f'{name}: width : depth : height is {shown(one)} in {what} and {shown(other)} in {than}', max(abs(ratio - 1)))


# Least squares by Levenberg and Marquardt: Blender has no scipy.
def solve(f, x):
    e, damp = f(x), 1e-2
    for _ in range(300):
        j = np.stack([(f(x + d) - e) / 1e-6 for d in np.eye(len(x)) * 1e-6], 1)
        a, g = j.T @ j, j.T @ e
        while damp < 1e9:
            step = np.linalg.solve(a + damp * np.diag(np.diag(a) + 1e-9), -g)
            tried = f(x + step)
            if tried @ tried < e @ e:
                break
            damp *= 4
        else:
            break
        done = e @ e - tried @ tried < 1e-10 * (e @ e)
        x, e, damp = x + step, tried, damp / 4
        if done:
            break
    return x, e @ e


# The camera of the key art: azimuth, elevation, log distance, log focal length and the shift of the picture, all for an object
# of about size 1 around zero. With them goes how much deeper and higher the object is there than the points say.
def camera(p, x):
    q = p * np.exp([0, x[6], x[7]])
    ca, sa, ce, se = np.cos(x[0]), np.sin(x[0]), np.cos(x[1]), np.sin(x[1])
    right, ahead = q[:, 0] * ca - q[:, 1] * sa, q[:, 0] * sa + q[:, 1] * ca
    depth = ahead * ce - q[:, 2] * se + np.exp(x[2])
    up = ahead * se + q[:, 2] * ce
    return np.stack([x[4] + np.exp(x[3]) * right / depth, x[5] - np.exp(x[3]) * up / depth], 1)


def key_art(places, what):
    names = [n for n in points if 'key' in points[n] and n in places]
    if len(names) < 8:
        say(f'key art: {len(names)} points are in both the key art and {what}, 8 are needed')
        return None
    p = np.array([places[n] for n in names], float)
    if np.linalg.matrix_rank((p - p.mean(0)) / np.ptp(p, 0).max(), 0.05) < 3:
        say('key art: the points all lie on one plane, take some from another side')
        return None
    seen = np.array([points[n]['key'] for n in names], float)
    middle, scale = (p.max(0) + p.min(0)) / 2, np.ptp(p, 0).max()
    p = (p - middle) / scale
    centre, spread = (seen.max(0) + seen.min(0)) / 2, np.ptp(seen, 0).max()
    s = (seen - centre) / spread

    # A weak hold on what one picture says little about: how far the camera is and where the picture was cut out.
    def error(x):
        return np.concatenate([(camera(p, x) - s).ravel(), 0.002 * (x[[2]] - 1.4), 0.02 * x[4:6], 0.002 * x[6:8]])

    x, _ = min((solve(error, np.array([a, e, 1.4, 1.4, 0, 0, 0, 0])) for a in np.arange(8) * np.pi / 4 for e in (0.2, 0.7)), key=lambda r: r[1])
    away = camera(p, x) - s
    # How far the two may be wrong when the points were read as inexactly as they fit.
    slope = np.stack([(error(x + d) - error(x)) / 1e-6 for d in np.eye(8) * 1e-6], 1)
    unsure = np.sqrt(np.diag(np.linalg.inv(slope.T @ slope))[6:8] * (away ** 2).sum() / (away.size - 8))
    for off, by, more, less in zip(np.exp(x[6:8]) - 1, unsure, ('deeper', 'higher'), ('shallower', 'lower')):
        say(f'key art: the object is {abs(off):.0%} {more if off > 0 else less} there than in {what}, to the same width, give or take {by:.0%}', max(0, abs(off) - by))
    for n, d in zip(names, away):
        far = float(np.hypot(*d))
        if far > LIMIT:
            say(f'key art: "{n}" is {far:.0%} of the object away from its place even so', far)
    say(f'key art: camera {(np.degrees(x[0]) + 180) % 360 - 180:.0f}° round from the front, {np.degrees(x[1]):.0f}° up; the points fit to {np.sqrt((away ** 2).sum(1).mean()):.1%}')
    return x, middle, scale, centre, spread


# Where the points are in space by the sheet alone: each view tells two coordinates. In pixels of the sheet.
def from_sheet(boxes):
    rows, values, owners, seen = [], [], [], {}
    names = list(points)
    order = list(boxes)
    for i, n in enumerate(names):
        for v in order:
            if v not in points[n]:
                continue
            for k, axis in enumerate(AXES[v]):
                line = np.zeros(3 * len(names) + 2 * len(order))
                line[3 * i:3 * i + 3] = axis
                line[3 * len(names) + 2 * order.index(v) + k] = 1
                rows.append(line)
                values.append(points[n][v][k] * (1 if k == 0 else -1))
                owners.append((n, v))
                seen.setdefault(n, set()).add(int(np.flatnonzero(axis)[0]))
    if not rows:
        return {}
    a, b = np.array(rows), np.array(values, float)
    x = np.linalg.lstsq(a, b, rcond=None)[0]
    size = max(boxes[v][3] - boxes[v][1] for v in order)
    for (n, v), e in zip(owners, a @ x - b):
        if abs(e) / size > LIMIT:
            say(f'sheet: "{n}" is {abs(e) / size:.0%} of the height away in the {v} view from where the other views have it', e / size)
    # Views are tied together by the points they share. Only what is known in all three directions has a place.
    return {n: x[3 * i:3 * i + 3] for i, n in enumerate(names) if len(seen.get(n, ())) == 3}


def model():
    y = -np.array({'X': (1, 0, 0), '-X': (-1, 0, 0), 'Y': (0, 1, 0), '-Y': (0, -1, 0)}[task.get('front', '-Y')], float)
    turn = np.array([np.cross(y, (0, 0, 1)), y, (0, 0, 1)])  # from the axes of the .blend to those of the views
    skip = set(task.get('skip', []))
    scene, found = bpy.context.scene, []
    for o in scene.objects:
        if o.name in skip:
            o.hide_render = True
    graph = bpy.context.evaluated_depsgraph_get()
    for i in graph.object_instances:
        o = i.object
        if o.type not in ('MESH', 'CURVE', 'SURFACE', 'FONT', 'META') or o.original.hide_render or (i.parent and i.parent.original.hide_render):
            continue
        mesh = o.to_mesh()
        if mesh and len(mesh.vertices):
            v = np.empty(len(mesh.vertices) * 3, np.float32)
            mesh.vertices.foreach_get('co', v)
            m = np.array(i.matrix_world)
            found.append(v.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3])
        o.to_mesh_clear()
    if not found:
        raise SystemExit('There is no model in the .blend.')
    return np.concatenate(found) @ turn.T, turn


def shoot(right, up, turn, place, width, height, **lens):  # the model from there: True where it is
    scene = bpy.context.scene
    data = bpy.data.cameras.new('match')
    for k, v in lens.items():
        setattr(data, k, v)
    data.sensor_fit = 'HORIZONTAL'
    data.clip_start, data.clip_end = 1e-3, 1e5
    eye = bpy.data.objects.new('match', data)
    scene.collection.objects.link(eye)
    axes = np.array([right, up, np.cross(right, up)]) @ turn
    m = np.eye(4)
    m[:3, :3], m[:3, 3] = axes.T, np.asarray(place) @ turn
    eye.matrix_world = Matrix(m.tolist())
    r = scene.render
    scene.camera, r.engine, r.film_transparent = eye, 'BLENDER_WORKBENCH', True
    r.resolution_x, r.resolution_y, r.resolution_percentage = width, height, 100
    r.use_border = r.use_compositing = r.use_sequencer = False
    r.image_settings.file_format, r.image_settings.color_mode = 'PNG', 'RGBA'
    r.filepath = os.path.join(folder, '.match.png')
    bpy.ops.render.render(write_still=True)
    mask = load('.match.png')[:, :, 3] > 0.5
    os.remove(r.filepath)
    return mask


def overlay(pixels, mask, name):
    inner = mask.copy()
    for axis in (0, 1):
        for by in (-2, 2):
            inner &= np.roll(mask, by, axis)
    pixels = pixels.copy()
    pixels[mask & ~inner] = (1, 0, 0, 1)
    save(pixels, f'match-{name}.png')


def outline(name, mask, box, other, extent_other):
    # Both are stretched to the same box, whose proportions are compared elsewhere: here only the form inside it counts.
    def cells(m, b):
        x, y = (((np.arange(100) + 0.5) / 100 * (b[k + 2] - b[k]) + b[k]).astype(int) for k in (0, 1))
        return m[np.ix_(y, x)]

    sheet, ours = cells(mask, box), cells(other, extent_other)
    for wrong, what in ((sheet & ~ours, 'the model lacks'), (ours & ~sheet, 'the model has too much:')):
        side = round(LIMIT * 100) + 1  # what is thinner than this is the limit itself
        solid = np.zeros_like(wrong)
        for y in range(101 - side):
            for x in range(101 - side):
                if wrong[y:y + side, x:x + side].all():
                    solid[y:y + side, x:x + side] = True
        while solid.any():
            patch, todo = [], [tuple(np.argwhere(solid)[0])]
            solid[todo[0]] = False
            while todo:
                y, x = todo.pop()
                patch.append((y, x))
                for y, x in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                    if 0 <= y < 100 and 0 <= x < 100 and solid[y, x]:
                        solid[y, x] = False
                        todo.append((y, x))
            (top, l), (bottom, r) = np.min(patch, 0), np.max(patch, 0) + 1
            say(f'{name}: {what} a piece {r - l}% of the width by {bottom - top}% of the height, {l}-{r}% from the left, {100 - bottom}-{100 - top}% from the bottom', 1)


boxes, drawings = {}, {}
for name, view in views.items():
    drawings[name] = drawn(view)
    boxes[name] = drawings[name][2]
sheet = report_sheet(measured(boxes))
size = task.get('size')
if size and sheet is not None:
    compare('size', sheet, size, 'the sheet', 'the card')

if not bpy.data.filepath:
    places = from_sheet(boxes)
    if any('key' in p for p in points.values()):
        key_art(places, 'the sheet')
else:
    vertices, turn = model()
    low, high = vertices.min(0), vertices.max(0)
    ours, middle = high - low, (high + low) / 2
    say(f'model: {ours[0]:.3f} wide, {ours[1]:.3f} deep, {ours[2]:.3f} high')
    if size:
        for n, a, b in zip(NAMES, ours, size):
            say(f'model: its {n} is {a:.3f}, in the card {b:.3f}', a / b - 1)
    if sheet is not None:
        compare('model', ours, sheet, 'the model', 'the sheet')
    for name, (pixels, mask, box) in drawings.items():
        right, up = (np.array(a, float) for a in AXES[name])
        h, w = mask.shape
        # At one scale for both directions, so that wrong proportions are seen in the overlay.
        scale = np.sqrt((box[2] - box[0]) * (box[3] - box[1]) / (abs(right @ ours) * abs(up @ ours)))
        x, y = (box[0] + box[2]) / 2 - w / 2, h / 2 - (box[1] + box[3]) / 2
        place = middle - (right * x + up * y) / scale + np.cross(right, up) * ours.max() * 3
        other = shoot(right, up, turn, place, w, h, type='ORTHO', ortho_scale=w / scale)
        overlay(pixels, other, name)
        outline(name, mask, box, other, extent(other))
    places = {n: turn @ p['model'] for n, p in points.items() if 'model' in p}
    for n, p in places.items():
        far = np.sqrt(((vertices - p) ** 2).sum(1).min()) / ours.max()
        if far > 0.01:
            say(f'points: the model has no corner at "{n}", the nearest is {far:.0%} of the model away', 1)
    solved = key_art(places, 'the model') if task.get('key') and places else None
    if solved:
        x, about, scale, centre, spread = solved
        pixels = load(task['key'])
        h, w = pixels.shape[:2]
        # Seen from the camera of the key art, but with the model as it is: what it is too deep or too high by shows.
        ca, sa, ce, se = np.cos(x[0]), np.sin(x[0]), np.cos(x[1]), np.sin(x[1])
        right, up = np.array([ca, -sa, 0]), np.array([sa * se, ca * se, ce])
        ahead = np.array([sa * ce, ca * ce, -se])
        place = about - ahead * np.exp(x[2]) * scale
        cx, cy = centre + x[4:6] * spread
        mask = shoot(right, up, turn, place, w, h, type='PERSP', sensor_width=36, lens=36 * np.exp(x[3]) * spread / w,
                     shift_x=(w / 2 - cx) / w, shift_y=(cy - h / 2) / w)
        overlay(pixels, mask, 'key')

say(f'{len(faults)} things are off by more than {LIMIT:.0%}.' if faults else f'Everything measured is within {LIMIT:.0%}.')
report = '\n'.join(lines)
print(report)
with open(os.path.join(folder, 'match.txt'), 'w', encoding='utf-8') as f:
    f.write(report + '\n')
