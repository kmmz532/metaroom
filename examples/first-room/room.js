function pluginRoom() {
  const { THREE, EntityObject, ObjectView } = Metaroom;

  // 物の種類
  class Lamp extends EntityObject {
    static state = { on: true };
    static actions = { toggle: { label: '切り替える' } };
    toggle() { this.state.on = !this.state.on; }
  }
  class LampView extends ObjectView {
    constructor(lamp) {
      super(lamp);
      this.bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15), new THREE.MeshBasicMaterial());
      this.light = new THREE.PointLight(0xffd9a0, 6, 6);
      this.add(this.bulb, this.light);
    }
    update() {
      const { on } = this.object.state;
      this.bulb.material.color.set(on ? 0xffe9b0 : 0x555555);
      this.light.visible = on;
    }
  }
  class Door extends EntityObject {
    static state = { open: false };
    static actions = { toggle: { label: '開閉する' } };
    static collider = (door) => (door.state.open ? 'none' : { mode: 'hard', size: [1.6, 0.2], height: 2.6, top: false });
    toggle() { this.state.open = !this.state.open; }
  }
  class DoorView extends ObjectView {
    constructor(door) {
      super(door);
      this.panel = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.6, 0.1), new THREE.MeshLambertMaterial({ color: 0x8a5a2b }));
      this.panel.position.y = 1.3;
      this.add(this.panel);
    }
    update() { this.panel.position.x = this.object.state.open ? 1.6 : 0; }
  }

  return {
    id: 'first-room',
    setup(context) {
      const { objects, entities } = context;
      objects.addFloor({ size: [8, 12], color: 0x9a7350 });

      // 置く物
      // 壁
      const wall = { color: 0xf2e8d5 };
      objects.addBox({ ...wall, size: [8, 2.6, 0.2], position: [0, 1.3, 6] });
      objects.addBox({ ...wall, size: [8, 2.6, 0.2], position: [0, 1.3, -6] });
      objects.addBox({ ...wall, size: [0.2, 2.6, 12], position: [-4, 1.3, 0] });
      objects.addBox({ ...wall, size: [0.2, 2.6, 12], position: [4, 1.3, 0] });
      // 奥の部屋との仕切り。中央の1.6 mを空ける
      objects.addBox({ ...wall, size: [3.2, 2.6, 0.2], position: [-2.4, 1.3, -3] });
      objects.addBox({ ...wall, size: [3.2, 2.6, 0.2], position: [2.4, 1.3, -3] });

      // 椅子とテーブル
      objects.addBox({ size: [0.5, 0.45, 0.5], position: [-2, 0.225, -1], color: 0x6b4423, seat: true });
      objects.addBox({ size: [0.9, 0.7, 0.9], position: [2, 0.35, -1], color: 0x6b4423 });

      // 看板
      objects.addText('ようこそ', { position: [-2.4, 1.8, -2.88], width: 1.6, height: 0.5, background: '#33475b' });

      // 明かり
      const lamp = new Lamp();
      entities.place('lamp', lamp, { position: [2, 0.85, -1], view: new LampView(lamp), label: '明かり' });

      // 扉
      const door = new Door();
      entities.place('door', door, { position: [0, 0, -3], view: new DoorView(door), label: '扉' });
    }
  };
}
