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
