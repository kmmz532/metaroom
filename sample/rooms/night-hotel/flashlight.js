import * as THREE from 'three';

export function flashlightModel() {
  const model = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0x252a2b, metalness: 0.35, roughness: 0.53 });
  const rim = new THREE.MeshStandardMaterial({ color: 0xa38c68, metalness: 0.8, roughness: 0.32 });
  const lens = new THREE.MeshStandardMaterial({ color: 0xffefd0, emissive: 0xffdda0, emissiveIntensity: 0 });
  function cylinder(mat, top, bottom, length, z) {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(top, bottom, length, 16), mat);
    mesh.rotation.x = Math.PI / 2;
    mesh.position.z = z;
    model.add(mesh);
  }
  cylinder(body, 0.038, 0.038, 0.19, 0.005);
  for (let i = 0; i < 6; i++) cylinder(rim, 0.04, 0.04, 0.007, -0.075 + i * 0.023);
  cylinder(rim, 0.061, 0.038, 0.06, 0.125);
  cylinder(body, 0.061, 0.061, 0.035, 0.16);
  cylinder(lens, 0.051, 0.051, 0.006, 0.18);
  const button = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.012, 0.035), rim);
  button.position.set(0, 0.038, 0.04);
  model.add(button);
  return {model,lens};
}

export function createFlashlight(scene) {
  const {model,lens}=flashlightModel();
  model.visible = false;
  scene.add(model);
  return {
    model,
    update(position, direction, on) {
      model.position.copy(position);
      model.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), direction);
      lens.emissiveIntensity = on ? 2 : 0;
      model.visible = true;
    },
    hide() { model.visible = false; },
    dispose() {
      model.removeFromParent();
      model.traverse((node) => node.geometry?.dispose());
      const materials=new Set();
      model.traverse(node=>{if(node.material)materials.add(node.material);});
      for(const mat of materials)mat.dispose();
    }
  };
}

// Stable light count: equipping, stowing and reconnecting must not recompile
// every hotel material. At most MAX_PLAYERS - 1 remote beams are needed.
export function createRemoteBeams(scene,count=3){
 const lights=Array.from({length:count},()=>{
  const light=new THREE.SpotLight(0xfff0cd,0,12,.38,.7,1.7);
  light.visible=false;scene.add(light,light.target);return light;
 });
 let used=0;
 return {
  lights,
  begin(){used=0;for(const light of lights)light.intensity=0;},
  show(){for(const light of lights)light.visible=true;},
  hide(){for(const light of lights){light.visible=false;light.intensity=0;}},
  illuminate(position,direction,power=1){
   const light=lights[used++];
   if(!light)return;
   light.position.copy(position).addScaledVector(direction,.19);
   light.target.position.copy(light.position).addScaledVector(direction,6);
   light.intensity=24*THREE.MathUtils.clamp(Number.isFinite(power)?power:0,0,1);
  },
  dispose(){for(const light of lights){light.removeFromParent();light.target.removeFromParent();light.dispose();}}
 };
}
