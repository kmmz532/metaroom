import { dresserPlacement, furnishRoom, mazePartitions, numberedDoorClearances, serviceLeverPlacement, guestAccessoryPlacement } from './layout.js';
import { dresserProps, drawerPose, looseKeyPose, guestKeyPose } from './surface-props.js';
import { BEND_Z, canonicalPoint, canonicalBounds } from './world-map.js';
import * as THREE from 'three';
import { bevelledBox, cushionGeometry, turnedGeometry } from 'metaroom/shapes.js';
import { doorNumber, roomId, sideSlots } from './room-plan.js';
import { architecturalBox, buildWall, buildDoorLintel, boundaryWallZ, WALL_THICKNESS, floorSurface, planRugs, buildRug } from './walls.js';
import { artTextures, mountArt, isSharedArtGeometry } from './art.js';
import { CLOSET_LOUVERS } from './closet-view.js';
import { createChaseCreature } from './chase-creature.js';
import { createPresence } from './presence.js';
import { chaseLayout,chaseLanes,chaseLowPass } from './chase-layout.js';
import { keyModel, lockpickModel, lighterModel, glowStickModel, isSharedItemResource, restModel } from './items.js';
import { CORRIDOR, SMALL_DESK_HEIGHT, LARGE_DESK, closetSlots as slotsFor, closetClearance, footprint, overlaps, chooseSurface, corridorFurniture, corridorFixtures } from './layout.js';
import { DOOR_OPENING, wallSpans } from '../doorway.js';
import { surface, surfaceUV } from '../surfaces.js';

const HEIGHT = 2.8;
const brass = 0xb99350;

function texture(paint, repeatX = 1, repeatY = 1) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  paint(ctx);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  // Modest anisotropic filtering preserves oblique floor/wood detail.
  // Three.js clamps this request to the device's supported maximum.
  map.anisotropy = 4;
  return map;
}

function applyArtTexture(map,url,ink=null,mirror=1){
 if(typeof Image==='undefined')return;
 const img=new Image();
 let disposed=false;map.addEventListener('dispose',()=>{disposed=true;});
 const draw=()=>{
  if(disposed)return;
  const ctx=map.image.getContext('2d'),w=map.image.width,h=map.image.height;
  ctx.save();ctx.globalAlpha=1;ctx.imageSmoothingEnabled=!ink;
  if(mirror===-1){ctx.translate(w,0);ctx.scale(-1,1);}
  ctx.drawImage(img,0,0,w,h);
  if(ink){
   const data=ctx.getImageData(0,0,w,h);
   for(let i=0;i<data.data.length;i+=4){
    const v=data.data[i]/255;
    for(let c=0;c<3;c++)data.data[i+c]=Math.round(ink[0][c]+(ink[1][c]-ink[0][c])*v);
    data.data[i+3]=255;
   }
   ctx.putImageData(data,0,0);
  }
  ctx.restore();map.needsUpdate=true;
 };
 // 画像の展開を裏で済ませてから描く
 img.src=url;img.decode().then(draw,()=>{});
}
export function createPalette() {
  const wood = texture((ctx) => {
    ctx.fillStyle = '#493023';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 180; i++) {
      const x = (i * 73) % 256;
      ctx.strokeStyle = i % 2 ? '#684734' : '#342218';
      ctx.globalAlpha = 0.22;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + 9, 80, x - 8, 180, x, 256);
      ctx.stroke();
    }
  });
  const wallpaper = texture((ctx) => {
    ctx.fillStyle = '#53614d';
    ctx.fillRect(0, 0, 256, 256);
    for (let x = 0; x < 256; x += 32) {
      ctx.fillStyle = '#465641';
      ctx.fillRect(x, 0, 13, 256);
      ctx.strokeStyle = '#778064';
      ctx.strokeRect(x + 2, 0, 9, 256);
      for (let y = 16; y < 256; y += 32) {
        ctx.beginPath();
        ctx.ellipse(x + 16, y, 4, 8, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }, 2, 1);
  const floor = texture((ctx) => {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = ['#61432d', '#705039', '#533c2e'][i % 3];
      ctx.fillRect(i * 32, 0, 31, 256);
      ctx.strokeStyle = '#36271e';
      ctx.beginPath();
      ctx.moveTo(i * 32, (i * 83) % 256);
      ctx.lineTo(i * 32 + 32, (i * 83) % 256);
      ctx.stroke();
    }
  });
  const carpet = texture((ctx) => {
    ctx.fillStyle = '#702b30';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#c49a62';
    ctx.lineWidth = 3;
    for (const x of [12, 21, 235, 244]) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    for (let y = 0; y <= 256; y += 64) {
      ctx.beginPath();
      ctx.moveTo(128, y - 25);
      ctx.lineTo(183, y);
      ctx.lineTo(128, y + 25);
      ctx.lineTo(73, y);
      ctx.closePath();
      ctx.stroke();
    }
  }, 1, 3);
  const doorMap=texture(ctx=>{ctx.fillStyle='#624736';ctx.fillRect(0,0,256,256);});
  const serviceMap=texture(ctx=>{ctx.fillStyle='#49372c';ctx.fillRect(0,0,256,256);});
  applyArtTexture(doorMap,artTextures.door);
  applyArtTexture(serviceMap,artTextures.serviceDoor);
  // Furniture has fine grain; do not stamp an entire floorboard onto its faces.
  applyArtTexture(floor,artTextures.wood);
  const variant=(base,url,ink=null)=>{
    const map=texture(ctx=>ctx.drawImage(base.image,0,0));
    applyArtTexture(map,url,ink);return map;
  };
  const wideFloor=variant(floor,artTextures.floor);
  const wornFloor=variant(floor,artTextures.wornFloor);
  const stoneFloor=variant(floor,artTextures.stone);
  const stripe=variant(wallpaper,artTextures.stripe,[[71,65,55],[91,84,69]]);
  const alternateRug=variant(carpet,artTextures.zigzag,[[45,51,43],[77,87,66]]);
  applyArtTexture(wallpaper,artTextures.wall,[[82,88,73],[107,112,91]]);
  applyArtTexture(carpet,artTextures.carpet,[[77,32,36],[116,52,48]]);
  wallpaper.repeat.set(1,1);carpet.repeat.set(1,1);
  const mat = (color, options = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...options });
  return {
    wood: mat(0xd5b39c, { map: wood, roughness: .67 }),
    door: mat(0xe6d2b7, {map:doorMap,roughness:.68,transparent:false,opacity:1,alphaTest:0,depthTest:true,depthWrite:true}),
    serviceDoor: mat(0xd2c4b4,{map:serviceMap,roughness:.8,transparent:false,opacity:1,alphaTest:0,depthTest:true,depthWrite:true}),
    wall: mat(0xffffff, { map: wallpaper }),
    stripeWall: mat(0xffffff,{map:stripe}),
    serviceWall: surface(mat(0x656258,{roughness:.96}),'concrete'),
    floor: mat(0xe1d1c0, { map: floor, roughness: .74 }),
    wideFloor: mat(0xd6c1a7,{map:wideFloor,roughness:.68}),
    wornFloor: mat(0xc7b6a5,{map:wornFloor,roughness:.88}),
    stoneFloor: mat(0xbcb8ad,{map:stoneFloor,roughness:.93}),
    carpet: mat(0xffffff, { map: carpet, roughness:.95 }),
    alternateRug: mat(0xffffff,{map:alternateRug,roughness:.96}),
    rugBorder: surface(mat(0x7c5834,{roughness:.9}),'braid'),
    trim: surface(mat(0x402a20),'wood'),
    molding: surface(mat(0x76563b,{roughness:.62}),'wood'),
    ceiling: surface(mat(0x777064),'ceiling'),
    serviceCeiling: surface(mat(0x777064,{roughness:.96}),'plaster'),
    gold: surface(mat(brass, { metalness: 0.65, roughness: 0.35 }),'brass'),
    dark: surface(mat(0x100e0d),'steel'),
    glass: mat(0xe1cda4, { emissive: 0xffd7a1, emissiveIntensity: 0.35, roughness:.55 }),
    red: surface(mat(0x63272d),'velvet'),
    paper: surface(mat(0xcab78e),'paper'),
    bookGreen: surface(mat(0x2f4a3a),'cloth'),
    bookBlue: surface(mat(0x2d3d55),'cloth'),
    bookTan: surface(mat(0x86623c),'cloth')
  };
}

// Equal parts share geometry only within the same room (or standalone door).
// A room owns its cache, including source meshes removed by static batching.
const boxCaches = new WeakMap();
// Parts with a surface (../surfaces.js) have UVs for it, so those share only with parts of the same kind.
function boxGeometry(parent,w,h,d,material) {
  let owner=parent;
  for(let node=parent;node;node=node.parent){
    if(node.userData.hotelGeometryScope){owner=node;break;}
  }
  let cache=boxCaches.get(owner);
  if(!cache){cache=new Map();boxCaches.set(owner,cache);}
  const kind=material?.userData.surface?.kind;
  const key=`${w},${h},${d},${kind}`;
  // Wide slabs (floors, ceilings, beams) stay plain; furniture and joinery get bevelled edges.
  if(!cache.has(key)){
    const geometry=Math.max(w,h,d)>3||Math.min(w,h,d)<.02?new THREE.BoxGeometry(w,h,d):bevelledBox(w,h,d,.010);
    cache.set(key,kind?surfaceUV(geometry,material):geometry);
  }
  return cache.get(key);
}
// Cushions and turned parts share geometry with the same cache as boxes.
function shape(parent,material,key,make,x,y,z){
  boxGeometry(parent,1,1,1);
  let owner=parent;
  for(let node=parent;node;node=node.parent)if(node.userData.hotelGeometryScope){owner=node;break;}
  const cache=boxCaches.get(owner);
  const kind=material.userData.surface?.kind;
  key+=':'+kind;
  if(!cache.has(key))cache.set(key,kind?surfaceUV(make(),material):make());
  const mesh=new THREE.Mesh(cache.get(key),material);
  mesh.position.set(x,y,z);parent.add(mesh);
  return mesh;
}
const cushion=(parent,material,x,y,z,w,h,d,options)=>
  shape(parent,material,`cushion:${w},${h},${d},${JSON.stringify(options)}`,()=>cushionGeometry(w,h,d,options),x,y,z);
const turned=(parent,material,x,y,z,key,profile,segments=16)=>
  shape(parent,material,'turned:'+key,()=>turnedGeometry(profile,segments),x,y,z);
