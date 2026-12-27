function pluginRoom() {
  const { THREE, EntityObject, ObjectView, surfaceMesh, Door, DoorView } = Metaroom;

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
      this.light.intensity = on ? 6 : 0;
      if (this.on !== undefined && this.on !== on) this.playSound('audio/switch');
      this.on = on;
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

  return {
    id: 'first-room',
    setup(context) {
      const { objects, entities } = context;
      objects.addFloor({ size: [8, 12], surface: 'wood' });

      // 置く物
      // 壁と天井
      objects.addRoom({ size: [8, 12], floor: false, openings: { north: [{ width: 3, height: 1.2, bottom: 0.9 }] } });
      // 奥の部屋との仕切り。中央に幅1.6 mの出入口を空ける
      objects.addWall({ from: [-4, -3], to: [4, -3], openings: [{ width: 1.6, height: 2.1 }] });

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
      const door = new Door({ width: 1.6 });
      entities.place('door', door, { position: [0, 0, -3], view: new DoorView(door, { style: 'double', window: true }), label: '扉' });

      // 窓の外
      context.render.scene.add(context.plugin('daylight').createSky({ radius: 110 }));
      objects.addFloor({ size: [80, 80], position: [0, -0.1, 0], surface: 'earth' });
    }
  };
}
