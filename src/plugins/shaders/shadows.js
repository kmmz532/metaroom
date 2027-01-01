// 天井からの光で、物と人の影を落とす。描画する間だけ、シーンのライトの配分を変えて影を付ける。
// 天井からの光には、シーンの直下の DirectionalLight を使う（なければ影を付けない）。普段は消しておくライトでは、
// light.userData.shadowIntensity に、影を付ける間の強さを書く。
// 影を付けるのはプレイヤーの周りだけとし、範囲の移動で影の縁が揺れないよう、影の画像の 1 画素ずつ動かす
import * as THREE from 'three';

const DIRECTION = new THREE.Vector3(0.9, 5, 0.6).normalize(); // 光の来る方向
export const DEFAULT_SHADOW_RANGE = 6; // 影を付ける範囲（中心からの距離。m）
const DISTANCE = 7.7; // 既定の範囲での、範囲の中心から光源までの距離（m）
const DEPTH_MARGIN = 0.3; // 範囲を 1 m 広げるごとに、光の向きの前後へ広げる距離（光が斜めのため、端ほど奥行きがずれる。m）
const NEAR = 0.5;
const FAR = 14;
const BIAS = 0.0005 * (FAR - NEAR); // 影の判定をずらす奥行き（m）
const MAX_SIZE = 4096; // 影の画像の大きさの上限
const SCAN_SECONDS = 1;
const MIN_RADIUS = 0.06; // これより小さい部品は影を作らない（PC パーツの細かい部品など。影がほぼ見えず、描画の回数だけが増えるため）
const CEILING = { length: 1, thickness: 0.35, above: 1.8 }; // 天井の一部とみなす物の、長い辺の下限（m）・長い辺に対する厚みの上限・足元からの高さの下限（m）
const FLAT_HEIGHT = 0.02; // 高さがこれより小さい水平な面（床・地面・敷物）は影を作らない（m）

