import * as THREE from 'three';
import { surfaceUV } from '../surfaces.js';

// Geometry coordinates, not a per-mesh texture repeat: equal physical lengths
// always receive equal UV spans, including the narrow pieces around doors.
export function architecturalBox(parent,material,x,y,z,w,h,d,tile=null){
 const geometry=new THREE.BoxGeometry(w,h,d);
 if(tile){
  const positions=geometry.attributes.position,normals=geometry.attributes.normal,uv=geometry.attributes.uv;
  for(let i=0;i<positions.count;i++){
   const px=positions.getX(i)+x,py=positions.getY(i)+y,pz=positions.getZ(i)+z;
   const nx=normals.getX(i),ny=normals.getY(i);
   const u=Math.abs(nx)>.5?pz:px;
   const v=Math.abs(ny)>.5?pz:py;
   uv.setXY(i,u/tile[0],v/tile[1]);
  }
 }else if(material.userData.surface)surfaceUV(geometry,material);
 const mesh=new THREE.Mesh(geometry,material);mesh.position.set(x,y,z);parent.add(mesh);return mesh;
}
// Physical size of one texture tile. The narrow CC0 plank sheet contains
// multiple boards; a room's dimensions must never stretch that sheet.
export const FLOOR_TILE=Object.freeze([.96,.96]);
export const WALL_TILE=Object.freeze([.36,.36]);
export const CARPET_TILE=Object.freeze([.92,.72]);
export function floorSurface(parent,material,width,depth){
 return architecturalBox(parent,material,0,-.05,0,width,.10,depth,FLOOR_TILE);
}

// A single rug per room, using the same scale at every room length. Its
// border is actual geometry and is independent of the repeatable centre motif.
export function rugDimensions(layout,depth){
 if(layout==='corridor')return {width:3.5,depth:depth-.4};
 if(layout==='ballroom')return {width:4.1,depth:8.5};
 return {width:1.85,depth:depth-.3};
}
// Cut runner segments around solid walls including their finish, not around
// furniture legs (a rug may legitimately sit under furniture).
export function planRugs(layout,width,depth,obstacles){
 if(['storage','chase','finale'].includes(layout))return [];
 const size=rugDimensions(layout,depth),gap=.16;
 const w=Math.min(size.width,layout==='corridor'?3.15:width-.5);
 const half=Math.min(size.depth/2,depth/2-.30);
 let spans=[[-half,half]];
 for(const wall of obstacles){
  if(wall.maxX+gap<=-w/2||wall.minX-gap>=w/2)continue;
  const lo=wall.minZ-gap,hi=wall.maxZ+gap;
  spans=spans.flatMap(([a,b])=>hi<=a||lo>=b?[[a,b]]:[[a,Math.min(b,lo)],[Math.max(a,hi),b]].filter(([x,y])=>y-x>=.65));
 }
 return spans.map(([a,b])=>({width:w,depth:b-a,z:(a+b)/2}));
}
export function buildRug(parent,palette,width,depth,z=0){
 const rug=new THREE.Group();rug.position.z=z;parent.add(rug);
 architecturalBox(rug,palette.carpet,0,.006,0,width,.012,depth,CARPET_TILE);
 const edge=.055;
 const border=(x,z,w,d)=>architecturalBox(rug,palette.rugBorder,x,.012,z,w,.008,d);
 for(const side of [-1,1]){
  border(side*(width-edge)/2,0,edge,depth);
  border(0,side*(depth-edge)/2,width-2*edge,edge);
 }
 return rug;
}

