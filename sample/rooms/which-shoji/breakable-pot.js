import * as THREE from 'three';
import { potMotionFrame, POT_IMPACT, POT_READY } from './pot-motion.js';
import { SHOJI_ITEMS } from './items.js';

// Thick, glazed pottery with a visibly open neck and ceramic wall thickness.
const sealedProfile = [[.065,-.16],[.095,-.145],[.124,-.08],[.136,.012],[.115,.092],[.063,.127],[.062,.16],[.049,.16],[.05,.119],[.094,.076],[.116,.012],[.105,-.076],[.082,-.126],[.035,-.134],[0,-.134]];
const vectors = points => points.map(([x,y]) => new THREE.Vector2(x,y));
export function createBreakablePot(materials, x, y, z, impactX, impactZ, displayProfile = null) {
  const halfHeight = displayProfile ? Math.max(...displayProfile.map(([, height]) => height)) / 2 : .16;
  const profile = displayProfile ? displayProfile.map(([r, h]) => [r, h - halfHeight]) : sealedProfile;
  const material = displayProfile ? materials.glaze : materials.celadon;
  const gripRadius = displayProfile ? .18 : .11;
  const impactHeight = displayProfile ? .19 : .09;
  const root = new THREE.Group(), lid = new THREE.Group(), drop = new THREE.Group();
  const start = [x, y + halfHeight, z], impact = [impactX, .025, impactZ];
  lid.userData.moving = true;
  lid.position.fromArray(start); drop.position.fromArray(impact); root.add(lid, drop);
  lid.add(new THREE.Mesh(new THREE.LatheGeometry(vectors(profile), 28), material));
  if (!displayProfile) {
    const seal = new THREE.Mesh(new THREE.CylinderGeometry(.066, .062, .018, 16), materials.linen);
    seal.position.y = .166; lid.add(seal);
    // Two thin glazed bands make the destructible jar distinct from floor storage jars.
    for (const [r, height] of [[.133,.02],[.104,-.114]]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(r,.004,5,28), materials.wood);
      band.rotation.x = Math.PI / 2; band.position.y = height; lid.add(band);
    }
  }
  const shards = [];
  for (let i = 0; i < 11; i++) {
    const a = i * Math.PI * 2 / 11;
    const mesh = new THREE.Mesh(new THREE.LatheGeometry(vectors(profile.slice(i % 2 ? 0 : 2, i % 2 ? 7 : 10)), 4, a, .48), material);
    mesh.userData.moving = true; mesh.visible = false; root.add(mesh); shards.push(mesh);
  }
  return { root, lid, drop, shards, start, impact, wasBroken: undefined, elapsed: 0, gripRadius, impactHeight };
}

export function potParams(chest) {
  return { start: chest.lid.getWorldPosition(new THREE.Vector3()).toArray(), impact: chest.pot.drop.getWorldPosition(new THREE.Vector3()).toArray(), gripRadius: chest.pot.gripRadius, impactHeight: chest.pot.impactHeight };
}

export function updateBreakablePot(chest, run, dt, reduced) {
  const pot = chest.pot, broken = Boolean(run?.potBroken(chest.room, chest.slot));
  const previous = pot.elapsed;
  pot.justImpacted = false;
  if (!broken) pot.elapsed = 0;
  else if (pot.wasBroken === undefined || reduced) pot.elapsed = POT_READY + .5;
  else pot.elapsed = Math.min(POT_READY + .5, pot.elapsed + Math.max(0, dt));
  pot.justImpacted = broken && pot.wasBroken !== undefined && previous < POT_IMPACT && pot.elapsed >= POT_IMPACT;
  pot.wasBroken = broken;
  const frame = potMotionFrame(pot.start, pot.impact, pot.elapsed, pot.impactHeight);
  pot.lid.visible = !broken || !frame.shattered;
  pot.lid.position.fromArray(frame.position); pot.lid.rotation.x = frame.tilt;
  const fragmentTime = Math.max(0, pot.elapsed - POT_IMPACT);
  for (const [i, mesh] of pot.shards.entries()) {
    mesh.visible = broken && frame.shattered;
    const a = i * 2.39996, scatter = .10 + (i % 4) * .043;
    const t = Math.min(1, fragmentTime / .48), radius = scatter * (1 - (1 - t) ** 2);
    mesh.position.set(pot.impact[0] + Math.cos(a) * radius, .09 + .12 * Math.sin(Math.PI * t), pot.impact[2] + Math.sin(a) * radius);
    mesh.rotation.set(Math.PI / 2 * t + i * .19, a + t, i * .3 * t);
    mesh.scale.setScalar(.65);
  }
  chest.potReady = broken && frame.ready;
  const supply = chest.potReady && run?.visibleSupply(chest.room, chest.slot);
  if (supply && !chest.loose) {
    const factory = SHOJI_ITEMS.find(([id]) => id === supply)?.[1];
    if (factory) {
      chest.loose = factory(); pot.drop.add(chest.loose);
      chest.loose.scale.setScalar(.85);
      chest.loose.rotation.x = ['lantern', 'glowstick'].includes(supply) ? 0 : -Math.PI / 2;
      const bounds = new THREE.Box3().setFromObject(chest.loose);
      chest.loose.position.y = pot.drop.getWorldPosition(new THREE.Vector3()).y - bounds.min.y + .012;
    }
  }
  if (chest.loose) chest.loose.visible = Boolean(supply);
}
