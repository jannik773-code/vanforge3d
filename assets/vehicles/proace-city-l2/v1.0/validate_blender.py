import bpy,sys,math,json
from pathlib import Path
p=Path(sys.argv[sys.argv.index('--')+1]);out={}
for f in sorted(p.glob('*.glb')):
 bpy.ops.wm.read_factory_settings(use_empty=True)
 bpy.ops.import_scene.gltf(filepath=str(f))
 obs=bpy.data.objects
 d={}
 for a,b,n in [('DATUM_REAR_FLOOR_CENTER','DATUM_CARGO_FRONT',2.167),('DATUM_WHEEL_CLEAR_LEFT','DATUM_WHEEL_CLEAR_RIGHT',1.229),('DATUM_REAR_AXLE','DATUM_FRONT_AXLE',2.975)]:
    distance=(obs[a].matrix_world.translation-obs[b].matrix_world.translation).length
    assert abs(distance-n)<0.00001
    d[a+' -> '+b]=round(distance,6)
 assert all(obs.get(x) for x in ['DOOR_REAR_LEFT','DOOR_REAR_RIGHT','DOOR_SLIDE_RIGHT'])
 assert len(bpy.data.actions)>=3
 out[f.name]={'Blender_import':'PASS','objects':len(obs),'animations':len(bpy.data.actions),'datum_distances_m':d}
(p/'validation_import.json').write_text(json.dumps(out,indent=2))
print(out)
