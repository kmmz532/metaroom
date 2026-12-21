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

This page is not an installed PWA; run real installed-PWA and multi-device P2P tests separately. SharedStates is registered and can be exercised locally, but the fixture does not load the multiplayer plugin yet. For V2-08, open `?share=host` in one tab and `?share=guest` in another: door toggles in either tab go through the host authority over a BroadcastChannel and converge on both sides, and the guest late-joins from the host snapshot. This exercises the real endpoint contract in two live clients; it is not P2P verification. The guest tab does not load or save the IndexedDB snapshot. For two devices, open `?share=p2p` on both, create/join a room from the multiplayer panel, and toggle the door on either side; the guest late-joins from the host snapshot over the real P2P transport. Both sides start from a fresh runtime in p2p mode. Real-device P2P is the acceptance check and is not yet recorded as verified.

The door now uses the renderer-independent `WorldRuntime` and rules in `device-state.js`. The existing UI and SharedStates issue WorldActions to the same state; rendering projects the committed state. Run `node --test test/world-runtime.test.mjs test/v2-baseline.test.mjs` to verify WorldAction success/rejection, revision conflicts, and rebuilding the display from the same in-memory runtime. The Save button stores a versioned snapshot in IndexedDB; reload restores the door before presentation starts. Export downloads a JSON snapshot; Import validates it in a fresh runtime, then requests confirmation before replacing the save and reloading. Corrupt or incompatible saved data disables writes instead of overwriting the record. Run `node --test test/world-snapshot*.test.mjs` for the snapshot and storage-contract tests. Authoritative P2P is not implemented; the two-tab BroadcastChannel mode above is the current sharing check.

## Browser acceptance test

The separate `Verify v2 World snapshot in Chrome` GitHub Actions workflow runs `scripts/verify-world-snapshot-browser.mjs` against the production fixture build. It exercises actual IndexedDB, file download/selection, confirm/cancel, reload, independent tabs, the Canvas label and door collider. Browser tooling is installed outside the repository in CI, not shipped as an engine dependency.

For a local run with Google Chrome installed:

```sh
npm install --no-save --package-lock=false playwright@1.62.1
npm run v2:baseline:build
node scripts/verify-world-snapshot-browser.mjs
```

Use `METAROOM_CHROME_PATH` for a non-default Chromium executable or `METAROOM_PLAYWRIGHT_MODULE` for an external Playwright installation. This is desktop headless Chrome with software WebGL; it is not a mobile, GPU-performance or real-device test.

See [baseline findings](../../docs/v2/baseline.md) for recorded measurements, known failing acceptance cases, and the next investigation.
