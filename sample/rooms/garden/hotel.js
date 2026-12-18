import * as THREE from 'three';
import { addFountainWater } from './water.js';

function masonryTexture(kind) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  let seed = 731;
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const rows = kind === 'roof' ? 16 : kind === 'brick' ? 12 : 6;
  const cols = kind === 'stone' ? 4 : 8;
  const w = 512 / cols, h = 512 / rows;
  ctx.fillStyle = '#777777';
  ctx.fillRect(0, 0, 512, 512);
  for (let row = 0; row < rows; row++) {
    for (let col = -1; col <= cols; col++) {
      const x = col * w + (row % 2) * w / 2, y = row * h;
      const shade = Math.floor(175 + random() * 65);
      ctx.fillStyle = 'rgb(' + shade + ',' + shade + ',' + shade + ')';
      ctx.fillRect(x + 2, y + 2, w - 4, h - 4);
      ctx.fillStyle = '#ffffff22'; ctx.fillRect(x + 2, y + 2, w - 4, 2);
      ctx.fillStyle = '#00000033'; ctx.fillRect(x + 2, y + h - 4, w - 4, 2);
    }
  }
  for (let i = 0; i < 16000; i++) {
    ctx.fillStyle = random() > .5 ? '#ffffff12' : '#00000012';
    ctx.fillRect(random()*512, random()*512, 1+random()*3, 1+random()*2);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 4;
  return map;
}

export const HOTEL_SITE = { x: -8, z: -30 };

