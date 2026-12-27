// 小さなカフェのプラグイン。普通の <script src="cafe.js"> で読み込む。
// 関数名は plugin で始める。ほかの <script> と名前が重ならないよう、class や定数は関数の中に書く。
function pluginCafe() {
  const { THREE, EntityObject, ObjectView } = Metaroom;

  // 規則: 参加者全員で共有する状態と、できる操作
  class Lamp extends EntityObject {
    static state = { on: true };
    static actions = { toggle: { label: '切り替える' } };
    toggle() { this.state.on = !this.state.on; }
  }
  // 見た目: 状態に合わせて表示する
  class LampView extends ObjectView {
    constructor(lamp) {
      super(lamp);
      this.shade = new THREE.Mesh(
        new THREE.SphereGeometry(0.18, 24, 16),
        new THREE.MeshStandardMaterial({ color: 0xfff1c9, emissive: 0xffc861 })
      );
      this.light = new THREE.PointLight(0xffd58a, 6, 6);
      this.add(this.shade, this.light);
    }
    update() {
      const { on } = this.object.state;
      this.light.intensity = on ? 6 : 0;
      this.shade.material.emissiveIntensity = on ? 1 : 0;
    }
  }

  return {
    id: 'cafe',
    setup(context) {
      context.register('room', 'cafe', { bounds: { minX: -4, maxX: 4, minZ: -4, maxZ: 4 } });
      context.objects.addFloor({ size: [8, 8], color: 0x9a7350 });
      context.objects.addBox({ size: [8, 2.6, 0.2], position: [0, 1.3, -4.1], color: 0xf2e8d5 });
      context.objects.addBox({ size: [0.2, 2.6, 8], position: [-4.1, 1.3, 0], color: 0xf2e8d5 });
      context.objects.addBox({ size: [0.2, 2.6, 8], position: [4.1, 1.3, 0], color: 0xf2e8d5 });
      context.objects.addCylinder({ radius: 0.5, height: 0.75, position: [0, 0.375, -1.5], color: 0x6b4423 });

      const lamp = new Lamp();
      context.entities.place('cafe.lamp', lamp, { position: [0, 0.95, -1.5], view: new LampView(lamp), label: 'ランプ' });
    }
  };
}
