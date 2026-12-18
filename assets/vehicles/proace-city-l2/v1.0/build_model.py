# Blender 4.3+; run: blender -b --python build_model.py -- [output_dir]
# All geometry authored from photo references; not a calibrated photogrammetric scan.
import bpy, math, sys, os, json
from mathutils import Vector
from math import sin,cos,pi,sqrt
from pathlib import Path
import numpy as np
OUT=Path(sys.argv[sys.argv.index('--')+1] if '--' in sys.argv else Path(__file__).parent).resolve()
OUT.mkdir(parents=True,exist_ok=True)
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
for c in list(bpy.data.collections):
    if c.name!='Collection': bpy.data.collections.remove(c)
base=bpy.data.collections.get('Collection');base.name='00_PROACE_CITY_L2'
scene=bpy.context.scene
scene.unit_settings.system='METRIC';scene.unit_settings.length_unit='METERS';scene.unit_settings.scale_length=1
def collection(name):
    c=bpy.data.collections.new(name);base.children.link(c);return c
C={k:collection(v) for k,v in {
 'floor':'01_CARGO_FLOOR','left':'02_LEFT_INNER','right':'03_RIGHT_INNER','roof':'04_ROOF_AND_BOWS',
 'rear':'05_REAR_PORTAL','wheel':'06_INNER_WHEEL_HOUSINGS','slide':'07_RIGHT_SLIDING_DOOR',
 'door':'08_REAR_BARN_DOORS','exleft':'09_LEFT_OUTER','exright':'10_RIGHT_OUTER',
 'exterior':'11_OUTER_FRONT_REAR','cab':'12_CABIN','wheels':'13_WHEELS','rack':'14_ROOF_RACK',
 'service':'15_SERVICE_SYSTEMS','reference':'16_REFERENCE_DATUM','preview':'99_PRESENTATION'
}.items()}
def put(o,c):
    for old in list(o.users_collection):old.objects.unlink(o)
    C[c].objects.link(o);return o
def mat(name,rgb,metal=0,rough=.4):
    m=bpy.data.materials.new(name);m.diffuse_color=(*rgb,1);m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*rgb,1);p.inputs['Metallic'].default_value=metal;p.inputs['Roughness'].default_value=rough
    return m
PAINT=mat('01 | OEM white painted steel',(.82,.83,.80),.18,.27)
OUTER=mat('02 | OEM gloss white',(.9,.91,.89),.16,.22)
SEAM=mat('03 | deep seam / cavity',(.055,.058,.06),.1,.68)
RUBBER=mat('04 | seals and tyres',(.026,.029,.031),0,.76)
PLASTIC=mat('05 | black textured ABS',(.052,.059,.067),0,.45)
GREY=mat('06 | graphite woven fabric',(.12,.13,.145),0,.91)
FABRIC=mat('07 | seat insert',(.235,.247,.25),0,.88)
GLASS=mat('08 | tinted glazing',(.115,.23,.3),.45,.17)
CHROME=mat('09 | zinc and bright metal',(.55,.57,.60),.77,.23)
STEEL=mat('10 | black steel',(.095,.106,.12),.5,.4)
RED=mat('11 | red lens',(.42,.027,.035),.18,.25)
CLEAR=mat('12 | clear headlamp reflector',(.62,.70,.74),.5,.19)
YELLOW=mat('13 | yellow electrical clip',(.83,.58,.045),0,.45)
LIGHT=mat('14 | courtesy lamp',(.96,.91,.73),.1,.24)
TRIM=mat('15 | cabin headlining',(.50,.50,.46),0,.72)
BLUE=mat('16 | display black blue',(.026,.048,.065),.4,.15)
def mesh(name,verts,faces,m,c,smooth=True):
    me=bpy.data.meshes.new(name+'_mesh');me.from_pydata(verts,[],faces);me.update()
    o=bpy.data.objects.new(name,me);C[c].objects.link(o)
    if m:o.data.materials.append(m)
    if smooth:
        for p in me.polygons:p.use_smooth=True
    return o
def box(name,loc,dimensions,m,c,bev=.008,rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc);o=bpy.context.object;o.name=name;o.dimensions=dimensions
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);put(o,c);o.data.materials.append(m)
    if rot:o.rotation_euler=rot
    if bev:
        b=o.modifiers.new('Soft formed edge','BEVEL');b.width=bev;b.segments=3
        n=o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
    return o
def tube(name,points,r,m,c,closed=False,res=3):
    cu=bpy.data.curves.new(name+'_curve','CURVE');cu.dimensions='3D';cu.resolution_u=1;cu.bevel_depth=r;cu.bevel_resolution=res
    sp=cu.splines.new('POLY');sp.points.add(len(points)-1)
    for p,v in zip(sp.points,points):p.co=(*v,1)
    sp.use_cyclic_u=closed;cu.use_fill_caps=True
    o=bpy.data.objects.new(name,cu);C[c].objects.link(o);o.data.materials.append(m);return o
def cyl(name,loc,r,depth,m,c,axis='Z',verts=32):
    rot={'X':(0,pi/2,0),'Y':(pi/2,0,0),'Z':(0,0,0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts,radius=r,depth=depth,location=loc,rotation=rot);o=bpy.context.object;o.name=name;put(o,c);o.data.materials.append(m)
    for p in o.data.polygons:p.use_smooth=len(p.vertices)==4
    b=o.modifiers.new('Edge break','BEVEL');b.width=min(.003,depth/4);b.segments=2
    return o
def ell(name,loc,scale,m,c):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24,ring_count=12,location=loc);o=bpy.context.object;o.name=name;put(o,c);o.scale=scale;o.data.materials.append(m)
    for p in o.data.polygons:p.use_smooth=True
    return o
def torus(name,loc,major,minor,m,c,axis='Z'):
    rot={'X':(0,pi/2,0),'Y':(pi/2,0,0),'Z':(0,0,0)}[axis]
    bpy.ops.mesh.primitive_torus_add(major_segments=40,minor_segments=10,location=loc,rotation=rot,major_radius=major,minor_radius=minor);o=bpy.context.object;o.name=name;put(o,c);o.data.materials.append(m)
    for p in o.data.polygons:p.use_smooth=True
    return o
