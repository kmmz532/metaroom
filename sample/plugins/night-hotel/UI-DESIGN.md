# Night Hotel UI
Design references (reviewed December 2026):
- [Roblox Creator Hub: Position and size UI objects](https://create.roblox.com/docs/ui/position-and-size): preserve two-thumb control zones and adapt custom buttons to the device.
- [Apple HIG: Game controls](https://developer.apple.com/design/human-interface-guidelines/game-controls): safe areas, comfortable placement and input-appropriate control affordances.
- [Game Accessibility Guidelines: contrast](https://gameaccessibilityguidelines.com/provide-high-contrast-between-text-ui-and-background/): maintain readable text against changing game scenery.
- [Xbox Accessibility Guideline 107](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/107/): touch target size, spacing and customizability.

Applied decisions: lower left movement, lower right posture and jump, context action directly above, centered five-slot inventory, top-right menu containing view/photo, 44+ CSS px touch targets and safe-area padding. Landscape uses a different vertical arrangement. Controls reuse registered commands rather than inventing game-specific input logic. Use the brass in-world door plaque as the visual reference for HUD hierarchy, Game-icons.net silhouettes and local 3D item renders. Decoration is retained where it communicates selection, danger or the hotel's identity. Text uses a dark backing for contrast. No global/core UI change.

Verify on actual portrait/landscape devices, with menu/dialog/photo mode, and simultaneous movement plus action. Custom control placement and measured contrast remain follow-up work.

## Architectural finish

References: [CRAFTVALUE: Joinery](https://craftvalue.org/craftsmen/joinery/), [The Textbook of Architecture: Victorian finishes](https://textbookofarchitecture.com/rule/victorian-finishes), [Three.js texture mapping](https://threejs.org/manual/pages/textures.html). Use consistent skirting, dado rails, framed raised panels and cornices on all furnished walls, including both sides of interior partitions. Service areas use simpler trim. Texture coordinates are defined in metres, independent of segment dimensions. Meshes are batched within the existing cutaway group; collisions are unchanged. Visual validation on real devices is still required.

## Shared HUD and dialog finish

References: [Unity: Video Game UI Basics](https://unity.com/blog/video-game-ui-ux-basics), [Xbox Accessibility Guideline 102: Contrast](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/102), [Xbox Accessibility Guideline 112: UI navigation](https://learn.microsoft.com/en-us/gaming/accessibility/xbox-accessibility-guidelines/112). Keep the centre available for play and use the existing brass door plaques as the visual motif, not generic gradients or a dashboard. The plaque, inventory selection, contextual prompts and hotel-only dialogs use the same restrained inset frame and solid text backing on desktop and touch. Keyboard prompts retain their key caps; touch retains the minimum 44px controls. Touch HUD status and objective participate in normal grid layout instead of independent fixed vertical offsets; short landscape splits them across two columns. Core UI and hotel game rules are unchanged. Real-device screenshots and measured contrast remain to be verified.

## Material scale and fixture refinement

[Three.js textures](https://threejs.org/manual/pages/textures.html) and [MeshStandardMaterial](https://threejs.org/docs/pages/MeshStandardMaterial.html): map repeat and geometry UVs are separate. The old 3x3 room-relative floor mapping stretched a four-board sheet across large guest corridors. Use the existing narrow CC0 plank sheet with a .96m physical tile, and a subtle color-derived bump approximation (not a measured PBR height map). Wallpaper uses .36m tiles on broad finished faces; timber ends/reveals and lintels do not wrap wallpaper. Collisions remain unchanged. A framed frosted-glass lantern replaces the box-shaped ceiling lamp; reduce orange cast and emission. Portrait touch posture/jump controls use a two-tier layout; essential objective text remains visible. Larger item previews and smaller room numbers retain legibility. [ambientCG Wood Floor 003](https://ambientcg.com/view?id=WoodFloor003) is a CC0 PBR candidate for later measured evaluation; not bundled. Real-device visual comparisons and frame-time measurements are pending.

## Door openings and shared thresholds

Each boundary wall now occupies its own room's half of the shared threshold. Previously neighboring wall cores extended into each other's rooms and covered the interior finish. Lintels share the full wall's crown profile, thickness and UV coordinates on both axes. The door has matching panel relief, casing and handles on both sides; the hand-reaching animation selects the nearer handle. Room transitions and hinge/collision positions are unchanged. Tests cover both room widths, mirrored doors and lintel alignment. Visual checks of room 006, adjacent rooms of unequal width and cutaway views remain necessary.

## Floor coverings and sampling

One rug per layout, with physical repeat (.92m × .72m) and a separate narrow border. The old corridor and ballroom branches added an additional carpet over the default one. Fourfold anisotropy is a modest initial request; actual support and rendering cost vary by device. No new external texture or runtime dependency. See [Three.js Texture](https://threejs.org/docs/pages/Texture.html). Visual quality and frame time must be checked on mobile and desktop.

## Time-critical guidance

The upper-left objective remains for routine exploration. Chase instructions, door selection, threat warnings and delayed search hints use a separate lower-centre live region. The message is not duplicated in both regions. Positioning avoids the standard interaction prompt and the touch control cluster, with a short landscape layout. Actual viewport and device checks remain pending.