// options
//   ambient・direct: 全体を照らす光と、天井からの光に掛ける値。差を付けるほど影がはっきりする
//   size: 既定の範囲での影の画像の大きさ。範囲を広げると、上限まで同じ割合で大きくする / blur: 影の縁のぼかし
//   range: 影を付ける範囲（m）を返す関数。描画のたびに読み、変わると影の画像を作り直す
export function createShadows(
  context,
  { ambient: ambientScale, direct: directScale, size: baseSize, blur, range: getRange = () => DEFAULT_SHADOW_RANGE }
) {
  const { render: { renderer, scene } } = context;
  let direct = null;
  const ambient = [];
  for (const light of scene.children) {
    if (light.isDirectionalLight) direct ??= light;
    else if (light.isAmbientLight || light.isHemisphereLight) ambient.push(light);
  }
  if (!direct) return { render: (draw) => draw(), dispose() {} };

  const { shadow } = direct;
  shadow.radius = blur;
  let range = null;
  let distance = DISTANCE;
  let texel = 0; // 影の画像の 1 画素の大きさ（m）
  function applyRange() {
    const next = getRange();
    if (next === range) return;
    range = next;
    const limit = Math.min(MAX_SIZE, renderer.capabilities?.maxTextureSize ?? MAX_SIZE);
    const size = Math.min(limit, Math.round((baseSize * range) / DEFAULT_SHADOW_RANGE));
    if (shadow.mapSize.x !== size) {
      shadow.dispose();
      shadow.map = null;
      shadow.mapSize.set(size, size);
    }
    texel = (range * 2) / size;
    // 粗いほど、光とほぼ平行な面に縞が出やすいため、判定をずらす量を増やす
    shadow.normalBias = texel * 4;
    const margin = Math.max(0, range - DEFAULT_SHADOW_RANGE) * DEPTH_MARGIN;
    distance = DISTANCE + margin;
    const far = FAR + margin * 2;
    shadow.bias = -BIAS / (far - NEAR);
    Object.assign(shadow.camera, { left: -range, right: range, top: range, bottom: -range, near: NEAR, far });
    shadow.camera.updateProjectionMatrix();
  }
  // 影の画像は毎フレーム描き直す。間引くと、歩くアバターに前のフレームの影が落ち、体がぶれて見える

  // 影の設定を付ける。後から入るアバターなどにも付くよう、一定の時間ごとに、新しい物と素材の変わった物を調べる
  let scannedAt = -Infinity;
  const scanned = new WeakMap(); // メッシュ → 調べたときの素材
  const isLarge = (mesh) => {
    if (mesh.isSkinnedMesh) return true;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    return mesh.geometry.boundingSphere.radius * mesh.matrixWorld.getMaxScaleOnAxis() >= MIN_RADIUS;
  };
  // 床や地面のような水平で平らな面は、影を受けるだけにする（作る影は自分の下に隠れて見えない）
  const flatBox = new THREE.Box3();
  const isFlatFloor = (mesh) => {
    if (mesh.isSkinnedMesh || mesh.isInstancedMesh) return false;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    flatBox.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    return flatBox.max.y - flatBox.min.y < FLAT_HEIGHT;
  };
  // 天井・屋根・上の階の床と、天井に付く梁・配管・照明。光は天井から来るとみなすため、頭より上にある平らな物や
  // 横に長い物は影を作らない（影を作ると、部屋全体が陰になったり、床に梁の筋が出たりする）。木の葉のような塊は作る
  const ceilings = new Map(); // メッシュ → 下面の高さ
  const isOverhead = (mesh) => {
    if (mesh.isInstancedMesh) {
      mesh.computeBoundingBox();
      flatBox.copy(mesh.boundingBox).applyMatrix4(mesh.matrixWorld);
    }
    const { min, max } = flatBox; // 1つの物の範囲は、isFlatFloor が求めている
    const length = Math.max(max.x - min.x, max.z - min.z);
    return length >= CEILING.length && max.y - min.y < length * CEILING.thickness;
  };
  // 画面などの光る面、半透明の面、アバターの輪郭線、userData.castShadow が false の素材（天井や壁）は影を作らない
  // 独自のシェーダーも、形を変えることがあるため除く（VRM の素材 MToon は ShaderMaterial だが、影を作る）
  const casts = (m) =>
    !m.isMeshBasicMaterial &&
    (!m.isShaderMaterial || m.isMToonMaterial) &&
    !m.transparent &&
    !m.isOutline &&
    m.userData.castShadow !== false;
  function prepare(mesh) {
    // まとめた物（live-batch.js）は、元の部品ごとの判断を引き継いでいる。つながった形で判断し直すと、影を作らない細かい部品も影を作る
    if (!mesh.isMesh || mesh.userData.liveBatch || scanned.get(mesh) === mesh.material) return;
    scanned.set(mesh, mesh.material);
    mesh.updateWorldMatrix(true, false); // 描画の前に調べるため、置いたばかりの物は位置がまだ決まっていない
    const materials = [].concat(mesh.material);
    mesh.receiveShadow = true;
    mesh.castShadow = materials.some(casts) && isLarge(mesh) && !isFlatFloor(mesh);
    ceilings.delete(mesh);
    if (mesh.castShadow && !mesh.isSkinnedMesh && isOverhead(mesh)) ceilings.set(mesh, flatBox.min.y);
    // 光の側を向いた面だけで影を作り、内側を向いた天井や壁の面が部屋全体を陰にしないようにする
    for (const m of materials) if (m.isMeshLambertMaterial) m.shadowSide = THREE.FrontSide;
  }
  function scan() {
    const now = performance.now() / 1000;
    if (now - scannedAt < SCAN_SECONDS) return;
    scannedAt = now;
    scene.traverse(prepare);
    const head = context.player.group.position.y + CEILING.above;
    for (const [mesh, bottom] of ceilings) mesh.castShadow = bottom < head;
  }

  // 影の画像の横・縦の向き（影のカメラの向きと同じ）
  const right = new THREE.Vector3(0, 1, 0).cross(DIRECTION).normalize();
  const up = DIRECTION.clone().cross(right);
  const snap = (v) => Math.round(v / texel) * texel;
  // プレイヤーの位置を、影の画像の画素に合わせた範囲の中心にする
  function center(out, { x, z }) {
    const across = snap(x * right.x + z * right.z);
    const along = snap(x * up.x + z * up.z);
    const depth = x * DIRECTION.x + z * DIRECTION.z;
    return out.set(0, 0, 0).addScaledVector(right, across).addScaledVector(up, along).addScaledVector(DIRECTION, depth);
  }

  const lights = [direct, ...ambient];
  const levels = [];
  const position = new THREE.Vector3();
  const target = new THREE.Vector3();
  function render(draw) {
    scan();
    applyRange();
    position.copy(direct.position);
    target.copy(direct.target.position);
    for (let i = 0; i < lights.length; i++) levels[i] = lights[i].intensity;
    const { enabled, type } = renderer.shadowMap;
    center(direct.target.position, context.player.group.position);
    direct.target.updateMatrixWorld();
    direct.position.copy(direct.target.position).addScaledVector(DIRECTION, distance);
    direct.intensity = (direct.userData.shadowIntensity ?? direct.intensity) * directScale;
    for (const light of ambient) light.intensity *= ambientScale;
    direct.castShadow = true;
    // 光が届かない間は、見えない影の画像を描かない
    shadow.autoUpdate = direct.intensity > 0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    try {
      return draw();
    } finally {
      direct.castShadow = false;
      renderer.shadowMap.enabled = enabled;
      renderer.shadowMap.type = type;
      for (let i = 0; i < lights.length; i++) lights[i].intensity = levels[i];
      direct.position.copy(position);
      direct.target.position.copy(target);
      direct.target.updateMatrixWorld();
    }
  }
  return {
    render,
    dispose() {
      ceilings.clear();
      shadow.dispose();
      shadow.map = null;
      shadow.autoUpdate = true;
    }
  };
}
