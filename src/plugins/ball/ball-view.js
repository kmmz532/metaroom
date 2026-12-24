import * as THREE from 'three';
import { ObjectView } from '../../world/entity/object-view.js';
import { Rolling } from '../objects/rolling.js';

function ballTexture(color) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 512, 256);
  ctx.strokeStyle = '#513b30';
  ctx.lineWidth = 5;
  for (const x of [0, 128, 256, 384, 512]) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.bezierCurveTo(x + 48, 80, x - 48, 176, x, 256);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(0, 128);
  ctx.lineTo(512, 128);
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class BallView extends ObjectView {
  #last = null;
  #bounces = null;
  #quiet = 0;

  // onBounce(位置, 速さ)
  constructor(ball, { color, onBounce = () => {} }) {
    super(ball);
    this.onBounce = onBounce;
    this.body = new THREE.Mesh(
      new THREE.SphereGeometry(ball.radius, 20, 12),
      new THREE.MeshStandardMaterial({ map: ballTexture(color), roughness: 0.65 }));
    this.add(this.body);
  }

  update(dt) {
    const { object: ball, body } = this;
    this.#quiet = Math.max(0, this.#quiet - dt);
    const { bounces, impact } = ball.component(Rolling).state;
    if (this.#bounces !== null && bounces > this.#bounces && this.#quiet === 0) {
      this.onBounce(this.position.clone(), impact);
      this.#quiet = 0.12;
    }
    this.#bounces = bounces;
    // 転がる向きは、見えている移動量から求める
    this.#last ??= this.position.clone();
    const dx = this.position.x - this.#last.x, dz = this.position.z - this.#last.z;
    this.#last.copy(this.position);
    const distance = Math.hypot(dx, dz);
    this.rotation.y = ball.following ? this.rotation.y : 0;
    if (ball.following) body.quaternion.identity();
    else if (distance > 1e-5 && distance < 1)
      body.rotateOnWorldAxis(new THREE.Vector3(dz / distance, 0, -dx / distance), distance / ball.radius);
  }
}
