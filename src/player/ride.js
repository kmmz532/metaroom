// 動く足場に乗っている間、足場の動きを体に加える。電車・昇降機・回る台など、動く物の種類は問わない。
// 足場は、当たり判定の carries（一緒に動く THREE.Object3D）で見分ける。物の solid() と、追従する当たり判定が持つ。
import * as THREE from 'three';

const MOVED = 1; // 1回の更新でこれより離れたら（m）、歩いたのではなく、別の場所へ移されたとみなす
const headingOf = (matrix) => Math.atan2(matrix.elements[8], matrix.elements[10]);

//   actor: 体の Group / sitState: 着席の状態 / onTurn(yaw): 足場が回った角度（視点を合わせるため）
export function createRide({ actor, sitState, onTurn = () => {} }) {
  let part = null; // 乗っている物
  let area = null; // 足場の範囲。座席では null
  const last = new THREE.Matrix4(); // 前回の part の位置と向き
  const delta = new THREE.Matrix4();
  const stood = new THREE.Vector3(); // 前回の体の位置

  function set(support) {
    part = support?.carries ?? null;
    area = part ? support : null;
    if (!part) return;
    part.updateWorldMatrix(true, false);
    last.copy(part.matrixWorld);
    stood.copy(actor.position);
  }
  // 椅子に座っている間は、椅子の付いた物に乗っているものとする
  function sitOn(seat) {
    const anchor = seat?.anchor ?? seat?.parent;
    if (!anchor?.isObject3D || anchor === part) return;
    set({ carries: anchor });
    area = null;
  }
  // 前回から足場が動いた分だけ、体を動かす
  function carry() {
    if (!part) return;
    if (actor.position.distanceTo(stood) > MOVED) return set(null);
    stood.copy(actor.position);
    part.updateWorldMatrix(true, false);
    if (part.matrixWorld.equals(last)) return;
    // 大きさを 0 にした物からは、動きを求められない
    if (Math.abs(last.determinant()) < 1e-9 || Math.abs(part.matrixWorld.determinant()) < 1e-9) return set(null);
    delta.copy(last).invert().premultiply(part.matrixWorld);
    last.copy(part.matrixWorld);
    actor.position.applyMatrix4(delta);
    stood.copy(actor.position);
    const turn = headingOf(delta);
    if (sitState.active && sitState.seat?.floor) {
      sitState.front.applyMatrix4(delta);
      sitState.seatPos.applyMatrix4(delta);
      sitState.seat.faceYaw += turn;
    }
    if (Math.abs(turn) < 1e-9) return;
    actor.rotation.y += turn;
    onTurn(turn);
  }

  return {
    set, sitOn, carry,
    get part() { return part; },
    // 足場が、contains(x, z) で決まる範囲（部屋）の外にはみ出しているか。はみ出した足場では、部屋の範囲で体を止めない
    leaves(contains) {
      if (!part) return false;
      if (!area) return !contains(actor.position.x, actor.position.z);
      return !contains(area.minX, area.minZ) || !contains(area.maxX, area.maxZ);
    }
  };
}