def solid(o,t=.003):
    mod=o.modifiers.new('Sheet thickness','SOLIDIFY');mod.thickness=t;return o
def grid(name,nu,nv,fn,m,c,skip=None,thick=0):
    v=[fn(i/nu,j/nv) for j in range(nv+1) for i in range(nu+1)]
    f=[]
    for j in range(nv):
      for i in range(nu):
        if skip and skip((i+.5)/nu,(j+.5)/nv):continue
        n=j*(nu+1)+i;f.append((n,n+1,n+nu+2,n+nu+1))
    o=mesh(name,v,f,m,c)
    if thick:solid(o,thick)
    return o
def interp(z,pts):return float(np.interp(z,[p[0] for p in pts],[p[1] for p in pts]))
def clamp(x):return max(0,min(1,x))
def smooth01(x):x=clamp(x);return x*x*(3-2*x)
def rounded_field(y,z,cy,cz,ry,rz,power=5,edge=.13):
    d=(abs((y-cy)/ry)**power+abs((z-cz)/rz)**power)**(1/power)
    return smooth01((1-d)/edge)
def ridge(v,pitch,width):
    a=abs((v+pitch/2)%pitch-pitch/2);return .5+.5*cos(pi*a/width) if a<width else 0
def outline(yz,side,xfn):return [(side*xfn(y,z),y,z) for y,z in yz]
# Coordinates: floor top reference z=0; +Y front; +X vehicle right.
# rear bumper -0.12; nose 4.633; rear axle 0.766; front 3.741; ground -0.585
AXR=.766;AXF=3.741;L=2.167
# Continuous ribbed floor, longitudinal corrugations segmented into stamped sections.
def floor_half(y):return interp(y,[(0,.635),(.09,.718),(.35,.746),(1.2,.746),(1.33,.758),(1.96,.735),(2.167,.69)])
def fheight(x,y):
    # high crowns at datum, channels down approximately 9 mm
    batch=0
    for a,b,off in [(0.025,1.05,0),(1.11,1.34,.038),(1.40,2.13,0)]:
        env=smooth01((y-a)/.045)*smooth01((b-y)/.045)
        batch=max(batch,env*ridge(x+off,.092,.032))
    return -.010+.010*batch
floor=grid('CargoFloor_PressedCorrugations',206,216,lambda u,v:((2*u-1)*floor_half(v*L),v*L,fheight((2*u-1)*floor_half(v*L),v*L)),PAINT,'floor',thick=.0025)
floor['role']='cargo_floor_collision_reference'
for y in (1.072,1.365):
    tube('Factory_panel_join', [(-floor_half(y)+i*(2*floor_half(y))/60,y,-.002) for i in range(61)],.0015,SEAM,'floor')
for s in (-1,1):
    for j,y in enumerate((.20,1.16,2.07)):
        x=s*(.57 if y<1.3 else .65)
        box('TieDown_recess_pad_%s_%s'%(s,j),(x,y,.001),(.076,.060,.009),PAINT,'floor',.008)
        pts=[(x+.027*cos(a*2*pi/36),y+.020*sin(a*2*pi/36),.012+.006*sin(a*2*pi/36)) for a in range(36)]
        tube('TieDown_D_ring_%s_%s'%(s,j),pts,.0045,CHROME,'floor',True)
box('Rear_sill_pressing',(0,-.013,-.012),(1.33,.09,.04),PAINT,'rear',.012)
box('Rear_striker',(0,-.03,.008),(.09,.045,.02),STEEL,'rear',.006)
# Side inner deep reliefs and cut-outs. Continuous surfaces, not floating flat planars.
# side-specific and height-dependent cross section.
def wallbase(y,z):
    return interp(z,[(0,.737),(.09,.765),(.30,.761),(.52,.744),(.65,.756),(.86,.759),(1.04,.723),(1.14,.682),(1.20,.625)])- .045*smooth01((.13-y)/.13) - .015*smooth01((y-1.95)/.22)
def wall_x(side,y,z,kind):
    x=wallbase(y,z)
    if kind=='rear':
        # large stamped upper panel, wider at lower shoulder; split by narrow vertical stiffener
        cy=.68;cz=.79
        field=rounded_field(y,z,cy,cz,.51,.245,4,.21)
        x+=.053*field
        x-=.021*rounded_field(y,z,.72,.79,.026,.232,5,.25)
        # horizontal sill section inclines inward; lower structural swages
        x-=.018*rounded_field(y,z,.69,.495,.56,.052,6,.45)
        for i in range(4):
            center=.44+i*.14
            lean=(z-.32)*(.25 if i<2 else -.17)
            x-=.013*rounded_field(y+lean,z,center,.32,.035,.16,4,.40)
        # pillar position
        x-=.04*rounded_field(y,z,1.255,.6,.078,.52,6,.45)
    else:
        x+=.060*rounded_field(y,z,1.74,.81,.355,.265,5,.21)
        x-=.027*rounded_field(y,z,1.76,.81,.022,.253,5,.3)
        x-=.019*rounded_field(y,z,1.75,.48,.40,.047,5,.4)
        x+=.031*rounded_field(y,z,1.76,.16,.34,.12,6,.35)
    return x
def holes_in_panel(y,z,kind,side):
    if kind=='rear':
        holes=[(.20,.29,.085,.09,4),(1.18,.269,.070,.087,4)]
        if side<0:holes.append((.19,.47,.095,.075,4))
    else: holes=[(1.55,.33,.083,.086,5),(1.92,.33,.084,.085,5)]
    return any((abs((y-c)/r)**p+abs((z-d)/h)**p)<1 for c,d,r,h,p in holes)
def inner_wall(side,a,b,kind,c):
    n='Left' if side<0 else 'Right'
    def P(u,v):
        y=a+(b-a)*u;z=.018+v*1.157
        return (side*wall_x(side,y,z,kind),y,z)
    o=grid(n+'_'+kind+'_sculpted_inner_pressing',max(42,int((b-a)*100)),112,P,PAINT,c,lambda u,v:holes_in_panel(a+(b-a)*u,.018+v*1.157,kind,side),.0025)
    o['role']='cargo_boundary';o['geometry_confidence']='visual_estimate'
    # repeated actual dark stamped mounting apertures of varying shapes
    for i,y in enumerate(np.linspace(a+.06,b-.06,10)):
        for j,z in enumerate([.09,.45,1.095]):
            x=side*(wall_x(side,y,z,kind)-.002)
            if (i+j)%3==0:box(f'{n}_{kind}_mount_slot_{i}_{j}',(x,y,z),(.004,.023,.014),SEAM,c,.002)
            else:cyl(f'{n}_{kind}_mount_hole_{i}_{j}',(x,y,z),.006 if j!=2 else .009,.003,SEAM,c,'X',16)
    return o
