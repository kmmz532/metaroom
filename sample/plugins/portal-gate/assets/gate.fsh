uniform float time;
uniform vec3 color;
uniform sampler2D view;
uniform float viewAmount;
varying vec2 vUv;
varying vec3 vEye;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p);
  float a = atan(p.y, p.x);
  float swirl = sin(a * 3.0 + r * 10.0 - time * 2.5) * 0.5 + 0.5;
  float glow = smoothstep(1.0, 0.2, r);
  vec4 c = vec4(mix(color * 0.35, color * 1.6, swirl * glow), mix(0.55, 0.9, glow));
  if (viewAmount > 0.0) {
    // The picture lies a little behind the gate, so it shifts as the visitor moves past.
    float side = gl_FrontFacing ? 1.0 : -1.0;
    vec2 shift = clamp(vEye.xy / max(abs(vEye.z), 0.2), -1.0, 1.0) * vec2(side, 1.0);
    vec2 at = vec2(p.x * side, p.y) * 0.42 + 0.5 - shift * 0.07;
    at += vec2(sin(time * 1.7 + p.y * 9.0), cos(time * 1.4 + p.x * 9.0)) * 0.012 * smoothstep(0.45, 1.0, r);
    vec3 picture = linearToOutputTexel(texture2D(view, at)).rgb;
    c = mix(c, vec4(picture, 1.0), viewAmount * (1.0 - smoothstep(0.72, 1.0, r) * 0.85));
  }
  gl_FragColor = c;
}
