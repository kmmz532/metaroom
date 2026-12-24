import * as THREE from 'three';
import { ObjectView } from '../core/view.js';
import { Ball, Mug } from '../objects/ball.js';
import { ColorLamp, Lamp } from '../objects/lamp.js';
import { Quiz } from '../objects/quiz.js';

const mesh = (geometry, color, y = 0) => {
  const result = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color }));
  result.position.y = y;
  return result;
};

export class LampView extends ObjectView {
  constructor(lamp) {
    super(lamp);
    this.shade = mesh(new THREE.ConeGeometry(0.35, 0.45, 24, 1, true), 0xfff3d6, 1.5);
    this.shade.material.side = THREE.DoubleSide;
    this.light = new THREE.PointLight(0xffffff, 12, 6);
    this.light.position.y = 1.4;
    this.add(mesh(new THREE.CylinderGeometry(0.04, 0.2, 1.4, 16), 0x64748b, 0.7), this.shade, this.light);
  }
  update() {
    this.light.visible = this.object.state.on;
    this.shade.material.emissive.copy(this.light.color).multiplyScalar(this.object.state.on ? 0.8 : 0);
  }
}

export class ColorLampView extends LampView {
  update() {
    this.light.color.set(this.object.state.color === 'orange' ? 0xff8a2b : 0xfff3d6);
    super.update();
  }
}

export class QuizView extends ObjectView {
  constructor(quiz) {
    super(quiz);
    this.board = mesh(new THREE.BoxGeometry(1.6, 0.9, 0.08), 0x334155, 1.3);
    this.add(mesh(new THREE.BoxGeometry(0.1, 0.9, 0.1), 0x475569, 0.45), this.board);
  }
  update() {
    this.board.material.color.set({ waiting: 0x334155, question: 0x2563eb, result: 0x16a34a }[this.object.state.phase]);
  }
}

export class BallView extends ObjectView {
  constructor(ball) {
    super(ball);
    this.body = mesh(new THREE.SphereGeometry(0.23, 24, 16), 0xf97316);
    this.body.add(new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(0.235, 0)), new THREE.LineBasicMaterial({ color: 0x7c2d12 })));
    this.add(this.body);
    this.last = new THREE.Vector3().copy(ball.position);
  }
  // 転がる向きは、見えている移動量から求める。共有は不要
  update() {
    const moved = this.position.clone().sub(this.last);
    this.last.copy(this.position);
    const axis = new THREE.Vector3(moved.z, 0, -moved.x);
    const distance = axis.length();
    if (distance > 1e-5) this.body.rotateOnWorldAxis(axis.divideScalar(distance), distance / 0.23);
  }
}

export class MugView extends ObjectView {
  constructor(mug) {
    super(mug);
    this.add(mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.24, 20), 0xf8fafc, 0.12));
  }
}

export const views = new Map([
  [Lamp, LampView], [ColorLamp, ColorLampView], [Quiz, QuizView], [Ball, BallView], [Mug, MugView]
]);
