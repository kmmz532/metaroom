# Minecraft Java Edition / Fabric Yarn: Object Design and Naming

> Status: Research note. This is reference material for MetaRoom v2, not a decision to reproduce Minecraft's implementation or public API.
>
> Scope: Minecraft Java Edition, with Fabric Yarn as a source for readable code organization and naming conventions. Reviewed on 2026-12-21.

## Why this is relevant

Minecraft Java Edition is a useful reference for separating shared type definitions from per-world-instance state and optional per-instance data. Fabric Yarn is also a useful reference for naming: its names and conventions make a large, unfamiliar codebase easier to navigate and understand.

MetaRoom should study both aspects independently:

- **Architecture:** how Block, BlockState, BlockEntity, World, and chunk storage divide responsibilities.
- **Naming and readability:** how types, methods, fields, parameters, and packages communicate intent consistently.

The goal is to learn from the design discipline, not to copy Minecraft's class hierarchy or terminology mechanically.

## Yarn naming conventions worth adopting

Fabric Yarn's CONVENTIONS.md documents concrete rules that are useful beyond Minecraft. The following are candidates for MetaRoom's own coding conventions.

### Casing and grammatical form

| Element | Suggested form | Example |
| --- | --- | --- |
| Classes / types | UpperCamelCase, noun phrase | WorldRuntime, ChestBlockEntity |
| Methods / functions | lowerCamelCase, usually verb phrase | tick, getChunk, resolveInteraction |
| Variables / parameters | lowerCamelCase, noun phrase | actor, worldPosition |
| Static constants | UPPER_SNAKE_CASE | MAX_INTERACTION_DISTANCE |
| Boolean names | adjective or present-tense verb phrase | powered, canInteract, visible |

Prefer natural word order: ChestBlockEntity, not BlockEntityChest. Names are read in source code much more often than they are browsed as filenames, so optimize for reading.

### Prefer meaningful names over clever abbreviations

Avoid abbreviations unless they are broadly established in the domain or already consistently used by the project.

Reasonable examples include id, pos, min, max, json, and html. Prefer interactionContext over ctx, worldPosition over an ambiguous p, and replicationState over an unexplained short form.

Conciseness still matters: avoid repeating information already obvious from the owning type or parameter. For example, prefer getChunk(position) over getChunkAtPosition(position) when the argument already communicates that it is a position.

Do not shorten a name if doing so makes its meaning harder to recover.

### Names should describe intent, not implementation

Method names should explain what an operation does rather than the mechanism used internally. Avoid names that expose incidental implementation details unless that detail is itself part of the contract.

For example, prefer a semantic name such as resolveInteraction or commitStateChange over a name tied to a temporary internal algorithm. This is especially important for APIs that may later change their implementation.

### Boolean naming

Prefer names that read naturally as a condition:

- powered
- canOpen
- visible
- hasAuthority only when the has phrasing is genuinely the clearest expression

Yarn generally avoids unnecessary is / has prefixes for boolean fields and variables (colored, not isColored). MetaRoom can use the same preference while allowing established or clearer domain wording where appropriate.

For boolean getter methods, use the project's chosen getter convention consistently; Yarn's conventions distinguish boolean getters using is.

### Consistency across related APIs

Use the same term for the same concept throughout the codebase. If the project chooses World, do not casually alternate with Scene, Level, or Environment for the same abstraction.

When a method overrides or implements a shared contract, preserve the established method name. Naming should be reviewed across declarations, call sites, overrides, events, and serialized representations—not in isolation.

Use singular package names, following Java conventions, where applicable. Avoid prefixes such as I for interfaces or Enum for enumerations; the type's meaningful name should communicate its role.

## Architectural concepts to investigate alongside naming

| Minecraft Java concept | What to investigate for MetaRoom |
| --- | --- |
| Block | Shared type definition and type-specific behavior |
| BlockState | Compact, immutable or controlled per-placement state |
| BlockEntity | Optional data and behavior for instances that need more than basic state |
| World / Chunk | Spatial ownership, loading, lookup, and storage |
| Block callbacks | Semantic lifecycle and interaction hooks |
| Tick and scheduled updates | Work scheduling, update frequency, and avoiding unnecessary per-object work |

These are research correspondences, not proposed final MetaRoom type names. MetaRoom is a general 3D world rather than a voxel game, so its object and spatial models may need different boundaries.

## Important version and project context

Yarn is a community-maintained set of human-readable mappings for Minecraft's previously obfuscated code. It was especially important to Fabric mod development for releases through 1.21.11. Fabric announced in October 2025 that it would stop maintaining Yarn in its former role as Minecraft moved toward unobfuscated releases; existing-version Yarn contributions continue to be possible. For newer releases, Fabric recommends official Mojang mappings.

This does not reduce the value of Yarn's historical naming conventions as a code-quality reference. It does mean that MetaRoom should cite the relevant Yarn version and treat Yarn as a source of naming principles and historical Java Edition implementation research, not assume it remains the default mapping choice for all future Minecraft versions.

## MetaRoom application: candidate conventions

The following are candidate rules to consolidate into MetaRoom's project-wide style guide:

1. Use descriptive, domain-oriented names and natural word order.
2. Use noun phrases for types and values; use verb phrases for operations.
3. Prefer full words; use only familiar, consistent abbreviations.
4. Make booleans read as conditions or states.
5. Avoid redundant words already implied by the owner or arguments.
6. Name APIs by their semantic contract, not their current implementation.
7. Keep terminology consistent across Core, Runtime, plugins, events, and serialized data.
8. Do not add prefixes such as I merely to mark an interface.
9. Review names in context, including overrides and call sites.
10. Prefer clarity over enforcing a naming rule mechanically when a domain-specific exception is genuinely clearer.

These are candidates for project-wide adoption; they should be checked against the existing MetaRoom codebase before being made mandatory.

## Sources

- Fabric Yarn naming conventions: https://github.com/FabricMC/yarn/blob/1.21.11/CONVENTIONS.md
- Fabric Yarn repository: https://github.com/FabricMC/yarn
- Fabric mappings guide: https://docs.fabricmc.net/develop/porting/mappings/index
- Fabric announcement on removing obfuscation and Yarn's future: https://fabricmc.net/2025/10/31/obfuscation.html
- Fabric Wiki (Japanese) mappings guide: https://wiki.fabricmc.net/ja:tutorial:mappings

## Related MetaRoom documents

- ../object-model.md
- ../object-behavior.md
- ../architecture.md
- ../source-layout.md
