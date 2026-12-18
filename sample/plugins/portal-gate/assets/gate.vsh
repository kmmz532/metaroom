varying vec2 vUv;
varying vec3 vEye;
void main() {
  vUv = uv;
  // From the surface to the eye, in the gate's own axes.
  vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