// A turned furniture leg: brass shoe, taper, rings and a square-looking block at the top.
function turnedLeg(parent,palette,x,z,height,radius){
  const r=radius;
  turned(parent,palette.gold,x,0,z,`shoe:${r}`,[[0,0],[r*.62,0],[r*.70,.02],[r*.66,.085],[0,.085]]);
  turned(parent,palette.wood,x,0,z,`leg:${height},${r}`,[[r*.56,.08],[r*.62,height*.18],[r*.95,height*.62],[r*.70,height*.68],[r*1.05,height*.71],[r*1.05,height*.745],[r*.72,height*.77],[r*1.08,height*.83],[r*1.08,height]]);
}
// An upholstered bench: turned legs, a moulded rail with brass studs and a buttoned cushion.
function upholsteredBench(parent,palette,cx,cz,w,d,h){
  const bench=new THREE.Group();bench.position.set(cx,0,cz);parent.add(bench);
  const pad=Math.min(.15,h*.3),rail=h-pad;
  for(const sx of [-1,1])for(const sz of [-1,1])turnedLeg(bench,palette,sx*(w/2-.075),sz*(d/2-.075),rail-.06,.05);
  box(bench,palette.wood,0,rail-.05,0,w-.04,.10,d-.04);
  box(bench,palette.trim,0,rail-.095,0,w-.015,.022,d-.015);
  const long=d>w,length=long?d:w,count=Math.max(1,Math.round(length/.6)),step=(length-.03)/count;
  for(let i=0;i<count;i++){
    const t=-length/2+.015+step*(i+.5);
    cushion(bench,palette.red,long?0:t,rail+pad/2-.01,long?t:0,long?w-.03:step-.006,pad-.02,long?step-.006:d-.03,{radius:.045,crown:.016,segments:8});
    turned(bench,palette.gold,long?0:t,rail+pad-.008,long?t:0,'button',[[0,.012],[.012,.009],[.018,0],[0,0]],10);
  }
  const studs=Math.round(length/.11);
  for(let i=0;i<studs;i++)for(const side of [-1,1]){
    const t=-length/2+.05+i*(length-.10)/(studs-1);
    box(bench,palette.gold,long?side*(w/2-.018):t,rail-.02,long?t:side*(d/2-.018),.02,.02,.02);
  }
  return bench;
}
// A small table: turned legs, an apron with a drawer on each long side and a moulded top at height h.
function woodenTable(parent,palette,cx,cz,w,d,h){
  const table=new THREE.Group();table.position.set(cx,0,cz);parent.add(table);
  const x=w/2-.07,z=d/2-.07,apron=.11,y=h-.045-apron/2;
  for(const sx of [-1,1])for(const sz of [-1,1]){
    turnedLeg(table,palette,sx*x,sz*z,h-.045-apron,.038);
    box(table,palette.wood,sx*x,y,sz*z,.08,apron,.08);
  }
  for(const side of [-1,1]){
    box(table,palette.wood,0,y,side*z,2*x-.06,apron-.02,.04);
    box(table,palette.wood,side*x,y,0,.04,apron-.02,2*z-.06);
    box(table,palette.trim,0,y,side*(z+.018),Math.min(.36,w*.45),.062,.024);
    turned(table,palette.gold,0,y,side*(z+.028),'knob',[[0,.022],[.013,.018],[.016,.009],[.007,0],[0,0]],12).rotation.x=side*Math.PI/2;
  }
  box(table,palette.wood,0,h-.04,0,w-.04,.02,d-.04);
  box(table,palette.trim,0,h-.015,0,w,.03,d);
  return table;
}
// A row of bound books along Z with their spines towards +X, starting on the shelf at height y.
function bookRow(parent,palette,x,y,z,length,seed){
  const covers=[palette.red,palette.bookGreen,palette.dark,palette.bookBlue,palette.bookTan];
  const next=n=>{seed=(Math.imul(seed,1103515245)+12345)>>>0;return (seed>>>16)%n;};
  for(let at=0;;){
    const thick=[.028,.036,.044,.054][next(4)],height=[.21,.24,.27,.30][next(4)],deep=[.18,.21,.24][next(3)];
    if(at+thick>length)break;
    // Now and then a gap with a leaning volume.
    const lean=next(11)===0&&at+thick+.07<length?.16:0;
    const book=new THREE.Group();book.position.set(x-deep/2,y,z-length/2+at+thick/2+lean*.2);book.rotation.x=lean;parent.add(book);
    box(book,covers[next(5)]??palette.red,0,height/2,0,deep,height,thick-.002);
    box(book,palette.paper,-.006,height-.003,0,deep-.02,.012,thick-.014);
    if(next(3))for(const band of [.18,.80])box(book,palette.gold,deep/2+.001,height*band,0,.004,.010,thick-.006);
    at+=thick+(lean?.06:.001);
  }
}
// A fluted column on a square plinth with a moulded base and capital.
function column(parent,palette,cx,cz,size,height){
  const half=size/2;
  box(parent,palette.wood,cx,.10,cz,size,.20,size);
  box(parent,palette.wood,cx,height-.07,cz,size,.14,size);
  turned(parent,palette.gold,cx,.20,cz,'column-base',[[half*.98,0],[half,.03],[half*.94,.06],[half*.82,.07],[half*.88,.10],[half*.80,.13]],32);
  turned(parent,palette.gold,cx,height-.34,cz,'column-capital',[[half*.74,0],[half*.80,.02],[half*.74,.04],[half*.76,.09],[half*.92,.16],[half*.98,.20]],32);
  shape(parent,palette.trim,`column:${size},${height}`,()=>{
    // Twenty flutes are cut into a slightly tapering shaft.
    const geometry=new THREE.CylinderGeometry(half*.74,half*.80,height-.66,120,1,true),p=geometry.attributes.position;
    for(let i=0;i<p.count;i++){
      const angle=Math.atan2(p.getZ(i),p.getX(i)),cut=1-.055*Math.abs(Math.sin(angle*10));
      p.setX(i,p.getX(i)*cut);p.setZ(i,p.getZ(i)*cut);
    }
    geometry.computeVertexNormals();return geometry;
  },cx,.33+(height-.66)/2,cz);
}
function box(parent, material, x, y, z, w, h, d) {
  const mesh = new THREE.Mesh(boxGeometry(parent,w,h,d,material), material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

// The room may be mirrored geometrically, but text must remain readable.
export function orientTextTexture(map, mirror = 1) {
  map.repeat.x = mirror === -1 ? -1 : 1;
  map.offset.x = mirror === -1 ? 1 : 0;
  return map;
}

function painting(parent,palette,x,y,z,side,index,width=.86,mirror=1){
 const map=texture(ctx=>{ctx.fillStyle='#30291f';ctx.fillRect(0,0,256,256);});
 applyArtTexture(map,artTextures.paintings[index%artTextures.paintings.length],null,mirror);
 const frame=new THREE.Group();parent.add(frame);frame.position.set(x,y,z);frame.rotation.y=-side*Math.PI/2;
 const height=width/[1.28,1.27,1.22][index%3];
 box(frame,palette.wood,0,0,0,width+.10,height+.10,.065);
 box(frame,palette.gold,0,0,.038,width+.035,height+.035,.025);
 box(frame,new THREE.MeshStandardMaterial({map,roughness:.92}),0,0,.054,width,height,.015);
 return frame;
}
function curtain(parent,material,x,y,z,side){
 const group=new THREE.Group();group.position.set(x,y,z);parent.add(group);
 // Fabric has curved pleats rather than disconnected rectangular blocks.
 const vertices=[],uv=[],indices=[],columns=24,rows=12;
 for(let j=0;j<=rows;j++)for(let i=0;i<=columns;i++){
  const u=i/columns,v=j/rows;
  const width=.40+.09*v;
  vertices.push(-.045*Math.cos(u*Math.PI*6)*(.7+.3*v),-1.78*v,side*(u-.5)*width);
  uv.push(u*.8,v*1.78); // metres of cloth, pleats included
 }
 for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){const a=j*(columns+1)+i;indices.push(a,a+1,a+columns+1,a+1,a+columns+2,a+columns+1);}
 const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geometry.setIndex(indices);geometry.computeVertexNormals();
 geometry.userData.metricUV=true;surfaceUV(geometry,material);
 const fabric=material.clone();fabric.side=THREE.DoubleSide;group.add(new THREE.Mesh(geometry,fabric));
 return group;
}
function plaque(parent, text, x, y, z, width = 0.52, mirror = 1) {
  const paint = (ctx) => {
    ctx.fillStyle = '#362820';
    ctx.fillRect(0, 0, 256, 256);
    // Engraved brass plaque: stepped border, corner rivets and a small wing motif.
    ctx.strokeStyle = '#be9858';
    ctx.lineWidth = 5;
    ctx.strokeRect(8, 12, 240, 232);
    ctx.lineWidth = 2;
    ctx.strokeRect(17, 23, 222, 210);
    ctx.fillStyle='#c4a371';
    for(const x of [26,230])for(const y of [43,213]){
      ctx.beginPath();ctx.ellipse(x,y,4,8,0,0,Math.PI*2);ctx.fill();
    }
    for(const side of [-1,1]){
      ctx.save();ctx.translate(128,60);ctx.scale(side,1);
      for(let i=0;i<3;i++){
        ctx.beginPath();ctx.moveTo(4,4);ctx.quadraticCurveTo(22,-20+i*7,48-i*9,-17+i*9);
        ctx.quadraticCurveTo(31,8+i*3,4,4);ctx.fill();
      }
      ctx.restore();
    }
    ctx.beginPath();ctx.moveTo(128,41);ctx.lineTo(134,53);ctx.lineTo(128,65);ctx.lineTo(122,53);ctx.closePath();ctx.fill();
    ctx.fillStyle = '#efd5a1';
    ctx.font = '600 64px "Night Hotel Display", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 145, 190);
  };
  const map=orientTextTexture(texture(paint), mirror);
  // Canvas textures are created synchronously, then redrawn once the local font
  // is available. Do not update a texture already disposed by a room reset.
  let disposed=false;
  map.addEventListener('dispose',()=>{disposed=true;});
  document.fonts?.load('600 64px "Night Hotel Display"',text).then(()=>{
    if(disposed)return;
    paint(map.image.getContext('2d'));
    map.needsUpdate=true;
  }).catch(()=>{});
  return box(parent, new THREE.MeshBasicMaterial({ map }), x, y, z, width, width * 0.48, 0.025);
}

// The door faces +Z; its pivot is at the left edge.
export function createDoor(parent, palette, { x = 0, z = 0, label = '001', mirror = 1, service = false, locked = true } = {}) {
  const frame = new THREE.Group();
  frame.userData.hotelGeometryScope=true;
  frame.position.set(x, 0, z);
  parent.add(frame);
  // Full-depth jamb and matching casings on both sides. The clear opening
  // and hinge remain unchanged; casing overlaps the wallpaper reveal.
  for (const side of [-1, 1]) {
    box(frame, palette.trim, side * 0.67, 1.17, 0, 0.17, 2.34, 0.34);
    for(const face of [-1,1]){
      box(frame,palette.wood,side*.735,1.20,face*.18,.17,2.40,.04);
      box(frame,palette.gold,side*.625,1.15,face*.175,.018,2.28,.018);
    }
  }
  box(frame, palette.trim, 0, 2.34, 0, 1.48, 0.18, 0.34);
  for(const face of [-1,1]){
    box(frame,palette.wood,0,2.39,face*.18,1.64,.15,.04);
    box(frame,palette.gold,0,2.455,face*.205,1.64,.018,.018);
  }
  const pivot = new THREE.Group();
  pivot.position.x = -0.59;
  pivot.userData.moving = true;
  frame.add(pivot);
  // A full, independent opaque slab. Keep it out of static batches and the
  // dimension-keyed geometry cache: removing another room must not dispose
  // the GPU geometry of a door that is still visible.
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(1.18,2.26,.12),(service?palette.serviceDoor:palette.door)??palette.wood);
  leaf.position.set(.59,1.13,0);
  leaf.userData.keepSeparate=true;
  pivot.add(leaf);
  const handles=[],locks=[],plaques=[];
  for(const face of [1,-1]){
    if(!service)for (const y of [0.52, 1.35, 1.86]) {
      box(pivot, palette.trim, 0.59, y, face*.075, 0.9, y === 1.35 ? 0.58 : 0.46, 0.035);
      box(pivot, palette.wood, 0.59, y, face*.1, 0.79, y === 1.35 ? 0.47 : 0.35, 0.025);
    }
    box(pivot, palette.gold, 1.03, 1.05, face*.10, 0.085, locked ? 0.23 : 0.10, 0.04);
    const handle = new THREE.Group();handle.position.set(1.03,1.05,face*.15);pivot.add(handle);
    const escutcheon=new THREE.Mesh(new THREE.CylinderGeometry(.053,.053,.035,16),palette.gold);escutcheon.rotation.x=Math.PI/2;handle.add(escutcheon);
    const stem=new THREE.Mesh(new THREE.CylinderGeometry(.027,.027,.095,12),palette.gold);stem.rotation.x=Math.PI/2;stem.position.z=face*.05;handle.add(stem);
    const lever=new THREE.Mesh(new THREE.CapsuleGeometry(.025,.12,4,12),palette.gold);lever.rotation.z=Math.PI/2;lever.position.set(-.065,0,face*.095);handle.add(lever);
    if (label) { const sign = plaque(pivot, label, 0.59, 1.86, face*.13, 0.52, mirror); sign.userData.keepSeparate=true; plaques.push(sign); }
    if (locked) {
    const lock=new THREE.Group();lock.position.set(1.03,.91,face*.125);lock.userData.lockFace=face;pivot.add(lock);
    box(lock,palette.gold,0,0,0,.065,.085,.022);
    const hole=new THREE.Mesh(new THREE.CylinderGeometry(.012,.012,.006,12),palette.dark??palette.trim);
    hole.rotation.x=Math.PI/2;hole.position.z=face*.014;lock.add(hole);
    box(lock,palette.dark??palette.trim,0,-.016,face*.014,.014,.025,.007);
    locks.push(lock);
    }
    handles.push(handle);
  }
  return { frame, pivot, leaf, handle:handles[0], handles, locks, plaques };
}

