import * as THREE from 'three';

export const HOTEL_SITE = { x: -8, z: -30 };

export function createHotelExterior({ box, mesh, ground, solid, material, stone, grass, leaves, glow }) {
  const { x, z } = HOTEL_SITE;
  const brick = material(0x96634f);
  const trim = material(0xd5c3a6);
  const roof = material(0x39474e);
  const glass = material(0x263a43, { roughness: 0.25 });
  const lit = material(0xc3a16c, { emissive: 0x8b5c2d, emissiveIntensity: 0.35 });
  const dark = material(0x453b34);
  const b = (dx,y,dz,w,h,d,m) => box(x+dx,y,z+dz,w,h,d,m);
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
    const cap=mesh(new THREE.CylinderGeometry(w*.29,w*.72,1.7,4),roof,x+dx,h+.85,z+dz);
    cap.rotation.y=Math.PI/4;
    cap.scale.z=d/w;
    b(dx,h+1.75,dz,w*.42,.12,d*.42,roof);
    for(const side of [-1,1]) b(dx+side*w*.25,h+1.6,dz-.5,.55,1.6,.55,brick);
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
  ground(x,z+12,4,8,stone,.016);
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
}
