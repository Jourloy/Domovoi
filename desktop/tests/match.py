# Draws a known object the way an artist would (views.png, key.png) and saves it as good.blend, and as bad.blend with a quarter
# less depth and a thinner foot, for match.test.js.
import json
import math
import os
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

os.chdir(sys.argv[sys.argv.index('--') + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def block(name, low, high, shrink=1):  # the front looks along +X, the top is smaller by shrink
    v = [((x * k), (y * k), z) for z, k in ((low[2], 1), (high[2], shrink)) for x, y in ((low[0], low[1]), (high[0], low[1]), (high[0], high[1]), (low[0], high[1]))]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(v, [], [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)])
    o = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(o)
    return o


foot = block('foot', (-0.3, -0.35, 0), (0.3, 0.35, 0.2))
wall = block('wall', (-0.4, -0.5, 0.2), (0.4, 0.5, 0.7))
roof = block('roof', (-0.4, -0.5, 0.7), (0.4, 0.5, 1), 0.5)
corners = {f'{o.name} {i}': tuple(o.data.vertices[i].co) for o in (wall, roof) for i in range(8)}

scene.world = bpy.data.worlds.new('w')
r = scene.render
r.engine, r.film_transparent = 'BLENDER_WORKBENCH', False
scene.world.color = (0.8, 0.8, 0.8)
scene.display.shading.background_type = 'WORLD'
scene.display.shading.color_type = 'SINGLE'
scene.display.shading.single_color = (0.2, 0.3, 0.4)


def draw(name, ahead, up, size, **lens):
    data = bpy.data.cameras.new(name)
    for k, v in lens.items():
        setattr(data, k, v)
    eye = bpy.data.objects.new(name, data)
    scene.collection.objects.link(eye)
    ahead, up = Vector(ahead).normalized(), Vector(up)
    right = ahead.cross(up).normalized()
    eye.matrix_world = Matrix.Translation(Vector((0, 0, 0.5)) - ahead * 4) @ Matrix((right, right.cross(ahead), -ahead)).transposed().to_4x4()
    scene.camera, r.filepath = eye, os.path.abspath(f'{name}.png')
    r.resolution_x = r.resolution_y = size
    bpy.ops.render.render(write_still=True)
    bpy.context.view_layer.update()
    at = {n: world_to_camera_view(scene, eye, Vector(c)) for n, c in corners.items()}
    return {n: [p.x * size, (1 - p.y) * size] for n, p in at.items()}


ortho = dict(type='ORTHO', ortho_scale=1.5)
seen = {
    'front': draw('front', (-1, 0, 0), (0, 0, 1), 400, **ortho),
    'right': draw('right', (0, 1, 0), (0, 0, 1), 400, **ortho),
    'top': draw('top', (0, 0, -1), (-1, 0, 0), 400, **ortho),
    'key': draw('key', (-1, 0.6, -0.5), (0, 0, 1), 800, lens=70),
}
json.dump({
    'size': [1, 0.8, 1], 'front': 'X', 'key': 'key.png',
    'views': {v: {'image': f'{v}.png', 'box': [5, 5, 395, 395]} for v in ('front', 'right', 'top')},
    'points': {n: {**{v: seen[v][n] for v in seen}, 'model': c} for n, c in corners.items()},
}, open('match.json', 'w'))
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('good.blend'))
foot.data.transform(Matrix.Diagonal((0.6, 0.6, 1, 1)))
for o in (foot, wall, roof):
    o.data.transform(Matrix.Diagonal((0.75, 1, 1, 1)))
task = json.load(open('match.json'))
for p in task['points'].values():
    p['model'] = [p['model'][0] * 0.75, *p['model'][1:]]
json.dump(task, open('bad.json', 'w'))
bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath('bad.blend'))
