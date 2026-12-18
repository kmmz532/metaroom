import * as THREE from 'three';

// Captures the current framebuffer before it is cleared. Only one capture may
// be in flight; callers must discard results from obsolete projections.
export function createVisibilityCapture(renderer, width = 160, height = 90) {
  const target = new THREE.WebGLRenderTarget(width, height, { depthBuffer: false });
  const pixels = new Uint8Array(width * height * 4);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  camera.position.z = 1;
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    uniforms: { source: { value: null } },
    vertexShader: 'varying vec2 uv0; void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: 'uniform sampler2D source; varying vec2 uv0; void main(){float a=texture2D(source,uv0).a;gl_FragColor=vec4(vec3(step(a,0.01)),1.);}',
    depthTest: false,
    depthWrite: false
  });
  scene.add(new THREE.Mesh(geometry, material));
  const size = new THREE.Vector2();
  let texture;
  let pending = false;
  let disposed = false;
  function release() {
    texture?.dispose();
    target.dispose();
    geometry.dispose();
    material.dispose();
  }
  async function capture() {
    if (pending || disposed || renderer.getRenderTarget() !== null) return null;
    pending = true;
    try {
      renderer.getDrawingBufferSize(size);
      if (!size.x || !size.y) return null;
      if (!texture || texture.image.width !== size.x || texture.image.height !== size.y) {
        texture?.dispose();
        texture = new THREE.FramebufferTexture(size.x, size.y);
        material.uniforms.source.value = texture;
      }
      renderer.copyFramebufferToTexture(texture);
      let read;
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        read = renderer.readRenderTargetPixelsAsync(target, 0, 0, width, height, pixels);
      } finally {
        renderer.setRenderTarget(null);
      }
      await read;
      return disposed ? null : { pixels, width, height };
    } finally {
      pending = false;
      if (disposed) release();
    }
  }
  return {
    capture,
    get pending() { return pending; },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (!pending) release();
    }
  };
}
