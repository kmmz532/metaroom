// Code Lab のオブジェクトアニメーションを管理する。
export function createCodeLabAnimations({ finiteNumber, invalidate, hasObject }) {
  const active = new Map();
  const easingFunctions = {
    linear: t => t,
    easeIn: t => t * t,
    easeOut: t => 1 - (1 - t) ** 2,
    easeInOut: t => t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2
  };

  function animate(mesh, properties = {}, options = {}, body = null) {
    const duration = Math.max(0, finiteNumber(options.duration ?? 1, 'animation duration'));
    const easing = typeof options.easing === 'function' ? options.easing : easingFunctions[options.easing || 'easeInOut'];
    if (!easing) throw new Error('easing must be linear, easeIn, easeOut, easeInOut or a function');
    const from = {
      position: { x: mesh.position.x, y: mesh.position.y, z: mesh.position.z },
      rotation: { x: mesh.rotation.x, y: mesh.rotation.y, z: mesh.rotation.z },
      scale: { x: mesh.scale.x, y: mesh.scale.y, z: mesh.scale.z }
    };
    const to = {
      position: { ...from.position },
      rotation: { ...from.rotation },
      scale: { ...from.scale }
    };
    for (const key of ['x', 'y', 'z']) {
      if (properties.position?.[key] !== undefined) to.position[key] = finiteNumber(properties.position[key], 'position.' + key);
      if (properties.rotation?.[key] !== undefined) to.rotation[key] = finiteNumber(properties.rotation[key], 'rotation.' + key) * Math.PI / 180;
    }
    if (typeof properties.scale === 'number') {
      const scale = finiteNumber(properties.scale, 'scale');
      to.scale = { x: scale, y: scale, z: scale };
    } else if (properties.scale !== undefined && typeof properties.scale !== 'object') {
      finiteNumber(properties.scale, 'scale');
    } else if (properties.scale && typeof properties.scale === 'object') {
      for (const key of ['x', 'y', 'z']) if (properties.scale[key] !== undefined) to.scale[key] = finiteNumber(properties.scale[key], 'scale.' + key);
    }

    active.get(mesh)?.resolve();
    if (body) body.sleeping = true;
    return new Promise((resolve, reject) => active.set(mesh, {
      from, to, duration, elapsed: 0, easing,
      loop: Boolean(options.loop), yoyo: Boolean(options.yoyo), resolve, reject
    }));
  }

  function stop(mesh, error = null) {
    const animation = active.get(mesh);
    if (!animation) return false;
    active.delete(mesh);
    if (error) animation.reject(error);
    else animation.resolve();
    return true;
  }

  function update(dt) {
    const delta = Number.isFinite(dt) ? Math.min(Math.max(dt, 0), 0.1) : 0;
    for (const [mesh, animation] of active) {
      if (!hasObject(mesh)) {
        active.delete(mesh);
        animation.resolve();
        continue;
      }
      if (!delta) continue;
      animation.elapsed += delta;
      const raw = Math.min(1, (animation.elapsed + 1e-9) / animation.duration);
      const t = animation.easing(raw);
      const mix = (from, to) => from + (to - from) * t;
      for (const key of ['x', 'y', 'z']) {
        if (animation.to.position[key] !== undefined) mesh.position[key] = mix(animation.from.position[key], animation.to.position[key]);
        if (animation.to.rotation[key] !== undefined) mesh.rotation[key] = mix(animation.from.rotation[key], animation.to.rotation[key]);
      }
      for (const key of ['x', 'y', 'z']) {
        if (animation.to.scale[key] !== undefined) mesh.scale[key] = mix(animation.from.scale[key], animation.to.scale[key]);
      }
      invalidate();
      if (raw >= 1) {
        if (animation.loop) {
          animation.elapsed = 0;
          if (animation.yoyo) {
            const previous = animation.from;
            animation.from = animation.to;
            animation.to = previous;
          } else {
            mesh.position.set(animation.from.position.x, animation.from.position.y, animation.from.position.z);
            mesh.rotation.set(animation.from.rotation.x, animation.from.rotation.y, animation.from.rotation.z);
            mesh.scale.set(animation.from.scale.x, animation.from.scale.y, animation.from.scale.z);
          }
        } else {
          active.delete(mesh);
          animation.resolve();
        }
      }
    }
  }

  function clear(error = null) {
    for (const mesh of [...active.keys()]) stop(mesh, error);
  }

  return { animate, stop, update, clear, get size() { return active.size; } };
}
