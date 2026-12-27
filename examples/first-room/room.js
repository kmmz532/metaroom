function pluginRoom() {
  const { THREE, EntityObject, ObjectView, surfaceMesh } = Metaroom;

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
  const COLORS = [0xffb46b, 0x7fd4ff, 0xff8fb8];
  class WallLight extends EntityObject {
    static state = { color: 0 };
    static actions = { choose: { label: '選ぶ', accepts: (n) => Number.isInteger(n) && n >= 0 && n < COLORS.length } };
    choose(player, n) { this.state.color = n; }
  }
  class WallLightView extends ObjectView {
    constructor(wallLight) {
      super(wallLight);
      const frame = surfaceMesh(new THREE.BoxGeometry(0.8, 0.7, 0.05), 'wood');
      this.panel = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.4, 0.03), new THREE.MeshBasicMaterial());
      this.panel.position.set(0, 0.1, 0.03);
      this.light = new THREE.PointLight(0xffffff, 3, 5);
      this.light.position.z = 0.6;
      this.add(frame, this.panel, this.light);
      COLORS.forEach((color, n) => {
        const key = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.04), new THREE.MeshStandardMaterial({ color }));
        key.position.set((n - 1) * 0.22, -0.22, 0.04);
        this.add(key);
        this.button(key, 'choose', n);
      });
    }
    update() {
      const color = COLORS[this.object.state.color];
      this.panel.material.color.set(color);
      this.light.color.set(color);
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
      this.panel = surfaceMesh(new THREE.BoxGeometry(1.6, 2.6, 0.1), 'wood');
      this.panel.position.y = 1.3;
      this.add(this.panel);
    }
    update() { this.panel.position.x = this.object.state.open ? 1.6 : 0; }
  }

  return {
    id: 'first-room',
    setup(context) {
      const { objects, entities } = context;
      objects.addFloor({ size: [8, 12], surface: 'wood' });

      // 置く物
      // 壁
      const wall = { surface: 'wall' };
      objects.addBox({ ...wall, size: [8, 2.6, 0.2], position: [0, 1.3, 6] });
      objects.addBox({ ...wall, size: [8, 2.6, 0.2], position: [0, 1.3, -6] });
      objects.addBox({ ...wall, size: [0.2, 2.6, 12], position: [-4, 1.3, 0] });
      objects.addBox({ ...wall, size: [0.2, 2.6, 12], position: [4, 1.3, 0] });
      // 奥の部屋との仕切り。中央の1.6 mを空ける
      objects.addBox({ ...wall, size: [3.2, 2.6, 0.2], position: [-2.4, 1.3, -3] });
      objects.addBox({ ...wall, size: [3.2, 2.6, 0.2], position: [2.4, 1.3, -3] });

      // 椅子とテーブル
      objects.addBox({ size: [0.5, 0.45, 0.5], position: [-2, 0.225, -1], surface: 'wood', color: 0x6b4423, seat: true });
      objects.addBox({ size: [0.9, 0.7, 0.9], position: [2, 0.35, -1], surface: 'wood', color: 0x6b4423 });

      // 看板
      objects.addText('ようこそ', { position: [-2.4, 1.8, -2.88], width: 1.6, height: 0.5, background: '#33475b' });

      // 明かり
      const lamp = new Lamp();
      entities.place('lamp', lamp, { position: [2, 0.85, -1], view: new LampView(lamp), label: '明かり' });

      // 壁の照明
      const wallLight = new WallLight();
      entities.place('wall-light', wallLight, { position: [2.4, 1.4, -2.87], view: new WallLightView(wallLight), label: '照明の色' });

      // 扉
      const door = new Door();
      entities.place('door', door, { position: [0, 0, -3], view: new DoorView(door), label: '扉' });
    }
  };
}