inner_wall(-1,.06,1.32,'rear','left');inner_wall(-1,1.32,2.18,'front','left')
inner_wall(1,.06,1.32,'rear','right')
# Rear wheel housings as curved rib-stamped toroidal-like protrusions; inner max x exactly .6145.
def archpoint(side,u,v):
    # u moves longitudinally around wheel arch; v moves from outer shoulder to inner lip
    a=pi*u; y=AXR+.398*cos(a); z=.326*sin(a)**.92
    # at edge, broad flat-ish center region rather than a hemisphere
    x=.765-(.765-.6145)*sin(v*pi/2)**.80
    y=AXR+(y-AXR)*(1-.11*sin(v*pi/2))
    z*=1-.09*sin(v*pi/2)
    f=.0042*ridge(y-AXR,.075,.016)*sin(a)**.35
    x-=f*(sin(v*pi/2)**6);z+=f*(1-sin(v*pi/2)**4)
    x=max(.6145,x)
    return (side*x,y,z)
for s in (-1,1):
    n='Left' if s<0 else 'Right'
    grid(n+'_wheelhouse_curved_stamped_shell',120,30,lambda u,v:archpoint(s,u,v),PAINT,'wheel',thick=.004)
    # close the inboard arc with a shaped vertical skin
    grid(n+'_wheelhouse_inner_face',120,24,lambda u,v:(archpoint(s,u,1)[0],archpoint(s,u,1)[1],archpoint(s,u,1)[2]*v),PAINT,'wheel',thick=.003)
    tube(n+'_wheelhouse_lower_seam',[(s*.615,AXR+.355*(-1+2*i/50),.006) for i in range(51)],.0035,PAINT,'wheel')
# Roof inner and transverse beams with curved profile.
def roof_z(x):return 1.255-.105*(abs(x)/.72)**3.0
def roof_height(x,y):return roof_z(x)-.0065*ridge(x,.118,.023)*smooth01(y/.05)*smooth01((2.21-y)/.05)
grid('CargoRoof_longitudinal_stamped_channels',160,70,lambda u,v:((u*2-1)*.72,.02+v*2.18,roof_height((u*2-1)*.72,.02+v*2.18)),PAINT,'roof',thick=.003)
for j,y in enumerate((.045,1.17,2.13)):
    # roof bow broad center, curved dropped ends and rolled edges
    def P(u,v):
        x=(2*u-1)*.704; yy=y+(v-.5)*(.108 if j==1 else .095)
        z=roof_z(x)-.028-.034*smooth01(abs(x)/.70)**3+.009*cos(2*pi*v)
        return x,yy,z
    grid('CrossBow_%02d_formed_hat_section'%j,92,16,P,PAINT,'roof',thick=.006)
    for x in (-.20,.20):
        cyl('RoofBow_%02d_access_hole'%j,(x,y-.025,roof_z(x)-.061),.018,.003,SEAM,'roof','Z',24)
for s in (-1,1):
    # continuous roof-side channel with slight flanges
    for j in range(3):
        points=[(s*(.680+.024*j),.045+2.10*i/50,1.135-.017*j) for i in range(51)]
        tube('RoofSideRail_%s_%s'%(s,j),points,.016 if j==0 else .009,PAINT,'roof')
    for i,y in enumerate(np.linspace(.11,2.08,21)):
        x=s*.682
        if i%3==0:box('Rail_rectangular_service_slot',(x,y,1.121),(.006,.026,.015),SEAM,'roof',.002)
        else:cyl('Rail_round_service_aperture',(x,y,1.12),.007,.004,SEAM,'roof','X',16)
# Rear aperture: lower clear width 1241; upper clear width approx 1087; tallest point 1196.
def rear_ring(rx,top,bottom,cy=0,corner=.12,n=96):
    # superellipse-ish rounded four corners with tapered upper part
    pts=[]
    for i in range(n):
        a=2*pi*i/n; xx=math.copysign(abs(cos(a))**.35,cos(a));zz=math.copysign(abs(sin(a))**.35,sin(a))
        z=(top+bottom)/2+(top-bottom)/2*zz
        taper=1-.124*smooth01((z-.50)/.68)
        pts.append((rx*xx*taper,cy,z))
    return pts
inner=rear_ring(.6205,1.196,.012,-.018)
middle=rear_ring(.675,1.245,-.04,-.026)
outer=rear_ring(.86,1.262,-.23,-.04)
v=inner+middle+outer;f=[]
for k in range(2):
 for i in range(96):f.append((96*k+i,96*k+(i+1)%96,96*(k+1)+(i+1)%96,96*(k+1)+i))
solid(mesh('RearPortal_contoured_pressed_frame',v,f,PAINT,'rear'),.005)
tube('RearPortal_continuous_rubber_seal',inner,.012,RUBBER,'rear',True)
for s in (-1,1):
    for z in np.linspace(.16,1.08,9):
        x=s*(.665-.07*smooth01(z))
        cyl('RearPillar_access_hole',(x,-.034,z),.007,.005,SEAM,'rear','Y',16)
    for j,z in enumerate((.3,.96)):box('Rear_hinge_body_mount_%s_%s'%(s,j),(s*.672,-.06,z),(.062,.066,.055),PAINT,'rear',.012)
# Doorway on vehicle right (no left sliding door). 
for y in (1.33,2.15):
    pts=[(.727-.052*smooth01(z),y+.04*smooth01(z),z) for z in np.linspace(.025,1.13,32)]
    tube('RightSlider_pillar_%s'%y,pts,.042,PAINT,'right',res=4)
    tube('RightSlider_seal_%s'%y,[(x-.025,yy,zz) for x,yy,zz in pts],.009,RUBBER,'right')
