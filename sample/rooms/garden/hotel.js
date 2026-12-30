import { staticCanvasTexture } from 'metaroom/canvas-texture.js';
import * as THREE from 'three';
import { HOTEL_SITE } from './hotel-site.js';

import { bench, flowerBed, lamp, shrub, tileBoxUV } from './kit.js';
import { masonryMaterial, material } from './materials.js';
import { proceduralTexture, seededRandom } from 'metaroom/procedural-texture.js';
import { slopeUV, surface } from 'metaroom/surfaces.js';
import { createDoor, createPalette } from '../../../extrapack/src/rooms/night-hotel/index.js';
import { destinationPicture, hotelDoor } from '../../world-door.js';

// What shows through a window: curtains drawn to the sides, and either a lamp or the reflected sky.
function paneMaterial(light) {
  const map = proceduralTexture({ key: 'hotel:pane:' + light, size: 256, fill: light ? '#c3a16c' : '#263a43', paint(ctx) {
    const random = seededRandom(light ? 61 : 29);
    const back = ctx.createLinearGradient(0, 0, light ? 0 : 120, 256);
    for (const [at, color] of light ? [[0, '#e9c583'], [0.45, '#d3a45f'], [1, '#7d5530']] : [[0, '#7795a3'], [0.35, '#3f5a66'], [0.6, '#22343d'], [1, '#141f26']]) back.addColorStop(at, color);
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, 256, 256);
    if (light) {
      const lamp = ctx.createRadialGradient(140, 108, 4, 140, 108, 90);
      lamp.addColorStop(0, '#fff3cf');
      lamp.addColorStop(1, '#fff3cf00');
      ctx.fillStyle = lamp;
      ctx.fillRect(0, 0, 256, 256);
      ctx.fillStyle = '#5b3c22';
      ctx.fillRect(112, 186, 60, 70);
      ctx.fillRect(138, 130, 5, 60);
    }
    // Pleated curtains and a pelmet.
    for (const side of [0, 1]) for (let i = 0; i < 9; i++) {
      const shade = (i % 2 ? 0.75 : 1) * (0.9 + random() * 0.1);
      const tone = light ? [176, 108, 62] : [74, 70, 68];
      ctx.fillStyle = 'rgb(' + tone.map(v => Math.round(v * shade)) + ')';
      const x = i * 8;
      ctx.fillRect(side ? 248 - x : x, 0, 8, 256);
    }
    ctx.fillStyle = light ? '#8a5432' : '#34302f';
    ctx.fillRect(0, 0, 256, 22);
    if (!light) {
      ctx.fillStyle = '#d7ecf51f';
      for (const [x, w] of [[60, 34], [112, 12]]) {
        ctx.beginPath();
        ctx.moveTo(x + 70, 0); ctx.lineTo(x + 70 + w, 0); ctx.lineTo(x + w, 256); ctx.lineTo(x, 256);
        ctx.fill();
      }
    }
  } });
  const pane = light
    ? material(0xffffff, { map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.35 })
    : material(0xffffff, { map, roughness: 0.25 });
  pane.userData.pane = true;
  return pane;
}

