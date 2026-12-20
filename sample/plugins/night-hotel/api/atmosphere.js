// Both horror stages suppress the outdoor fill and ceiling light. Profiles
// can briefly overlap during an area transition; only the last entered one
// owns the scene, and leaving either restores the correct remaining profile.
const scenes = new WeakMap();

export function createHorrorAtmosphere(scene, { background, fog, ambient = .32 }) {
  const profile = { background, fog, ambient };
  const apply = state => {
    const active = state.profiles.at(-1);
    for (const [light, intensity] of state.ambient) light.intensity = active ? active.ambient : intensity;
    for (const [light, intensity, shadow] of state.directional) {
      light.intensity = active ? 0 : intensity;
      if (active) light.userData.shadowIntensity = 0;
      else if (shadow === undefined) delete light.userData.shadowIntensity;
      else light.userData.shadowIntensity = shadow;
    }
    scene.background = active ? active.background : state.background;
    scene.fog = active ? active.fog : state.fog;
  };
  return {
    enter() {
      let state = scenes.get(scene);
      if (!state) {
        state = {
          profiles: [], background: scene.background, fog: scene.fog,
          ambient: scene.children.filter(light => light.isHemisphereLight || light.isAmbientLight).map(light => [light, light.intensity]),
          directional: scene.children.filter(light => light.isDirectionalLight).map(light => [light, light.intensity, light.userData.shadowIntensity])
        };
        scenes.set(scene, state);
      }
      if (state.profiles.includes(profile)) return;
      state.profiles.push(profile);
      apply(state);
    },
    setAmbient(value) {
      profile.ambient = value;
      const state = scenes.get(scene);
      if (state?.profiles.at(-1) === profile) {
        for (const [light] of state.ambient) light.intensity = value;
      }
    },
    leave() {
      const state = scenes.get(scene);
      if (!state) return;
      const index = state.profiles.indexOf(profile);
      if (index < 0) return;
      state.profiles.splice(index, 1);
      apply(state);
      if (!state.profiles.length) scenes.delete(scene);
    }
  };
}
