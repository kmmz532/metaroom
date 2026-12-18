import * as THREE from 'three';

// Quarks is injected by the application, keeping the preset optional.
export function fountain(vfx, quarks, position, { rate = 100, radius = 0.12, speed = 2.8 } = {}) {
  const material = new THREE.MeshBasicMaterial({
    color: 0xc9edff, transparent: true, opacity: 0.8, depthWrite: false
  });
  const system = vfx.add({
    duration: 5,
    looping: true,
    startLife: new quarks.IntervalValue(0.65, 1.1),
    startSpeed: new quarks.IntervalValue(speed * 0.8, speed * 1.2),
    startSize: new quarks.IntervalValue(0.025, 0.055),
    startColor: new quarks.ConstantColor(new THREE.Vector4(1, 1, 1, 1)),
    emissionOverTime: new quarks.ConstantValue(rate),
    shape: new quarks.ConeEmitter({ radius, angle: Math.PI / 5 }),
    material,
    worldSpace: true,
    renderMode: quarks.RenderMode.BillBoard
  }, position, new THREE.Euler(-Math.PI / 2, 0, 0));
  system.addBehavior(new quarks.ApplyForce(new THREE.Vector3(0, -1, 0), new quarks.ConstantValue(6)));
  return { system, material };
}
