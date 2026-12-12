"""Government Complex Seoul, main building. Blender 4.3, then scripts/compress-heroes.mjs.

Footprint and height: public/chunks/c_-1_-2.bin building 84 (hEst=0),
centred on tower-names.json [-251.2,-935.4]. Local +X faces the square.
Facade reference: commons.wikimedia.org/wiki/File:Gwanghwamun_Square_20220806_06.jpg
The east elevation has 13 dark recessed bays framed by pale ribbed piers.
Detail sizes, side elevations, colours and room lights are estimates.
"""
import os
import sys
import random
import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gen_a60_kyobo_gwanghwamun import BucketBuilder, OUT_DIR


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    stone = BucketBuilder("Fluted_piers", .71, .04)
    trim = BucketBuilder("Bronze_transoms", .42, .47)
    glass = BucketBuilder("Recessed_glazing", .21, .43)
    glow = BucketBuilder("Office_glow", .27, .22, (1, .82, .60), .85)
    rng = random.Random(1970)
    # The original building retains its roof, collision and rooftop details.
    # After undoing ry=.026 the outline spans x=[-15.114,15.196],
    # z=[-50.634,50.612]. Keep the facade just outside it.
    # Terrain drops towards the north end, requiring a deep granite skirt.
    stone.box(0, -10, 0, 30.50, 11, 101.40, 0x676969, cap_top=False)
    stone.box(0, -1.1, 0, 30.56, 2.1, 101.46, 0x858988, cap_top=False)
    trim.box(0, .98, 0, 30.50, 66.32, 101.40, 0x202930, cap_top=False)
    for axis, count, wall, span in [('X', 13, 15.25, 97.86), ('Z', 4, 50.70, 26.92)]:
        pitch = span / count
        for sign in (-1, 1):
            face = ('+' if sign == 1 else '-') + axis

            def plane(mat, u, y, depth, width, h, col, shade=1):
                x, z = sign * (wall + depth * .31), u
                if axis == 'Z':
                    x, z = z, x
                mat.quad_face(face, x, y, z, width, h, col, shade)

            def block(mat, u, y, depth, width, h, d, col):
                x, z = sign * (wall + depth * .31), u
                d *= .31
                if axis == 'Z':
                    x, z, d, width = z, x, width, d
                mat.box(x, y, z, d, h, width, col, cap_bot=True)

            # Narrow reveals between the three raised faces of each stone pier.
            for i in range(count + 1):
                u = i * pitch - span / 2
                block(stone, u, -9.9, .29, 3.52, 77.2, .97, 0x85888A)
                for j in (-1, 0, 1):
                    block(stone, u + 1.16*j, -9.7, .81, 1.065, 76.94, .17,
                          0xC7C8C4 if j else 0xBABEBF)
                for f in (1, 5, 9, 13, 17):
                    plane(stone, u, 4.5 + (f-1)*3.44, .91, 3.45, .045, 0x727779)
            for i in range(count):
                u = (i+.5) * pitch - span / 2
                width = pitch - 3.52
                for j in (-1, 1):
                    block(trim, u + j*width/6, .9, .12, .083, 65.31, .18, 0x5E686E)
                for f in range(19):
                    y = 1 if f == 0 else 4.5 + (f-1)*3.44
                    tint = rng.choice([0x24343F, 0x273842, 0x374853, 0x20303A])
                    lamp = rng.random() < .105
                    for j in (-1, 0, 1):
                        plane(glow if lamp and (j != 1 or f % 3) else glass,
                              u+j*width/3, y+.17, .045, width/3-.062, 2.32,
                              tint, rng.uniform(.78, 1.22))
                    plane(trim, u, y+2.56, .06, width, .86, 0x303940)
                    plane(trim, u, y+2.48, .09, width, .07, 0x949CA0)
                block(stone, u, 63.95, .29, width, 3.35, .94, 0xAFB4B4)
                plane(stone, u, 64.18, .79, width, .095, 0x838B8C)
                block(trim, u, 62.91, .25, width, .19, .53, 0x9DA7AC)
            # Recessed lobby doors under a shallow metal canopy.
            if axis == 'X':
                block(trim, 0, 4.17, .35, pitch*3-3.55, .32, 1.47, 0x657079)
                for j in (-1, 0, 1):
                    block(trim, pitch*j, .15, .145, 3.57, 3.96, .21, 0x717B7C)
                    for s in (-1, 1):
                        plane(glass, pitch*j + s*.854, .24, .268, 1.58, 3.04, 0x283A45)
                        block(trim, pitch*j+s*.17, 1.23, .34, .048, 1.12, .11, 0xCEC8AF)
                    plane(glow, pitch*j, 3.55, .27, 3.38, .35, 0x384554)
    objs = [bucket.to_object() for bucket in (stone, trim, glass, glow)]
    print('government-seoul triangles:', sum(len(o.data.polygons) for o in objs))
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT_DIR, 'government-seoul.glb'),
                              export_format='GLB', export_yup=True, export_attributes=True,
                              export_texcoords=False, export_animations=False)


if __name__ == '__main__':
    build()