// Both handles share the moving leaf; use the one facing the actor.
export function doorHandleAt(door,position,lock=false){
 if(!door)return null;
 const point=new THREE.Vector3();
 return (lock?door.locks??[]:door.handles??[door.handle]).filter(Boolean).reduce((best,handle)=>{
  const distance=handle.getWorldPosition(point).distanceToSquared(position);
  return !best||distance<best.distance?{handle,distance}:best;
 },null)?.handle??null;
}

// A framed frosted-glass lantern: canopy, suspension, cap, panes and posts.
// Keep the existing animated mount and its light; no collision changes.
export function buildPendant(parent,palette,bulb){
 const brass=palette.gold, dark=palette.trim;
 const cylinder=(material,r1,r2,h,y)=>{
  const mesh=new THREE.Mesh(new THREE.CylinderGeometry(r1,r2,h,12),material);
  mesh.position.y=y;parent.add(mesh);
 };
 cylinder(brass,.13,.17,.035,.12);
 cylinder(brass,.025,.025,.16,.025);
 cylinder(dark,.09,.17,.08,-.095);
 cylinder(brass,.18,.22,.035,-.155);
 for(const sign of [-1,1]){
  box(parent,bulb,sign*.176,-.27,0,.016,.205,.34);
  box(parent,bulb,0,-.27,sign*.176,.34,.205,.016);
  for(const other of [-1,1])box(parent,brass,sign*.182,-.27,other*.182,.025,.24,.025);
  for(const y of [-.16,-.39]){
   box(parent,brass,sign*.182,y,0,.025,.032,.39);
   box(parent,brass,0,y,sign*.182,.39,.032,.025);
  }
 }
 box(parent,bulb,0,-.383,0,.34,.015,.34);
 cylinder(brass,.07,.025,.045,-.42);
 return parent;
}

export function createHotelRoom(...options) {
  const steps = hotelRoomSteps(...options);
  for (;;) { const { done, value } = steps.next(); if (done) return value; }
}
// Yields between groups of props so upcoming rooms can be built over several frames.
export function* hotelRoomSteps(scene, palette, number, plan, layout) {
  const group = new THREE.Group();
  group.userData.hotelGeometryScope=true;
  group.userData.hotelOwnedResources=[];
  group.visible = false;
  let complete=false;
  try {
    const room=yield* buildHotelRoomSteps(group,palette,number,plan,layout);
    scene?.add(group);
    complete=true;
    return room;
  } finally {
    if(!complete)disposeHotel([group],palette);
  }
}

