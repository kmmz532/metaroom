# Fambia Factory (sample room)

Fambia Factory is an evolving factory/automation playground inside the Metaroom sample. Keep this folder easy to extend in small, independent tasks; this is guidance, not a fixed architecture.

## Current code map

- `index.js`: world footprint, spawn, bounds and collision/support integration. Keep factory game rules out of this file.
- `gameplay.js`: Metaroom integration, Three.js presentation, interaction registration and frame-loop wiring.
- `state.js`: pure production state and transitions, including recipes with multiple inputs and outputs. No DOM, Three.js, Metaroom host, storage or network access.
- `layout.js`: pure grid placement, footprint collision checks, machine removal and four-way conveyor pathfinding.
- `../plugins/fambia-factory/index.js`: data registries and starter item/recipe/machine definitions. The room reads these definitions when creating its simulation state.

## Current gameplay flow

1. Mine raw ore at the outcrop.
2. The starter extractor automatically mines and feeds the grid-routed conveyor every six seconds. It pauses while all four conveyor slots are occupied and resumes when space becomes available. The loader also remains available for manual ore loading.
3. Conveyor movement delivers ore into the furnace input buffer.
4. Start the furnace with two buffered ore; collect the ingot when complete.
5. The room automatically transfers furnace output into the press input. Each transferred ingot is shown moving between the machines; pressing starts after the transfer animation finishes.
6. Collect the plate when the press completes.

The starter furnace-to-press link is an automatic machine-buffer transfer, not a player inventory handoff. Its ingot animation now follows a second grid-calculated route between adjacent machine ports rather than interpolating across a hard-coded straight line. The route is still a fixed starter connection: players cannot edit it in-world, and it does not yet have visible belt geometry or a general multi-machine item scheduler. Recipe inputs, outputs and durations come from the item/recipe/machine registries. Machine buffers are item-specific; `getMachineRecipeStatus()` reports each missing ingredient and whether a recipe can start without changing state. A recipe starts only when every input is available, then all outputs are produced together. The starter machines are placed on a grid, and the visible conveyor follows a path routed around occupied machine cells. The layout module already supports placement/removal and route calculation, but there is not yet an in-world machine placement editor. Inventory and machine state are currently local in-memory state. They are not persistent and are not synchronized between participants.

## Working on this feature

- Read this file, `AGENTS.md`, the relevant Metaroom API docs, and the current code before changing behavior.
- Prefer small modules with one obvious responsibility. Keep simulation rules in `state.js`; keep rendering and Metaroom integration at the edge.
- Add or update pure state tests in `sample/test/fambia-factory-state.test.mjs` when changing production rules.
- Use existing Metaroom registries, hooks and interaction contracts; do not invent APIs or duplicate core features.
- Keep item IDs stable (`raw-ore`, `metal-ingot`, `metal-plate`) unless a migration is intentional.
- Update both `sample/lang/ja_jp.json` and `sample/lang/en_us.json` when adding visible text.
- Keep the registry plugin initialized before constructing the room; gameplay consumes its `getDefinitions()` API. Registry definitions are data, while live inventory and machine progress remain separate local state.
- Treat this structure as a starting point, not a constraint: refactor it when the next feature makes a clearer design apparent.

## Useful next tasks

- Add an in-world placement tool that lets players choose a machine and position it on the grid.
- Add conveyor editing and item transfer along multiple connected routes; the current routed belt is a single starter connection.
- Define ownership and synchronization before making inventory or machine state multiplayer.
- Add save/load only after the intended persistence scope is clear.
