// 奥行きから、物の隅や接する部分の陰を求める
uniform sampler2D depth;
uniform vec2 texel;
uniform mat4 projection;
varying vec2 vUv;
const int SAMPLES = 14;
const float RADIUS = 0.45; // 陰を調べる範囲（m）

// 奥行きは補間せずに読むため、位置もその画素の中心で求める。ずれると、斜めに見える壁に縞が出る
vec2 pixelCenter(vec2 uv) {
  return (floor(uv / texel) + 0.5) * texel;
}
vec3 viewAt(vec2 point) {
  vec2 uv = pixelCenter(point);
  vec3 ndc = vec3(uv, textureLod(depth, uv, 0.0).r) * 2.0 - 1.0;
  float z = projection[3][2] / (ndc.z + projection[2][2]);
  return vec3((ndc.xy + projection[2].xy) / vec2(projection[0][0], projection[1][1]), -1.0) * z;
}
// 物の境目で面の向きが乱れないよう、奥行きの近い側の差を使う
vec3 slope(vec2 uv, vec3 p, vec2 step) {
  vec3 a = viewAt(uv + step) - p;
  vec3 b = p - viewAt(uv - step);
  return abs(a.z) < abs(b.z) ? a : b;
}
void main() {
  gl_FragColor = vec4(1.0);
  vec2 uv = pixelCenter(vUv);
  if (textureLod(depth, uv, 0.0).r >= 1.0) return;
  vec3 p = viewAt(uv);
  vec3 n = normalize(cross(slope(uv, p, vec2(texel.x, 0.0)), slope(uv, p, vec2(0.0, texel.y))));
  // 画面上の範囲。近くの物では広がりすぎないようにする
  vec2 radius = min(vec2(projection[0][0], projection[1][1]) * 0.5 * RADIUS / max(-p.z, 0.05), vec2(0.2));
  // 4×4 画素の模様でずらし、合成のときに同じ幅でならす
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
  float turn = (cell.x * 4.0 + cell.y) / 16.0 * 6.2831853;
  float shade = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float r = (float(i) + 0.5) / float(SAMPLES);
    float angle = float(i) * 2.3999632 + turn;
    vec3 d = viewAt(uv + vec2(cos(angle), sin(angle)) * radius * r) - p;
    float len = length(d);
    float near = 1.0 - smoothstep(RADIUS * 0.5, RADIUS * 1.5, len);
    shade += max(dot(d, n) / max(len, 1e-4) - 0.12, 0.0) * near;
  }
  gl_FragColor = vec4(vec3(clamp(1.0 - shade / float(SAMPLES) * 2.0, 0.0, 1.0)), 1.0);
}