export function createHotelExterior(kit, m) {
  const { box, mesh, solid, group } = kit;
  const { glow } = m;
  const { x, z } = HOTEL_SITE;
  const brick = masonryMaterial('brick',0x96634f);
  const trim = masonryMaterial('stone',0xd5c3a6);
  const roof = masonryMaterial('roof',0x39474e);
  const glass = paneMaterial(false);
  const lit = paneMaterial(true);
  const dark = surface(material(0x453b34), 'steel');
  const b = (dx,y,dz,w,h,d,m) => tileBoxUV(box(x+dx,y,z+dz,w,h,d,m));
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
    for (const y of [.35,3.05,5.85,h-.12]) b(dx,y,dz,w+.18,central ? .19 : .18,d+.18,trim);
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
          if (central || Math.sign(dx) !== side) continue;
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
      for (const side of [-1,1]) {
        b(dx+side*2.1,4.15,front+.65,.08,.08,1.15,dark);
        for (let i=0;i<4;i++) b(dx+side*2.1,3.76,front+.15+i*.32,.045,.78,.045,dark);
      }
    } else {
      b(dx,4.35,front+.32,2.1,2,.65,trim);
      b(dx,4.35,front+.69,1.7,1.65,.08,glass);
      b(dx,5.42,front+.32,2.3,.16,.8,roof);
    }
    const cap=mesh(slopeUV(new THREE.CylinderGeometry(w*.29,w*.72,1.7,4),2,[1,1,d/w]),roof,x+dx,h+.85,z+dz);
    cap.rotation.y=Math.PI/4;
    b(dx,h+1.75,dz,w*.42,.12,d*.42,roof);
    for(const side of [-1,1]) {
      b(dx+side*w*.25,h+1.6,dz-.5,.55,1.6,.55,brick);
      b(dx+side*1.4,h+.75,front-.45,1.15,1.25,.8,trim);
      b(dx+side*1.4,h+.75,front,.8,.9,.1,glass);
      const dormer=mesh(slopeUV(new THREE.ConeGeometry(.86,.65,4),2),roof,x+dx+side*1.4,h+1.65,z+front-.45);
      dormer.rotation.y=Math.PI/4;
    }
  }
  wing(-7,-4,7,7,8.4);
  wing(7,-4,7,7,8.4);
  wing(0,-3.5,7,7,8.7,true);
  // The projecting vestibule: a door, and a short panelled hall that ends in a view of the hotel.
  for(const side of [-1,1]) {
    b(side*1.65,1.65,.65,1.65,3.3,1.3,brick);
    b(side*2.1,1.65,2.3,.38,3.3,.38,trim);
    solid(x+side*1.65,z+.65,1.65,1.3);
    solid(x+side*2.1,z+2.3,.38,.38);
    b(side*1.35,2.1,1.42,.24,.42,.22,glow);
  }
  b(0,.04,.95,1.65,.08,1.9,trim);
  solid(x,z+.95,1.65,1.9,{ topY:.08 });
  const doorway=HOTEL_SITE.doorZ-z, palette=createPalette();
  const panel=surface(material(0x4a2d1e),'wood',{ gain:1.3 }), paper=surface(material(0x3f4a38),'plaster'), carpet=surface(material(0x6d272d),'cloth');
  for(const side of [-1,1]) {
    b(side*.8,1.62,doorway/2,.05,3.08,doorway,paper);
    b(side*.785,.58,doorway/2,.05,1,doorway,panel);
    b(side*.77,1.1,doorway/2,.07,.06,doorway,panel);
    b(side*.79,1.6,doorway,.09,3.04,.3,panel); // closes the gap beside the door's casing
    solid(x+side*.72,z+doorway,.24,.34);
  }
  b(0,2.8,doorway,1.6,.66,.2,panel);
  b(0,2.8,doorway+.11,1.2,.4,.03,lit);
  b(0,.088,doorway/2,1.2,.016,doorway-.2,carpet);
  b(0,3.12,doorway/2,1.6,.06,doorway,panel);
  const entrance=new THREE.Group();
  entrance.position.set(x,.08,z+doorway);
  group.add(entrance);
  const picture=destinationPicture(1.56,2.98);
  picture.position.set(0,1.5,.03-doorway);
  entrance.add(picture);
  const door=hotelDoor(createDoor(entrance,palette,{ label:'HOTEL' }),picture);
  b(0,3.25,1.3,5.2,.35,3.3,trim);
  b(0,3.52,1.3,5.35,.2,3.45,roof);
  const canvas=document.createElement('canvas');
  canvas.width=1024; canvas.height=192;
  const ctx=canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle='#293337';ctx.fillRect(0,0,1024,192);
  ctx.strokeStyle='#c9ad79';ctx.lineWidth=8;ctx.strokeRect(12,12,1000,168);
  ctx.fillStyle='#e8d3a7';ctx.font='bold 88px serif';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText('NIGHT HOTEL',512,98);
  const map=staticCanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;
  mesh(new THREE.PlaneGeometry(4.6,.86),new THREE.MeshBasicMaterial({map}),x,3.9,z+1.51);
  // The forecourt is paved with the paths (layout.js).
  for(const side of [-1,1]){
    flowerBed(kit, { ...m, planterEdge: trim, soil: surface(material(0x453b34), 'soil') }, x + side * 5.4, z + 3.5, {
      width: 3.4, depth: 1.25, columns: 7, rows: 1
    });
    bench(kit, { wood: dark, metal: trim }, x + side * 4.5, z + 7.5, { length: 2, faceYaw: Math.PI, spacing: 0.96 });
  }
  // The garden layout connects the forecourt to the promenade.
  for(const side of [-1,1]) {
    for(let i=0;i<5;i++){
      const px=x+side*(5+i*1.3),pz=z+6.3+Math.sin(i*.7)*1.5;
      // Keep the gates of the clubroom and the factory and their approaches free of landscaping.
      if ((px > -2.825 && pz > -26 && pz < -19) || px < -16.5) continue;
      // Shrubs on the paving grow out of a round bed.
      mesh(kit.cylinder(0.62, 0.66, 0.1, 24), m.edge, px, 0.05, pz);
      mesh(kit.cylinder(0.56, 0.56, 0.02, 24), m.soil, px, 0.1, pz);
      shrub(kit, m, px, pz, i);
    }
    for (const dz of [4, 8]) lamp(kit, { metal: dark, glow }, x + side * 3.3, z + dz);
  }
  // Dynamic elements are installed after static batching by the caller.
  // The returned function adds the porch lights and returns the door and the night update.
  return function createAnimation() {
    const lights = [];
    for (const side of [-1,1]) {
      const light = new THREE.PointLight(0xffc98b,0,9,2);
      light.position.set(x+side*2.1,2.65,z+2.5);
      group.add(light);
      lights.push(light);
    }
    return { door, night: (night) => {
      lit.emissiveIntensity=.05+night*.95;
      for(const light of lights) light.intensity=night*12;
    } };
  };

}
