# Portal Aperture Visibility Experiment

This isolated Three.js fixture measures whether rectangular room openings overlap the camera frustum and whether further openings are visible through ancestor openings.

## Run

From the repository root:

```sh
npm run portal:visibility
```

Drag to rotate the camera and use the wheel to zoom. The fixture contains a main room, two first-level destination rooms, and a nested room behind a second real opening in the west room.

## Scope and safety

- Traverses Portal links from the fixed current Area (`main`) up to a bounded depth.
- Clips each candidate opening against the camera frustum, every ancestor opening's side planes, and the ancestor opening plane.
- Keeps separate clipping volumes for different traversal paths; reaching the same Area through another opening must not reuse an unrelated path's view volume.
- Reports unknown aperture metadata conservatively and traverses it without adding a new clipping cone.
- Does not test occlusion by opaque walls, doors, furniture, transparent surfaces, or other scene geometry.
- Does not hide or change any Area Group. All Areas remain rendered at all times.
- This is a measurement prototype, not a production Occlusion Culling implementation.

The outline color is diagnostic only: green means the opening overlaps the inherited view volume; grey means it does not. The overlay does not affect Area visibility.

## Automated tests

```sh
node --test test/portal-visibility.test.mjs
```

Tests cover single and nested openings, partial frustum overlap, parent-aperture clipping, unknown/malformed apertures, cycles, and traversal limits. A dedicated GitHub Actions workflow also runs these tests and builds the fixture.

This experiment is not wired into the application runtime and does not change the existing Portal or Area APIs.
