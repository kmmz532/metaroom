# Night Hotel art

- Furniture Kit, Retro Textures Fantasy and Pattern Pack by Kenney (https://kenney.nl/assets/furniture-kit, https://kenney.nl/assets/retro-textures-fantasy, https://kenney.nl/assets/pattern-pack): CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/). Binary assets retrieved from shorepine/kenney; original blob SHAs and paths are in models.json and textures-icons.json.
- Game-icons.net SVGs by Delapouite (house-keys, laurels-trophy) and Lorc (hourglass): CC BY 3.0 (https://creativecommons.org/licenses/by/3.0/), https://github.com/game-icons/icons. Modified by removing the background and tinting via CSS.
- heart, coins: original artwork for this sample.
- Models are fitted to existing furniture dimensions and recolored to a subdued wood, brass, linen and burgundy palette.

No asset is fetched from a third-party host at runtime.

Tables, cabinets, shelves and boxes use the same CC0 Furniture Kit. The original ceiling lamp asset is retained in the source archive but no longer loaded; the current lantern is original geometry. Door and wardrobe panels use Retro Textures Fantasy; service rooms use a distinct planked-door texture. Models reuse immutable source geometry and retain existing interaction footprints. The lamp material is linked to the room's light state.

## Paintings and windows

The Metropolitan Museum of Art Open Access (CC0): Vincent van Gogh, *Wheat Field with Cypresses* (1889); Paul Cézanne, *Still Life with Apples and a Pot of Primroses* (ca. 1890); Auguste Renoir, *Still Life with Peaches* (1881). Files obtained via Openhall's documented Met image copies. See interiors.json for original object pages and source blob IDs. The windows and potted plant are Kenney CC0 assets. Curtain meshes are original geometry.

Touch controls use Delapouite's jump-across, half-body-crawling, hamburger-menu and body-height icons (CC BY 3.0, Game-icons.net). Background removed and tinted using CSS masks.

Additional CC0 Retro Textures Fantasy and Pattern Pack assets (stone floor, worn boards, stripes, zigzag) are recorded in textures-icons.json. Service halls use bare stone, bedroom/library use restrained alternate patterns, and furniture uses its own procedural grain. Rugs are segmented around structural walls.

Chase obstacles, guest-room cupboards and shelves, and crates are built in code to their collision footprint (`dressing.js`). Book props remain within the obstacle footprint.