for side in (-1,1):
    # forward B pillar open through to driver area
    pts=[(side*interp(z,[(0,.735),(.4,.768),(.93,.737),(1.18,.65)]),2.18+.055*smooth01(z),z) for z in np.linspace(0,1.18,33)]
    tube('B_pillar_%s'%side,pts,.046,PAINT,'cab',res=4)
box('Slider_inset_step',(.785,1.754,-.065),(.20,.745,.075),PAINT,'right',.018)
box('Slider_bottom_track',(.824,1.75,-.10),(.036,.83,.025),STEEL,'right',.005)
box('Slider_top_track',(.727,1.75,1.129),(.04,.82,.025),STEEL,'right',.005)
# Body outer side. Each section has sculpted waist, wheel cutout and recessed belt panel.
def outx(y,z):
    bx=interp(z,[(-.33,.81),(-.24,.875),(.03,.905),(.32,.924),(.56,.903),(.81,.875),(1.03,.843),(1.18,.77),(1.268,.60)])
    bx-=.035*smooth01((.17-y)/.17)
    bx-=.018*smooth01((y-3.1)/.85)
    return bx
def arch_open(y,z,ax):
    return ((y-ax)/.372)**2+((z+.27)/.385)**2<1 and z<.12
def exterior_side(side,a,b,c,name):
    def pp(u,v):
        y=a+(b-a)*u;z=-.31+1.50*v
        x=outx(y,z)-.014*rounded_field(y,z,(a+b)/2,.83,(b-a)*.44,.26,5,.23)
        x-=.009*rounded_field(y,z,(a+b)/2,.11,(b-a)*.44,.11,6,.35)
        return side*x,y,z
    return grid(name,max(50,int((b-a)*85)),100,pp,OUTER,c,lambda u,v:arch_open(a+(b-a)*u,-.31+1.50*v,AXR),.004)
exterior_side(-1,.01,2.18,'exleft','Left_outer_quarter_and_side')
exterior_side(1,.01,1.325,'exright','Right_outer_rear_quarter')
for s in (-1,1):
    c='exleft' if s<0 else 'exright';a0=.0
    pts=[(s*outx(AXR+.389*cos(a),-.27+.389*sin(a)),AXR+.389*cos(a),-.27+.389*sin(a)) for a in np.linspace(0,pi,65)]
    tube('Rear_arch_rolled_outer_lip_%s'%s,pts,.009,OUTER,c)
    if s==1:
        box('Outer_sliding_track',(.897,.86,.585),(.018,.85,.025),STEEL,c,.005)
    else:box('Fuel_filler_door',(-.911,.80,.373),(.016,.17,.13),OUTER,c,.027)
# roof outer shell, seam along shoulder
grid('OuterRoof_curved_vehicle_shell',100,90,lambda u,v:((u*2-1)*.79,.01+v*2.75,1.267-.14*abs(2*u-1)**3-.026*ridge((u*2-1)*.79,.118,.022)*.15),OUTER,'roof',thick=.004)
for s in (-1,1):
    tube('Roof_outer_gutter_%s'%s,[(s*.782,y,1.127) for y in np.linspace(.04,2.66,64)],.009,OUTER,'roof')
# Separate sliding door asset (local pivot at forward lower corner of door).
def parent_group(name,items,pivot,col):
    empty=bpy.data.objects.new(name,None);C[col].objects.link(empty);empty.location=pivot;empty.empty_display_size=.07
    bpy.context.view_layer.update()
    for o in items:
        w=o.matrix_world.copy();o.parent=empty;o.matrix_world=w
    bpy.context.view_layer.update();return empty
slidepre=set(C['slide'].objects)
inner_wall(1,1.345,2.145,'front','slide')
exterior_side(1,1.345,2.165,'slide','Slider_outer_pressed_panel')
for y in (1.348,2.15):
    tube('Slider_door_edge_seal',[(.737,y,z) for z in np.linspace(.03,1.143,44)],.009,RUBBER,'slide')
box('Slider_lower_black_impact_moulding',(.915,1.755,-.045),(.032,.72,.135),PLASTIC,'slide',.04)
box('Slider_outer_handle',(.925,2.015,.42),(.038,.16,.036),PLASTIC,'slide',.015)
box('Slider_lower_service_cover',( .728,1.77,.18),(.021,.47,.235),TRIM,'slide',.035)
box('Slider_latch_module',(.705,2.105,.40),(.05,.037,.075),STEEL,'slide',.007)
slider=parent_group('DOOR_SLIDE_RIGHT',list(set(C['slide'].objects)-slidepre),(.81,2.16,.02),'slide')
slider['travel']='approximate: +X 0.105m then -Y 0.78m'
# Rear doors are independent asymmetric curved pressings with true geometry recesses.
def rear_door(side,x0,x1):
    prev=set(C['door'].objects); n='LEFT' if side<0 else 'RIGHT';cx=(x0+x1)/2;rw=(x1-x0)/2;cz=.82
    def tapered(u,z):
        x=x0+(x1-x0)*u
        if side<0:x+=.075*smooth01((z-.63)/.55)*(1-u)
        else:x-=.075*smooth01((z-.63)/.55)*u
        return x
    def ip(u,v):
        z=-.205+1.45*v;x=tapered(u,z)
        rim=rounded_field(x,z,cx,cz,rw*.79,.35,5,.19)
        return x,-.065-.035*rim-.012*rounded_field(x,z,cx,.27,rw*.83,.23,5,.22),z
    grid(n+'_rear_door_inner_pressed_steel',76,106,ip,PAINT,'door',thick=.004)
    def op(u,v):
        z=-.205+1.45*v;x=tapered(u,z)
        return x,-.116-.020*(1-(abs(x)/.85)**2)+.012*rounded_field(x,z,cx,.86,rw*.83,.35,6,.25),z
    grid(n+'_rear_door_outer_white_skin',76,100,op,OUTER,'door',thick=.003)
    # lower dark trim insert contoured plate and edge
    box(n+'_rear_door_lower_ABS_trim',(cx,-.033,.178),(rw*1.55,.035,.34),PLASTIC,'door',.065)
    box(n+'_rear_door_inner_release',(cx+.09*(-side),-.009,.24),(.105,.026,.035),STEEL,'door',.012)
    for zz in (.27,.95):
        box(n+'_door_hinge',(side*.705,-.052,zz),(.075,.063,.065),PAINT,'door',.016)
        cyl(n+'_door_hinge_pin',(side*.705,-.052,zz),.010,.084,CHROME,'door')
    xedge=x0 if side>0 else x1
    tube(n+'_rear_door_seam',[(xedge,-.097,z) for z in np.linspace(-.19,1.23,60)],.006,RUBBER,'door')
    if side<0:
        box('Rear_outer_release_handle',(cx+.13,-.154,.47),(.19,.035,.046),PLASTIC,'door',.017)
        box('Rear_plate_recess',(cx+.02,-.149,.025),(.37,.012,.16),PLASTIC,'door',.025)
        box('Rear_plate_blank',(cx+.02,-.161,.025),(.30,.010,.10),TRIM,'door',.008)
    obj=parent_group('DOOR_REAR_'+n,list(set(C['door'].objects)-prev),(side*.706,-.047,.25),'door')
    obj['open_angle_deg']= -95 if side<0 else 95
    return obj
