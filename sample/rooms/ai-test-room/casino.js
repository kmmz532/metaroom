import * as THREE from 'three';

export function installCasino({ x, z, group, box, material, exhibit, hooks }) {
  const gold = material(0xd6ad55), dark = material(0x171923);
  const red = material(0x8d203c), felt = material(0x12634d);
  const neon = new THREE.MeshStandardMaterial({ color: 0xffcf70, emissive: 0xff9d35, emissiveIntensity: 1.8 });
  const light = (dx,y,dz,w,h,d) => box(dx,y,dz,w,h,d,neon);

  // West extension: a 22 x 18 m casino hall, joined through room B's new doorway.
  box(-18,-0.1,-18,22,0.2,18,dark);
  box(-18,3.9,-18,22,0.25,18,dark);
  box(-29,1.9,-18,0.3,3.8,18,red);
  box(-18,1.9,-27,22,3.8,0.3,red);
  box(-18,1.9,-9,22,3.8,0.3,red);
  box(-7,1.9,-24.8,0.3,3.8,4.4,red);
  box(-7,1.9,-11.2,0.3,3.8,4.4,red);
  box(-6.8,0.02,-18,2.4,0.08,3.5,gold);
  box(-18,3.05,-26.65,8,0.5,0.12,gold);
  light(-18,3.25,-26.55,7.5,0.1,0.08);
  for(const dx of [-25,-18,-11]) for(const dz of [-23,-18,-13]) light(dx,3.72,dz,0.7,0.05,0.7);

  let chips=100, status='Welcome! Start with 100 chips.';
  let boardMesh;
  const updateBoard=()=>{
    const canvas=document.createElement('canvas'); canvas.width=768; canvas.height=256;
    const c=canvas.getContext('2d'); c.fillStyle='#111522'; c.fillRect(0,0,768,256);
    c.textAlign='center'; c.fillStyle='#f4d28a'; c.font='bold 42px sans-serif'; c.fillText('GOLDEN HALL CASINO',384,65);
    c.fillStyle='#fff'; c.font='30px sans-serif'; c.fillText('CHIPS  '+chips,384,125);
    c.fillStyle='#f4d28a'; c.font='24px sans-serif'; c.fillText(status,384,190);
    const tex=new THREE.CanvasTexture(canvas); tex.colorSpace=THREE.SRGBColorSpace;
    if(boardMesh){ boardMesh.material.map?.dispose(); boardMesh.material.map=tex; boardMesh.material.needsUpdate=true; }
    else { boardMesh=new THREE.Mesh(new THREE.PlaneGeometry(7.8,2.6),new THREE.MeshBasicMaterial({map:tex,side:THREE.DoubleSide})); boardMesh.position.set(x-18,2.45,z-26.35); group.add(boardMesh); }
  };
  updateBoard();

  // Four playable slot cabinets.
  for(let i=0;i<4;i++){
    const dx=-25+i*4.5;
    box(dx,1.15,-24.8,1.8,2.3,1.1,dark);
    box(dx,1.65,-24.18,1.25,0.95,0.08,red);
    light(dx,2.45,-24.15,1.35,0.08,0.12);
    box(dx,0.35,-24.05,1.3,0.35,0.55,gold);
    exhibit('ai-casino-slot-'+i,()=>({target:{x:x+dx,z:z-24},reach:1.8,name:'Slot Machine '+(i+1),verb:'Spin (10 chips)',run:()=>{
      if(chips<10){status='Not enough chips.';updateBoard();return;}
      chips-=10; const a=Array.from({length:3},()=>Math.floor(Math.random()*7));
      const win=a.every(v=>v===a[0])?100:a[0]===a[1]||a[1]===a[2]?20:0;
      chips+=win; status=win?'Slot win! +'+win+' chips':'No win — try again!'; updateBoard();
    }}));
  }

  // Roulette and blackjack tables.
  box(-18,0.82,-17.5,5.8,0.35,3.4,gold); box(-18,1.02,-17.5,5.35,0.12,3,felt);
  const wheel=new THREE.Mesh(new THREE.CylinderGeometry(1.05,1.05,0.18,32),gold);
  wheel.position.set(x-18,1.22,z-17.5); group.add(wheel);
  box(-11,0.82,-17.5,5.2,0.35,3.2,gold); box(-11,1.02,-17.5,4.85,0.12,2.85,felt);
  exhibit('ai-casino-roulette',()=>({target:{x:x-18,z:z-15.2},reach:2,name:'Roulette',verb:'Bet 10 chips',run:()=>{
    if(chips<10){status='Not enough chips.';updateBoard();return;}
    chips-=10;const n=Math.floor(Math.random()*37),win=n===0?360:n%2===0?20:0;chips+=win;
    status='Roulette: '+n+(win?' — +'+win+' chips!':' — no win');updateBoard();
  }}));
  exhibit('ai-casino-blackjack',()=>({target:{x:x-11,z:z-15.2},reach:2,name:'Blackjack',verb:'Play (10 chips)',run:()=>{
    if(chips<10){status='Not enough chips.';updateBoard();return;}
    chips-=10;const draw=()=>1+Math.floor(Math.random()*13);
    const total=Math.min(draw(),10)+Math.min(draw(),10), dealer=Math.min(draw(),10)+Math.min(draw(),10);
    const win=total<=21&&(total>dealer||dealer>21)?20:total===dealer?10:0;
    chips+=win;status='Your hand '+total+' / Dealer '+dealer+(win?' — +'+win+' chips':' — no win');updateBoard();
  }}));
  hooks.on('frame',dt=>{if(group.visible)wheel.rotation.y+=dt*2.4;});
  return {getChips:()=>chips};
}
