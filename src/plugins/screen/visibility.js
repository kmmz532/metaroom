import * as THREE from 'three';
import { keepOffscreen } from '../../context-release.js';

// Captures the current framebuffer before it is cleared. Only one capture may
// be in flight; callers must discard results from obsolete projections.
export function createVisibilityCapture(renderer, width = 160, height = 90) {
  const target = keepOffscreen(new THREE.WebGLRenderTarget(width, height, { depthBuffer: false }));
  const pixels = new Uint8Array(width * height * 4);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
  camera.position.z = 1;
  const geometry = new THREE.PlaneGeometry(2, 2);
  const material = new THREE.ShaderMaterial({
    uniforms: { source: { value: null }, uvOffset: { value: new THREE.Vector2() }, uvScale: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'varying vec2 uv0; void main(){uv0=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: 'uniform sampler2D source; uniform vec2 uvOffset; uniform vec2 uvScale; varying vec2 uv0; void main(){float a=texture2D(source,uvOffset+uv0*uvScale).a;gl_FragColor=vec4(vec3(step(a,0.01)),1.);}',
    depthTest: false,
    depthWrite: false
  });
  scene.add(new THREE.Mesh(geometry, material));
  const size = new THREE.Vector2();
  const origin = new THREE.Vector2();
  const viewport = new THREE.Vector4();
  const scissor = new THREE.Vector4();
  let texture;
  let pending = false;
  let disposed = false;
  function release() {
    texture?.dispose();
    target.dispose();
    geometry.dispose();
    material.dispose();
  }
  async function capture(bounds, viewportWidth, viewportHeight) {
    if (pending || disposed || renderer.getContext().isContextLost() || renderer.getRenderTarget() !== null) return null;
    pending = true;
    try {
      renderer.getDrawingBufferSize(size);
      if (!size.x || !size.y) return null;
      const x = bounds ? Math.max(0, Math.min(width, Math.floor(bounds.left * width / viewportWidth))) : 0;
      const right = bounds ? Math.max(x, Math.min(width, Math.ceil(bounds.right * width / viewportWidth))) : width;
      const top = bounds ? Math.max(0, Math.min(height, Math.floor(bounds.top * height / viewportHeight))) : 0;
      const bottom = bounds ? Math.max(top, Math.min(height, Math.ceil(bounds.bottom * height / viewportHeight))) : height;
      const rw = right - x, rh = bottom - top;
      if (!rw || !rh) return null;
      const sx = Math.floor(x * size.x / width);
      const sy = Math.floor((height - bottom) * size.y / height);
      const requiredWidth = Math.ceil(right * size.x / width) - sx;
      const requiredHeight = Math.ceil((height - top) * size.y / height) - sy;
      // Bucket allocations, but never copy beyond the drawing buffer.
      const sw = Math.min(size.x, Math.ceil(requiredWidth / 64) * 64);
      const sh = Math.min(size.y, Math.ceil(requiredHeight / 64) * 64);
      const copyX = Math.min(sx, size.x - sw);
      const copyY = Math.min(sy, size.y - sh);
      if (!texture || texture.image.width !== sw || texture.image.height !== sh) {
        texture?.dispose();
        texture = new THREE.FramebufferTexture(sw, sh);
        material.uniforms.source.value = texture;
      }
      material.uniforms.uvOffset.value.set((x * size.x / width - copyX) / sw, ((height - bottom) * size.y / height - copyY) / sh);
      material.uniforms.uvScale.value.set(rw * size.x / width / sw, rh * size.y / height / sh);
      renderer.copyFramebufferToTexture(texture, origin.set(copyX, copyY));
      // Keep the mask target allocated at its maximum size. Render only
      // the requested rectangle using a target-local viewport.
      target.viewport.set(0, 0, rw, rh);
      const region = pixels.subarray(0, rw * rh * 4);
      let read;
      renderer.getViewport(viewport);
      renderer.getScissor(scissor);
      const scissorTest = renderer.getScissorTest();
      try {
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
        read = renderer.readRenderTargetPixelsAsync(target, 0, 0, rw, rh, region);
      } finally {
        renderer.setRenderTarget(null);
        renderer.setViewport(viewport);
        renderer.setScissor(scissor);
        renderer.setScissorTest(scissorTest);
      }
      await read;
      return disposed || renderer.getContext().isContextLost() ? null : { pixels: region, width: rw, height: rh, left: bounds ? x / width * viewportWidth : 0, top: bounds ? top / height * viewportHeight : 0, viewportWidth: bounds ? rw / width * viewportWidth : undefined, viewportHeight: bounds ? rh / height * viewportHeight : undefined };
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