dleft=rear_door(-1,-.705,.105);dright=rear_door(1,.111,.705)
# rear bumper / lamps, exterior outer corners
box('Rear_black_wraparound_bumper',(0,-.083,-.225),(1.79,.185,.205),PLASTIC,'exterior',.06)
for s in (-1,1):
    x=s*.795
    box('Tail_lamp_red_upper_%s'%s,(x,-.060,.58),(.112,.13,.21),RED,'exterior',.038)
    box('Tail_lamp_reverse_%s'%s,(x,-.062,.43),(.109,.13,.082),CLEAR,'exterior',.027)
    box('Tail_lamp_red_lower_%s'%s,(x,-.06,.32),(.109,.13,.125),RED,'exterior',.025)
    box('Rear_corner_wrap_%s'%s,(s*.842,.085,.075),(.095,.18,.39),OUTER,'exterior',.045)
box('High_mounted_brake_lamp',(-.12,-.14,1.19),(.24,.035,.055),RED,'exterior',.019)
# Cabin front body sides: window outline from tapering windshield, doors, fenders.
def cabin_top(y):return interp(y,[(2.15,1.19),(2.75,1.19),(3.00,1.13),(3.32,.93),(3.66,.72),(3.92,.65)])
def cab_x(y,z):return outx(y,z)-.035*smooth01((y-3.45)/.45)
def fender_top(u):return .68-.135*u
def fender_x(u,v):
    # broad fender shoulder, blending into the hood flange at the top
    return (.907-.10*smooth01(u))*(1-smooth01((v-.52)/.48))+(.825-.06*u)*smooth01((v-.52)/.48)
def fender_y(u,v):return 3.60+(.91-.035*v)*u
for s in (-1,1):
 c='exleft' if s<0 else 'exright'
 # side door bottom curved outer skin with front wheel clearance
 def p(u,v):
    y=2.183+1.42*u;z=-.31+v*(.88-.105*u)
    return s*(cab_x(y,z)-.012*rounded_field(y,z,2.86,.13,.68,.14,5,.3)),y,z
 grid(('Left' if s<0 else 'Right')+'_CabDoor_lower_exterior',112,65,p,OUTER,c,lambda u,v:arch_open(2.183+1.42*u,-.31+v*(.88-.105*u),AXF),.004)
 # forward fender skin under hood
 grid('Front_fender_%s'%s,60,54,lambda u,v:(s*fender_x(u,v),fender_y(u,v),-.31+(fender_top(u)+.31)*v),OUTER,c,lambda u,v:arch_open(fender_y(u,v),-.31+(fender_top(u)+.31)*v,AXF),.004)
 # glazing follows beltline and falling top edge
 def glass_p(u,v):
    y=2.235+1.36*u; lo=.57-.105*u;hi=cabin_top(y)-.065
    z=lo+(hi-lo)*v;x=s*(cab_x(y,z)+.001)
    return x,y,z
 grid('CabSideGlazing_%s'%s,58,27,glass_p,GLASS,c,thick=.004)
 for edge in [0,1]:
    tube('Cab_window_edge_%s'%s,[glass_p(i/60,edge) for i in range(61)],.021,RUBBER,c)
    tube('Cab_window_upright_%s'%s,[glass_p(edge,i/30) for i in range(31)],.024,RUBBER,c)
 # A-pillar is a ribbon connecting the windscreen and side glass, rather than a round tube.
 def ap(u,v):
    y1=3.69-.86*v;z1=.665+.503*v;x1=.73-.12*v
    y2=3.60-.765*v;z2=.65+.49*v;x2=.855-.065*v
    return (s*(x1*(1-u)+x2*u+.012*sin(pi*u)),y1*(1-u)+y2*u,z1*(1-u)+z2*u+.010*sin(pi*u))
 grid('A_pillar_formed_skin_%s'%s,16,55,ap,OUTER,c,thick=.008)
 box('CabDoor_side_impact_moulding_%s'%s,(s*.914,2.82,-.055),(.034,.99,.14),PLASTIC,c,.041)
 box('CabDoor_handle_%s'%s,(s*.916,2.37,.367),(.04,.17,.037),PLASTIC,c,.016)
 tube('Front_arch_lip_%s'%s,[(s*cab_x(AXF+.386*cos(a),-.27+.386*sin(a)),AXF+.386*cos(a),-.27+.386*sin(a)) for a in np.linspace(0,pi,65)],.011,OUTER,c)
 box('Mirror_support_%s'%s,(s*.925,3.36,.62),(.21,.105,.065),PLASTIC,'exterior',.025)
 box('Mirror_shell_%s'%s,(s*1.015,3.34,.69),(.103,.225,.21),PLASTIC,'exterior',.045)
 box('Mirror_reflective_%s'%s,(s*1.015,3.23,.69),(.08,.013,.16),CHROME,'exterior',.032)
# Hood, windshield and front fascia 3D surfaces 
def windshield(u,v):
    x=(2*u-1)*(.73-.12*v)
    z=.665+.503*v+.023*(1-(2*u-1)**2)
    y=3.69-.86*v+.035*(1-(2*u-1)**2)
    return x,y,z
grid('Windshield_curved_tinted',76,40,windshield,GLASS,'exterior',thick=.005)
for a in (0,1):
 tube('Windshield_horizontal_seal',[windshield(i/70,a) for i in range(71)],.018,RUBBER,'exterior')
 tube('Windshield_side_seal',[windshield(a,i/45) for i in range(46)],.024,RUBBER,'exterior')