function* buildHotelRoomSteps(group, palette, number, plan, layout) {
  const {centre:z,depth:DEPTH,width:WIDTH,entryX=0,exitX=0,decoyX=null,bend=0}=layout;
  if(bend)plan={...plan,mirror:layout.renderMirror};
  const x = 40;
  const localEntry=entryX*plan.mirror,localExit=exitX*plan.mirror;
  const turn=plan.layout==='turn'&&!bend,turnX=bend?WIDTH/2-.03:.8,turnZ=BEND_Z;
  const serviceWalls=['storage','chase','finale'].includes(plan.layout);
  const wall=(serviceWalls?palette.serviceWall:['bedroom','library','reception'].includes(plan.layout)?palette.stripeWall:palette.wall).clone();
  if(!serviceWalls)wall.color.setHex([0xe3d7bf,0xb5c5af,0xd3a7a0][plan.tint]);
  const floorMaterial=serviceWalls?palette.stoneFloor:plan.layout==='ballroom'?palette.wideFloor:plan.layout==='maze'?palette.wornFloor:palette.floor;
  group.userData.hotelOwnedResources.push(wall);
  group.position.set(x, 0, z);
  const bounds = { minX: x - WIDTH / 2, maxX: x + WIDTH / 2, minZ: z - DEPTH / 2, maxZ: z + DEPTH / 2 };
  const colliders = [];
  const cutaways = [], cameraObstacles=[];
  function cameraSolid(cx,cz,w,d,minY,maxY){cameraObstacles.push({minX:x+cx*plan.mirror-w/2,maxX:x+cx*plan.mirror+w/2,minZ:z+cz-d/2,maxZ:z+cz+d/2,minY,maxY});}
  const rugObstacles=[],rugAreas=[];
  const CUT_HEIGHT=.28;
  function cutPart(full,cx,cz,w,d,height=HEIGHT,lowWall=true){
    const low=lowWall?new THREE.Group():null;
    if(low){group.add(low);architecturalBox(low,palette.wood,cx,CUT_HEIGHT/2,cz,w,CUT_HEIGHT,d,[.60,1.25]);box(low,palette.trim,cx,CUT_HEIGHT,cz,w+.035,.035,d+.035);low.visible=false;}
    const bounds={min:{x:x+cx*plan.mirror-w/2,y:0,z:z+cz-d/2},max:{x:x+cx*plan.mirror+w/2,y:height,z:z+cz+d/2}};
    cutaways.push({full,low,bounds});
    return full;
  }
  function wallSection(cx,cz,w,d){rugObstacles.push(footprint(cx,cz,w,d));const full=new THREE.Group();group.add(full);full.userData.staticWall=true;return cutPart(full,cx,cz,w,d);}
  function cutDoor(door,cx,cz,w,d){
    const full=new THREE.Group();for(const child of [...door.frame.children])full.add(child);door.frame.add(full);
    cutPart(full,cx,cz,w,d,2.45,false);cutaways.at(-1).door={frame:door.frame,pivot:door.pivot};
  }
  const sideWalls=new Map();
  const closetSlots = slotsFor(plan, DEPTH);
  const reserved = closetSlots.map(closetClearance);
  if(plan.lever)reserved.push(serviceLeverPlacement(DEPTH).clearance);
  reserved.push(...numberedDoorClearances(layout,plan.mirror));
  const solid = (cx, cz, w, d) => ({
    minX: x + cx - w / 2, maxX: x + cx + w / 2, minZ: z + cz - d / 2, maxZ: z + cz + d / 2
  });
  floorSurface(group,floorMaterial,WIDTH,DEPTH);
  const roof=new THREE.Group();group.add(roof);
  box(roof, serviceWalls ? palette.serviceCeiling : palette.ceiling, 0, HEIGHT + 0.05, 0, WIDTH, 0.1, DEPTH);

  for (const side of [-1, 1]) {
    const lateral=bend&&side===1;
    const wallX = side * (WIDTH / 2 + (lateral?-.06:.06));
    if(lateral){
      const decoration=new THREE.Group();group.add(decoration);sideWalls.set(side,decoration);
      for(const [a,b] of wallSpans(-DEPTH/2,DEPTH/2,turnZ,DOOR_OPENING.width)){
        const mid=(a+b)/2,part=wallSection(wallX,mid,.20,b-a);
        buildWall(part,palette,wall,{x:wallX,z:mid,length:b-a,axis:'z',faces:[-side],service:serviceWalls});
      }
      const lintel=new THREE.Group();group.add(lintel);
      buildDoorLintel(lintel,palette,wall,{x:wallX,z:turnZ,length:DOOR_OPENING.width,openingHeight:DOOR_OPENING.height,thickness:WALL_THICKNESS,axis:'z',faces:[-side],service:serviceWalls});
      cutPart(lintel,wallX,turnZ,.14,DOOR_OPENING.width,HEIGHT,false);cutaways.at(-1).bounds.min.y=DOOR_OPENING.height;
    }else{
      const sideWall=wallSection(wallX,0,.20,DEPTH);sideWalls.set(side,sideWall);
      buildWall(sideWall,palette,wall,{x:wallX,z:0,length:DEPTH,axis:'z',faces:[-side],service:serviceWalls});
    }
    const backZ = boundaryWallZ(DEPTH,side);
    if(bend&&side===-1){const full=wallSection(0,backZ,WIDTH,.20);buildWall(full,palette,wall,{x:0,z:backZ,length:WIDTH,faces:[1],service:serviceWalls});continue;}
    const openingX=side===1?localEntry:localExit;
    for(const [left,right] of wallSpans(-WIDTH/2,WIDTH/2,openingX,DOOR_OPENING.width)){
      const cx=(left+right)/2,sideWidth=right-left;
      const full=wallSection(cx,backZ,sideWidth,.20);
      buildWall(full,palette,wall,{x:cx,z:backZ,length:sideWidth,faces:[-side],service:serviceWalls});
    }
    const lintel=new THREE.Group();group.add(lintel);
    buildDoorLintel(lintel,palette,wall,{x:openingX,z:backZ,length:DOOR_OPENING.width,openingHeight:DOOR_OPENING.height,thickness:WALL_THICKNESS,faces:[-side],service:serviceWalls});
    cutPart(lintel,openingX,backZ,DOOR_OPENING.width,.14,HEIGHT,false);
    cutaways.at(-1).bounds.min.y=DOOR_OPENING.height;
  }
  // Adjacent rooms share one threshold and the previous room owns the door.
  const rear = createDoor(group, palette, { x:localEntry,z: DEPTH / 2 - 0.03, label: number === 1 ? 'EXIT' : doorNumber(number - 1), mirror: plan.mirror, locked: false });
  rear.frame.rotation.y = Math.PI;
  rear.frame.visible = number === 1;
  const door = createDoor(group, palette, { x:turn||bend?turnX:localExit,z:turn||bend?turnZ:-DEPTH/2+.03, label: doorNumber(number), mirror: plan.mirror, service: ['storage','chase','finale'].includes(plan.layout), locked: Boolean(plan.keyPlace) });
  let turnCollider=null;
  if(turn){
    // The numbered lateral door leads into a return corridor. The forward
    // boundary is an open arch, not a second numbered door.
    door.frame.rotation.y=-Math.PI/2;
    cutDoor(door,turnX,turnZ,.42,1.64);
    for(const [a,b] of wallSpans(-DEPTH/2,DEPTH/2,turnZ,DOOR_OPENING.width)){
      const mid=(a+b)/2,len=b-a,part=wallSection(turnX,mid,.20,len);
      buildWall(part,palette,wall,{x:turnX,z:mid,length:len,axis:'z',thickness:.14,faces:[-1,1]});
      colliders.push(solid(turnX,mid,.14,len));
    }
    const lintel=new THREE.Group();group.add(lintel);
    buildDoorLintel(lintel,palette,wall,{x:turnX,z:turnZ,length:DOOR_OPENING.width,openingHeight:DOOR_OPENING.height,thickness:.14,axis:'z',faces:[-1,1]});
    cutPart(lintel,turnX,turnZ,.14,DOOR_OPENING.width,HEIGHT,false);
    cutaways.at(-1).bounds.min.y=DOOR_OPENING.height;
    turnCollider=solid(turnX,turnZ,.18,DOOR_OPENING.width);
    const archZ=-DEPTH/2+.045;
    for(const s of [-1,1])box(group,palette.trim,localExit+s*.79,1.21,archZ,.12,2.42,.24);
    box(group,palette.trim,localExit,2.46,archZ,1.7,.12,.24);
  }else if(bend){door.frame.rotation.y=-Math.PI/2;cutDoor(door,turnX,turnZ,.42,1.64);}
  else cutDoor(door,localExit,-DEPTH/2+.03,1.64,.42);
  cutDoor(rear,localEntry,DEPTH/2-.03,1.64,.42);
  let decoy=null;
  const decoys=[];
  if(decoyX!==null){
    const dx=decoyX*plan.mirror,dz=-DEPTH/2+.36;
    // The wrong door is locked and backed by solid wall.
    decoy={...createDoor(group,palette,{x:dx,z:dz,label:doorNumber(number+1),mirror:plan.mirror,service:plan.layout==='chase'}),target:{x:x+decoyX,z:z+dz+.45},label:doorNumber(number+1),rattle:0};
    cutDoor(decoy,dx,dz,1.64,.42);
    decoys.push(decoy);
    // The false leaf is solid even though the wall behind it is already closed.
    colliders.push(solid(dx,dz,1.44,.18));
    if(plan.layout==='chase'&&!bend){
      const cue=new THREE.MeshBasicMaterial({color:0xd4b471});
      box(group,cue,localExit,2.54,-DEPTH/2+.24,.54,.07,.035);
    }
  }
  if(layout.junction){
    // A second false leaf on the opposite side; the real side exit remains physical.
    const dx=-WIDTH/2+.36,dz=-1.35,label=doorNumber(Math.max(1,number-2));
    const sideDecoy={...createDoor(group,palette,{x:dx,z:dz,label,mirror:plan.mirror}),target:{x:x+(dx+.45)*plan.mirror,z:z+dz},label,rattle:0};
    sideDecoy.frame.rotation.y=Math.PI/2;cutDoor(sideDecoy,dx,dz,.42,1.64);
    colliders.push(solid(dx,dz,.18,1.44));decoys.push(sideDecoy);
  }
  const lights = [];
  const moving = [];
  const circuits = [];
  const desks = [];
  const sideDoors = [];
  let sideKey = null;
  let sideKeyTarget = null;
  let surfaceTarget = null;
  let terminalDisplay = null;
  const bulbMaterial = palette.glass.clone();
  group.userData.hotelOwnedResources.push(bulbMaterial);
  const fixtures = plan.layout === 'corridor' ? corridorFixtures() : [-2.3, 2.1].map(z => ({ x: 0, z, range: 8, strength: 1 }));
  yield;
  for (const { x: fx, z: dz, range, strength } of fixtures) {
    yield;
    if (plan.layout !== 'corridor') box(roof, palette.trim, 0, 2.70, dz, WIDTH, 0.16, 0.20);
    const pendant = new THREE.Group();
    pendant.position.set(fx, 2.65, dz);
    group.add(pendant);
    buildPendant(pendant,palette,bulbMaterial);
    moving.push({ node: pendant, kind: 'lamp', z: dz, x: fx });
    lights.push({ x: fx, y: 2.24, z: dz, mount: pendant, range, strength });
  }
  // Recessed electrical panel near the entrance; it does not occupy floor space.
  let powerPanel=null;
  if(plan.powerPanel){
    const panelX=turn||bend?-.9:1.22;
    const panel=new THREE.Group();panel.position.set(panelX,1.32,DEPTH/2-.16);group.add(panel);
    box(panel,palette.dark,0,0,0,.37,.46,.12);
    box(panel,palette.trim,0,0,-.075,.32,.4,.035);
    const ledMat=new THREE.MeshStandardMaterial({color:0x8ba58b,emissive:0x436e46,emissiveIntensity:.65});
    const led=box(panel,ledMat,.09,.13,-.10,.045,.045,.018);
    const handle=box(panel,palette.gold,-.055,-.055,-.12,.075,.14,.065);
    powerPanel={handle,led,ledMat,target:{x:x+panelX*plan.mirror,z:z+DEPTH/2-.85}};
  }
  if(plan.lever){
    const {x:px,z:pz,targetZ,yaw}=serviceLeverPlacement(DEPTH);
    const panel=new THREE.Group();panel.position.set(px,1.28,pz);panel.rotation.y=yaw;group.add(panel);
    box(panel,palette.dark,0,0,0,.48,.62,.16);
    box(panel,palette.trim,0,0,.09,.41,.55,.035);
    for(const sx of [-1,1])for(const sy of [-1,1])box(panel,palette.gold,sx*.165,sy*.23,.115,.025,.025,.015);
    const ledMat=new THREE.MeshStandardMaterial({color:0xc05d40,emissive:0x8a2619,emissiveIntensity:.65});
    box(panel,ledMat,0,.19,.12,.075,.055,.025);
    const handle=box(panel,palette.gold,0,-.035,.18,.10,.24,.095);
    plaque(panel,'RELEASE',0,.42,.13,.44,plan.mirror);
    for(const side of [-1,1])box(panel,palette.trim,side*.14,-.13,.12,.038,.24,.035);
    box(panel,palette.wood,0,-.35,.09,.39,.055,.075);
    const exitLed=new THREE.MeshBasicMaterial({color:0x8a3021});
    box(group,exitLed,localExit,2.53,-DEPTH/2+.16,.18,.08,.035);
    circuits.push({index:0,handle,ledMat,exitLed,target:{x:x+px*plan.mirror,z:z+targetZ}});
  }
  // A dresser, drawer pulls, a book and a small framed picture.
  const {x:tableX,z:tableZ}=dresserPlacement(plan,DEPTH,WIDTH,bend);
  const dy = y => y * 0.76;
  const decor=plan.decorSeed??number,props=dresserProps(decor);
  const setProp=(node,pose,cx,cy,cz)=>{node.position.set(cx+pose.x,cy,cz+pose.z);node.rotation.y=pose.yaw;};
  let keyHintPlace = plan.keyPlace;
  box(group, palette.wood, tableX, dy(0.48), tableZ, 0.9, dy(0.89), 1.15);
  box(group, palette.trim, tableX, dy(0.95), tableZ, 1.0, dy(0.10), 1.23);
  // Bracket feet, a plinth, corner pilasters and framed ends finish the carcass.
  box(group,palette.trim,tableX,.055,tableZ,.94,.075,1.19);
  box(group,palette.gold,tableX,dy(.885),tableZ,.93,.014,1.18);
  for(const sz of [-1,1]){
    box(group,palette.trim,tableX-.455,dy(.49),tableZ+sz*.55,.035,dy(.78),.055);
    for(const sx of [-1,1])box(group,palette.trim,tableX+sx*.41,.03,tableZ+sz*.535,.12,.06,.12);
    for(const sx of [-.36,.36])box(group,palette.trim,tableX+sx,dy(.49),tableZ+sz*.578,.07,dy(.74),.018);
    for(const y of [.17,.81])box(group,palette.trim,tableX,dy(y),tableZ+sz*.578,.68,.055,.018);
  }
  const drawers = [0.27, 0.53, 0.78].map((y, index) => {
    const drawer = new THREE.Group();
    drawer.position.set(tableX - 0.46, dy(y), tableZ);
    drawer.scale.y = 0.76;
    group.add(drawer);
    box(drawer, palette.trim, 0, 0, 0, 0.045, 0.22, 1.04);
    // Raised drawer field, brass rosettes and a rounded pull move with the drawer.
    box(drawer,palette.wood,-.027,0,0,.018,.155,.90);
    for(const dz of [-.10,.10])box(drawer,palette.gold,-.05,0,dz,.035,.065,.065);
    const handle=new THREE.Mesh(new THREE.CapsuleGeometry(.018,.18,4,8),palette.gold);
    handle.rotation.x=Math.PI/2;handle.position.x=-.085;drawer.add(handle);
    box(drawer, palette.wood, 0.23, -0.085, 0, 0.46, 0.04, 1);
    for (const side of [-1, 1]) box(drawer, palette.wood, 0.23, 0, side * 0.48, 0.46, 0.16, 0.04);
    return { mesh: drawer, handle, index, target: { x: x + tableX - 0.90, z: z + tableZ } };
  });
  if(plan.layout!=='chase'&&decor%5!==0){
    const pile=new THREE.Group();group.add(pile);setProp(pile,props.books,tableX,dy(1.0),tableZ);
    const dresserBooks=new THREE.Group();pile.add(dresserBooks);
    box(dresserBooks,palette.red,0,.03,0,.27,.06,.21);
    const paper=box(dresserBooks,palette.paper,.015,.076,-.008,.24,.032,.19);paper.rotation.y=.14;
    mountArt(pile,'books',{x:0,y:0,z:0,w:.27,h:.13,d:.21},dresserBooks);
  }
  if(!['chase','storage','finale'].includes(plan.layout))painting(sideWalls.get(1),palette,WIDTH/2-.13,1.77,tableZ,1,number%3,.73,plan.mirror);
  colliders.push({...solid(tableX, tableZ, 1.0, 1.23), topY: dy(1.0)});
  const key = new THREE.Group();
  // Rest the key flat on the actual support instead of floating at its centre.
  const keyShape=keyModel();keyShape.scale.setScalar(1.7);key.add(restModel(keyShape));
  key.visible = false;
  if (plan.keyPlace === 'drawer') {
    setProp(key,drawerPose(decor,plan.keyDrawer,'key'),0,-.065,0);
    drawers[plan.keyDrawer].mesh.add(key);
  }
  else group.add(key);
  const battery = new THREE.Group();
  const batteryVisual=new THREE.Group();
  const cell = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.17, 16), palette.gold);
  batteryVisual.add(cell);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.10, 16), palette.dark);
  band.position.y = -0.035;
  batteryVisual.add(band);
  const terminal = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.018, 12), palette.paper);
  terminal.position.y = 0.094;
  batteryVisual.add(terminal);
  box(batteryVisual, palette.paper, 0, -0.035, 0.056, 0.036, 0.012, 0.004);
  batteryVisual.rotation.z=Math.PI/2;battery.add(restModel(batteryVisual));
  setProp(battery,props.battery,tableX,dy(1.0),tableZ);
  battery.visible = plan.battery;
  group.add(battery);

  // Distinct furniture silhouettes in each layout; keep the centre route and closet clear.
  function furniture(cx, cz, w, d, h, material = palette.wood) {
    box(group, material, cx, h / 2, cz, w, h, d);
    colliders.push({...solid(cx, cz, w, d), ...(h < 1.45 ? {topY: h} : {})});
  }
  function largeDesk(cx, cz, approachSide = 1) {
    const {width: w, depth: d, clearance} = LARGE_DESK;
    const desk = new THREE.Group();
    desk.position.set(cx, 0, cz); group.add(desk);
    for (const dx of [-0.94, 0.94]) for (const dz of [-0.62, 0.62]) {
      turnedLeg(desk, palette, dx, dz, clearance, .075);
      box(desk, palette.wood, dx, clearance - .075, dz, .15, .15, .15);
      colliders.push(solid(cx + dx, cz + dz, 0.15, 0.15));
    }
    box(desk, palette.wood, 0, clearance + 0.055, 0, w, 0.11, d);
    box(desk, palette.trim, 0, clearance + 0.12, 0, w + 0.06, 0.035, d + 0.06);
    // Drawer fronts with brass knobs along both long sides, above the clear space.
    for (const side of [-1, 1]) for (const dx of [-.62, 0, .62]) {
      box(desk, palette.trim, dx, clearance + .055, side * (d / 2 + .004), .56, .078, .018);
      turned(desk, palette.gold, dx, clearance + .055, side * (d / 2 + .012), 'knob', [[0, .022], [.013, .018], [.016, .009], [.007, 0], [0, 0]], 12).rotation.x = side * Math.PI / 2;
    }
    const top = clearance + .1375;
    // Leather inlay with a brass fillet, a ledger, papers, an inkwell and a pen.
    box(desk, palette.gold, 0, top + .0005, 0, w - .22, .004, d - .22);
    box(desk, palette.red, 0, top + .002, 0, w - .25, .004, d - .25);
    const ledger = new THREE.Group(); ledger.position.set(-.30, top + .004, .1); ledger.rotation.y = .12; desk.add(ledger);
    box(ledger, palette.dark, 0, .004, 0, .34, .008, .47);
    box(ledger, palette.paper, .004, .022, 0, .32, .028, .45);
    box(ledger, palette.dark, 0, .040, 0, .34, .008, .47);
    box(ledger, palette.gold, -.02, .045, 0, .16, .003, .09);
    for (const [turn, lift] of [[0, 0], [.18, .004], [-.1, .008]]) box(desk, palette.paper, .45, top + .006 + lift, -.25, .30, .003, .22).rotation.y = turn;
    turned(desk, palette.dark, .12, top + .004, -.34, 'inkwell', [[0, 0], [.04, 0], [.042, .03], [.022, .042], [.022, .052], [.027, .055], [0, .055]], 14);
    box(desk, palette.gold, .28, top + .010, -.36, .16, .009, .009).rotation.y = .5;
    const bounds = { ...solid(cx, cz, w, d), seatedPass: true, pronePass: true, clearance, topY: clearance + 0.14 };
    cameraSolid(cx,cz,w+.06,d+.06,clearance,clearance+.15);
    colliders.push(bounds);
    desks.push({ bounds, cx, cz, approachSide });
    moving.push({ node: desk, kind: 'desk', x: cx, z: cz });
  }
  let bedCollider = null;
  let bedX = -2.1, bedZ = -2.1;
  const lowPass=plan.layout==='chase'?chaseLowPass(number):null;
  if(plan.layout==='chase'){
    const guidance=new THREE.MeshBasicMaterial({color:0xe2bc78});
    if(lowPass){
      const {z:cz,clearance,depth}=lowPass;
      // Fallen timber header: a visible underside and short traversal.
      box(group,palette.trim,0,clearance+.18,cz,WIDTH,.36,depth);
      box(group,palette.wood,0,clearance+.36,cz,WIDTH,.12,depth+.07);
      for(const sx of [-1,1])box(group,palette.gold,sx*1.2,clearance+.08,cz+depth/2+.015,.23,.045,.04);
      colliders.push({...solid(0,cz,WIDTH,depth),crouchPass:true});
    }
    for(const obstacle of chaseLayout(number,30,bend)){
      const {x:cx,z:cz,w,d,h}=obstacle;
      // The silhouette matches the collision footprint. Low obstacles are
      // overturned cabinets; taller ones are shelves and closed cupboards.
      const debris=new THREE.Group();debris.position.set(cx,0,cz);group.add(debris);
      const fallback=new THREE.Group();debris.add(fallback);
      const low=h<.5,open=(number+Math.round(cz*10))%2===0;
      const border=Math.min(.09,h*.18,d*.15);
      box(fallback,palette.wood,0,border/2,0,w,border,d);
      box(fallback,palette.wood,0,h-border/2,0,w,border,d);
      for(const s of [-1,1])box(fallback,palette.trim,s*(w-border)/2,h/2,0,border,h-2*border,d);
      box(fallback,palette.wood,0,h/2,-(d-border)/2,w-2*border,h-2*border,border);
      if(open&&!low){
        for(const y of [h/3,2*h/3])box(fallback,palette.wood,0,y,0,w-2*border,border,d);
        box(fallback,palette.trim,0,h/2,0,border,h-2*border,d);
      }else{
        for(const s of [-1,1]){
          box(fallback,palette.wood,s*w*.23,h/2,(d-border)/2,w*.44,h-2*border,border);
          box(fallback,palette.gold,s*.08,h/2,d/2-.005,.035,.07,.025);
        }
      }
      // CC0 furniture assets are fitted to the actual blocker, not added
      // over the fallback. Loading failures leave a coherent visual.
      mountArt(debris,open&&!low?'shelf':'cabinet',{x:0,y:0,z:0,w,h,d,yaw:0},fallback);
      colliders.push({...solid(cx,cz,w,d),...(h<1.45?{topY:h}:{})});
      // Place book models on the obstacle only, never across the safe lane.
      if(!low){
        const bookFallback=new THREE.Group();debris.add(bookFallback);
        box(bookFallback,palette.red,-w*.18,h+.025,0,.22,.05,.18);
        mountArt(debris,'books',{x:-w*.18,y:h,z:0,w:.25,h:.09,d:.20,yaw:Math.PI/2},bookFallback);
      }
      // Guidance stays on the open side of the obstacle.
      for(const lane of chaseLanes(obstacle,bend)){
        for(const side of [-1,1]){
          const arrow=box(group,guidance,lane+side*.17,.024,cz+.65,.045,.025,.46);
          arrow.rotation.y=side*.65;
        }
        box(group,guidance,lane,.024,cz+1.0,.055,.026,.56);
      }
    }
    const exitMarker=new THREE.Group();group.add(exitMarker);
    exitMarker.position.set(bend?turnX-.15:localExit,0,bend?turnZ:-DEPTH/2+.18);
    if(bend)exitMarker.rotation.y=-Math.PI/2;
    for(const side of [-1,1])box(exitMarker,guidance,side*.79,1.45,0,.065,1.3,.045);
    box(exitMarker,guidance,0,2.44,0,1.62,.065,.045);
    if(bend){
      // Directional floor arrow points toward the real side opening.
      box(group,guidance,2.15,.027,turnZ,.65,.025,.055);
      for(const side of [-1,1]){const arrow=box(group,guidance,2.52,.027,turnZ+side*.13,.36,.025,.05);arrow.rotation.y=side*.66;}
    }
  } else if (plan.layout === 'bedroom') {
    const ports = [...reserved, footprint(localEntry,DEPTH/2-1,1.8,2), ...colliders.map(b=>({minX:b.minX-x,maxX:b.maxX-x,minZ:b.minZ-z,maxZ:b.maxZ-z}))];
    const positions = [-2.1,2.1].flatMap(cx=>[-2.1,-1.5,-.9,-.3,.3,.9,1.5,2.1].map(cz=>({cx,cz})));
    const clearPorts = ({cx,cz})=> {
      const bounds=footprint(cx,cz,1.6,2.22);
      const approach=footprint(cx-Math.sign(cx)*1.15,cz,.65,.85);
      return bounds.minZ>=-DEPTH/2+.15 && bounds.maxZ<=DEPTH/2-.15 && !ports.some(p=>overlaps(bounds,p,.20)||overlaps(approach,p,.05));
    };
    const spot = positions.find(p=>p.cx===-2.1&&clearPorts(p)) ?? positions.find(clearPorts);
    if(spot){
    bedX=spot.cx;bedZ=spot.cz;
    bedCollider = { ...solid(bedX, bedZ, 1.55, 2.1), pronePass: true, topY: 0.94 };
    for (const dx of [-0.64, 0.64]) for (const dz of [-0.91, 0.91]) colliders.push(solid(bedX + dx, bedZ + dz, 0.12, 0.12));
    for (const dx of [-0.64, 0.64]) for (const dz of [-0.91, 0.91])
      turnedLeg(group, palette, bedX + dx, bedZ + dz, 0.64, .062);
    const bedTop=new THREE.Group();group.add(bedTop);
    cameraSolid(bedX,bedZ,1.6,2.22,.62,1.05);
    cameraSolid(bedX,bedZ-1.02,1.60,.12,.17,1.47);
    box(bedTop, palette.wood, bedX, 0.69, bedZ, 1.55, 0.14, 2.1);
    for (const side of [-1, 1]) box(bedTop, palette.trim, bedX + side * .765, .69, bedZ, .03, .075, 1.9);
    cushion(bedTop, palette.paper, bedX, 0.85, bedZ + .01, 1.46, 0.18, 1.96, { radius: .06, crown: .008, segments: 10 });
    // The quilt drapes over the sides; its turned-down edge shows the lining.
    cushion(bedTop, palette.red, bedX, .895, bedZ + .30, 1.53, .15, 1.36, { radius: .055, crown: .022, segments: 12 });
    cushion(bedTop, palette.paper, bedX, .965, bedZ - .37, 1.50, .035, .20, { radius: .016, crown: .012, segments: 8 });
    const pillowFallback=new THREE.Group();bedTop.add(pillowFallback);
    for(const side of [-1,1]){
      const pillow=cushion(pillowFallback,palette.paper,bedX+side*.36,1.0,bedZ-.72,.62,.085,.38,{radius:.04,crown:.045,segments:10});
      pillow.rotation.set(-.10,(decor%9-4)*.02+side*.05,0);
    }
    // Headboard: framed panels between posts with finials, under a moulded rail.
    box(bedTop, palette.trim, bedX, 0.82, bedZ-1.02, 1.50, 1.18, 0.07);
    for(const side of [-1,1]){
      box(bedTop,palette.wood,bedX+side*.75,.80,bedZ-1.02,.10,1.26,.12);
      turned(bedTop,palette.gold,bedX+side*.75,1.43,bedZ-1.02,'finial',[[0,.115],[.018,.108],[.038,.08],[.036,.058],[.018,.04],[.03,.026],[.045,.012],[.045,0],[0,0]],16);
      box(bedTop,palette.wood,bedX+side*.36,1.17,bedZ-.975,.60,.30,.03);
      box(bedTop,palette.trim,bedX+side*.36,1.17,bedZ-.957,.48,.18,.02);
    }
    box(bedTop, palette.wood, bedX, 1.40, bedZ-1.02, 1.56, .07, .13);
    box(bedTop, palette.gold, bedX, 1.355, bedZ-.965, 1.40, .016, .02);
    // Footboard.
    box(bedTop, palette.wood, bedX, .78, bedZ+1.02, 1.56, .30, .07);
    box(bedTop, palette.trim, bedX, .78, bedZ+1.06, 1.30, .18, .02);
    }
  } else if (plan.layout === 'corridor') {
    // Six real rooms separated from the central passage by partition walls.
    const corridorX = CORRIDOR.halfAisle;
    const opening = DOOR_OPENING.width;
    for (const slot of sideSlots()) {
      yield;
      const { index, side, z: cz } = slot;
      const wx = side * corridorX;
      const span = (CORRIDOR.depth - opening) / 2;
      for (const sign of [-1, 1]) {
        const zz = cz + sign * (opening / 2 + span / 2);
        const partition=wallSection(wx,zz,.20,span);
        buildWall(partition,palette,wall,{x:wx,z:zz,length:span,thickness:.14,axis:'z',faces:[-1,1]});
        colliders.push(solid(wx, zz, 0.14, span));
      }
      const lintel=new THREE.Group();group.add(lintel);
      buildDoorLintel(lintel,palette,wall,{x:wx,z:cz,length:opening,openingHeight:DOOR_OPENING.height,thickness:.14,axis:'z',faces:[-1,1]});
      cutPart(lintel,wx,cz,.14,opening,HEIGHT,false);cutaways.at(-1).bounds.min.y=DOOR_OPENING.height;
      const inner = createDoor(group, palette, { x: wx, z: cz, label: String.fromCharCode(65+index), locked: index === plan.sideLocked });
      inner.frame.rotation.y = side * Math.PI / 2;
      cutDoor(inner,wx,cz,.42,1.64);
      sideDoors.push({ ...inner, index, side, target: { x: x + wx, z: z + cz }, collider: solid(wx, cz, 0.18, 1.20) });
      if (index < 4) {
        const zz = cz - CORRIDOR.depth / 2;
        const cx=side*(corridorX+WIDTH/2)/2,w=WIDTH/2-corridorX;
        const full=wallSection(cx,zz,w,.14);
        buildWall(full,palette,wall,{x:cx,z:zz,length:w,thickness:.14,faces:[-1,1]});
        colliders.push(solid(side * (corridorX + WIDTH / 2) / 2, zz, WIDTH / 2 - corridorX, 0.14));
      }
      // Vary interior fittings: writing desk, stacked luggage, or bookcase.
      const {x: sx, z: sz} = corridorFurniture(index, side, cz);
      const type = (index + plan.tint + ((decor >>> (index*3)) & 3)) % 3;
      if (index === 2) {
        largeDesk(sx, sz, -side);
      } else if (type === 0) {
        woodenTable(group,palette,sx,sz,1.03,.76,SMALL_DESK_HEIGHT+.04);
        box(group, palette.paper, sx, SMALL_DESK_HEIGHT + 0.06, sz + 0.18, 0.30, 0.035, 0.25);
      } else if (type === 1) {
        const fallback=new THREE.Group();group.add(fallback);
        box(fallback, palette.wood, sx, 0.43, sz, 1.04, 0.86, 0.76);
        box(fallback, palette.trim, sx, 0.88, sz, 1.10, 0.09, 0.8);
        for (const dx of [-0.32, 0.32]) box(fallback, palette.gold, sx + dx, 0.48, sz + 0.39, 0.055, 0.7, 0.03);
        mountArt(group,'cabinet',{x:sx,y:0,z:sz,w:1.10,h:.925,d:.80},fallback);
      } else {
        const shelf = new THREE.Group();
        shelf.position.set(sx, 0, sz); group.add(shelf);
        const fallback=new THREE.Group();shelf.add(fallback);
        box(fallback, palette.wood, 0, 0.9, -0.30, 1.03, 1.8, 0.08);
        for (const dx of [-0.5, 0.5]) box(fallback, palette.wood, dx, 0.9, 0, 0.08, 1.8, 0.68);
        for (const y of [0.15, 0.88, 1.77]) box(fallback, palette.trim, 0, y, 0, 1.03, 0.08, 0.68);
        for (let j = 0; j < 4; j++) box(fallback, [palette.red, palette.paper, palette.dark][j % 3], -0.35 + j * 0.17, 1.10, -0.10, 0.12, 0.35, 0.26);
        // Keep the known shelf height wherever a key may sit.
        if(index!==plan.keySide&&index!==plan.sideKeyRoom){
          mountArt(shelf,'shelf',{x:0,y:0,z:0,w:1.03,h:1.81,d:.68},fallback);
          mountArt(shelf,'books',{x:0,y:1.81,z:0,w:.55,h:.20,d:.26});
        }
        moving.push({ node: shelf, kind: 'shelf', z: sz, x: sx });
      }
      // Reserve actual furniture and hiding approaches before placing possessions.
      const occupied=[...reserved,...colliders.map(b=>({minX:b.minX-x,maxX:b.maxX-x,minZ:b.minZ-z,maxZ:b.maxZ-z}))];
      const accessory=guestAccessoryPlacement(decor,index,side,cz,occupied);
      if(accessory){
        const {x:ax,z:az,w,d,h,type:kind}=accessory;
        const fallback=new THREE.Group();group.add(fallback);
        if(kind==='crate'){
          box(fallback,palette.wood,ax,.23,az,w,.46,.42);
          box(fallback,palette.gold,ax,.46,az,.28,.045,.08);
          mountArt(group,'crate',{x:ax,y:0,z:az,w,h,d:.42,yaw:side*.15},fallback);
        }else{
          woodenTable(group,palette,ax,az,w,d,h);
          mountArt(group,kind,{x:ax+side*.07,y:h,z:az-.06,w:.23,h:.32,d:.23,yaw:side*.2});
        }
        colliders.push({...solid(ax,az,w,d),topY:h});
      }
      // A small rug identifies the guest room without changing collision geometry.
      const rug=buildRug(group,{...palette,carpet:index%2?palette.alternateRug:palette.carpet},1.35,1.75,cz+.12);
      rug.position.x=side*3.18;
      rugAreas.push({x:side*3.18,z:cz+.12,w:1.35,d:1.75});
      if (index !== 2) colliders.push({...solid(sx, sz, 1.10, 0.80), ...(type === 0 ? {topY: SMALL_DESK_HEIGHT + 0.04} : type === 1 ? {topY: 0.925} : {})});
      const itemY=index===2?LARGE_DESK.clearance+.14:type===0?SMALL_DESK_HEIGHT+.04:type===1?.925:.92;
      const itemX = sx;
      if (index === plan.keySide) {
        const pose=guestKeyPose(decor,index,type);
        setProp(key,pose,itemX,itemY,sz);
        surfaceTarget = { x: x + itemX, z: z + sz + (index === 2 ? 1.0 : 0.72) };
      }
      if (index === plan.sideKeyRoom) {
        sideKey = key.clone(true);
        const pose=guestKeyPose(decor,index,type,true);
        setProp(sideKey,pose,itemX,itemY,sz);
        sideKey.visible = true;
        group.add(sideKey);
        sideKeyTarget = { x: x + itemX, z: z + sz + (index === 2 ? 1.0 : 0.72) };
      }
    }
  } else if (plan.layout === 'finale') {
    // A spacious service hall: all three controls are on free wall sections,
    // away from the wardrobe alcoves and the central exit route.

    for(const [index,side,cz] of [[0,-1,2.8],[1,1,-2.8],[2,-1,-2.8]]){
      const panel=new THREE.Group();panel.position.set(side*(WIDTH/2-.17),1.22,cz);
      panel.rotation.y=-side*Math.PI/2;group.add(panel);
      box(panel,palette.dark,0,0,0,.58,.65,.18);
      box(panel,palette.trim,0,0,.11,.5,.56,.055);
      const ledMat=new THREE.MeshStandardMaterial({color:0xc05d40,emissive:0x8a2619,emissiveIntensity:.7});
      box(panel,ledMat,.13,.17,.15,.09,.09,.04);
      const handle=box(panel,palette.gold,-.08,-.04,.19,.1,.22,.10);
      plaque(panel,String(index+1),0,.41,.12,.30);
      circuits.push({index,handle,ledMat,target:{x:x+side*(WIDTH/2-.95),z:z+cz}});
    }
    const exitLights=new THREE.Group();group.add(exitLights);
    for(let index=0;index<3;index++){
      const material=new THREE.MeshBasicMaterial({color:0x8a3021});
      box(exitLights,material,(index-1)*.42,2.53,-DEPTH/2+.18,.26,.10,.04);
      circuits[index].exitLed=material;
    }
    for(const side of [-1,1])for(const cz of [-4.5,4.5]){
      box(group,palette.gold,side*4.7,2.35,cz,.24,.12,.24);
    }
  } else if (plan.layout === 'ballroom') {
    // A broad ceremonial hall with an open central aisle and side alcoves.

    for (const sx of [-1, 1]) {
      for (const cz of [-4.4, 0, 4.4]) {
        const cx = sx * 3.65;
        if (reserved.some(b => overlaps(footprint(cx, cz, 0.64, 0.64), b, 0.18))) continue;
        column(group, palette, cx, cz, .64, HEIGHT);
        colliders.push(solid(cx, cz, .64, .64));
      }
      for (const cz of [-2.5, 2.8]) {
        upholsteredBench(group,palette,sx*4.45,cz,.85,1.7,.58);
        colliders.push({...solid(sx*4.45,cz,.85,1.7),topY:.58});
      }
      for (const cz of [-4, 0, 4]) {
        painting(sideWalls.get(sx),palette,sx*5.0,1.65,cz,sx,(number+Math.round(cz/4)+3)%3,.94,plan.mirror);
      }
    }
    largeDesk(-2.1, -2.5, 1);
    // Suspended chandelier, animated around its actual ceiling mount.
    const chandelier = new THREE.Group();
    chandelier.position.set(0, 2.76, 0); group.add(chandelier);
    turned(chandelier,palette.gold,0,-.60,0,'chandelier-stem',[[0,0],[.02,.01],[.045,.04],[.025,.075],[.06,.12],[.10,.20],[.085,.27],[.03,.32],[.03,.42],[.055,.45],[.03,.48],[.02,.56]],20);
    turned(chandelier,palette.gold,0,-.02,0,'ceiling-rose',[[.05,0],[.09,.02],[.16,.04],[.18,.06]],24);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.78, 0.022, 10, 64), palette.gold);
    ring.rotation.x = Math.PI / 2; ring.position.y = -0.44; chandelier.add(ring);
    for (let n = 0; n < 8; n++) {
      const a = n * Math.PI / 4;
      const sx=Math.sin(a),cz=Math.cos(a);
      // Curved arm, drip pan, candle and flame-shaped bulb.
      shape(chandelier,palette.gold,'arm:'+n,()=>new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(new THREE.Vector3(sx*.08,-.30,cz*.08),new THREE.Vector3(sx*.45,-.66,cz*.45),new THREE.Vector3(sx*.78,-.43,cz*.78)),14,.014,7),0,0,0);
      turned(chandelier,palette.gold,sx*.78,-.42,cz*.78,'drip-pan',[[0,0],[.03,0],[.07,.022],[.074,.03],[.03,.022],[.026,.05],[0,.05]],14);
      turned(chandelier,palette.paper,sx*.78,-.38,cz*.78,'candle',[[.021,0],[.021,.10],[0,.104]],12);
      turned(chandelier,bulbMaterial,sx*.78,-.28,cz*.78,'flame',[[0,0],[.018,.012],[.026,.035],[.018,.065],[.006,.092],[0,.10]],12);
    }
    moving.push({ node: chandelier, kind: 'lamp', x: 0, z: 0 });
  } else if (plan.layout === 'maze') {
    for (const {x:cx,z:cz,length} of mazePartitions(plan.decorSeed,WIDTH)) {
      const partition=wallSection(cx,cz,length+.04,.24);
      buildWall(partition,palette,wall,{x:cx,z:cz,length,thickness:.18,faces:[-1,1]});
      colliders.push(solid(cx, cz, length, 0.24));
    }
  } else if (plan.layout === 'library') {
    for (const dz of [-2.8, -1.7]) {
      const shelfGroup = new THREE.Group();
      shelfGroup.position.set(-2.83, 0, dz);
      group.add(shelfGroup);
      cutPart(shelfGroup,-2.63,dz,.85,1.02,2.35);
      colliders.push(solid(-2.63, dz, 0.85, 1.02));
      box(shelfGroup, palette.trim, 0, 1.17, 0, 0.10, 2.35, 1.02);
      for (const side of [-1, 1]) box(shelfGroup, palette.wood, .30, 1.13, side * .495, .46, 2.26, .045);
      box(shelfGroup, palette.trim, .30, .06, 0, .50, .12, 1.04);
      box(shelfGroup, palette.trim, .30, 2.27, 0, .52, .10, 1.08);
      box(shelfGroup, palette.gold, .565, 2.23, 0, .012, .014, 1.02);
      moving.push({ node: shelfGroup, kind: 'shelf', z: dz, x: -2.83 });
      for (let shelf = 0; shelf < 4; shelf++) {
        const y = 0.35 + shelf * 0.48;
        box(shelfGroup, palette.wood, 0.32, y - 0.16, 0, 0.40, 0.055, 0.98);
        bookRow(shelfGroup,palette,.50,y-.1325,0,.90,number*97+shelf*31+Math.round(dz*10)+500);
      }
    }
  } else if (plan.layout === 'storage') {
    for (let i = 0; i < 3; i++) {
      const dz = -2.9 + i * 0.75;
      const height=.55+(i%2)*.4;
      const fallback=new THREE.Group();group.add(fallback);
      box(fallback,palette.wood,-2.68,height/2,dz,.78,height,.66);
      box(fallback,palette.trim,-2.68,.31,dz,.8,.055,.68);
      colliders.push({...solid(-2.68,dz,.78,.66),topY:height});
      mountArt(group,'crate',{x:-2.68,y:0,z:dz,w:.78,h:height,d:.66,yaw:i*Math.PI/2},fallback);
    }
  } else if (plan.layout === 'reception') {
    furniture(-2.08, -2.0, 1.68, 1.0, 1.04);
    box(group, palette.trim, -2.08, 1.06, -2.0, 1.82, 0.09, 1.1);
    // Panelled front and ends, a plinth and a brass foot rail.
    box(group, palette.trim, -2.08, .07, -2.0, 1.74, .14, 1.06);
    box(group, palette.gold, -2.08, .995, -2.0, 1.71, .016, 1.03);
    for (const side of [-1, 1]) {
      for (const px of [-.56, 0, .56]) {
        box(group, palette.trim, -2.08 + px, .56, -2.0 + side * .508, .48, .70, .022);
        box(group, palette.wood, -2.08 + px, .56, -2.0 + side * .519, .36, .58, .020);
      }
      box(group, palette.trim, -2.08 + side * .848, .56, -2.0, .022, .70, .80);
      box(group, palette.wood, -2.08 + side * .859, .56, -2.0, .020, .58, .68);
    }
    const lampFallback=new THREE.Group();group.add(lampFallback);
    box(lampFallback,palette.gold,-1.8,1.16,-2,.19,.16,.19);
    mountArt(group,'lamp',{x:-1.8,y:1.105,z:-2,w:.24,h:.39,d:.24},lampFallback);
    if(number!==1){
      const radioFallback=new THREE.Group();group.add(radioFallback);
      box(radioFallback,palette.dark,-2.4,1.16,-2,.35,.12,.27);
      mountArt(group,'radio',{x:-2.4,y:1.105,z:-2,w:.40,h:.24,d:.20},radioFallback);
    }
    if (number === 1) {
      // Reception workstation: separate case, recessed display, keyboard and indicator.
      const casing=new THREE.MeshStandardMaterial({color:0x908b77,roughness:.78});
      const bezel=new THREE.MeshStandardMaterial({color:0x343b35,roughness:.72});
      box(group,casing,-2.15,1.17,-2.19,.53,.10,.34);
      box(group,casing,-2.15,1.29,-2.20,.20,.18,.19);
      box(group,casing,-2.15,1.53,-2.24,.69,.49,.33);
      box(group,bezel,-2.15,1.54,-2.06,.62,.41,.045);
      const paintTerminal=(ctx,mode)=>{
        ctx.fillStyle='#211d19';ctx.fillRect(0,0,256,256);
        ctx.strokeStyle='#8e7450';ctx.lineWidth=2;ctx.strokeRect(12,16,232,224);
        // The feathered crest echoes the brass signs and the terminal dialog.
        ctx.fillStyle='#b79a69';
        for(const side of [-1,1]){
          ctx.save();ctx.translate(128,85);ctx.scale(side,1);
          for(let feather=0;feather<5;feather++){
            const length=86-feather*11,y=-32+feather*10;
            ctx.beginPath();ctx.moveTo(5,21);
            ctx.quadraticCurveTo(31,y-8,length,y);
            ctx.quadraticCurveTo(length-14,y+19,5,21);
            ctx.fill();
          }
          ctx.restore();
        }
        ctx.fillStyle='#30271e';ctx.strokeStyle='#c4a371';
        ctx.beginPath();ctx.moveTo(128,57);ctx.lineTo(143,66);ctx.lineTo(143,94);ctx.lineTo(128,108);ctx.lineTo(113,94);ctx.lineTo(113,66);ctx.closePath();ctx.fill();ctx.stroke();
        ctx.fillStyle='#e3cba0';ctx.textAlign='center';ctx.font='bold 21px Georgia,serif';ctx.fillText('H',128,88);
        ctx.font='bold 21px Georgia,serif';ctx.fillText('NIGHT HOTEL',128,143);
        ctx.strokeStyle='#8e7450';ctx.beginPath();ctx.moveTo(40,159);ctx.lineTo(216,159);ctx.stroke();
        ctx.font='18px Georgia,serif';ctx.fillText(mode==='hard'?'HARD':'CLASSIC',128,190);
        ctx.font='12px monospace';ctx.fillText('001',128,219);
      };
      const monitor=texture(ctx=>paintTerminal(ctx,'classic'));
      let displayed='classic';
      terminalDisplay=mode=>{if(mode===displayed)return;displayed=mode;paintTerminal(monitor.image.getContext('2d'),mode);monitor.needsUpdate=true;};
      box(group,new THREE.MeshBasicMaterial({map:orientTextTexture(monitor,plan.mirror)}),-2.15,1.54,-2.033,.56,.35,.01);
      box(group,new THREE.MeshBasicMaterial({color:0xc4a371}),-1.86,1.32,-2.057,.025,.018,.015);
      for(let i=0;i<5;i++)box(group,bezel,-2.15+(i-2)*.047,1.77,-2.23,.018,.006,.13);
      box(group,casing,-2.15,1.14,-1.80,.60,.045,.25);
      for(let row=0;row<3;row++)for(let col=0;col<12;col++)
        box(group,bezel,-2.405+col*.046,1.17,-1.88+row*.048,.037,.014,.036);
      box(group,bezel,-2.15,1.17,-1.72,.25,.014,.033);
      box(group,casing,-1.76,1.15,-1.80,.10,.055,.15);
      box(group,bezel,-1.76,1.18,-1.83,.015,.009,.045);
    }
  } else {
    for (const [index,dz] of (layout.junction?[]:[-2.7,-1.4]).entries())painting(sideWalls.get(-1),palette,-3.03,1.62,dz,-1,(number+index)%3,.78,plan.mirror);
  }
  if (['desk', 'shelf', 'crate'].includes(plan.keyPlace)) {
    const obstacles = [...reserved, ...colliders.map(b => ({
      minX: b.minX - x, maxX: b.maxX - x, minZ: b.minZ - z, maxZ: b.maxZ - z
    }))];
    obstacles.push(footprint(tableX - 0.55, tableZ, 1.9, 1.4));
    if (bedCollider) obstacles.push(footprint(bedX, bedZ, 1.55, 2.1));
    for (const desk of desks) obstacles.push(footprint(desk.cx + desk.approachSide * 0.9, desk.cz, 1.4, 1.1));
    if(turn)obstacles.push(footprint((turnX+WIDTH/2)/2,0,WIDTH/2-turnX,DEPTH));
    if(bend)obstacles.push(footprint(WIDTH/2-.6,turnZ,1.6,2.3));
    const spot = chooseSurface(WIDTH, DEPTH, plan.surfaceSide, obstacles);
    if (!spot) {
      keyHintPlace = 'dresser';
      setProp(key,props.key,tableX,dy(1.0),tableZ);
      surfaceTarget = {x: x + (tableX - 0.90) * plan.mirror, z: z + tableZ};
    } else {
    const sx = spot.x, sz = spot.z;
    const support = new THREE.Group(); support.position.set(sx, 0, sz); group.add(support);
    const y = plan.keyPlace === 'crate' ? 0.62 : plan.keyPlace === 'shelf' ? 1.16 : SMALL_DESK_HEIGHT;
    const supportVisual=new THREE.Group();support.add(supportVisual);
    if (plan.keyPlace === 'desk') {
      woodenTable(support,palette,0,0,1.03,.72,y+.04);
    } else if (plan.keyPlace === 'shelf') {
      for (const dx of [-0.48, 0.48]) box(support, palette.wood, dx, 0.8, 0, 0.08, 1.6, 0.65);
      box(support, palette.wood, 0, 0.8, -0.29, 1, 1.6, 0.07);
      box(support, palette.trim, 0, 0.45, 0, 1, 0.07, 0.65);
      moving.push({ node: support, kind: 'shelf', z: sz, x: sx });
    } else box(supportVisual, palette.wood, 0, y / 2, 0, 0.94, y, 0.68);
    if(plan.keyPlace!=='desk')box(supportVisual, palette.trim, 0, y, 0, 1.03, 0.08, 0.72);
    if(plan.keyPlace==='crate')mountArt(support,'crate',{x:0,y:0,z:0,w:1.03,h:y+.04,d:.72},supportVisual);
    support.add(key); setProp(key,looseKeyPose(decor,13),0,y+.04,0);
    colliders.push({...solid(sx, sz, 1.03, 0.72), ...(plan.keyPlace !== 'shelf' ? {topY: y + 0.04} : {})});
    surfaceTarget = { x: x + spot.targetX * plan.mirror, z: z + sz };
    }
  }
  // Optional furniture is fitted after the mandatory key and hiding geometry.
  const occupied=[...reserved,...colliders.map(b=>({minX:b.minX-x,maxX:b.maxX-x,minZ:b.minZ-z,maxZ:b.maxZ-z})),footprint(tableX-.70,tableZ,2.0,1.60)];
  if(bedCollider)occupied.push(footprint(bedX,bedZ,2.55,2.6));
  for(const desk of desks)occupied.push(footprint(desk.cx+desk.approachSide*.9,desk.cz,1.4,1.1));
  if(surfaceTarget)occupied.push(footprint((surfaceTarget.x-x)*plan.mirror,surfaceTarget.z-z,1.0,1.0));
  if(turn)occupied.push(footprint((turnX+WIDTH/2)/2,0,WIDTH/2-turnX,DEPTH));
  for(const prop of furnishRoom({plan,width:WIDTH,depth:DEPTH,bend,exitX:localExit,blocked:occupied,number})){
    const {type,x:cx,z:cz,w,d,h}=prop;
    colliders.push({...solid(cx,cz,w,d),topY:h});
    if(type==='bench'){upholsteredBench(group,palette,cx,cz,w,d,h);continue;}
    if(type==='table'){
      woodenTable(group,palette,cx,cz,w,d,h);
      const accessory=plan.layout==='library'?'books':plan.layout==='bedroom'?'lamp':'plant';
      mountArt(group,accessory,{x:cx,y:h,z:cz,w:.25,h:accessory==='books'?.14:.33,d:.25});
      continue;
    }
    const fallback=new THREE.Group();group.add(fallback);
    box(fallback,palette.wood,cx,h/2,cz,w,h,d);
    box(fallback,palette.trim,cx,h-.04,cz,w+.015,.075,d+.015);
    mountArt(group,type,{x:cx,y:0,z:cz,w,h,d,yaw:0},fallback);
  }
  // Real window artwork, selected by room style. No extra colliders.
  const windowZ=2.4,wx=WIDTH/2-.18;
  const windowWall=sideWalls.get(1);
  const windowMap=texture(ctx=>{ctx.fillStyle='#142b38';ctx.fillRect(0,0,256,256);});
  const windowKind=['storage','chase','finale'].includes(plan.layout)?2:plan.layout==='ballroom'?1:0;
  applyArtTexture(windowMap,artTextures.windows[windowKind]);
  box(windowWall,palette.trim,wx,1.72,windowZ,.12,1.72,1.21);
  box(windowWall,new THREE.MeshStandardMaterial({map:windowMap,emissive:0x253849,emissiveIntensity:.22,roughness:.77}),wx-.075,1.72,windowZ,.025,1.60,1.10);
  box(windowWall,palette.wood,wx-.13,.91,windowZ,.29,.09,1.32);
  yield;
  if(windowKind!==2){
    const rod=new THREE.Mesh(new THREE.CylinderGeometry(.025,.025,1.82,12),palette.gold);
    rod.rotation.x=Math.PI/2;rod.position.set(wx-.24,2.62,windowZ);windowWall.add(rod);
    for(const side of [-1,1]){
      const fabric=curtain(windowWall,palette.red,wx-.27,2.59,windowZ+side*.70,side);
      moving.push({node:fabric,kind:'curtain',x:wx,z:windowZ});
    }
  }
  // Small plants sit on furniture, not on the escape route or key surface.
  if(['reception','ballroom'].includes(plan.layout)&&decor%3!==0){
    const plant=mountArt(group,'plant',{x:tableX+props.plant.x,y:dy(1.0),z:tableZ+props.plant.z,w:.18,h:.32,d:.18});plant.rotation.y=props.plant.yaw;
  }
  yield;
  const closets = closetSlots.slice(0, plan.closets).map(([cx, cz, direction], index) => {
  const closet = new THREE.Group();
  closet.position.set(cx, 0, cz);
  if (direction < 0) closet.rotation.y = Math.PI;
  group.add(closet);
  // A hiding place is a physical occluder, not a cutaway furnishing.
  box(closet, palette.wood, -0.40, 1.12, 0, 0.10, 2.24, 1.36);
  for (const side of [-1, 1]) box(closet, palette.wood, 0, 1.12, side * 0.65, 0.9, 2.24, 0.10);
  box(closet, palette.trim, 0, 2.26, 0, 0.96, 0.14, 1.42);
  // Stepped cornice, fluted corner posts and panelled ends; the doorway stays clear.
  box(closet, palette.wood, 0, 2.345, 0, 1.0, .035, 1.46);
  box(closet, palette.gold, .485, 2.20, 0, .014, .014, 1.40);
  for (const side of [-1, 1]) {
    for (const y of [.62, 1.60]) {
      box(closet, palette.trim, 0, y, side * .705, .66, .80, .022);
      box(closet, palette.wood, 0, y, side * .716, .54, .68, .020);
    }
    for (const x of [-.36, .36]) box(closet, palette.trim, x, .04, side * .62, .14, .08, .14);
  }
  box(closet, palette.wood, 0, 2.16, 0, 0.89, 0.07, 1.27);
  box(closet, palette.trim, 0, 0.035, 0, 0.89, 0.07, 1.27);
  const shutters = [];
  for (const side of [-1, 1]) {
    const hinge = new THREE.Group();
    hinge.position.set(0.45, 0, side * 0.59);
    closet.add(hinge);
    box(hinge, palette.wood, 0, 0.78, -side * 0.295, 0.10, 1.48, 0.59);
    // Raised joinery on the solid lower panel, leaving the upper louvers open.
    box(hinge, palette.trim, 0.059, 0.78, -side * 0.295, 0.026, 1.22, 0.43);
    box(hinge, palette.wood, 0.077, 0.78, -side * 0.295, 0.025, 1.10, 0.34);
    for (const y of [0.22, 1.34]) box(hinge, palette.trim, 0.095, y, -side * 0.295, 0.025, 0.035, 0.41);
    box(hinge, palette.wood, 0, 2.04, -side * 0.295, 0.10, 0.25, 0.59);
    for (const edge of [0.025, 0.56]) box(hinge, palette.wood, 0, 1.72, -side * edge, 0.10, 0.46, 0.05);
    for (let i = 0; i < CLOSET_LOUVERS.count; i++) box(hinge, palette.trim, 0.01, CLOSET_LOUVERS.first + i * CLOSET_LOUVERS.step, -side * 0.295, 0.10, CLOSET_LOUVERS.thickness, 0.52);
    const handle = box(hinge, palette.gold, 0.10, 1.04, -side * 0.44, 0.10, 0.10, 0.035);
    hinge.rotation.y = 0;
    hinge.userData.moving = true;
    shutters.push({ hinge, side, handle });
  }
  return { index, shutters, collider: solid(cx, cz, 0.9, 1.36), cx, cz, direction };
  });
  const loot = new THREE.Group();
  setProp(loot,props.loot,tableX,dy(1.0),tableZ);
  if (plan.loot === 'lockpick') {
    loot.add(restModel(lockpickModel()));
  } else if (plan.loot === 'lighter') {
    const model=lighterModel(); model.rotation.x=Math.PI/2;loot.add(restModel(model));
  } else if (plan.loot === 'glowstick') {
    loot.add(restModel(glowStickModel()));
  }
  let chest=null;
  if(plan.chest){
    const body=new THREE.Group();
    setProp(body,props.chest,tableX,dy(1.0),tableZ);
    group.add(body);
    for(const side of [-1,1]){
      box(body,palette.wood,side*.22,.09,0,.045,.18,.34);
      box(body,palette.wood,0,.09,side*.16,.44,.18,.045);
      box(body,palette.gold,side*.18,.10,.184,.04,.17,.016);
    }
    box(body,palette.dark,0,.015,0,.46,.03,.35);
    const lid=new THREE.Group();lid.position.set(0,.18,-.17);body.add(lid);
    box(lid,palette.wood,0,.025,.17,.49,.05,.37);
    for(const side of [-1,1])box(lid,palette.gold,side*.18,.06,.17,.042,.022,.37);
    const handle=box(lid,palette.gold,0,-.01,.365,.08,.08,.028);
    loot.position.set(0,.030,0);loot.rotation.y=(decor%7-3)*.025;body.add(loot);
    chest={lid,handle};
  }else if(plan.lootDrawer>=0){
    setProp(loot,drawerPose(decor,plan.lootDrawer,'loot'),0,-.065,0);
    drawers[plan.lootDrawer].mesh.add(loot);
  }else group.add(loot);
  loot.visible = Boolean(plan.loot)&&!plan.chest&&plan.lootDrawer<0;
  yield;
  // Build encounter rigs only when visible; their resources belong to this room.
  const creature=new THREE.Group(),rigs=new Map();
  let creatureKind='';
  creature.visible=false;group.add(creature);
  creature.userData.setKind=kind=>{
    if(creatureKind===kind)return;
    creatureKind=kind;
    if(!rigs.has(kind)){
      const rig=kind==='chase'?createChaseCreature():createPresence(kind);
      rigs.set(kind,rig);creature.add(rig);
    }
    for(const [name,rig] of rigs)rig.visible=name===kind;
  };
  creature.userData.animateChase=(time,options)=>rigs.get('chase')?.userData.animate(time,options);
  creature.userData.animatePresence=(time,options)=>rigs.get(creatureKind)?.userData.animate(time,options);
  if (plan.mirror === -1) group.scale.x = -1;
  const worldX = (localX) => x + localX * plan.mirror;
  if (plan.mirror === -1) for (const c of [...colliders, ...closets.map((c) => c.collider), ...(bedCollider ? [bedCollider] : []), ...(turnCollider?[turnCollider]:[])]) {
    [c.minX, c.maxX] = [2 * x - c.maxX, 2 * x - c.minX];
  }
  for (const desk of desks) {
    desk.position = { x: worldX(desk.cx), z: z + desk.cz };
    desk.target = { x: worldX(desk.cx + desk.approachSide * 1.32), z: z + desk.cz };
  }
  for (const c of closets) {
    c.target = { x: worldX(c.cx + c.direction * 0.8), z: z + c.cz };
    c.position = { x: worldX(c.cx), z: z + c.cz };
    c.yaw = plan.mirror * c.direction * Math.PI / 2;
  }
  for (const drawer of drawers) {
    drawer.target.x = worldX(tableX - 0.9);
    drawer.target.z = z + tableZ + (drawer.index - 1) * 0.36;
  }
  const rugPalette={...palette,carpet:['bedroom','library'].includes(plan.layout)?palette.alternateRug:palette.carpet};
  if(!turn&&!bend)for(const rug of planRugs(plan.layout,WIDTH,DEPTH,rugObstacles)){
    buildRug(group,rugPalette,rug.width,rug.depth,rug.z);
    rugAreas.push({x:0,z:rug.z,w:rug.width,d:rug.depth});
  }
  const room={
    number, bulbMaterial, lightLevel: 6.8,
    id: roomId(number), group, roof, cutaways, cameraObstacles, bounds, colliders, closets, desks, lights, moving, sideDoors, sideKey, sideKeyTarget, creature, key, door, rear, decoy, decoys, lowPass, drawers, battery, loot, chest, powerPanel, circuits, plan, tableX, bedCollider,
    spawn: { x:x+entryX, z: z + DEPTH / 2 - 1.2 },
    exit: turn||bend?{x:worldX(turnX-.52),z:z+turnZ}:{ x:x+exitX, z: z - DEPTH / 2 + 0.34 },
    thresholdExit:{x:x+exitX,z:z-DEPTH/2+.34},turnCollider,
    entrance: { x:x+entryX, z: z + DEPTH / 2 - 0.34 },
    bedTarget: { x: worldX(bedX-Math.sign(bedX)*1.15), z: z + bedZ },
    bedPosition: { x: worldX(bedX), z: z + bedZ },
    terminalDisplay,
    terminalTarget: { x: worldX(-2.15), z: z - 1.15 },
    keyHintPlace,
    keyTarget: plan.keyPlace === 'drawer' ? drawers[plan.keyDrawer].target : surfaceTarget ?? { x: worldX(tableX - 0.90), z: z + tableZ },
    drawerTarget: { x: worldX(tableX - 0.90), z: z + tableZ },
    batteryTarget: { x: worldX(tableX - 0.70), z: z + tableZ + props.battery.z },
    lootTarget: plan.lootDrawer>=0 ? drawers[plan.lootDrawer].target : { x: worldX(tableX - 0.75), z: z + tableZ + (plan.chest?props.chest.z:props.loot.z) },
    supports: [...colliders, ...(bedCollider ? [bedCollider] : [])].filter(c => Number.isFinite(c.topY)),
    centre: { x, z }, layout,
    surfaceAt(position){
      const at=group.worldToLocal(new THREE.Vector3().copy(position));
      if(at.y<.3&&rugAreas.some(r=>Math.abs(at.x-r.x)<=r.w/2&&Math.abs(at.z-r.z)<=r.d/2))return 'carpet';
      return serviceWalls?'stone':'wood';
    }
  };
  return placeRoomGeometry(room,layout);
}

