// 昼夜。端末の時刻から、夜の度合い（night: 0 は昼、1 は夜）と夕焼けの度合い（dusk）を求める。
// 照明や窓の明かりは、フック daylight:change を受けて変える。空と星のドームも作れる。
//
// options
//   now: 時刻を返す関数（既定は new Date()）。試験や時刻を固定する部屋で差し替える
//   dawn: [明け始め, 昼] の時（既定 [5, 7]）/ dusk: [暮れ始め, 夜] の時（既定 [17, 19]）
// フック: 通知 daylight:change（{ night, dusk, hour }）値が変わったとき
// 戻り値の API
//   state(): 今の { night, dusk, hour }
//   createSky({ radius, stars }): 空と星の Group を返す。カメラを中心に描くため、置く位置は問わない
import * as THREE from 'three';

export function daylightAt(hour, { dawn = [5, 7], dusk: evening = [17, 19] } = {}) {
  const night = Math.max(1 - THREE.MathUtils.smoothstep(hour, dawn[0], dawn[1]), THREE.MathUtils.smoothstep(hour, evening[0], evening[1]));
  const sunrise = (dawn[0] + dawn[1]) / 2;
  const sunset = (evening[0] + evening[1]) / 2;
  const dusk = Math.max(1 - Math.abs(hour - sunrise), 1 - Math.abs(hour - sunset), 0);
  return { night, dusk, hour };
}

// 空と星は、カメラを中心に描く。どこへ移動しても、空の端や外側は見えない
const SKY_VERTEX = 'varying vec3 direction; void main(){direction=position;gl_Position=projectionMatrix*vec4((modelViewMatrix*vec4(position,0.0)).xyz,1.0);gl_Position.z=gl_Position.w*0.99999;}';
const SKY_FRAGMENT = `varying vec3 direction; uniform float night; uniform float dusk;
  void main(){
    float h=normalize(direction).y;
    vec3 day=mix(vec3(.72,.84,.94),vec3(.20,.49,.82),smoothstep(0.,.85,h));
    vec3 evening=mix(vec3(.95,.48,.23),vec3(.22,.25,.48),smoothstep(0.,.65,h));
    vec3 dark=mix(vec3(.09,.13,.22),vec3(.012,.025,.075),smoothstep(0.,.85,h));
    gl_FragColor=vec4(mix(mix(day,evening,dusk),dark,night),1.);
    #include <colorspace_fragment>
  }`;

export default function daylight({ now = () => new Date(), ...range } = {}) {
  return {
    id: 'daylight',
    hooks: ['daylight:change'],
    setup(context) {
      let state = { night: -1, dusk: 0, hour: 0 };
      const skies = new Set();

      function createSky({ radius = 110, stars: starCount = 650 } = {}) {
        const group = new THREE.Group();
        const uniforms = { night: { value: 0 }, dusk: { value: 0 } };
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(radius, 32, 20),
          new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms, vertexShader: SKY_VERTEX, fragmentShader: SKY_FRAGMENT })
        );
        dome.renderOrder = -100;
        dome.frustumCulled = false;
        group.add(dome);
        let seed = 812;
        const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
        const positions = [];
        const r = radius * 0.91;
        for (let i = 0; i < starCount; i++) {
          const y = 0.12 + random() * 0.88;
          const angle = random() * Math.PI * 2;
          const ring = Math.sqrt(1 - y * y);
          positions.push(r * ring * Math.cos(angle), r * y, r * ring * Math.sin(angle));
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        const stars = new THREE.Points(
          geometry,
          new THREE.PointsMaterial({ color: 0xe0e9ff, size: 0.17, transparent: true, opacity: 0, depthWrite: false })
        );
        stars.frustumCulled = false;
        stars.material.onBeforeCompile = shader => {
          shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', 'vec4 mvPosition = vec4((modelViewMatrix * vec4(transformed, 0.0)).xyz, 1.0);\n gl_Position = projectionMatrix * mvPosition;\n gl_Position.z = gl_Position.w * 0.99998;');
        };
        group.add(stars);
        const sky = {
          apply({ night, dusk }) {
            uniforms.night.value = night;
            uniforms.dusk.value = dusk;
            stars.material.opacity = night * 0.85;
            stars.visible = night > 0.02;
          }
        };
        skies.add(sky);
        if (state.night >= 0) sky.apply(state);
        return group;
      }

      function update() {
        const time = now();
        const next = daylightAt(time.getHours() + time.getMinutes() / 60, range);
        if (Math.abs(next.night - state.night) < 0.001 && Math.abs(next.dusk - state.dusk) < 0.001) return false;
        state = next;
        for (const sky of skies) sky.apply(state);
        context.hooks?.emit('daylight:change', state);
        context.invalidate?.();
        return true;
      }
      update();
      // 時刻の変化は緩やかなため、描画フレームではなくSimulation clockで1秒ごとに見る
      let elapsed = 0;
      context.hooks.on('simulation:tick', (dt = 0) => {
        elapsed += dt;
        if (elapsed < 1) return;
        elapsed = 0;
        update();
      });
      return { state: () => state, createSky };
    }
  };
}