grid('FrontRoof_header_cap',80,30,lambda u,v:((2*u-1)*(.79-.18*v),2.75+.08*v+.035*v*(1-(2*u-1)**2),(1.267-.14*abs(2*u-1)**3)*(1-v)+(1.168+.023*(1-(2*u-1)**2))*v),OUTER,'roof',thick=.004)
grid('Hood_arched_bonnet',92,65,lambda u,v:((2*u-1)*(.825-.06*v),3.60+(.99-.115*abs(2*u-1)**3)*v+.055*(1-v),.68-.135*v+.04*(1-(2*u-1)**2)),OUTER,'exterior',thick=.004)
grid('Front_fascia_curved',96,60,lambda u,v:((2*u-1)*(.81-.045*smooth01(v)),4.59-.115*abs(2*u-1)**3+.023*sin(pi*v),-.24+(.785+.04*(1-(2*u-1)**2))*v),OUTER,'exterior',thick=.005)
box('Front_black_lower_bumper',(0,4.52,-.22),(1.67,.224,.24),PLASTIC,'exterior',.08)
box('Front_lower_grille',(0,4.624,-.09),(.99,.019,.19),RUBBER,'exterior',.024)
for z in np.linspace(-.16,-.02,6):box('Front_grille_horizontal_slats',(0,4.641,z),(.94,.018,.009),STEEL,'exterior',.003)
box('Front_upper_grille',(0,4.59,.377),(1.0,.04,.12),RUBBER,'exterior',.025)
for s in (-1,1):
 box('Headlamp_clear_lens_%s'%s,(s*.625,4.547,.421),(.285,.069,.14),CLEAR,'exterior',.040,rot=(0,0,-s*.19))
 ell('Headlamp_reflective_bowl_%s'%s,(s*.625,4.584,.421),(.075,.012,.050),CHROME,'exterior')
 box('Foglamp_pod_%s'%s,(s*.65,4.565,-.04),(.29,.09,.18),PLASTIC,'exterior',.042)
 ell('Foglight_%s'%s,(s*.65,4.62,-.043),(.076,.02,.041),CLEAR,'exterior')
# distinctive badge represented by oval metallic geometry, no texture
tube('Front_badge_oval',[(.083*cos(a),4.645,.382+.054*sin(a)) for a in np.linspace(0,2*pi,44,endpoint=False)],.008,CHROME,'exterior',True)
box('Front_blank_plate',(0,4.647,.085),(.36,.012,.105),TRIM,'exterior',.01)
# tyres, hubs, steel wheel ventilation and concentric formed rim profiles.
for s in (-1,1):
 for j,y in enumerate((AXR,AXF)):
    x=s*.798;z=-.267
    # Revolved tire profile in plane radial to axle
    prof=[(-.092,.225),(-.103,.27),(-.091,.299),(-.067,.318),(.067,.318),(.091,.299),(.103,.27),(.092,.225)]
    def wheel_profile(name,prof,m):
        vv=[];ff=[];N=96
        for offset,r in prof:
            for a in np.linspace(0,2*pi,N,endpoint=False):vv.append((x+offset,y+r*cos(a),z+r*sin(a)))
        for k in range(len(prof)):
            for i in range(N):ff.append((k*N+i,k*N+(i+1)%N,((k+1)%len(prof))*N+(i+1)%N,((k+1)%len(prof))*N+i))
        return mesh(name,vv,ff,m,'wheels')
    wheel_profile(f'Tire_{s}_{j}',prof,RUBBER)
    wheel_profile(f'Rim_{s}_{j}',[(-.075,.20),(-.075,.225),(.075,.225),(.075,.20)],STEEL)
    face_x=x+s*.078
    cyl(f'Rim_face_{s}_{j}',(face_x,y,z),.195,.021,STEEL,'wheels','X',64)
    torus(f'Rim_rolled_lip_{s}_{j}',(face_x+s*.013,y,z),.203,.012,STEEL,'wheels','X')
    cyl('Hub',(face_x+s*.021,y,z),.073,.025,STEEL,'wheels','X')
    for i in range(10):
        a=2*pi*i/10;cyl('Steel_rim_vent',(face_x+s*.012,y+.153*cos(a),z+.153*sin(a)),.024,.006,RUBBER,'wheels','X',18)
    for i in range(5):
        a=2*pi*i/5;cyl('Wheel_lug',(face_x+s*.038,y+.052*cos(a),z+.052*sin(a)),.012,.012,CHROME,'wheels','X',8)
    # three longitudinal tire grooves
    for off in (-.048,0,.048):
        torus('Tire_tread_groove',(x+off,y,z),.317,.0027,SEAM,'wheels','X')
# Cabin stepped footwell and upholstery, open transition without partition.
box('Cab_floor_footwell',(0,2.89,-.184),(1.52,1.38,.075),PLASTIC,'cab',.035)
box('Cab_floor_rear_step',(0,2.226,-.08),(1.35,.17,.15),PAINT,'cab',.02)
def seat(name,x,y,width,fold=False):
    box(name+'_runners',(x,y,-.10),(width*.83,.53,.085),STEEL,'cab',.015)
    box(name+'_base',(x,y,.027),(width*.94,.48,.19),PLASTIC,'cab',.045)
    box(name+'_cushion',(x,y+.045,.18),(width,.50,.16),GREY,'cab',.07,rot=(.055,0,0))
    box(name+'_cushion_insert',(x,y+.053,.26),(width*.64,.38,.018),FABRIC,'cab',.008)
    if not fold:
        box(name+'_seatback',(x,y-.19,.49),(width,.15,.57),GREY,'cab',.065,rot=(-.10,0,0))
        box(name+'_rear_moulded_shell',(x,y-.276,.49),(width*.87,.035,.47),PLASTIC,'cab',.04,rot=(-.10,0,0))
        for dx in (-.075,.075):cyl(name+'_headrest_rod',(x+dx,y-.22,.82),.009,.12,CHROME,'cab')
        box(name+'_headrest',(x,y-.225,.90),(width*.60,.16,.205),GREY,'cab',.06)
        box(name+'_front_insert',(x,y-.097,.50),(width*.70,.026,.43),FABRIC,'cab',.038,rot=(-.10,0,0))
    else:
        box(name+'_folded_backrest',(x,y+.03,.337),(width,.49,.14),GREY,'cab',.045)
        box(name+'_tray',(x,y+.025,.418),(width*.86,.40,.023),PLASTIC,'cab',.025)
