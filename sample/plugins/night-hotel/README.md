# Night Hotel

An original hotel horror game in the metaroom sample. Enter the HOTEL door in the sample room. Thirty doors lead through a seeded, procedurally arranged hotel with six room styles, randomized drawer keys, dark rooms, and two presences. Rush passes once; Echo returns for a second pass. Hide in a closet until the danger is gone. Interact with E (or the normal interaction button). F or the HUD button toggles your flashlight; batteries can be collected individually.

## Cooperative play

Create or join the usual sample multiplayer room first. The host enters the HOTEL door, then guests enter it while the hotel is safe or waiting. Up to four players share a seed, room, opened drawers, key, threat phases and progress. The host validates actions against the current room and peer position, and opens the next doorway for the party. Players move independently through contiguous rooms; the previous four rooms remain accessible. Older rooms are no longer walkable, and lagging players are moved to the oldest active room. Open doors and searched drawers retain their state. Every player must hide during a pass. A failed run can be restarted by any participant; the host leaving ends the run for everyone. Guests can leave independently. The protocol uses the existing multiplayer event relay; disconnected guests return to the sample.

The room geometry and textures are original procedural assets. Sound effects and music are local CC0 recordings and use metaroom's existing audio volume setting. They are fetched on the first visit. Ambience, heartbeat and the approaching threat are looped; the threat's volume and stereo position follow its distance. See [CREDITS.md](CREDITS.md). Existing audio footsteps are reused. No external assets are required.

