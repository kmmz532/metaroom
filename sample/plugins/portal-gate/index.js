// サンプルのプラグイン「ポータルの見た目」。縦長の楕円の輪と、渦を巻いて光る面を作る。
// 面のシェーダーは assets/gate.vsh・gate.fsh に書き、名前 portal-gate/gate で引く。
// アプリの assets/portal-gate/gate.fsh を置くか、登録先 shader に portal-gate/gate を登録すると上書きできる
import * as THREE from 'three';

export default function portalGate() {
  return {
    id: 'portal-gate',
    setup(context) {
      const gates = [];
      // width・height は楕円の幅と高さ（m）
      function create({ color = 0x38bdf8, width = 1.1, height = 2.1 } = {}) {
        const group = new THREE.Group();
        const tint = new THREE.Color(color);
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(0.5, 0.035, 12, 64),
          new THREE.MeshStandardMaterial({ color: tint, emissive: tint, emissiveIntensity: 1.2 })
        );
        const material = context.shaders.material('portal-gate/gate', {
          uniforms: { time: { value: 0 }, color: { value: tint } },
          transparent: true,
          // Render the same animated surface from either side.
          side: THREE.DoubleSide,
          forceSinglePass: true,
          depthWrite: false
        });
        const surface = new THREE.Mesh(new THREE.CircleGeometry(0.5, 64), material);
        for (const mesh of [ring, surface]) {
          mesh.scale.set(width, height, 1);
          mesh.position.y = height / 2 + 0.05;
          group.add(mesh);
        }
        gates.push(material);
        return group;
      }
      context.hooks.on('frame', (dt) => {
        for (const material of gates) material.uniforms.time.value += dt;
      });
      return { create };
    }
  };
}
