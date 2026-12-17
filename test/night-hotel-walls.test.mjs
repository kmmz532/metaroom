import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {architecturalBox,buildWall,buildWallShell,floorSurface,FLOOR_TILE,WALL_TILE,panelSpans,buildDoorLintel,boundaryWallZ,WALL_THICKNESS,rugDimensions,buildRug,CARPET_TILE,planRugs} from '../sample/plugins/night-hotel/walls.js';
import {batchRoom} from '../sample/plugins/night-hotel/render.js';
test('wallpaper UV scale is constant across widths and adjacent wall segments',()=>{
 const parent=new THREE.Group(),material=new THREE.MeshBasicMaterial();
 const a=architecturalBox(parent,material,0,1.4,0,2,2.8,.12,[.5,.5]);
 const b=architecturalBox(parent,material,4,1.4,0,6,2.8,.12,[.5,.5]);
 for(const [mesh,length] of [[a,2],[b,6]]){
  const {normal,uv}=mesh.geometry.attributes;const values=[];
  for(let i=0;i<normal.count;i++)if(normal.getZ(i)>.5)values.push(uv.getX(i));
  assert.ok(Math.abs(Math.max(...values)-Math.min(...values)-length/.5)<1e-6);
 }
 const uvRange=mesh=>{const {normal,uv}=mesh.geometry.attributes;const v=[];for(let i=0;i<normal.count;i++)if(normal.getZ(i)>.5)v.push(uv.getX(i));return [Math.min(...v),Math.max(...v)];};
 assert.equal(uvRange(a)[1],uvRange(b)[0]);
});
test('panels fit their segment and wall detailing can be batched',()=>{
 for(const length of [.3,.45,1,3.9,15]){
  for(const {centre,width} of panelSpans(length)){
   assert.ok(width>0);assert.ok(Math.abs(centre)+width/2<=length/2);
  }
 }
 const palette=Object.fromEntries(['wood','trim','molding'].map(k=>[k,new THREE.MeshBasicMaterial()]));
 const wall=new THREE.MeshBasicMaterial(),group=new THREE.Group();
 buildWall(group,palette,wall,{x:0,z:0,length:9,faces:[-1,1]});
 const before=group.children.length;assert.ok(before>30);
 group.updateMatrixWorld(true);const b=new THREE.Box3().setFromObject(group);
 assert.ok(b.max.z<.18&&b.min.z>-.18);assert.ok(Math.abs(b.max.x-4.5)<1e-6);
 batchRoom(group);assert.equal(group.children.length,4);
 const service=new THREE.Group();buildWall(service,palette,wall,{x:0,z:0,length:9,service:true});
 assert.ok(service.children.length<before);
});

test('floor keeps physical tile density in both standard and corridor rooms',()=>{
 const parent=new THREE.Group(),material=new THREE.MeshBasicMaterial();
 for(const [w,d] of [[6.4,8],[15.2,19.2]]){
  const mesh=floorSurface(parent,material,w,d),{normal,uv}=mesh.geometry.attributes;
  const u=[],v=[];for(let i=0;i<normal.count;i++)if(normal.getY(i)>.5){u.push(uv.getX(i));v.push(uv.getY(i));}
  assert.ok(Math.abs(Math.max(...u)-Math.min(...u)-w/FLOOR_TILE[0])<1e-5);
  assert.ok(Math.abs(Math.max(...v)-Math.min(...v)-d/FLOOR_TILE[1])<1e-5);
 }
});
test('wallpaper covers only specified broad faces, including rotated lintels',()=>{
 const wall=new THREE.MeshBasicMaterial(),trim=new THREE.MeshBasicMaterial();
 for(const axis of ['x','z']){
  const parent=new THREE.Group();
  buildWallShell(parent,{trim},wall,{x:1,z:3,length:2,height:.6,y:2.5,thickness:.14,axis,faces:[-1,1]});
  assert.equal(parent.children.length,3);assert.equal(parent.children[0].material,trim);
  for(const face of parent.children.slice(1)){
   assert.equal(face.material,wall);
   const {normal,uv}=face.geometry.attributes;
   for(let i=0;i<normal.count;i++)assert.ok(Math.abs(axis==='x'?normal.getZ(i):normal.getX(i))>.999);
   const u=Array.from({length:uv.count},(_,i)=>uv.getX(i));
   assert.ok(Math.abs(Math.max(...u)-Math.min(...u)-2/WALL_TILE[0])<1e-5);
  }
 }
});

