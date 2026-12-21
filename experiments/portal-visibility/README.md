# Portal Aperture Visibility Experiment

This is an isolated Three.js fixture for measuring whether a **real rectangular opening** overlaps the camera frustum.

## Run

From the repository root:

```sh
npm install
npx vite experiments/portal-visibility
```

Open the local URL printed by Vite. Drag to rotate the camera and use the wheel to zoom. The two destination Areas are placed behind actual openings in the back wall.

## Scope and safety

- Measures direct Portal apertures connected to the fixed current Area (`main`) only.
- Uses homogeneous clip-space polygon clipping against the camera's six clip planes.
- Does not test occlusion by walls, doors, furniture, or other geometry.
- Does not recursively traverse through a visible aperture. Correct recursive traversal needs a view frustum clipped by each parent aperture; an ordinary camera frustum would create false positives.
- Does not hide or change any Area Group. All Areas remain rendered at all times.
- Missing/invalid aperture metadata is reported separately and treated as a conservative candidate by the measurement helper.

The outline color is only a diagnostic overlay: green means the aperture polygon overlaps the camera clip volume, and grey means it does not.

## Automated tests

```sh
node --test test/portal-visibility.test.mjs
```

This experiment is not wired into the application runtime and does not change the existing Portal or Area APIs.
