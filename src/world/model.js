// 部屋に置くモデル（.glb・.gltf）。同じURLは1度だけ読み込み、形と素材を共有する複製を返す
import * as THREE from 'three';

const loaded = new Map(); // URL → Promise<gltf>

export function loadModel(url) {
  if (typeof url !== 'string' || !url) return Promise.reject(new TypeError('モデルのURLを指定してください'));
  if (!loaded.has(url)) {
    const loading = import('three/addons/loaders/GLTFLoader.js').then(({ GLTFLoader }) => new GLTFLoader().loadAsync(url));
    loaded.set(url, loading);
    loading.catch(() => loaded.delete(url)); // 失敗は残さず、次の呼び出しで読み直す
  }
  return loaded.get(url);
}

// 大きさを合わせ、底面の中央を原点にする。width・height・depth（m）のうち1つを指定すると、比率を保って拡大・縮小する
export function fitModel(model, { width, height, depth } = {}) {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  if (box.isEmpty()) return model;
  const size = box.getSize(new THREE.Vector3());
  const scale = width ? width / size.x : height ? height / size.y : depth ? depth / size.z : 1;
  const center = box.getCenter(new THREE.Vector3());
  const root = new THREE.Group();
  root.add(model);
  root.scale.setScalar(Number.isFinite(scale) ? scale : 1);
  model.position.x -= center.x;
  model.position.y -= box.min.y;
  model.position.z -= center.z;
  return root;
}

// メッシュの三角形を、頂点でつながった部品ごとに分ける。UV の継ぎ目で頂点が分かれていても、同じ位置ならつながっているとみなす
function connectedPieces(geometry) {
  const { position } = geometry.attributes;
  const index = geometry.index?.array ?? Uint32Array.from({ length: position.count }, (_, i) => i);
  const parent = Uint32Array.from({ length: position.count }, (_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const join = (a, b) => { parent[find(a)] = find(b); };
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new THREE.Vector3());
  const step = Math.max(size.x, size.y, size.z) * 1e-5 || 1;
  const places = new Map();
  for (let i = 0; i < position.count; i++) {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map((v) => Math.round(v / step)).join();
    if (places.has(key)) join(i, places.get(key));
    else places.set(key, i);
  }
  for (let t = 0; t < index.length; t += 3) {
    join(index[t], index[t + 1]);
    join(index[t + 1], index[t + 2]);
  }
  const pieces = new Map();
  for (let t = 0; t < index.length; t += 3) {
    const root = find(index[t]);
    if (!pieces.has(root)) pieces.set(root, []);
    pieces.get(root).push(index[t], index[t + 1], index[t + 2]);
  }
  return [...pieces.values()];
}

// 指定した三角形だけの形を作る。元の形は、同じモデルの複製どうしで共有しているため変えない
function pickTriangles(source, indices) {
  const order = new Map();
  for (const i of indices) if (!order.has(i)) order.set(i, order.size);
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { itemSize, normalized } = attribute;
    const array = new (attribute.array.constructor)(order.size * itemSize);
    const copy = new THREE.BufferAttribute(array, itemSize, normalized);
    for (const [from, to] of order) for (let k = 0; k < itemSize; k++) copy.setComponent(to, k, attribute.getComponent(from, k));
    geometry.setAttribute(name, copy);
  }
  geometry.setIndex(indices.map((i) => order.get(i)));
  return geometry;
}

// 1つにまとまったモデルから、扉や蓋などを切り離して動かせるようにする。読み込みの完了（ready）の後に呼ぶ。
// pick(center, size) は、つながった部品ごとに、中心と大きさ（THREE.Vector3。model から見た m）を受け取り、切り離す部品の名前か、残す場合は null を返す。
// 同じ名前の部品は1つにまとまる。戻り値は { 名前: THREE.Group }。position を変えると、model から見た向きに動く
export function detachParts(model, pick) {
  model.updateWorldMatrix(true, true);
  const toModel = model.matrixWorld.clone().invert();
  const parts = {};
  const meshes = [];
  model.traverse((object) => { if (object.isMesh && !object.isSkinnedMesh && !Array.isArray(object.material)) meshes.push(object); });
  for (const mesh of meshes) {
    const matrix = toModel.clone().multiply(mesh.matrixWorld);
    const { position } = mesh.geometry.attributes;
    const kept = [];
    const taken = new Map();
    for (const piece of connectedPieces(mesh.geometry)) {
      const box = new THREE.Box3();
      const point = new THREE.Vector3();
      for (const i of piece) box.expandByPoint(point.fromBufferAttribute(position, i).applyMatrix4(matrix));
      const name = pick(box.getCenter(new THREE.Vector3()), box.getSize(new THREE.Vector3()));
      if (name && !taken.has(name)) taken.set(name, []);
      const list = name ? taken.get(name) : kept;
      for (const i of piece) list.push(i);
    }
    if (!taken.size) continue;
    for (const [name, indices] of taken) {
      if (!parts[name]) {
        parts[name] = new THREE.Group();
        parts[name].name = name;
        parts[name].userData.moving = true;
        model.add(parts[name]);
      }
      const part = new THREE.Mesh(pickTriangles(mesh.geometry, indices), mesh.material);
      part.castShadow = mesh.castShadow;
      part.receiveShadow = mesh.receiveShadow;
      part.applyMatrix4(matrix);
      parts[name].add(part);
    }
    mesh.geometry = pickTriangles(mesh.geometry, kept);
  }
  return parts;
}