test('adjacent rooms own disjoint wall cores with exposed wallpaper on their own interior',()=>{
 const wall=new THREE.MeshBasicMaterial(),trim=new THREE.MeshBasicMaterial(),palette={trim};
 const near=new THREE.Group(),far=new THREE.Group();near.position.z=4;far.position.z=-9.6;
 // Two rooms of different lengths meeting at world z=0.
 buildWallShell(near,palette,wall,{x:0,z:boundaryWallZ(8,-1),length:4,height:2.8,y:1.4,thickness:WALL_THICKNESS,faces:[1]});
 buildWallShell(far,palette,wall,{x:0,z:boundaryWallZ(19.2,1),length:4,height:2.8,y:1.4,thickness:WALL_THICKNESS,faces:[-1]});
 near.updateMatrixWorld(true);far.updateMatrixWorld(true);
 const a=new THREE.Box3().setFromObject(near.children[0]),b=new THREE.Box3().setFromObject(far.children[0]);
 assert.ok(Math.abs(a.min.z-b.max.z)<1e-6);
 const front=near.children[1].getWorldPosition(new THREE.Vector3()),back=far.children[1].getWorldPosition(new THREE.Vector3());
 assert.ok(front.z>a.max.z&&back.z<b.min.z);
});
test('door lintel has the same wallpaper plane and crown profile as adjoining wall',()=>{
 const palette=Object.fromEntries(['wood','trim','molding'].map(k=>[k,new THREE.MeshBasicMaterial()]));
 const wall=new THREE.MeshBasicMaterial();
 for(const axis of ['x','z'])for(const thickness of [.12,.14]){
  const side=new THREE.Group(),lintel=new THREE.Group(),faces=[-1,1];
  const section={x:0,z:0,axis,thickness,faces};
  buildWall(side,palette,wall,{...section,length:3});
  buildDoorLintel(lintel,palette,wall,{...section,length:1.48,openingHeight:2.42});
  const normalAxis=axis==='x'?'z':'x';
  for(const piece of lintel.children.filter(m=>m.position.y>=2.65)){
   const match=side.children.find(m=>m.material===piece.material&&Math.abs(m.position.y-piece.position.y)<1e-6&&Math.abs(m.position[normalAxis]-piece.position[normalAxis])<1e-6);
   assert.ok(match,'crown rail must align at '+piece.position.y);
  }
  const a=side.children.filter(m=>m.material===wall).map(m=>m.position[normalAxis]);
  const b=lintel.children.filter(m=>m.material===wall).map(m=>m.position[normalAxis]);
  assert.deepEqual(a,b);
 }
});

test('a single bordered rug uses physical UV density at every room size',()=>{
 const palette={carpet:new THREE.MeshBasicMaterial(),rugBorder:new THREE.MeshBasicMaterial()};
 for(const [layout,depth,width,length] of [['bedroom',8,1.85,7.7],['corridor',19.2,3.5,18.8],['ballroom',15,4.1,8.5]]){
  const dimensions=rugDimensions(layout,depth);
  assert.ok(Math.abs(dimensions.width-width)<1e-6&&Math.abs(dimensions.depth-length)<1e-6);
  const parent=new THREE.Group(),rug=buildRug(parent,palette,dimensions.width,dimensions.depth);
  assert.equal(parent.children.length,1);assert.equal(rug.children.length,5);
  const {normal,uv}=rug.children[0].geometry.attributes;
  const u=[],v=[];for(let i=0;i<normal.count;i++)if(normal.getY(i)>.5){u.push(uv.getX(i));v.push(uv.getY(i));}
  assert.ok(Math.abs(Math.max(...u)-Math.min(...u)-width/CARPET_TILE[0])<1e-5);
  assert.ok(Math.abs(Math.max(...v)-Math.min(...v)-length/CARPET_TILE[1])<1e-5);
  rug.updateMatrixWorld(true);const bounds=new THREE.Box3().setFromObject(rug);
  assert.ok(Math.abs(bounds.max.x-width/2)<1e-6&&Math.abs(bounds.max.z-length/2)<1e-6);
 }
});

test('runners do not intersect partition walls and service rooms have bare floors',()=>{
 const walls=[{minX:-3,maxX:.7,minZ:-1.22,maxZ:-.98},{minX:-.7,maxX:3,minZ:-3.62,maxZ:-3.38}];
 const rugs=planRugs('maze',6.4,12,walls);assert.ok(rugs.length>1);
 for(const r of rugs)for(const wall of walls)assert.ok(r.z+r.depth/2<=wall.minZ-.15||r.z-r.depth/2>=wall.maxZ+.15);
 assert.ok(planRugs('corridor',15.2,19.2,[])[0].width<3.2);
 assert.deepEqual(planRugs('chase',6.4,12,[]),[]);
});
