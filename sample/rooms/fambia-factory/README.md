# Fambia Factory (sample room)

Fambia Factory is an evolving factory/automation playground inside the MetaRoom sample. Keep this folder easy to extend in small, independent tasks; this is guidance, not a fixed architecture.

## Current code map

- `index.js`: world footprint, spawn, bounds and collision/support integration. Keep factory game rules out of this file.
- `gameplay.js`: MetaRoom integration, Three.js presentation, interaction registration and frame-loop wiring.
- `state.js`: pure production state and transitions. No DOM, Three.js, MetaRoom host, storage or network access.
- `../plugins/fambia-factory/index.js`: data registries and starter item/recipe/machine definitions. These definitions are not yet the source of truth for the playable prototype.

## Current gameplay flow

1. Mine raw ore at the outcrop.
2. Load ore onto the conveyor (up to four pieces in transit).
3. Conveyor movement delivers ore into the furnace input buffer.
4. Start the furnace with two buffered ore; collect the ingot when complete.
5. Start the press with one ingot; collect the plate when complete.

Inventory and machine state are currently local in-memory state. They are not persistent and are not synchronized between participants.

## Working on this feature

- Read this file, `AGENTS.md`, the relevant MetaRoom API docs, and the current code before changing behavior.
- Prefer small modules with one obvious responsibility. Keep simulation rules in `state.js`; keep rendering and MetaRoom integration at the edge.
- Add or update pure state tests in `sample/test/fambia-factory-state.test.mjs` when changing production rules.
- Use existing MetaRoom registries, hooks and interaction contracts; do not invent APIs or duplicate core features.
- Keep item IDs stable (`raw-ore`, `metal-ingot`, `metal-plate`) unless a migration is intentional.
- Update both `sample/lang/ja_jp.json` and `sample/lang/en_us.json` when adding visible text.
- Do not assume the starter registry definitions are wired to gameplay, or that local state is multiplayer-safe. Integrate those deliberately as separate tasks.
- Treat this structure as a starting point, not a constraint: refactor it when the next feature makes a clearer design apparent.

## Useful next tasks

- Connect the playable state to the item/recipe/machine registries instead of duplicating recipe constants.
- Decide how machine placement and conveyor routing should work before adding many fixed layouts.
- Define ownership and synchronization before making inventory or machine state multiplayer.
- Add save/load only after the intended persistence scope is clear.
