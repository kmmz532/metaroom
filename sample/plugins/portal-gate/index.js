// サンプルのプラグイン「ポータルの見た目」。縦長の楕円の輪と光る面を作り、行き先を看板と景色で示す。
// 面のシェーダーは assets/gate.vsh・gate.fsh に書き、名前 portal-gate/gate で引く。
// アプリの assets/portal-gate/gate.fsh を置くか、登録先 shader に portal-gate/gate を登録すると上書きできる
//
// options
//   showView: 行き先の景色を映すか（既定 true。setShowView で切り替える）。映さない間は渦だけを表示し、画像を読み込まない
// create({ color, width, height, sign, view, external })
//   width・height: 楕円の幅と高さ（m）/ sign: 省略可。看板の { name, note }（行き先の名前と、その上の小さな文字）
//   view: 省略可。行き先の景色の素材の名前 / external: 別のワールドへ移るポータル。輪を二重にして区別する
import * as THREE from 'three';
import { createSign } from './sign.js';

const FADE_SECONDS = 0.6;

export default function portalGate({ showView = true } = {}) {
  return {
    id: 'portal-gate',
    setup(context) {
      const gates = [];
      const loader = new THREE.TextureLoader();
      function create({ color = 0x38bdf8, width = 1.1, height = 2.1, sign, view, external = false } = {}) {
        const group = new THREE.Group();
        const tint = new THREE.Color(color);
        const glow = new THREE.MeshStandardMaterial({ color: tint, emissive: tint, emissiveIntensity: 1.2 });
        const material = context.shaders.material('portal-gate/gate', {
          uniforms: { time: { value: 0 }, color: { value: tint }, view: { value: null }, viewAmount: { value: 0 } },
          transparent: true,
          // Render the same animated surface from either side.
          side: THREE.DoubleSide,
          forceSinglePass: true,
          depthWrite: false
        });
        const surface = new THREE.Mesh(new THREE.CircleGeometry(0.5, 64), material);
        const rings = [new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.035, 12, 64), glow)];
        if (external) rings.push(new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.012, 8, 64), glow));
        const centre = height / 2 + 0.05;
        for (const mesh of [...rings, surface]) {
          mesh.scale.set(width, height, 1);
          mesh.position.y = centre;
          group.add(mesh);
        }
        if (sign) {
          // The rods stand on the ring.
          const mounts = [-0.18, 0.18].map((x) => [x, centre + (height / 2) * Math.sqrt(1 - (x / (width / 2)) ** 2)]);
          group.add(createSign({ bottom: centre + height / 2 + 0.14, mounts, color, ...sign }));
        }
        const gate = { uniforms: material.uniforms, url: view ? context.assets.url(view) : null, state: 'idle', object: group };
        // The picture is fetched the first time the gate is drawn.
        surface.onBeforeRender = () => {
          if (!showView || !gate.url || gate.state !== 'idle') return;
          gate.state = 'loading';
          loader.load(gate.url, (texture) => {
            texture.colorSpace = THREE.SRGBColorSpace;
            gate.uniforms.view.value = texture;
            gate.state = 'ready';
          }, undefined, () => { gate.state = 'failed'; });
        };
        gates.push(gate);
        return group;
      }
      const visibleInTree = (object) => {
        for (let node = object; node; node = node.parent) if (!node.visible) return false;
        return true;
      };
      context.hooks.on('frame', (dt) => {
        for (const { uniforms, state } of gates) {
          uniforms.time.value += dt;
          const target = showView && state === 'ready' ? 1 : 0;
          const step = dt / FADE_SECONDS;
          uniforms.viewAmount.value += THREE.MathUtils.clamp(target - uniforms.viewAmount.value, -step, step);
        }
      }, { active: () => gates.some(({ object }) => visibleInTree(object)) });
      return { create, showsView: () => showView, setShowView: (on) => { showView = Boolean(on); } };
    }
  };
}
