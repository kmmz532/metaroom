# v2 baseline fixture

An isolated comparison world using the **current** Metaroom APIs, not a second engine. It is not part of the public Sample build or PWA. Keep the same layout and probes when comparing implementations; intentionally version changed scenarios.

## Run

From the repository root after npm install:

```sh
npm run v2:baseline              # headless CPU microbenchmarks + observations
node --test test/v2-baseline.test.mjs
npm run v2:baseline:serve       # open the local URL printed by Vite
npm run v2:baseline:build       # standalone dist-v2-baseline/
```

Browser: WASD/touch joystick, E/right click, X to sit, V to change view; toolbar lab/annex for menu-style travel. Toggle the board or small switch in the lab to open the annex door. The crate action shifts the mesh and collider together (fixture-specific movement, not the generic object-move plugin). The two seats deliberately overlap in XZ. Try the stairs, the board edge, and the switch from the opposite side of the partition. Portal and toolbar point to the same named destination data but exercise separate current entry paths. The box avatar avoids model downloads.

Append `?debug` to the local URL for the existing performance monitor and `window.baseline`:
- `baseline.performance()`, `baseline.rendererInfo()`, `baseline.resetPerformance()`
- `baseline.visit('annex')`, `baseline.probes`, `baseline.player.group.position` for reproducible manual checks.
- For deliberate WebGL restoration, acquire `baseline.app.renderer.getContext().getExtension('WEBGL_lose_context')`, call `loseContext()` and later `restoreContext()` if supported. Inspect static portal labels and dynamic board before/after; recording an actual screen is separate from a CPU observation.

This page is not an installed PWA; run real installed-PWA and multi-device P2P tests separately. For two devices, open `?share=p2p` on both, create or join a room from the multiplayer panel, and toggle the door on either side. The door is a `context.entities` object, so a late participant receives the Host state. Saved snapshots are neither loaded nor offered in this mode.

The door rule is the `Door` class in `device-state.js`, independent of the renderer. `baselineDevice` places it and projects its state onto the mesh, collider and label. The Save button stores a versioned snapshot in IndexedDB; reload restores it. Export downloads a JSON snapshot; Import asks for confirmation, restores everything or nothing, and then replaces the save. Corrupt or incompatible saved data disables writes instead of overwriting the record. Run `node --test test/v2-baseline.test.mjs test/world-snapshot*.test.mjs` for these tests.

## Browser acceptance test

The separate `Verify v2 World snapshot in Chrome` GitHub Actions workflow runs `scripts/verify-world-snapshot-browser.mjs` against the production fixture build. It exercises actual IndexedDB, file download/selection, confirm/cancel, reload, independent tabs, the Canvas label and door collider. Browser tooling is installed outside the repository in CI, not shipped as an engine dependency.

For a local run with Google Chrome installed:

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npm run v2:baseline:build
node scripts/verify-world-snapshot-browser.mjs
node scripts/verify-baseline-play-browser.mjs
```

`verify-baseline-play-browser.mjs` plays the same build with real key, mouse and emulated touch input: stairs and seats on both floors, prompts and automatic approach, portal and menu travel, and WebGL context loss. Page visibility is simulated.

Use `METAROOM_CHROME_PATH` for a non-default Chromium executable or `METAROOM_PLAYWRIGHT_MODULE` for an external Playwright installation. This is desktop headless Chrome with software WebGL; it is not a mobile, GPU-performance or real-device test.

See [baseline findings](../../docs/v2/baseline.md) for recorded measurements, known failing acceptance cases, and the next investigation.
