# Night Hotel

A short original hotel-themed horror game for the metaroom sample. Enter the HOTEL door in the sample room and open eight numbered doors. Even-numbered rooms need a key. Flickering lights signal a presence; hide in a closet until it passes. E (or the normal interaction button) opens doors, takes keys and enters/exits closets. The hotel HUD provides retry and leave controls.

The geometry is generated with Three.js and procedural canvas textures, without third-party artwork. Each hotel chamber is a separate registered area; portal handles transitions and the plugin owns game state. Progress and threats are local to each player, not a synchronized cooperative game.
