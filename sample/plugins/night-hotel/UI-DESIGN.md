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
