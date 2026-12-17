import { Vector3 } from 'three';

// 基準の姿勢で頭のボーンから頭頂までの高さを測り、表示位置を今の頭に追従させる。
export function createOverheadAnchor(root, rig, height) {
  const head = rig?.head?.bone;
  if (!head) return null;
  const origin = root.getWorldPosition(new Vector3());
  const aboveHead = Math.max(0, origin.y + height - head.getWorldPosition(new Vector3()).y);
  return (target) => {
    head.getWorldPosition(target);
    target.y += aboveHead;
    return target;
  };
}
