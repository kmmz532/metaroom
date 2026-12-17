import * as THREE from 'three';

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
 }
 const mesh=new THREE.Mesh(geometry,material);mesh.position.set(x,y,z);parent.add(mesh);return mesh;
}
export const WALL_HEIGHT=2.8;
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
 const sideAxis=axis==='z';
 const part=(material,along,y,normal,w,h,d,tile=null)=>architecturalBox(parent,material,
  x+(sideAxis?normal:along),y,z+(sideAxis?along:normal),sideAxis?d:w,h,sideAxis?w:d,tile);
 part(wall,0,WALL_HEIGHT/2,0,length,WALL_HEIGHT,thickness,[.48,.48]);
 const spans=service?[]:panelSpans(length);
 for(const face of faces){
  const s=face,edge=thickness/2;
  const layer=(material,along,y,depth,w,h,d,tile=null)=>part(material,along,y,s*(edge+depth),w,h,d,tile);
  // Base board, dado backing, chair rail and stepped cornice.
  layer(palette.wood,0,.47,.025,length,.94,.05,[.60,1.25]);
  layer(palette.trim,0,.075,.057,length,.15,.065);
  layer(palette.molding,0,.16,.064,length,.035,.048);
  layer(palette.trim,0,.925,.060,length,.12,.075);
  layer(palette.molding,0,.992,.073,length,.026,.065);
  layer(palette.trim,0,2.735,.05,length,.13,.08);
  layer(palette.molding,0,2.657,.065,length,.034,.065);
  if(!service){
   // Picture rail, raised field panels, and real stiles/rails.
   layer(palette.molding,0,2.40,.035,length,.035,.04);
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