export function createHotelExterior({ box, mesh, ground, solid, material, stone, grass, leaves, glow, flowers, group, addSeat }) {
  const { x, z } = HOTEL_SITE;
  function pbr(kind, color) {
    const map = masonryTexture(kind);
    const source = map.image;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = source.width;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(source, 0, 0);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = new Uint8ClampedArray(image.data);
    const w = canvas.width, h = canvas.height;
    const sample = (x,y) => pixels[(((y+h)%h)*w+(x+w)%w)*4]/255;
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const dx=(sample(x-1,y)-sample(x+1,y))*2;
      const dy=(sample(x,y+1)-sample(x,y-1))*2;
      const length=Math.hypot(dx,dy,1), i=(y*w+x)*4;
      image.data[i]=128+127*dx/length;
      image.data[i+1]=128+127*dy/length;
      image.data[i+2]=128+127/length;
    }
    ctx.putImageData(image,0,0);
    const normalMap=new THREE.CanvasTexture(canvas);
    normalMap.wrapS=normalMap.wrapT=THREE.RepeatWrapping;
    const roughnessMap=map.clone();
    roughnessMap.colorSpace=THREE.NoColorSpace;
    return material(color,{map,normalMap,roughnessMap,roughness:1});
  }
  const brick = pbr('brick',0x96634f);
  const trim = pbr('stone',0xd5c3a6);
  const roof = pbr('roof',0x39474e);
  const glass = material(0x263a43, { roughness: 0.25 });
  const lit = material(0xc3a16c, { emissive: 0x8b5c2d, emissiveIntensity: 0.35 });
  const dark = material(0x453b34);
  const b = (dx,y,dz,w,h,d,m) => {
    const object = box(x+dx,y,z+dz,w,h,d,m);
    if (m.map) {
      const uv = object.geometry.attributes.uv;
      for (let i=0;i<uv.count;i++) {
        const face=Math.floor(i/4);
        uv.setXY(i,uv.getX(i)*(face<2?d:w)/2,uv.getY(i)*(face===2||face===3?d:h)/2);
      }
    }
    return object;
  };
  const window = (dx,y,dz,light) => {
    b(dx,y,dz,1.2,1.65,.16,trim);
    b(dx,y,dz+.09,.92,1.38,.08,light ? lit : glass);
    b(dx,y,dz+.15,.055,1.38,.06,dark);
    b(dx,y,dz+.15,.92,.055,.06,dark);
    b(dx,y-.87,dz+.15,1.35,.13,.35,trim);
  };
  function wing(dx,dz,w,d,h,central=false) {
    const front=dz+d/2;
    b(dx,h/2,dz,w,h,d,brick);
    solid(x+dx,z+dz,w,d);
    for (const y of [.35,3.05,5.85,h-.12]) b(dx,y,dz,w+.18,.18,d+.18,trim);
    for (const side of [-1,1]) b(dx+side*(w/2-.15),h/2,front+.09,.3,h,.22,trim);
    for (let floor=0;floor<3;floor++) {
      for (let col=0;col<Math.floor(w/1.9);col++) {
        const wx=dx+(col-(Math.floor(w/1.9)-1)/2)*1.9;
        if (central && floor===0 && Math.abs(wx)<1.8) continue;
        window(wx,1.6+floor*2.75,front+.03,(col+floor)%4===1);
      }
    }
    // Recessed-looking side and rear window assemblies.
    for (let floor=0;floor<3;floor++) {
      const y=1.6+floor*2.75;
      for (const offset of [-2,0,2]) {
        b(dx+offset,y,dz-d/2-.06,1.2,1.65,.18,trim);
        b(dx+offset,y,dz-d/2-.17,.92,1.38,.08,glass);
        for (const side of [-1,1]) {
          b(dx+side*(w/2+.06),y,dz+offset,.18,1.65,1.2,trim);
          b(dx+side*(w/2+.17),y,dz+offset,.08,1.38,.92,(floor+offset)%3===0?lit:glass);
        }
      }
    }
    for (const side of [-1,1]) {
      b(dx+side*(w/2-.25),h/2,front+.24,.09,h,.09,dark);
      b(dx+side*(w/2-.25),.25,front+.39,.09,.09,.3,dark);
    }
    if (central) {
      b(dx,3.3,front+.65,4.3,.2,1.25,trim);
      b(dx,4.15,front+1.22,4.3,.08,.08,dark);
      for(let i=0;i<15;i++) b(dx-2.05+i*.29,3.76,front+1.22,.045,.78,.045,dark);
    } else {
      b(dx,4.35,front+.32,2.1,2,.65,trim);
      b(dx,4.35,front+.69,1.7,1.65,.08,glass);
      b(dx,5.42,front+.32,2.3,.16,.8,roof);
    }
    const cap=mesh(new THREE.CylinderGeometry(w*.29,w*.72,1.7,4),roof,x+dx,h+.85,z+dz);
    cap.rotation.y=Math.PI/4;
    cap.scale.z=d/w;
    b(dx,h+1.75,dz,w*.42,.12,d*.42,roof);
    for(const side of [-1,1]) {
      b(dx+side*w*.25,h+1.6,dz-.5,.55,1.6,.55,brick);
      b(dx+side*1.4,h+.75,front-.45,1.15,1.25,.8,trim);
      b(dx+side*1.4,h+.75,front,.8,.9,.1,glass);
      const dormer=mesh(new THREE.ConeGeometry(.86,.65,4),roof,x+dx+side*1.4,h+1.65,z+front-.45);
      dormer.rotation.y=Math.PI/4;
    }
  }
  wing(-7,-4,7,7,8.4);
  wing(7,-4,7,7,8.4);
  wing(0,-3.5,7,7,8.7,true);
  // Entrance is outside the solid building volume; the existing portal door
  // occupies the central opening in this projecting vestibule.
  for(const side of [-1,1]) {
    b(side*1.65,1.65,.65,1.65,3.3,1.3,brick);
    b(side*2.1,1.65,2.3,.38,3.3,.38,trim);
    solid(x+side*1.65,z+.65,1.65,1.3);
    solid(x+side*2.1,z+2.3,.38,.38);
    b(side*1.35,2.1,1.42,.24,.42,.22,glow);
  }
  b(0,3.25,1.3,5.2,.35,3.3,trim);
  b(0,3.52,1.3,5.35,.2,3.45,roof);
  const canvas=document.createElement('canvas');
  canvas.width=1024; canvas.height=192;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#293337';ctx.fillRect(0,0,1024,192);
  ctx.strokeStyle='#c9ad79';ctx.lineWidth=8;ctx.strokeRect(12,12,1000,168);
  ctx.fillStyle='#e8d3a7';ctx.font='bold 88px serif';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText('NIGHT HOTEL',512,98);
  const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
  mesh(new THREE.PlaneGeometry(4.6,.86),new THREE.MeshBasicMaterial({map}),x,3.9,z+1.51);
  ground(x,z+5,19,8,stone,.015);
  for(const side of [-1,1]){
    b(side*5.4,.17,3.5,3.4,.34,1.25,trim);
    b(side*5.4,.35,3.5,3.15,.05,1.05,dark);
    solid(x+side*5.4,z+3.5,3.4,1.25);
    for(let i=0;i<7;i++){
      mesh(new THREE.IcosahedronGeometry(.19,1),leaves[i%3],x+side*5.4-1.3+i*.43,.48,z+3.5);
      if(flowers) mesh(new THREE.IcosahedronGeometry(.10,1),flowers[i%3],x+side*5.4-1.3+i*.43,.67,z+3.5);
    }
    b(side*6.5,.48,7.5,2,.12,.65,dark);
    b(side*6.5,.83,7.78,2,.48,.09,dark);
    for(const offset of [-.75,.75]) b(side*6.5+offset,.23,7.5,.1,.46,.55,trim);
    solid(x+side*6.5,z+7.5,2,.65);
    for(const offset of [-.48,.48]) addSeat?.(x+side*6.5+offset,z+7.38,.54,Math.PI);
  }
  // Flush entrance landing: decorative low steps flank a level accessible route.
  ground(x,z+1.9,2.1,1.2,stone,.021);
  for(const side of [-1,1]){
    for(let step=0;step<3;step++){
      b(side*1.65,.025*(3-step),2.55+step*.22,.95,.05*(3-step),.24,trim);
    }
  }
  // Connect the forecourt to the north garden promenade without crossing
  // the fountain basin or the clubroom portal approach.
  ground(x+5.5,z+11,2.5,7,stone,.017);
  ground(x+2.75,z+14.5,8,2.5,stone,.018);
  ground(x-8,z+10,2.4,7,stone,.017);
  ground(x-8,z+13.5,7,2.4,stone,.018);
  // Two curved approaches leave the entrance axis open around the fountain.
  const water=material(0x649eae,{roughness:.22,metalness:.15});
  mesh(new THREE.CylinderGeometry(1.5,1.65,.36,32),trim,x,.18,z+6.5);
  mesh(new THREE.CylinderGeometry(1.35,1.35,.04,32),water,x,.37,z+6.5);
  mesh(new THREE.CylinderGeometry(.19,.42,.85,16),trim,x,.72,z+6.5);
  mesh(new THREE.CylinderGeometry(.65,.4,.13,24),trim,x,1.12,z+6.5);
  solid(x,z+6.5,3.3,3.3);
  for(const side of [-1,1]) {
    const curve=new THREE.CatmullRomCurve3([
      new THREE.Vector3(x, .019,z+15),
      new THREE.Vector3(x+side*3.1,.019,z+10),
      new THREE.Vector3(x+side*3.2,.019,z+6.5),
      new THREE.Vector3(x+side*1.8,.019,z+3)
    ]);
    const positions=[],uvs=[],indices=[];
    for(let i=0;i<=32;i++){
      const p=curve.getPointAt(i/32),t=curve.getTangentAt(i/32);
      for(const edge of [-1,1]){
        positions.push(p.x+edge*t.z*1.15,p.y,p.z-edge*t.x*1.15);
        uvs.push((edge+1)/2,i/4);
      }
      if(i<32){const k=i*2;indices.push(k,k+2,k+1,k+1,k+2,k+3);}
    }
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
    geometry.setIndex(indices);geometry.computeVertexNormals();
    mesh(geometry,stone,0,0,0);
  }
  for(const side of [-1,1]) {
    for(let i=0;i<5;i++){
      const px=x+side*(5+i*1.3),pz=z+7+Math.sin(i*.7)*1.5;
      ground(px,pz,1.15,1.15,grass,.018);
      mesh(new THREE.IcosahedronGeometry(.55,1),leaves[i%3],px,.48,pz);
      solid(px,pz,1.05,1.05);
    }
    for(const dz of [4,10]){
      b(side*3.3,1.2,dz,.13,2.4,.13,dark);
      b(side*3.3,2.5,dz,.32,.38,.32,glow);
      solid(x+side*3.3,z+dz,.25,.25);
    }
  }
  // Dynamic elements are installed after static batching by the caller.
  return function createAnimation() {
    const drops = new THREE.InstancedMesh(new THREE.SphereGeometry(.028,5,4),
      new THREE.MeshBasicMaterial({color:0xbce5ef}), 80);
    drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    drops.frustumCulled = false;
    group.add(drops);
    addFountainWater(group, x, 0.4, z + 6.5, 1.33);
    const transform = new THREE.Object3D();
    const lights = [];
    for (const side of [-1,1]) {
      const light = new THREE.PointLight(0xffc98b,0,9,2);
      light.position.set(x+side*2.1,2.65,z+2.5);
      group.add(light);
      lights.push(light);
    }
    let elapsed=0;
    return (dt, night) => {
      elapsed += Math.min(dt,.1);
      for(let i=0;i<80;i++){
        const phase=(elapsed*.85+Math.floor(i/8)/10)%1;
        const angle=(i%8)*Math.PI/4;
        const radius=.08+phase*1.23;
        transform.position.set(x+Math.cos(angle)*radius,1.2+2.5*phase*(1-phase)-.8*phase,z+6.5+Math.sin(angle)*radius);
        transform.updateMatrix();
        drops.setMatrixAt(i,transform.matrix);
      }
      drops.instanceMatrix.needsUpdate=true;
      lit.emissiveIntensity=.05+night*.95;
      for(const light of lights) light.intensity=night*12;
    };
  };

}