seat('Driver',-.39,2.47,.49);seat('Passenger_outer',.485,2.47,.43);seat('Passenger_middle_folded',.09,2.47,.337,True)
# dashboard shape and visual details
box('Dashboard_upper_contour',(0,3.39,.53),(1.51,.49,.25),PLASTIC,'cab',.105,rot=(-.09,0,0))
box('Dashboard_lower_glovebox',(.43,3.31,.33),(.62,.29,.26),PLASTIC,'cab',.051)
box('Instrument_cluster_hood',(-.39,3.13,.62),(.40,.16,.16),PLASTIC,'cab',.062)
box('Instrument_cluster_dark_glass',(-.39,3.04,.608),(.30,.026,.105),BLUE,'cab',.023)
for x in (-.46,-.32):torus('Gauge_bezel',(x,3.015,.60),.035,.004,CHROME,'cab','Y')
# tilted steering wheel; spokes and hub
ctr=(-.39,2.99,.535)
tube('Steering_wheel_rim',[(ctr[0]+.167*cos(a),ctr[1]+.057*sin(a),ctr[2]+.16*sin(a)) for a in np.linspace(0,2*pi,80,endpoint=False)],.017,PLASTIC,'cab',True)
ell('Steering_hub',ctr,(.083,.037,.075),PLASTIC,'cab')
for a in (0,pi,1.5*pi):
 tube('Steering_wheel_spoke',[ctr,(ctr[0]+.146*cos(a),ctr[1]+.052*sin(a),ctr[2]+.148*sin(a))],.018,PLASTIC,'cab')
box('Infotainment_screen_bezel',(.038,3.198,.724),(.288,.055,.195),PLASTIC,'cab',.014,rot=(-.12,0,0))
box('Infotainment_screen_glass',(.038,3.165,.724),(.264,.010,.169),BLUE,'cab',.007,rot=(-.12,0,0))
for x in (-.11,.16,.62,-.68):
 box('Dashboard_airvent',(x,3.137,.493),(.128,.049,.075),RUBBER,'cab',.012)
 for z in (.474,.493,.512):box('Airvent_louver',(x,3.105,z),(.103,.012,.007),STEEL,'cab',.002)
for x in (-.09,.10):cyl('HVAC_control_dial',(x,3.075,.415),.028,.018,PLASTIC,'cab','Y')
box('Gearlever_podium',(.039,3.04,.255),(.32,.32,.14),PLASTIC,'cab',.065)
tube('Gearstick',[(.035,3.01,.31),(.035,2.98,.40),(.04,2.98,.44)],.015,STEEL,'cab')
ell('Gear_knob',(.04,2.98,.445),(.035,.035,.044),PLASTIC,'cab')
for s in (-1,1):
 box('Cabin_door_trim_%s'%s,(s*.781,2.93,.19),(.15,.83,.48),PLASTIC,'cab',.064)
 box('Cabin_armrest_%s'%s,(s*.688,2.91,.37),(.15,.43,.075),PLASTIC,'cab',.025)
# headliner / overhead storage shelf, curved lower edge and recess
grid('Cab_headliner_contour',72,30,lambda u,v:((2*u-1)*.708,2.18+.68*v,1.119-.068*(abs(2*u-1)**3)-.045*v),TRIM,'cab',thick=.018)
box('Cab_overhead_package_shelf',(0,2.40,1.065),(1.32,.35,.105),TRIM,'cab',.05)
box('Overhead_shelf_dark_recess',(0,2.241,1.07),(1.16,.032,.055),SEAM,'cab',.021)
box('Rearview_camera_monitor',(0,2.98,.99),(.15,.047,.115),PLASTIC,'cab',.009)
# Service electrical harnesses and vents from the interior reference photos
for s in (-1,1):
 n='Left' if s<0 else 'Right'
 pts=[(s*(wall_x(s,y,z,'rear')-.016),y,z) for y,z in [( .105,.405),(.225,.37),(.36,.30),(.47,.32),(.62,.345),(.76,.365),(.88,.345),(1.0,.285),(1.15,.18),(1.29,.115)]]
 tube(n+'_factory_wiring_loom',pts,.009,RUBBER,'service',res=4)
 for i,(x,y,z) in enumerate(pts[1:-1]):box(n+'_loom_clip_%s'%i,(x,y,z),(.025,.025,.023),PLASTIC,'service',.005)
 for j,y in enumerate((.18,)):
    x=s*.748;z=.22
    box(n+'_pressure_relief_vent_frame',(x,y,z),(.045,.15,.19),TRIM,'service',.018)
    box(n+'_pressure_relief_vent_aperture',(x-s*.028,y,z),(.013,.126,.159),RUBBER,'service',.012)
    for zz in np.linspace(z-.063,z+.06,5):box(n+'_vent_flap',(x-s*.04,y,zz),(.018,.117,.012),PLASTIC,'service',.004)
 tube(n+'_low_cable_branch',[(s*.72,.14,.31),(s*.72,.24,.18),(s*.725,.31,.06),(s*.715,.39,.025)],.0045,RUBBER,'service')
box('PDC_ECU_left_service_access',(-.755,.185,.423),(.072,.151,.10),PLASTIC,'service',.009)
box('PDC_ECU_connector',(-.733,.185,.358),(.075,.135,.035),TRIM,'service',.004)
box('PDC_connector_lock',(-.69,.176,.354),(.018,.09,.018),YELLOW,'service',.004)
for y in (.11,.26):cyl('ECU_fastener',(-.710,y,.427),.010,.013,CHROME,'service','X',8)
box('Cargo_courtesy_lamp_right',(.660,.14,1.105),(.025,.105,.061),LIGHT,'service',.018)
for s in (-1,1):
 torus('Sidewall_tiedown_%s'%s,(s*.685,1.27,.67),.024,.004,CHROME,'service','X')