// Wallpaper belongs to the broad, finished faces only. Exposed wall ends,
// door reveals and tops are solid timber rather than a thin wallpaper slice.
export function buildWallShell(parent,palette,wall,{x,z,length,height,y,thickness,axis='x',faces=[1]}){
 const alongZ=axis==='z';
 const core=architecturalBox(parent,palette.trim,x,y,z,alongZ?thickness:length,height,alongZ?length:thickness);
 for(const face of faces){
  const geometry=new THREE.PlaneGeometry(length,height);
  const rotation=alongZ?face*Math.PI/2:face===1?0:Math.PI;
  geometry.rotateY(rotation);
  const dx=alongZ?face*(thickness/2+.001):0;
  const dz=alongZ?0:face*(thickness/2+.001);
  const positions=geometry.attributes.position,uv=geometry.attributes.uv;
  const tile=wall.userData.surface?.tile??WALL_TILE;
  for(let i=0;i<positions.count;i++){
   const u=alongZ?positions.getZ(i)+z+dz:positions.getX(i)+x+dx;
   uv.setXY(i,u/tile[0],(positions.getY(i)+y)/tile[1]);
  }
  const mesh=new THREE.Mesh(geometry,wall);
  mesh.position.set(x+dx,y,z+dz);parent.add(mesh);
 }
 return core;
}
export const WALL_HEIGHT=2.8;
export const WALL_THICKNESS=.12;
// Each room owns the half of a shared boundary on its own side. The finished
// face must face the room, not be buried in the neighboring room's wall core.
export function boundaryWallZ(depth,side,thickness=WALL_THICKNESS){
 return side*(depth/2-thickness/2);
}
function wallLayer(parent,material,{x,z,axis,thickness},face,along,y,depth,w,h,d,tile=null){
 const alongZ=axis==='z',normal=face*(thickness/2+depth);
 return architecturalBox(parent,material,x+(alongZ?normal:along),y,z+(alongZ?along:normal),
  alongZ?d:w,h,alongZ?w:d,tile);
}
// Both full walls and lintels use the same crown profile and face offset.
function crown(parent,palette,section,faces,service,minY=0){
 for(const face of faces){
  const layer=(material,y,depth,h,d)=>{
   // A rail below the opening top belongs to the casing, not the lintel.
   if(y-h/2<minY-1e-6)return;
   wallLayer(parent,material,section,face,0,y,depth,section.length,h,d);
  };
  layer(palette.trim,2.735,.05,.13,.08);
  layer(palette.molding,2.657,.065,.034,.065);
  if(!service)layer(palette.molding,2.40,.035,.035,.04);
 }
}
export function buildDoorLintel(parent,palette,wall,{x,z,length,openingHeight,thickness=WALL_THICKNESS,axis='x',faces=[1],service=false}){
 const section={x,z,length,thickness,axis};
 buildWallShell(parent,palette,wall,{...section,height:WALL_HEIGHT-openingHeight,y:(WALL_HEIGHT+openingHeight)/2,faces});
 crown(parent,palette,section,faces,service,openingHeight);
}
export function panelSpans(length){
 const margin=Math.min(.08,length*.12);
 const available=length-2*margin;
 if(available<.38)return [];
 const count=Math.max(1,Math.round(available/.83));
 const pitch=available/count;
 return Array.from({length:count},(_,i)=>({centre:-length/2+margin+(i+.5)*pitch,width:pitch-.075}));
}
// Facing describes which side(s) of the structural wall have finish carpentry.
// Relief stays inside the former trim envelope; collision geometry is untouched.
export function buildWall(parent,palette,wall,{x,z,length,thickness=.12,axis='x',faces=[1],service=false}){
 const section={x,z,length,thickness,axis};
 buildWallShell(parent,palette,wall,{...section,height:WALL_HEIGHT,y:WALL_HEIGHT/2,faces});
 crown(parent,palette,section,faces,service);
 const spans=service?[]:panelSpans(length);
 for(const face of faces){
  const layer=(material,along,y,depth,w,h,d,tile=null)=>wallLayer(parent,material,section,face,along,y,depth,w,h,d,tile);
  // Base board, dado backing, chair rail and stepped cornice.
  layer(palette.wood,0,.47,.025,length,.94,.05,[.60,1.25]);
  layer(palette.trim,0,.075,.057,length,.15,.065);
  layer(palette.molding,0,.16,.064,length,.035,.048);
  layer(palette.trim,0,.925,.060,length,.12,.075);
  layer(palette.molding,0,.992,.073,length,.026,.065);
  if(!service){
   // Raised field panels and real stiles/rails.
   for(const {centre,width} of spans){
    layer(palette.trim,centre,.52,.05,width,.63,.025);
    layer(palette.wood,centre,.52,.073,width-.10,.53,.035,[.68,.80]);
    layer(palette.molding,centre,.80,.086,width-.04,.028,.034);
    layer(palette.molding,centre,.24,.086,width-.04,.028,.034);
    for(const side of [-1,1])layer(palette.molding,centre+side*(width/2-.018),.52,.086,.032,.54,.034);
   }
  }
 }
}
