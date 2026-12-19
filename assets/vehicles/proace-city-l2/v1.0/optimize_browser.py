# Blender: blender -b --python optimize_browser.py -- /path/to/asset_directory
import bpy,sys
from pathlib import Path
p=Path(sys.argv[sys.argv.index('--')+1]).resolve() if '--' in sys.argv else Path(__file__).parent
bpy.ops.wm.open_mainfile(filepath=str(p/'Proace_City_L2_Editable.blend'))
bpy.context.scene.frame_set(1)
bpy.ops.object.select_all(action='DESELECT')
prefixes=('01_','02_','03_','04_','05_','06_','07_','08_','12_','15_','16_')
exclude=('OuterRoof','Roof_outer_gutter','FrontRoof_header_cap','Slider_outer','Slider_outer_handle','Slider_lower_black','LEFT_rear_door_outer','RIGHT_rear_door_outer','Rear_outer_release','Rear_plate')
for c in bpy.data.collections:
 if not c.name.startswith(prefixes):continue
 for o in c.objects:
    if o.name.startswith(exclude):continue
    o.select_set(True)
    if o.type=='MESH' and len(o.data.polygons)>1600:
        mod=o.modifiers.new('Browser adaptive geometry reduction','DECIMATE');mod.decimate_type='COLLAPSE'
        mod.ratio=.22 if len(o.data.polygons)>10000 else .5
    elif o.type=='CURVE':o.data.bevel_resolution=min(2,o.data.bevel_resolution)
    for mod in o.modifiers:
        if mod.type=='BEVEL':mod.segments=min(2,mod.segments)
bpy.ops.export_scene.gltf(filepath=str(p/'Proace_City_L2_Browser.glb'),export_format='GLB',use_selection=True,export_yup=True,export_apply=True,export_extras=True,export_animations=True)
