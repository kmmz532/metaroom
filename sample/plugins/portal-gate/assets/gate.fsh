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
