import * as THREE from 'three';

// A marker pen along +Y. The origin is where the fingers hold it, so it turns around the grip.
export const PEN_RADIUS = 0.013;
export const PEN_TIP = 0.062; // from the grip to the tip

export function createPenModel(color) {
  const group = new THREE.Group();
  const ink = new THREE.MeshStandardMaterial({ color, roughness: 0.4 });
  const barrel = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.45 });
  const collar = new THREE.MeshStandardMaterial({ color: 0x2b3038, roughness: 0.6 });
  const R = PEN_RADIUS;
  const turned = (profile, material) => {
    const mesh = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 20), material);
    group.add(mesh);
    return mesh;
  };
  // Profiles run from the tip downwards; repeated points keep the edges crisp.
  turned([[0.0025, 0.048], [0.0032, PEN_TIP - 0.002], [0.0015, PEN_TIP], [0, PEN_TIP]], ink);
  turned([[R * 0.8, 0.022], [R * 0.78, 0.024], [R * 0.42, 0.046], [0.0026, 0.049], [0, 0.049]], collar);
  turned([[R * 0.97, -0.104], [R, -0.1], [R, 0.012], [R * 0.82, 0.022], [0, 0.022]], barrel);
  turned([[R * 1.02, -0.02], [R * 1.02, -0.008]], ink);
  // The cap sits on the back end, with its clip.
  turned([[0, -0.14], [R * 0.8, -0.14], [R * 1.05, -0.136], [R * 1.12, -0.098], [R * 0.96, -0.096]], ink);
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.044, 0.003), ink);
  clip.position.set(0, -0.114, R * 1.12 + 0.002);
  group.add(clip);
  return {
    group,
    setColor: (value) => ink.color.setHex(value),
    dispose() {
      group.removeFromParent();
      for (const mesh of group.children) mesh.geometry.dispose();
      for (const material of [ink, barrel, collar]) material.dispose();
    }
  };
}
