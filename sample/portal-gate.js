// 離れた場所へつなぐポータルの見た目。縦長の楕円の輪と、渦を巻いて光る面
import * as THREE from 'three';

const vertexShader = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const fragmentShader = /* glsl */ `
  uniform float time;
  uniform vec3 color;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float a = atan(p.y, p.x);
    float swirl = sin(a * 3.0 + r * 10.0 - time * 2.5) * 0.5 + 0.5;
    float glow = smoothstep(1.0, 0.2, r);
    vec3 c = mix(color * 0.35, color * 1.6, swirl * glow);
    gl_FragColor = vec4(c, mix(0.55, 0.9, glow));
  }
`;

// width・height は楕円の幅と高さ（m）。update(dt) を毎フレーム呼ぶ
export function createPortalGate({ color = 0x38bdf8, width = 1.1, height = 2.1 } = {}) {
  const group = new THREE.Group();
  const tint = new THREE.Color(color);
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.5, 0.035, 12, 64),
    new THREE.MeshStandardMaterial({ color: tint, emissive: tint, emissiveIntensity: 1.2 })
  );
  const surface = new THREE.Mesh(
    new THREE.CircleGeometry(0.5, 64),
    new THREE.ShaderMaterial({
      uniforms: { time: { value: 0 }, color: { value: tint } },
      vertexShader,
      fragmentShader,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  for (const mesh of [ring, surface]) {
    mesh.scale.set(width, height, 1);
    mesh.position.y = height / 2 + 0.05;
    group.add(mesh);
  }
  return {
    group,
    update(dt) {
      surface.material.uniforms.time.value += dt;
    }
  };
}
