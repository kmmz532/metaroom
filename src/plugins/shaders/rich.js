// 「リッチ」の見た目。天井からの光の影（shadows.js）、物の隅の陰（AO）、明るい部分のにじみ（ブルーム）、色の調整を画面全体に加える。
// 描画した画像と奥行きから、陰 → にじみ → 合成の順に描く。GLSL は assets/ に置く
import * as THREE from 'three';
import { createSceneTarget, createScreen, createTarget, outputSize, SCREEN_MATERIAL, SCREEN_VERTEX } from './screen.js';
import { createShadows } from './shadows.js';

const BLOOM_SCALE = 4;
const AO_SCALE = 2;

export function createRichStyle(context, { shadowRange } = {}) {
  const { render: { renderer }, shaders } = context;
  const shadows = createShadows(context, { ambient: 0.72, direct: 1.9, size: 2048, blur: 5, range: shadowRange });
  const image = createSceneTarget();
  const shade = createTarget({ type: THREE.UnsignedByteType });
  const bloom = [createTarget(), createTarget()];

  const pass = (name, uniforms) =>
    shaders.material(`shaders/${name}`, {
      ...SCREEN_MATERIAL,
      vertex: SCREEN_VERTEX,
      uniforms
    });
  const ao = pass('ao', {
    depth: { value: image.depthTexture },
    texel: { value: new THREE.Vector2() },
    projection: { value: new THREE.Matrix4() }
  });
  const bright = pass('bright', { image: { value: image.texture }, texel: { value: new THREE.Vector2() } });
  const blur = pass('blur', { image: { value: null }, direction: { value: new THREE.Vector2() } });
  const composite = pass('composite', {
    image: { value: image.texture },
    shade: { value: shade.texture },
    shadeTexel: { value: new THREE.Vector2() },
    bloom: { value: bloom[0].texture }
  });

  const screen = createScreen(renderer);
  const { run } = screen;
  let started = false;
  // 場面のシェーダーの完成を待つ間に、画面全体の効果の分も作り始める
  function startPasses(output) {
    if (started) return;
    started = true;
    screen.compile(ao, shade);
    screen.compile(bright, bloom[0]);
    screen.compile(blur, bloom[1]);
    screen.compile(composite, output);
  }

  const size = new THREE.Vector2();
  function resize(output) {
    outputSize(renderer, output, size);
    const scaled = (scale) => [Math.max(1, Math.round(size.x / scale)), Math.max(1, Math.round(size.y / scale))];
    image.setSize(size.x, size.y);
    shade.setSize(...scaled(AO_SCALE));
    for (const item of bloom) item.setSize(...scaled(BLOOM_SCALE));
    ao.uniforms.texel.value.set(1 / size.x, 1 / size.y);
    bright.uniforms.texel.value.set(1 / size.x, 1 / size.y);
    composite.uniforms.shadeTexel.value.set(1 / shade.width, 1 / shade.height);
  }

  function render(draw, camera) {
    const output = renderer.getRenderTarget();
    resize(output);
    try {
      renderer.setRenderTarget(image);
      // 描かずに待つ間は、画面に前の絵を残す
      if (shadows.render(draw) === false) {
        startPasses(output);
        return false;
      }
      ao.uniforms.projection.value.copy(camera.projectionMatrix);
      run(ao, shade);
      run(bright, bloom[0]);
      // 幅を広げながら 2 回ぼかす
      for (const radius of [1, 2.5]) {
        blur.uniforms.image.value = bloom[0].texture;
        blur.uniforms.direction.value.set(radius / bloom[0].width, 0);
        run(blur, bloom[1]);
        blur.uniforms.image.value = bloom[1].texture;
        blur.uniforms.direction.value.set(0, radius / bloom[0].height);
        run(blur, bloom[0]);
      }
      run(composite, output);
      return true;
    } finally {
      renderer.setRenderTarget(output);
    }
  }

  function dispose() {
    shadows.dispose();
    image.depthTexture.dispose();
    for (const item of [image, shade, ...bloom, ao, bright, blur, composite, screen]) item.dispose();
  }
  return { render, dispose };
}