// Palette materials are shared by every room; pass the palette to keep them.
export function disposeHotel(groups, palette = null) {
  const resources = new Set();
  const shared = new Set(Object.values(palette ?? {}));
  const sharedMaps = new Set([...shared].map(material=>material.map).filter(Boolean));
  for (const group of groups) {
    if(group.userData.hotelDisposed)continue;
    group.userData.hotelDisposed=true;
    for(const resource of group.userData.hotelOwnedResources??[])resources.add(resource);
    group.traverse((node) => {
      const cache=boxCaches.get(node);
      if(cache){for(const geometry of cache.values())resources.add(geometry);boxCaches.delete(node);}
      if (node.geometry && !isSharedArtGeometry(node.geometry) && !isSharedItemResource(node.geometry)) resources.add(node.geometry);
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (!material || shared.has(material) || isSharedItemResource(material)) continue;
        resources.add(material);
        if (material.map && !sharedMaps.has(material.map)) resources.add(material.map);
      }
    });
    group.removeFromParent();
  }
  for (const resource of resources) resource.dispose();
}

// The builder uses its original unfolded coordinates. Convert every world-space
// point and box once, after mirroring, so geometry, physics and actions agree.
function placeRoomGeometry(room,p){
 const seen=new Set();
 const point=at=>{if(at&&!seen.has(at)){seen.add(at);Object.assign(at,canonicalPoint(p,at));}};
 const box=b=>{if(b&&!seen.has(b)){seen.add(b);Object.assign(b,canonicalBounds(p,b));}};
 const yaw=(p.quarter??0)*Math.PI/2;
 box(room.bounds);box(room.bedCollider);box(room.turnCollider);
 for(const b of room.cameraObstacles)box(b);
 for(const b of [...room.colliders,...room.supports])box(b);
 for(const part of room.cutaways){
  const a=canonicalPoint(p,part.bounds.min),b=canonicalPoint(p,part.bounds.max);
  Object.assign(part.bounds.min,{x:Math.min(a.x,b.x),z:Math.min(a.z,b.z)});
  Object.assign(part.bounds.max,{x:Math.max(a.x,b.x),z:Math.max(a.z,b.z)});
 }
 for(const item of [...room.closets,...room.desks,...room.sideDoors,...room.drawers,...room.circuits,room.powerPanel,...room.decoys].filter(Boolean)){
  point(item.target);point(item.position);box(item.collider);box(item.bounds);
  if(Number.isFinite(item.yaw))item.yaw+=yaw;
 }
 for(const name of ['spawn','exit','thresholdExit','entrance','bedTarget','bedPosition','terminalTarget','keyTarget','drawerTarget','batteryTarget','lootTarget','sideKeyTarget'])point(room[name]);
 room.centre=p.world??room.centre;room.group.position.set(room.centre.x,0,room.centre.z);room.group.rotation.y=yaw;
 room.group.updateMatrixWorld(true);
 return room;
}
