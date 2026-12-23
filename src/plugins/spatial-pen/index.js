import * as THREE from 'three';
import { encodePoints, decodePoints } from './codec.js';
import { clampHeldAim, heldDirection, heldTarget, lookHeldAim } from '../../avatar/held.js';
import { createPenModel, PEN_RADIUS, PEN_TIP } from './model.js';

export { PEN_RADIUS };

export default function spatialPen({ group, room, bounds, spawn = { x: bounds.minX + 2, z: bounds.minZ + 2 }, key = 'spatial-pen', initialColor = 0 }) {
  return {
    id: key,
    requires: ['portal'],
    optional: ['multiplayer'],
    setup(context) {
      const portal = context.plugin('portal');
      const actor = context.player.group;
      const hands = context.player.handItems;
      const mp = context.plugin('multiplayer', { optional: true });
      let owns = false;
      const chunkKeys = Array.from({ length: 8 }, (_, i) => key + '.chunk.' + i);
      const lockedChunks = [];
      let busy = false;
      let clock = 0;
      let equippedOwner = null;
      const possessionKey = key + '.possession';
      const colors = [0xff635c, 0x4cc9f0, 0xf9d65c, 0xffffff];
      const root = new THREE.Group();
      group.add(root);
      let strokes = [];
      let sequence = 0;
      let snapshotClock = 0;
      let published = Array.from({ length: 8 }, () => []);
      function checkpoint() {
        published = chunkKeys.map((_, index) => chunk(index));
        snapshotClock = 0;
      }
      const chunkOf = s => s.id % chunkKeys.length;
      const chunk = index => strokes.filter(s => chunkOf(s) === index);
      function newStrokeId() { return ++sequence; }
      let drawing = false;
      let erasing = false;
      let color = initialColor;
      let width = 0;
      const widths = [0.012, 0.025, 0.045];
      const rendered = new Map();
      let current = null;
      const active = () => portal.room() === room;
      const validPoint = p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) &&
        p[0] >= bounds.minX && p[0] <= bounds.maxX && p[2] >= bounds.minZ && p[2] <= bounds.maxZ && p[1] >= 0 && p[1] <= 5;
      function rebuild() {
        for (const [index, entry] of rendered) {
          if (strokes[index] === entry.stroke) continue;
          entry.mesh.removeFromParent();
          entry.mesh.geometry.dispose();
          entry.mesh.material.dispose();
          rendered.delete(index);
        }
        for (const [index, stroke] of strokes.entries()) {
          if (rendered.has(index) || stroke.points.length < 2) continue;
          const points = stroke.points.map(p => new THREE.Vector3(...p));
          const curve = new THREE.CurvePath();
          for (let i = 1; i < points.length; i++) {
            if (points[i].distanceToSquared(points[i - 1]) > 0.000001) curve.add(new THREE.LineCurve3(points[i - 1], points[i]));
          }
          if (!curve.curves.length) continue;
          const geometry = new THREE.TubeGeometry(curve, Math.min(512, points.length * 2), widths[stroke.width ?? 0], 5, false);
          const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: colors[stroke.color] }));
          root.add(mesh);
          rendered.set(index, { stroke, mesh });
        }
      }
      const model = createPenModel(colors[color]);
      const pen = model.group;
      group.add(pen);
      let equipped = false;
      let holdBlend = 0;
      const aim = new THREE.Vector3();
      const grip = new THREE.Vector3();
      const axis = new THREE.Vector3(0, 1, 0);
      const localAim = new THREE.Vector3();
      const tilt = new THREE.Quaternion();
      let look = [0, 0];
      const handPosition = new THREE.Vector3();
      const fingerPosition = new THREE.Vector3();
      // The pen is pinched where the thumb meets the index finger. Avatars without finger bones hold it at the hand.
      function pinchPoint(rig, height, out) {
        let count = 0;
        out.set(0, 0, 0);
        for (const finger of ['thumb', 'index']) {
          let last = null;
          for (const f of rig.rightFingers ?? []) if (f.finger === finger && !(last?.segment > f.segment)) last = f;
          if (!last) continue;
          out.add(last.bone.getWorldPosition(fingerPosition));
          count++;
        }
        if (count) return out.divideScalar(count);
        return rig.rightHand.getWorldPosition(out).addScaledVector(aim, height * .045);
      }
      // The arm follows the view; the held-item keys turn it further.
      const writingAim = (offset) => {
        const [yaw, pitch, roll] = clampHeldAim(offset);
        return clampHeldAim([yaw + look[0], pitch + look[1], roll]);
      };
      const cursor = new THREE.Mesh(new THREE.SphereGeometry(.012, 12, 8), new THREE.MeshBasicMaterial({ color: colors[color], transparent: true, opacity: .8, depthWrite: false }));
      cursor.visible = false;
      group.add(cursor);
      context.hooks.filter('player:pose-context', pose => ({ ...pose, heldRight: Math.max(pose.heldRight ?? 0, holdBlend), penGrip: Math.max(pose.penGrip ?? 0, holdBlend), ...(equipped ? { heldAim: writingAim(pose.heldAim) } : {}) }));
      context.hooks.filter('multiplayer:action', action => ({ ...action, penHold: Math.max(action.penHold ?? 0, holdBlend) }));
      context.hooks.filter('player:remote-pose-context', (pose, action) => {
        const hold = THREE.MathUtils.clamp(Number(action.penHold) || 0, 0, 1);
        return { ...pose, heldRight: Math.max(pose.heldRight ?? 0, hold), penGrip: Math.max(pose.penGrip ?? 0, hold) };
      });
      context.hooks.filter('multiplayer:receive-action', (action, raw) => ({ ...action, penHold: Number.isFinite(raw.penHold) ? THREE.MathUtils.clamp(raw.penHold, 0, 1) : 0 }));
      let possessionClock = 0;
      const remotePosition = new THREE.Vector3();
      const remoteRotation = new THREE.Quaternion();
      let remotePose = false;
      const self = () => mp?.selfId() || 'local';
      context.shared.value(possessionKey, {
        lock: true,
        get: () => equippedOwner ? { owner: equippedOwner, pose: [...pen.position.toArray(), ...pen.quaternion.toArray()], color } : null,
        validate: v => v === null || (typeof v?.owner === 'string' && v.owner.length <= 128 && Array.isArray(v.pose) && v.pose.length === 7 && v.pose.every(Number.isFinite) && validPoint(v.pose.slice(0, 3)) && Number.isInteger(v.color) && v.color >= 0 && v.color < colors.length),
        onChange: v => {
          equippedOwner = v?.owner ?? null;
          if (equippedOwner !== self()) {
            equipped = false;
            hands.release(key);
            stop();
            remotePose = !!v;
            if (v) { remotePosition.fromArray(v.pose); remoteRotation.fromArray(v.pose, 3).normalize(); model.setColor(colors[v.color]); }
          }
        }
      });
      const rest = new THREE.Vector3(spawn.x, spawn.y ?? 0.95, spawn.z);
      const restRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
      pen.quaternion.copy(restRotation);
      pen.position.copy(rest);
      pen.visible = true;
      context.register('interactable', key, {
        action() {
          if (!active() || !hands.available(key) || (equippedOwner && equippedOwner !== self())) return null;
          return { target: pen.position, name: 'お絵かきペン', verb: equipped ? '返す' : '拾う', reach: 1.6,
            run: async () => {
              if (equipped) {
                pressed = false;
                ++pressGeneration;
                await finish();
                equipped = false;
                hands.release(key);
                equippedOwner = null;
                pen.position.copy(rest);
                pen.quaternion.copy(restRotation);
                if (mp?.isConnected()) { try { await mp.flush(possessionKey); } finally { mp.locks.release(possessionKey); } }
              } else {
                if (!hands.claim(key)) return;
                if (mp?.isConnected() && !(await mp.locks.acquire(possessionKey))) { hands.release(key); return; }
                if (!active()) { hands.release(key); if (mp?.isConnected()) mp.locks.release(possessionKey); return; }
                equipped = true;
                equippedOwner = self();
              }
            }
          };
        }
      });
      async function acquire() {
        if (busy) return false;
        if (!mp?.isConnected() || owns) return true;
        busy = true;
        try {
          const results = await Promise.allSettled(chunkKeys.map(chunkKey => mp.locks.acquire(chunkKey)));
          for (const [i, result] of results.entries()) if (result.status === 'fulfilled' && result.value) lockedChunks.push(chunkKeys[i]);
          if (lockedChunks.length !== chunkKeys.length) {
            for (const acquired of lockedChunks.splice(0)) mp.locks.release(acquired);
            return false;
          }
          checkpoint();
          owns = true;
          return true;
        }
        finally { busy = false; }
      }
      async function finish() {
        sendAppend();
        stop();
        if (!owns) return;
        busy = true;
        try {
          checkpoint();
          for (let i = 0; i < chunkKeys.length; i++) receivedChunks[i] = published[i];
          await Promise.all(lockedChunks.map(chunkKey => mp.flush(chunkKey)));
        }
        finally { for (const chunkKey of lockedChunks.splice(0)) mp.locks.release(chunkKey); owns = false; busy = false; }
      }
      function stop() {
        drawing = false;
        erasing = false;
        current = null;
        pen.visible = true;
      }
      // Each chunk is a complete independently synchronized snapshot. Late
      // joiners receive all chunks; ordinary drawing changes only one chunk.
      const receivedChunks = Array.from({ length: 8 }, () => []);
      const validStroke = s => s && Number.isSafeInteger(s.id) && s.id > 0 && Number.isInteger(s.color) && s.color >= 0 && s.color < colors.length &&
        (s.width === undefined || (Number.isInteger(s.width) && s.width >= 0 && s.width < widths.length)) &&
        Array.isArray(s.points) && s.points.length <= 256 && s.points.every(validPoint);
      for (const [index, chunkKey] of chunkKeys.entries()) {
        context.shared.value(chunkKey, {
          lock: true,
          notifyOnEqual: true,
          get: () => (owns ? published[index] : receivedChunks[index]).map(s => ({ id: s.id, color: s.color, width: s.width ?? 0, data: encodePoints(s.points) })),
          validate: v => {
            try { return Array.isArray(v) && v.length <= 32 && v.every(s => chunkOf(s) === index && validStroke({ ...s, points: decodePoints(s.data) })); }
            catch { return false; }
          },
          onChange: v => {
            if (owns) return;
            stop();
            const incoming = new Map(v.map(s => [s.id, decodePoints(s.data).length]));
            for (const [id, preview] of previews) {
              if (id % chunkKeys.length !== index) continue;
              if (!incoming.has(id) || incoming.get(id) >= preview.points.length) previews.delete(id);
            }
            receivedChunks[index] = v.map((s, i) => {
              const decoded = { id: s.id, color: s.color, width: s.width, points: decodePoints(s.data) };
              sequence = Math.max(sequence, decoded.id);
              return JSON.stringify(decoded) === JSON.stringify(receivedChunks[index][i]) ? receivedChunks[index][i] : decoded;
            });
            strokes = receivedChunks.flat().filter(s => !previews.has(s.id)).concat([...previews.values()]).sort((a, b) => a.id - b.id).slice(-32);
            rebuild();
          },
          equal: (a, b) => JSON.stringify(a) === JSON.stringify(b)
        });
      }
      // Low-latency append events are provisional; locked snapshots remain
      // authoritative and repair missed events or late joins.
      const previews = new Map();
      const eventName = key + ':append';
      let pending = null;
      let sendClock = 0;
      function sendAppend() {
        if (!pending) return;
        const packet = pending;
        pending = null;
        if (owns && mp?.isConnected()) context.hooks.emit('multiplayer:send', eventName, {
          id: packet.id, offset: packet.offset, color: packet.color, width: packet.width,
          data: encodePoints(packet.points)
        });
      }
      context.hooks.on('multiplayer:event', (name, packet, sender) => {
        if (name !== eventName || owns || !packet || sender?.id !== equippedOwner) return;
        if (!Number.isSafeInteger(packet.id) || packet.id <= 0 || !Number.isInteger(packet.offset) || packet.offset < 0 || packet.offset >= 256) return;
        if (mp?.locks.owner(chunkKeys[packet.id % chunkKeys.length]) !== sender.id) return;
        let points;
        try { points = decodePoints(packet.data); } catch { return; }
        if (!points.length || points.length > 24 || packet.offset + points.length > 256) return;
        const base = previews.get(packet.id) ?? strokes.find(s => s.id === packet.id);
        if ((base?.points.length ?? 0) !== packet.offset) return;
        const next = { id: packet.id, color: packet.color, width: packet.width, points: [...(base?.points ?? []), ...points] };
        if (!validStroke(next)) return;
        if (!previews.has(next.id) && previews.size >= 32) return;
        previews.set(next.id, next);
        strokes = [...strokes.filter(s => s.id !== next.id), next].sort((a,b) => a.id-b.id).slice(-32);
        rebuild();
      });
      let pressed = false;
      let eraseMode = false;
      let pressGeneration = 0;
      async function beginDraw() {
        if (!equipped || !active() || pressed) return;
        pressed = true;
        const generation = ++pressGeneration;
        if (await acquire()) {
          if (!pressed || generation !== pressGeneration || !equipped || !active()) { await finish(); return; }
          drawing = true;
          erasing = eraseMode;
          current = null;
        } else if (generation === pressGeneration) { pressed = false; }
      }
      function endDraw() {
        if (!pressed) return;
        pressed = false;
        ++pressGeneration;
        if (drawing) void finish();
      }
      context.hooks.filter('input:primary-start', (handled) => {
        if (handled || !equipped || !active()) return handled;
        void beginDraw();
        return true;
      });
      context.hooks.on('input:primary-end', endDraw);
      context.menu.add('pen', () => ({
        label: '色：' + ['赤', '水色', '黄', '白'][color],
        visible: () => equipped && active(),
        run: () => { color = (color + 1) % colors.length; current = null; }
      }));
      context.menu.add('pen', () => ({
        label: '太さ：' + ['細', '中', '太'][width],
        visible: () => equipped && active(),
        run: () => { width = (width + 1) % widths.length; current = null; }
      }));
      context.menu.add('pen', () => ({
        label: eraseMode ? 'ペンに戻す' : '消しゴム',
        visible: () => equipped && active(),
        run: () => { eraseMode = !eraseMode; }
      }));
      context.menu.add('pen', () => ({
        label: '元に戻す',
        visible: () => equipped && active(),
        run: async () => { if (!pressed && await acquire()) { strokes = strokes.slice(0, -1); rebuild(); await finish(); } }
      }));
      context.hooks.on('dialog:open', endDraw);
      const tip = new THREE.Vector3();
      function eraseNear() {
        const next = [];
        let changed = false;
        for (const stroke of strokes) {
          if (!stroke.points.some(p => Math.hypot(p[0]-tip.x, p[1]-tip.y, p[2]-tip.z) < 0.35)) { next.push(stroke); continue; }
          changed = true;
          let points = [];
          for (const p of stroke.points) {
            if (Math.hypot(p[0]-tip.x, p[1]-tip.y, p[2]-tip.z) < 0.35) {
              if (points.length > 1) next.push({ ...stroke, id: newStrokeId(), points });
              points = [];
            } else points.push(p);
          }
          if (points.length > 1) next.push({ ...stroke, id: newStrokeId(), points });
        }
        if (changed) { strokes = next.slice(-32); rebuild(); }
      }
      // Update the grip before solving the arm and attach the pen before rendering.
      // The generic frame hook runs after player.update has already rendered.
      let frameDt = 0;
      const needsFrame = () => equipped || drawing || pressed || holdBlend > 0.001 || remotePose;
      context.hooks.on('player:before-update', (dt) => {
        frameDt = dt;
        holdBlend = THREE.MathUtils.lerp(holdBlend, active() && equipped ? 1 : 0, 1 - Math.exp(-12 * dt));
      }, { active: needsFrame });
      context.hooks.on('player:render', (camera) => {
        const dt = frameDt;
        cursor.visible = false;
        if ((!active() || !equipped) && pressed) endDraw();
        if (!active()) {
          if (drawing) void finish();
          if (equipped) {
            equipped = false;
            hands.release(key);
            equippedOwner = null;
            if (mp?.isConnected()) void mp.flush(possessionKey).finally(() => mp.locks.release(possessionKey));
          }
          pen.position.copy(rest);
          pen.quaternion.copy(restRotation);
          return;
        }
        if (!equipped || !camera) {
          if (equippedOwner && mp?.isConnected() && !mp.members().includes(equippedOwner) && equippedOwner !== self()) equippedOwner = null;
          pen.visible = true;
          if (equippedOwner && remotePose) {
            pen.position.lerp(remotePosition, 1 - Math.exp(-18 * dt));
            pen.quaternion.slerp(remoteRotation, 1 - Math.exp(-18 * dt));
          } else { pen.position.copy(rest); pen.quaternion.copy(restRotation); }
          return;
        }
        if (mp?.isConnected()) {
          possessionClock += dt;
          if (possessionClock >= 0.8) { possessionClock = 0; mp.locks.renew(possessionKey); }
        }
        if (owns) { clock += dt; if (clock >= 0.8) { clock = 0; for (const chunkKey of lockedChunks) mp.locks.renew(chunkKey); } }
        camera.getWorldDirection(aim);
        look = lookHeldAim(actor.rotation.y, aim);
        const pose = context.player.poseContext();
        const height = pose?.height ?? 1.6;
        const heldAim = clampHeldAim(pose?.heldAim);
        heldDirection(actor.rotation.y, heldAim, aim);
        heldTarget(actor, height, heldAim, 1, grip);
        group.updateWorldMatrix(true, false);
        localAim.copy(grip).add(aim);
        group.worldToLocal(localAim);
        group.worldToLocal(tip.copy(grip));
        localAim.sub(tip).normalize();
        // Writing grip: the tip points ahead and down, and the pen leans back over the hand towards the shoulder.
        const yaw = actor.rotation.y;
        localAim.multiplyScalar(.8);
        localAim.y -= .5;
        localAim.x += Math.cos(yaw) * .22;
        localAim.z -= Math.sin(yaw) * .22;
        localAim.normalize().applyQuaternion(tilt.setFromAxisAngle(aim, heldAim[2]));
        const rig = pose?.rig;
        if (rig?.rightHand?.isObject3D) group.worldToLocal(tip.copy(pinchPoint(rig, height, handPosition)));
        pen.quaternion.setFromUnitVectors(axis, localAim);
        pen.position.copy(tip);
        tip.addScaledVector(localAim, PEN_TIP);
        const ink = eraseMode ? 0xaaaaaa : colors[color];
        model.setColor(ink);
        cursor.position.copy(tip);
        cursor.material.color.setHex(ink);
        cursor.scale.setScalar(eraseMode ? 8 : 1);
        cursor.visible = validPoint(tip.toArray());
        pen.visible = true;
        sendClock += dt;
        if (sendClock >= 0.1) { sendClock = 0; sendAppend(); }
        if (owns && drawing) {
          snapshotClock += dt;
          if (snapshotClock >= 2) checkpoint();
        }
        if (!drawing) return;
        const p = tip.toArray().map(n => Math.round(n * 100) / 100);
        if (!validPoint(p)) return;
        if (erasing) { eraseNear(); return; }
        const last = current?.points.at(-1);
        if (last && Math.hypot(p[0]-last[0], p[1]-last[1], p[2]-last[2]) < 0.025) return;
        if (!current || current.points.length >= 256) {
          current = { id: newStrokeId(), color, width, points: [] };
          strokes = [...strokes.slice(-31), current];
        }
        if (pending && (pending.id !== current.id || pending.points.length >= 24)) sendAppend();
        if (!pending) pending = { id: current.id, offset: current.points.length, color: current.color, width: current.width, points: [] };
        pending.points.push(p);
        const next = { ...current, points: [...current.points, p] };
        strokes = [...strokes.slice(0, -1), next];
        current = next;
        rebuild();
      }, { active: needsFrame });
      context.onDispose(() => { hands.release(key); cursor.removeFromParent(); cursor.geometry.dispose(); cursor.material.dispose(); strokes = []; rebuild(); root.removeFromParent(); model.dispose(); if (owns) for (const chunkKey of lockedChunks.splice(0)) mp.locks.release(chunkKey); if (equipped && mp?.isConnected()) mp.locks.release(possessionKey); });
      return { stop };
    }
  };
}
