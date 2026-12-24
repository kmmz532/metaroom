import * as THREE from 'three';
import { ObjectView } from '../../world/entity/object-view.js';
import { COLORS, WIDTHS } from './pen.js';

// 線1本を管で描く。線が変わったときだけ作り直す
export class StrokeView extends ObjectView {
  #shown = '';

  update() {
    const { color, width, data } = this.object.state;
    const key = `${color},${width},${data}`;
    if (key === this.#shown) return;
    this.#shown = key;
    this.dispose();
    this.clear();
    const points = this.object.points.map((p) => new THREE.Vector3(...p));
    if (points.length < 2) return;
    const curve = new THREE.CurvePath();
    for (let i = 1; i < points.length; i++) curve.add(new THREE.LineCurve3(points[i - 1], points[i]));
    this.add(new THREE.Mesh(
      new THREE.TubeGeometry(curve, Math.min(512, points.length * 2), WIDTHS[width], 5, false),
      new THREE.MeshBasicMaterial({ color: COLORS[color] })
    ));
  }
}
