# Night Hotel

An original hotel horror game in the metaroom sample. Enter the HOTEL door in the sample room. Twelve doors lead through a seeded, procedurally arranged hotel with five room styles, randomized drawer keys, dark rooms, and two presences. Rush passes once; Echo returns for a second pass. Hide in a closet until the danger is gone. Interact with E (or the normal interaction button). F or the HUD button toggles your flashlight; batteries can be collected individually.

## Cooperative play

Create or join the usual sample multiplayer room first. The host enters the HOTEL door, then guests enter it while the hotel is safe or waiting. Up to four players share a seed, room, opened drawers, key, threat phases and progress. The host validates actions against the current room and peer position, and opens the next doorway for the party. Players move independently through contiguous rooms; the previous four rooms remain accessible. Older rooms are no longer walkable, and lagging players are moved to the oldest active room. Open doors and searched drawers retain their state. Every player must hide during a pass. A failed run can be restarted by any participant; the host leaving ends the run for everyone. Guests can leave independently. The protocol uses the existing multiplayer event relay; disconnected guests return to the sample.

The room geometry and textures are original procedural assets. Sound effects combine local CC0 recordings and procedural PCM and use metaroom's existing audio volume setting. See [CREDITS.md](CREDITS.md). Existing audio footsteps are reused. No external assets are required.

Design reference: [DOORS Hotel](https://doorswiki.com/wiki/the-hotel/), [Void](https://doorswiki.com/wiki/void/), [Rush](https://doors.aeywoo.com/index.php/Rush), [Ambush](https://doors.aeywoo.com/index.php/Ambush). The game is an original simplified interpretation, not an exact recreation.

Drawers can be opened and closed, including in previous accessible rooms. The player's normal first/second/third-person view selection is preserved throughout the hotel.

Static room meshes are merged by material; six pooled lights illuminate nearby rooms and the next room is rendered before its door opens. Collision lists are cached. These are optimizations, not measured frame-time guarantees.
