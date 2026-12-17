import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const artTextures={
 floor:new URL('./art/textures/floor_wood_planks_wide.png',import.meta.url).href,
 stone:new URL('./art/textures/floor_stone_pattern_small.png',import.meta.url).href,
 wornFloor:new URL('./art/textures/floor_wood_planks_damaged.png',import.meta.url).href,
 stripe:new URL('./art/textures/pattern_03.png',import.meta.url).href,
 zigzag:new URL('./art/textures/pattern_07.png',import.meta.url).href,
 wood:new URL('./art/textures/floor_wood_planks.png',import.meta.url).href,
 wall:new URL('./art/textures/pattern_23.png',import.meta.url).href,
 carpet:new URL('./art/textures/pattern_12.png',import.meta.url).href,
 door:new URL('./art/textures/wall_wood_trimsheet.png',import.meta.url).href,
 serviceDoor:new URL('./art/textures/door_wood.png',import.meta.url).href,
 windows:[new URL('./art/textures/window_tall_divided.png',import.meta.url).href,new URL('./art/textures/window_tall_rounded.png',import.meta.url).href,new URL('./art/textures/window_tall_divided_damaged.png',import.meta.url).href],
 paintings:[new URL('./art/paintings/vangogh-wheatfield.jpg',import.meta.url).href,new URL('./art/paintings/cezanne-apples.jpg',import.meta.url).href,new URL('./art/paintings/renoir-peaches.jpg',import.meta.url).href]
};
const urls={
 books:new URL('./art/models/books.glb',import.meta.url).href,
 lamp:new URL('./art/models/lampRoundTable.glb',import.meta.url).href,
 radio:new URL('./art/models/radio.glb',import.meta.url).href,
 pillow:new URL('./art/models/pillow.glb',import.meta.url).href,
 bench:new URL('./art/models/benchCushionLow.glb',import.meta.url).href,
 table:new URL('./art/models/table.glb',import.meta.url).href,
 cabinet:new URL('./art/models/bookcaseClosed.glb',import.meta.url).href,
 shelf:new URL('./art/models/bookcaseOpen.glb',import.meta.url).href,
 crate:new URL('./art/models/cardboardBoxClosed.glb',import.meta.url).href,
 plant:new URL('./art/models/pottedPlant.glb',import.meta.url).href
};
const models=new Map();
const sharedGeometries=new WeakSet();
export const isSharedArtGeometry=geometry=>sharedGeometries.has(geometry);
let loader;
const colors={wood:0x624536,woodDark:0x443126,carpet:0x722e36,carpetDarker:0x59323a,carpetWhite:0xc9bda5,plant:0x56634c,metal:0xb19a68,metalMedium:0x45433e,lamp:0xe1ca91};
function load(name){
 if(!models.has(name)){
  loader??=new GLTFLoader();
  models.set(name,loader.loadAsync(urls[name]).then(gltf=>{
   gltf.scene.traverse(node=>{if(node.isMesh)sharedGeometries.add(node.geometry);});
   return gltf.scene;
  }).catch(error=>{models.delete(name);throw error;}));
 }
 return models.get(name);
}
export function prefetchHotelArt(){for(const name of Object.keys(urls))load(name).catch(()=>{});}
// Clone materials per instance (for room-specific lights), but retain the small
// immutable source geometries for the lifetime of the module.
export function fitArtModel(template,{w,h,d,yaw=0,materials={}}){
 const model=template.clone(true);
 model.traverse(node=>{
  if(!node.isMesh)return;
  const clone=material=>{
   if(materials[material.name])return materials[material.name];
   const m=material.clone();if(colors[m.name]!==undefined)m.color.setHex(colors[m.name]);return m;
  };
  node.material=Array.isArray(node.material)?node.material.map(clone):clone(node.material);
 });
 const rotated=new THREE.Group();rotated.add(model);model.rotation.y=yaw;
 rotated.updateMatrixWorld(true);
 const bounds=new THREE.Box3().setFromObject(rotated),size=bounds.getSize(new THREE.Vector3()),center=bounds.getCenter(new THREE.Vector3());
 const fit=new THREE.Vector3(w/Math.max(size.x,1e-4),h/Math.max(size.y,1e-4),d/Math.max(size.z,1e-4));
 rotated.scale.copy(fit);rotated.position.set(-center.x*fit.x,-bounds.min.y*fit.y,-center.z*fit.z);
 return rotated;
}
export function mountArt(parent,name,{x,y,z,...fit},fallback){
 const anchor=new THREE.Group();anchor.position.set(x,y,z);parent.add(anchor);
 if(fallback)fallback.userData.keepSeparate=true;
 load(name).then(template=>{
  for(let node=anchor;node;node=node.parent)if(node.userData.hotelDisposed)return;
  if(!anchor.parent)return;
  const model=fitArtModel(template,fit);
  model.traverse(node=>{node.updateMatrix();node.matrixAutoUpdate=false;});
  anchor.add(model);
  if(fallback)fallback.visible=false;
 }).catch(()=>{});
 return anchor;
}