Design reference: [DOORS Hotel](https://doorswiki.com/wiki/the-hotel/), [Void](https://doorswiki.com/wiki/void/), [Rush](https://doors.aeywoo.com/index.php/Rush), [Ambush](https://doors.aeywoo.com/index.php/Ambush). The game is an original simplified interpretation, not an exact recreation.

Drawers can be opened and closed, including in previous accessible rooms. The player's normal first/second/third-person view selection is preserved throughout the hotel.

Static room meshes are merged by material; six pooled lights illuminate nearby rooms and the next room is rendered before its door opens. Collision lists are cached. These are optimizations, not measured frame-time guarantees.

Rooms 001–003 introduce navigation without threats. Rooms 011 and 021 are safe checkpoints; retries keep the seed and restart at the latest checkpoint. Maze rooms have alternating partitions. Enter/leave at the lobby and exit through the 030 door after clearing; the tools menu contains a leave action only inside the hotel. Bedroom beds are hiding spots. The local hiding sequence animates opening, walking/crawling inside, closing, and getting out. VRM surprised expressions and registered hand-reaching avatar actions are used when supported. The hotel uses lazy room construction and prefetches upcoming rooms. Ordinary jumping, sneaking and sitting are available outside special movement sequences.

The lobby doorway has a real wall opening and vestibule. Entry and exit animate walking through the threshold on each side of the area change. E assists entry under a bed; Z uses ordinary prone movement, and the host derives cover from body position and prone pose rather than locking the player to a point. Fear starts in the waiting phase, with separate eye, mouth and brow controls where available.

The reception computer in 001 allows the host or solo player to resume from locally saved checkpoints 011 and 021. Each checkpoint stores its seed in localStorage when physically reached. A flashlight prop follows the avatar's right hand; its beam starts at the lens, and peers see the held model. The threat timer starts when a party member enters the next chamber, and the host checks exposure against the swept threat path, permitting players to leave cover once it has passed their position. Echo returns along the path.

Ballrooms (008, 018, 027) measure 10.4 × 15 metres and feature columns, brass chandeliers and four closets. Closet occupancy is individual and synchronized; avatars remain visible through the actual openings. Lockpicks are shared consumables, while glow sticks provide personal temporary area light. Fear intensity increases across threat phases, with local reduced-motion preferences respected for camera tremor.

Keys can be on desks, shelves or crates as well as in drawers. Corridor layouts (006, 016, 025) contain six unnumbered side rooms; a locked side room has a separate key, or can be picked with a shared lockpick. Side-door state is synchronized and persists while backtracking. Suspended lamps, shelves, drawers and doors react to nearby entities; shelf rattles use positional attenuation.

Large desks in ballrooms and guest corridors allow floor-seated or prone hiding. E assists floor-seated entry and exit; seated movement remains available, and the host checks cover by position and body posture. Smaller furniture is solid. Glow sticks are low-intensity local lights. The ballroom chandelier and large desks now tremble, with separate wood-knock audio for desks.

Guest corridors are 15.2 × 19.2 m with a 3.8 m aisle, six independently lit guest rooms and three aisle lights. Ballrooms always have a key. Surface placement reserves closet access and existing furniture, with a reachable dresser-top fallback. A height-aware support list enables jumping onto low furniture. After 60 seconds of searching the current room, a contextual hint appears (more specific for guest corridors after 120 seconds). The flashlight is drawn from the hip and raised before switching on, and is lowered when switched off.

Clear results include host-authoritative elapsed time, score, rooms, collected keys, survived encounters and lockpicks spent. Latest 50 clears are stored locally and accessible from the reception terminal; best scores are separated by checkpoint start and solo/co-op. Time excludes paused solo dialogs and starts again on retry/resume. The HUD separates progress, objectives, five item slots and party/time state. Item slots display current state; only flashlight is directly toggleable, other items retain their existing usage rules.

Five personal inventory slots are filled left-to-right in pickup order. The flashlight is starting equipment, lockpicks belong to the player who collected them, and the lighter is a limited-fuel light source. Keys are shared and displayed separately; battery and glow-stick pickups are consumed immediately. Item previews are rendered once from reusable 3D model factories. Select with 1–5 or click; press again to stow. Only the numbered room counter is displayed at the top left, with no progress gauge, layout name or timer.

The compact HUD uses square item slots at all screen sizes and a minimal corner room counter. Some personal items are stored in small hinged chests on existing furniture. Chest opening is shared and synchronized before loot can be taken.

Wardrobe pressure encourages movement: outside an encounter, occupying a wardrobe for 32 seconds triggers a warning and after 42 seconds forces the player to exit, with a 3-second re-entry cooldown. Pressure only accumulates during the safe phase. The host controls this mechanic. It resets during dangerous passes and is disabled in introductory and checkpoint rooms; crawling under furniture is unaffected.

Some loot is hidden inside drawers, independently of key placement. Opening a drawer or chest is synchronized before loot can be collected. Electrical panels in selected rooms restore local lighting after darkness or damage; restoration is synchronized and only available outside an encounter.

Hotel typography is scoped to the HUD and hotel-specific dialog kinds. The small bundled Cinzel Latin WOFF2 subset is used for display numbers and the numbered 3D door plaques; readable Japanese system fallbacks are used for text. No runtime font CDN or core UI font change is required.

Third-person orbit cameras can move outside hotel walls. Obstructing wall sections switch to a low cutaway, doors are visually cleared if needed, and ceilings are hidden when viewed from above. Movement colliders and other clients remain unaffected. First-person and second-person restore full wall visuals. Keys remain shared but are simply labelled as keys in the HUD.

Hush is a slower, green-eyed entity introduced in the middle floors. Remaining stationary for at least 0.65 seconds or hiding protects players while it passes; the host evaluates movement from player positions. Creature appearance follows the active encounter rather than the room it is rendered in. Third-person cutaways also cover tall shelves, wardrobes, beds and large desks, with extra shoulder samples to preserve visibility.

The hotel now ends at room 050. Rooms 030–034 form a continuous chase with automatic thresholds, alternating fallen furniture and a looping CC0 music track. Players must physically reach each exit together before the pursuer catches them. Rooms 035 and 041 are additional checkpoints. Room masks use safe integer arithmetic for all 50 rooms, and old 30-room results remain separately comparable.

The five chase rooms now have distinct furniture layouts, illuminated floor arrows and exit markers. A short, latched introduction briefly holds movement while the original pursuer rises from the floor; its limbs animate during the pursuit. Low barriers can be jumped or bypassed.

Room 030 is now a checkpoint, including co-op retry before the chase introduction. Room 050 is a dedicated service hall: survive Echo, then restore three independent shared circuits to unlock the final exit. During hotel play the top bar is suppressed on touch devices only, while desktop hover continues to work.