# three separate roof rack cross members and feet; only rear spacing 0.60 m known approximately
for j,y in enumerate((.32,.92,2.17)):
 for s in (-1,1):
    box('Rack_%s_foot_%s'%(j,s),(s*.65,y,1.267),(.115,.14,.115),PLASTIC,'rack',.018)
 box('Rack_%s_crossbar'%j,(0,y,1.343),(1.58,.073,.043),CHROME,'rack',.009)
 for s in (-1,1):box('Rack_%s_endcap_%s'%(j,s),(s*.788,y,1.343),(.034,.079,.049),PLASTIC,'rack',.009)
# structure metadata and datums (empties never render)
for name,p in [('DATUM_REAR_FLOOR_CENTER',(0,0,0)),('DATUM_CARGO_FRONT',(0,L,0)),('DATUM_REAR_AXLE',(0,AXR,-.267)),('DATUM_FRONT_AXLE',(0,AXF,-.267)),('DATUM_WHEEL_CLEAR_LEFT',(-.6145,AXR,.1)),('DATUM_WHEEL_CLEAR_RIGHT',(.6145,AXR,.1))]:
 o=bpy.data.objects.new(name,None);C['reference'].objects.link(o);o.location=p;o.empty_display_type='ARROWS';o.empty_display_size=.08
for c in C.values():
 for o in c.objects:
    if o.type=='MESH' or o.type=='CURVE':
        o['reference']='29 photo views + 53s video; nominal dimensions; detail visually estimated'
        o['component_group']=c.name
# animation on independent doors. GLB rest state closed, animations are optional previews.
for o,angle in [(dleft,-95),(dright,95)]:
 o.rotation_euler.z=0;o.keyframe_insert('rotation_euler',frame=1,index=2)
 o.rotation_euler.z=math.radians(angle);o.keyframe_insert('rotation_euler',frame=25,index=2)
 o.rotation_euler.z=0;o.keyframe_insert('rotation_euler',frame=49,index=2)
 o.animation_data.action.name=o.name+'_OpenClose'
slider.location=(.81,2.16,.02);slider.keyframe_insert('location',frame=1)
slider.location=(.915,2.16,.02);slider.keyframe_insert('location',frame=8)
slider.location=(.915,1.38,.02);slider.keyframe_insert('location',frame=25)
slider.location=(.915,2.16,.02);slider.keyframe_insert('location',frame=42)
slider.location=(.81,2.16,.02);slider.keyframe_insert('location',frame=49)
slider.animation_data.action.name='DOOR_SLIDE_RIGHT_OpenClose'
scene.frame_start=1;scene.frame_end=49;scene.render.fps=24;scene.frame_set(1)
scene['asset']='Toyota Proace City L2, visual reconstruction; no bulkhead; approximate surfaces'
# export BEFORE presentation additions. Blender glTF uses +Y up, -Z forward, metres.
bpy.ops.object.select_all(action='DESELECT')
for c in C.values():
 if c==C['preview']:continue
 for o in c.objects:o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT/'Proace_City_L2_Detailed.glb'),export_format='GLB',use_selection=True,export_yup=True,export_apply=True,export_animations=True,export_extras=True)
bpy.ops.object.select_all(action='DESELECT')
# planning variant: all cargo interior and doors/cab; omit exterior skins/wheels/rack.
for k in ('floor','left','right','roof','rear','wheel','slide','door','cab','service','reference'):
 for o in C[k].objects:
    if o.name.startswith(('OuterRoof','Roof_outer_gutter','FrontRoof_header_cap','Slider_outer','Slider_outer_handle','Slider_lower_black','LEFT_rear_door_outer','RIGHT_rear_door_outer','Rear_outer_release','Rear_plate')):continue
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(OUT/'Proace_City_L2_Planning.glb'),export_format='GLB',use_selection=True,export_yup=True,export_apply=True,export_animations=True,export_extras=True)
# Invisible presentation objects for renders only, saved as a separately organized collection.
def camera(name,loc,target,lens):
 d=bpy.data.cameras.new(name);o=bpy.data.objects.new(name,d);C['preview'].objects.link(o);o.location=loc;o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler();d.lens=lens;d.clip_start=.025;return o
cam_int=camera('Rear interior view',(0,-1.15,.77),(0,1.20,.60),20)
cam_cut=camera('Planning cutaway',(4.0,-3.3,3.1),(0,1.53,.32),46)
cam_ext=camera('Exterior three quarter',(6.7,7.3,2.70),(0,2.25,.27),48)
scene.render.engine='BLENDER_WORKBENCH'
scene.display.shading.light='STUDIO';scene.display.shading.studiolight_rotate_z=.45
scene.display.shading.color_type='MATERIAL';scene.display.shading.show_shadows=False
scene.display.shading.show_cavity=True;scene.display.shading.cavity_type='BOTH'
scene.display.shading.curvature_ridge_factor=1.1;scene.display.shading.curvature_valley_factor=1.05
scene.display.shading.show_object_outline=False;scene.display.shading.background_type='WORLD'
scene.world.color=(.20,.22,.25);scene.render.resolution_x=1440;scene.render.resolution_y=1000;scene.render.resolution_percentage=100
def hidden(k,state):
 for o in C[k].objects:
    if o.type not in ('EMPTY',):o.hide_render=state;o.hide_set(state)
def render(cam,name):
 scene.camera=cam;scene.render.filepath=str(OUT/name);scene.render.image_settings.file_format='PNG';bpy.ops.render.render(write_still=True)
# file defaults useful for modeling: doors closed, all detail available, view from rear diagonal.
scene.camera=cam_ext
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'Proace_City_L2_Editable.blend'))
scene.frame_set(25)
render(cam_int,'Preview_01_Interior.png')
# remove right side, roof and external body to reveal modeled cargo
for k in ('right','exright','roof','rack','slide','door','exterior','wheels'):hidden(k,True)
for o in C['service'].objects:
    if o.name.startswith(('Right','Cargo_courtesy_lamp_right')):o.hide_render=True
render(cam_cut,'Preview_02_Cutaway.png')
for k in ('right','exright','roof','rack','slide','door','exterior','wheels'):hidden(k,False)
for o in C['service'].objects:o.hide_render=False
scene.frame_set(1)
render(cam_ext,'Preview_03_Exterior.png')
print('ASSET_COMPLETE',len(bpy.data.objects),OUT)
