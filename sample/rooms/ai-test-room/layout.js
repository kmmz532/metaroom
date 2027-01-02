// Room IDs run top-to-bottom in each column: A-D, E-H, then I-L.
export const ROOM_SIZE = 12;
export const ROOMS = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [
  'ABCDEFGHIJKL'[i], { x: Math.floor(i / 4) * ROOM_SIZE, z: -ROOM_SIZE * (i % 4) }
]));
export function roomPoint(id, dx = 0, dz = 0) {
  const room = ROOMS[id];
  if (!room) throw new Error('Unknown room: ' + id);
  return { x: room.x + dx, z: room.z + dz };
}

export function buildLayout({ x, z, box, material }) {
  const wall = material(0x263746), trim = material(0x8ab8c1);
  // Twelve rooms in a three-column rectangular grid. Partition geometry and collision
  // bounds share the same dimensions; openings form a connected loop network.
  const roomFloors = [material(0x435363), material(0x596b62), material(0x746b60), material(0x536775)];
  const eastFloors = [material(0x655b70), material(0x626d55), material(0x70665b), material(0x526e70)];
  const learningFloors = [material(0x526b68), material(0x5c7168), material(0x536b78), material(0x657064)];
  const partitions = [];
  const cameraCutaways = [];
  const wallPart = (dx, dz, w, d) => {
    const object = box(dx, 1.5, dz, w, 3, d, wall);
    const lower = box(dx, 0.14, dz, w, 0.28, d, wall);
    lower.visible = false;
    const bounds = {
      min: { x: x + dx - w / 2, y: 0, z: z + dz - d / 2 },
      max: { x: x + dx + w / 2, y: 3, z: z + dz + d / 2 }
    };
    cameraCutaways.push({ object, lower, bounds });
    return {
      minX: bounds.min.x, maxX: bounds.max.x,
      minZ: bounds.min.z, maxZ: bounds.max.z, topY: bounds.max.y
    };
  };
  const partition = (dx, dz, w, d) => partitions.push(wallPart(dx, dz, w, d));
  for (let row = 0; row < 4; row++) {
    const centerZ = -12 * row;
    box(0, -0.1, centerZ, 12, 0.2, 12, roomFloors[row]);
    box(12, -0.1, centerZ, 12, 0.2, 12, eastFloors[row]);
    box(24, -0.1, centerZ, 12, 0.2, 12, learningFloors[row]);
    if (row === 1) {
      // West doorway connects room B to the new casino wing.
      for (const side of [-1, 1]) {
        const dz = centerZ + side * 3.9;
        wallPart(-6.05, dz, 0.1, 4.2);
        box(-5.96, 0.12, dz, 0.08, 0.24, 4.2, trim);
      }
    } else {
      wallPart(-6.05, centerZ, 0.1, 12);
      box(-5.96, 0.12, centerZ, 0.08, 0.24, 12, trim);
    }
    wallPart(30.05, centerZ, 0.1, 12);
    box(29.96, 0.12, centerZ, 0.08, 0.24, 12, trim);
    // Offset the east-west openings away from existing wall exhibits and furniture.
    const openingZ = centerZ + (row < 2 ? 3.8 : 0);
    const low = centerZ - 6, high = centerZ + 6;
    for (const [from, to] of [[low, openingZ - 1.5], [openingZ + 1.5, high]]) {
      if (to > from) {
        partition(6, (from + to) / 2, 0.1, to - from);
        partition(18, (from + to) / 2, 0.1, to - from);
      }
    }
  }
  for (const centerX of [0, 12, 24]) {
    for (const boundaryZ of [-6, -18, -30]) {
      const halfOpening = centerX === 0 && boundaryZ === -6 ? 1.8 : 2.5;
      const width = 6 - halfOpening;
      for (const side of [-1, 1]) partition(centerX + side * (6 + halfOpening) / 2, boundaryZ, width, 0.1);
    }
    for (const edgeZ of [6.05, -42.05]) wallPart(centerX, edgeZ, 12, 0.1);
  }
  // Give each threshold a visible architectural frame without narrowing the opening.
  const lintel = material(0x526a72);
  const threshold = material(0x344951);
  for (let row = 0; row < 4; row++) {
    const openingZ = -12 * row + (row < 2 ? 3.8 : 0);
    for (const doorwayX of [6, 18]) {
      box(doorwayX, 2.85, openingZ, 0.28, 0.3, 3, lintel);
      box(doorwayX, 0.012, openingZ, 0.65, 0.024, 3, threshold);
      for (const side of [-1, 1]) {
        box(doorwayX + side * 0.24, 0.026, openingZ, 0.035, 0.004, 3, trim);
      }
    }
  }
  for (const centerX of [0, 12, 24]) {
    for (const boundaryZ of [-6, -18, -30]) {
      const width = centerX === 0 && boundaryZ === -6 ? 3.6 : 5;
      box(centerX, 2.85, boundaryZ, width, 0.3, 0.28, lintel);
      box(centerX, 0.012, boundaryZ, width, 0.024, 0.65, threshold);
      for (const side of [-1, 1]) {
        box(centerX, 0.026, boundaryZ + side * 0.24, width, 0.004, 0.035, trim);
      }
    }
  }
  // Recessed jambs frame the openings without reducing their clear width.
  // They stand 5 mm proud of the partition ends so the two faces never share a plane.
  for (let row = 0; row < 4; row++) {
    const openingZ = -ROOM_SIZE * row + (row < 2 ? 3.8 : 0);
    for (const doorwayX of [6, 18]) {
      for (const side of [-1, 1]) {
        box(doorwayX, 1.35, openingZ + side * 1.555, 0.14, 2.7, 0.12, lintel);
      }
    }
  }
  for (const centerX of [0, 12, 24]) {
    for (const boundaryZ of [-6, -18, -30]) {
      const halfOpening = centerX === 0 && boundaryZ === -6 ? 1.8 : 2.5;
      for (const side of [-1, 1]) {
        box(centerX + side * (halfOpening + 0.055), 1.35, boundaryZ, 0.12, 2.7, 0.14, lintel);
      }
    }
  }
  // High wall bands give the galleries a continuous architectural datum.
  // Keep them inside the perimeter and above the exhibit interaction height.
  const ceilingBand = material(0x526a72);
  const lightStrip = material(0xb4d4d8);
  for (const edgeX of [-5.94, 17.94, 29.94]) {
    // The west wall has a 3.6 m opening to the campus promenade.
    const spans = edgeX < 0 ? [[-42, -13.8], [-10.2, 6]] : [[-42, 6]];
    for (const [from, to] of spans) {
      const center = (from + to) / 2;
      box(edgeX, 2.905, center, 0.12, 0.18, to - from, ceilingBand);
      box(edgeX + (edgeX < 0 ? 0.07 : -0.07), 2.83, center, 0.025, 0.035, to - from, lightStrip);
    }
  }
  for (const edgeZ of [5.94, -41.94]) {
    box(12, 2.91, edgeZ, 35.76, 0.17, 0.11, ceilingBand);
    box(12, 2.83, edgeZ + (edgeZ > 0 ? -0.07 : 0.07), 35.76, 0.035, 0.025, lightStrip);
  }
  // Recessed-looking wall panels give each gallery a distinct colour landmark.
  // Keep the accents above exhibits and entirely inside the perimeter.
  for (let row = 0; row < 4; row++) {
    const centerZ = -ROOM_SIZE * row;
    for (const [edgeX, accent] of [[-5.93, roomFloors[row]], [17.93, eastFloors[row]], [29.93, learningFloors[row]]]) {
      if (row === 1 && edgeX < 0) continue;
      box(edgeX, 2.62, centerZ, 0.04, 0.22, 2.4, accent);
    }
  }
  // Inlaid floor routes connect the north-south gallery openings. The
  // strips stop before the room centres, leaving exhibits visually distinct.
  const route = material(0x91a6a8);
  for (const centerX of [0, 12, 24]) {
    for (const boundaryZ of [-6, -18, -30]) {
      for (const side of [-1, 1]) {
        box(centerX, 0.002, boundaryZ + side * 1.55, 0.075, 0.004, 2.4, route);
      }
    }
  }
  // Continue the floor routes through the east-west links, including the
  // offset openings in the first two rows. Leave a gap at the raised sill.
  for (let row = 0; row < 4; row++) {
    const openingZ = -ROOM_SIZE * row + (row < 2 ? 3.8 : 0);
    for (const side of [-1, 1]) {
      for (const doorwayX of [6, 18]) {
        box(doorwayX + side * 1.55, 0.002, openingZ, 2.4, 0.004, 0.075, route);
      }
    }
  }
  // Match the west-wing threshold to the gallery's internal door frames.
  box(-6.05, 2.85, -12, 0.28, 0.3, 3.6, lintel);
  for (const side of [-1, 1]) {
    box(-6.05, 1.35, -12 + side * 1.855, 0.14, 2.7, 0.12, lintel);
  }
  // The campus pad starts at X=-5.8; stop the gallery inlay short of it.
  box(-4.4, 0.002, -12, 2.4, 0.004, 0.075, route);
  // A flush, room-coloured lintel marker makes each destination recognizable
  // from the adjoining gallery, without introducing obstacles or frame work.
  for (let row = 0; row < 4; row++) {
    const openingZ = -ROOM_SIZE * row + (row < 2 ? 3.8 : 0);
    for (const [side, accent] of [[-1, eastFloors[row]], [1, roomFloors[row]]]) {
      box(6 + side * 0.145, 2.85, openingZ, 0.012, 0.12, 2.6, accent);
    }
    for (const [side, accent] of [[-1, learningFloors[row]], [1, eastFloors[row]]]) {
      box(18 + side * 0.145, 2.85, openingZ, 0.012, 0.12, 2.6, accent);
    }
  }
  // Match the north-south lintel faces to the destination gallery floor.
  for (const [centerX, floors] of [[0, roomFloors], [12, eastFloors], [24, learningFloors]]) {
    for (let row = 0; row < 3; row++) {
      const boundaryZ = -ROOM_SIZE * (row + 0.5);
      const width = centerX === 0 && row === 0 ? 3.6 : 5;
      for (const [side, accent] of [[1, floors[row + 1]], [-1, floors[row]]]) {
        box(centerX, 2.85, boundaryZ + side * 0.145, width - 0.4, 0.12, 0.012, accent);
      }
    }
  }
  // Gallery identity plaques: repeated geometric motifs identify each room
  // independently of floor colour. Mounted high on the outer wall, away
  // from doorways and exhibit interaction targets.
  const plaque = material(0x182b38);
  const glyph = material(0xc4dce0);
  for (let row = 0; row < 4; row++) {
    for (const column of [0, 1, 2]) {
      const edgeX = [-5.88, 17.88, 29.88][column];
      // Room B's plaque sits on the solid wall beside the west-wing doorway.
      const centerZ = -ROOM_SIZE * row + (column === 1 && row < 2 ? -3.6 : 3.6);
      box(edgeX, 2.62, centerZ, 0.06, 0.42, 0.92, plaque);
      const faceX = edgeX + (column === 0 ? 0.035 : -0.035);
      for (let bit = 0; bit < 4; bit++) {
        const filled = ((row + column * 4) & (1 << bit)) !== 0;
        box(faceX, 2.62, centerZ + (bit - 1.5) * 0.19,
          0.012, filled ? 0.25 : 0.08, 0.10, glyph);
      }
    }
  }
  // Botanical frieze at the entrance: a glimpse of the garden carried indoors.
  // Wall-mounted relief stays above the walking space and clear of the portal.
  const botanicalStem = material(0x718d70);
  const botanicalLeaf = material(0x9ab58a);
  for (const centerX of [-3.8, 3.8]) {
    box(centerX, 2.15, 5.91, 2.4, 0.86, 0.06, plaque);
    box(centerX, 2.15, 5.86, 0.045, 0.62, 0.035, botanicalStem);
    for (let i = 0; i < 4; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const leaf = box(centerX + side * 0.22, 1.94 + i * 0.14,
        5.84, 0.42, 0.10, 0.035, botanicalLeaf);
      leaf.rotation.z = side * 0.48;
    }
  }
  // Compass rose inlays: orientation landmarks beside the garden portal.
  const compassBrass = material(0xb49a68);
  const compassDark = material(0x344951);
  for (const cx of [-3.8, 3.8]) {
    box(cx, 0.003, 4.5, 1.45, 0.006, 1.45, compassDark);
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      const radius = i % 2 === 0 ? 0.38 : 0.30;
      const ray = box(cx + Math.sin(angle) * radius, 0.008,
        4.5 + Math.cos(angle) * radius, 0.045, 0.004,
        i % 2 === 0 ? 0.58 : 0.36, compassBrass);
      ray.rotation.y = angle;
    }
    box(cx, 0.008, 3.86, 0.20, 0.004, 0.045, compassBrass);
  }
  // Entrance transom: a timber-like sunburst relief frames the garden portal.
  // Keep the relief on the solid wall, above the portal and walking space.
  const transom = material(0x344951);
  const brass = material(0xb49a68);
  box(0, 2.87, 5.88, 3.2, 0.22, 0.06, transom);
  for (let i = -3; i <= 3; i++) {
    const ray = box(i * 0.42, 2.87, 5.84, 0.22, 0.045, 0.025, brass);
    ray.rotation.z = i * 0.12;
  }
  // A paired horizon relief on the back wall gives the far end of the
  // gallery a recognizable destination, echoing the entrance's brass work.
  // All pieces are flush to the wall and above the exhibit interaction zone.
  const horizon = material(0x8faeb4);
  for (const centerX of [0, 12, 24]) {
    box(centerX, 2.65, -41.92, 2.8, 0.36, 0.06, plaque);
    box(centerX, 2.59, -41.88, 2.4, 0.035, 0.025, horizon);
    for (const side of [-1, 1]) {
      const ridge = box(centerX + side * 0.48, 2.69, -41.88,
        0.95, 0.045, 0.025, brass);
      ridge.rotation.z = -side * 0.22;
    }
  }
  // Give each learning gallery a different open clerestory silhouette.
  // The central sky aperture remains unobstructed; no new collision surfaces.
  const canopy = material(0x405b61);
  const galleryFrames = [
    { id: 'I', height: 3.10, halfX: 5.55, halfZ: 5.55, depth: 0.22, color: canopy },
    { id: 'J', height: 3.30, halfX: 5.55, halfZ: 5.55, depth: 0.32, color: material(0x58634f) },
    { id: 'K', height: 3.50, halfX: 5.55, halfZ: 5.55, depth: 0.16, color: material(0x465d75) },
    { id: 'L', height: 3.10, halfX: 5.55, halfZ: 5.55, depth: 0.22, color: canopy }
  ];
  for (const { id, height, halfX, halfZ, depth, color } of galleryFrames) {
    const room = ROOMS[id];
    for (const side of [-1, 1]) {
      box(room.x + side * halfX, height, room.z, depth, 0.20, 2 * halfZ + depth, color);
      box(room.x, height, room.z + side * halfZ, 2 * halfX - depth, 0.20, depth, color);
      // Raised frames need a visible connection to the wall below.
      if (height > 3.10) {
        for (const end of [-1, 1]) {
          box(room.x + side * halfX, (3 + height - 0.1) / 2,
            room.z + end * halfZ, depth, height - 3.1, depth, color);
        }
      }
      const revealX = halfX - depth / 2 - 0.013;
      const revealZ = halfZ - depth / 2 - 0.013;
      box(room.x + side * revealX, height, room.z, 0.025, 0.08, 2 * revealZ, brass);
      box(room.x, height, room.z + side * revealZ, 2 * revealX, 0.08, 0.025, brass);
    }
  }
  // Room I: stepped masonry cornices frame an open rectangular oculus.
  // The corbelled silhouette stays above the existing walls and doorways.
  const stoneCourt = ROOMS.I;
  const stoneCourses = [material(0x89918a), material(0xa5aaa0), material(0xc1c1ae)];
  for (let i = 0; i < stoneCourses.length; i++) {
    const half = 5.55 - i * 0.24;
    const y = 3.30 + i * 0.20;
    const depth = 0.36;
    for (const side of [-1, 1]) {
      box(stoneCourt.x + side * half, y, stoneCourt.z,
        depth, 0.20, 2 * half + depth, stoneCourses[i]);
      box(stoneCourt.x, y, stoneCourt.z + side * half,
        2 * half - depth, 0.20, depth, stoneCourses[i]);
    }
  }
  // Stone Court: four shallow masonry piers connect the raised cornice
  // to the perimeter walls. Keep them above the wall and away from doors.
  const stoneSupport = material(0x89918a);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      box(stoneCourt.x + side * 5.55, 3.10, stoneCourt.z + end * 5.55,
        0.36, 0.20, 0.36, stoneSupport);
    }
  }
  // Room J: a shallow timber barrel vault, open at both ends.
  // The ribs sit above the clerestory and leave the floor and doors unchanged.
  const vault = ROOMS.J;
  const vaultWood = material(0x79583e);
  const vaultRadius = 5.55;
  const vaultRise = 1.35;
  for (const dz of [-4.2, 0, 4.2]) {
    for (let i = 0; i < 8; i++) {
      const a = Math.PI * i / 8;
      const b = Math.PI * (i + 1) / 8;
      const ax = vaultRadius * Math.cos(a), bx = vaultRadius * Math.cos(b);
      const ay = 3.4 + vaultRise * Math.sin(a), by = 3.4 + vaultRise * Math.sin(b);
      const rib = box(vault.x + (ax + bx) / 2, (ay + by) / 2,
        vault.z + dz, Math.hypot(bx - ax, by - ay) + 0.025, 0.16, 0.18, vaultWood);
      rib.rotation.z = Math.atan2(by - ay, bx - ax);
    }
  }
  // Longitudinal purlins tie the three ribs together without a solid roof.
  for (const angle of [Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4]) {
    box(vault.x + vaultRadius * Math.cos(angle), 3.4 + vaultRise * Math.sin(angle),
      vault.z, 0.12, 0.12, 8.58, vaultWood);
  }
  // Room K: an open, asymmetrical steel roof frame contrasts with J's vault.
  const shed = ROOMS.K;
  const steel = material(0x465d75);
  const halfSpan = 5.55;
  const lowY = 3.60, highY = 5.10;
  const slope = Math.atan2(highY - lowY, 2 * halfSpan);
  for (const dz of [-4.2, 0, 4.2]) {
    box(shed.x + halfSpan, (lowY + highY) / 2, shed.z + dz,
      0.16, highY - lowY, 0.18, steel);
    const rafter = box(shed.x, (lowY + highY) / 2, shed.z + dz,
      Math.hypot(2 * halfSpan, highY - lowY), 0.16, 0.18, steel);
    rafter.rotation.z = slope;
  }
  for (const dx of [-2.775, 0, 2.775, halfSpan]) {
    const y = lowY + (highY - lowY) * (dx + halfSpan) / (2 * halfSpan);
    box(shed.x + dx, y + 0.13, shed.z, 0.12, 0.12, 8.58, steel);
  }
  // Diagonal wind bracing in the high-side steel bays makes the open
  // shed roof read as a connected structure, without closing the sky.
  for (const centerZ of [-2.1, 2.1]) {
    const rise = highY - lowY;
    const brace = box(shed.x + halfSpan, (lowY + highY) / 2,
      shed.z + centerZ, 0.09, 0.09, Math.hypot(4.2, rise), steel);
    brace.rotation.x = -Math.atan2(rise, 4.2) * (centerZ < 0 ? 1 : -1);
  }
  // Room L becomes a sheltered loggia: open the view above the solid
  // perimeter with a timber trellis, while leaving the walking area clear.
  const timber = material(0x79583e);
  const loggia = ROOMS.L;
  for (let i = -2; i <= 2; i++) {
    box(loggia.x + i * 1.8, 3.25, loggia.z - 4.15, 0.14, 0.14, 2.6, timber);
  }
  box(loggia.x, 3.25, loggia.z - 2.85, 9.2, 0.18, 0.16, timber);
  // Suspended planting troughs turn the loggia into a planted retreat.
  // Keep the entire installation above the existing wall and walking space.
  const planter = material(0x78644e);
  const soil = material(0x493d30);
  const foliage = [material(0x496e48), material(0x73945a), material(0x355b43)];
  for (const side of [-1, 1]) {
    const px = loggia.x + side * 3.6;
    const pz = loggia.z - 4.15;
    box(px, 3.48, pz, 0.48, 0.30, 2.2, planter);
    box(px, 3.64, pz, 0.40, 0.025, 2.08, soil);
    for (let i = 0; i < 5; i++) {
      const dz = pz + (i - 2) * 0.4;
      const leaf = box(px + side * 0.10, 3.79, dz,
        0.38, 0.32, 0.34, foliage[i % foliage.length]);
      leaf.rotation.z = side * (i % 2 === 0 ? 0.45 : -0.35);
    }
  }
  // Fern-like fronds spill over the inner edge of the planted loggia.
  // Their staggered heights keep the foliage readable from the floor.
  for (const side of [-1, 1]) {
    const px = loggia.x + side * 3.6;
    for (const offset of [-0.4, 0.4]) {
      const pz = loggia.z - 4.15 + offset;
      const stem = box(px - side * 0.26, 3.62, pz,
        0.025, 0.36, 0.025, botanicalStem);
      stem.rotation.z = -side * 0.65;
      for (let i = 0; i < 4; i++) {
        const dz = (i % 2 === 0 ? -1 : 1) * 0.10;
        const leaf = box(px - side * (0.18 + i * 0.075),
          3.76 - i * 0.075, pz + dz,
          0.20 - i * 0.025, 0.035, 0.18 - i * 0.025, foliage[i % foliage.length]);
        leaf.rotation.z = side * 0.45;
        leaf.rotation.y = dz > 0 ? 0.5 : -0.5;
      }
    }
  }
  // Copper suspension rods connect the troughs to the timber below.
  // Short exposed ends make the raised planters read as fixed installations.
  const copper = material(0x987653);
  for (const side of [-1, 1]) {
    for (const offset of [-0.85, 0.85]) {
      box(loggia.x + side * 3.6, 3.34, loggia.z - 4.15 + offset,
        0.065, 0.18, 0.065, copper);
    }
  }
  // Hanging vines bring the roof planting into view from inside the loggia.
  // Keep the lowest leaf above 2.5 m and the central sky aperture open.
  for (const side of [-1, 1]) {
    const px = loggia.x + side * 3.6;
    for (const offset of [-0.65, 0.65]) {
      const pz = loggia.z - 4.15 + offset;
      const vx = px - side * 0.27;
      box(vx, 3.12, pz, 0.035, 0.76, 0.035, botanicalStem);
      for (let i = 0; i < 3; i++) {
        const direction = i % 2 === 0 ? -side : side;
        const leaf = box(vx + direction * 0.10, 3.38 - i * 0.25,
          pz, 0.25, 0.12, 0.10, foliage[i]);
        leaf.rotation.z = direction * 0.48;
      }
    }
  }
  // Timber knee braces visually connect the loggia trellis to its rear frame.
  // Keep the braces above head height and outside the central sky aperture.
  for (const side of [-1, 1]) {
    const brace = box(loggia.x + side * 3.6, 3.05, loggia.z - 5.05,
      0.12, 0.12, 0.85, timber);
    brace.rotation.x = -0.55;
  }
  // Extend the planted loggia with a slatted rear screen above the wall.
  // The alternating gaps preserve views of the sky and the hanging foliage.
  for (let i = -4; i <= 4; i++) {
    box(loggia.x + i * 0.95, 3.48, loggia.z - 5.55,
      0.12, 0.56, 0.12, timber);
  }
  box(loggia.x, 3.78, loggia.z - 5.55, 8.0, 0.12, 0.16, timber);
  // Room J: tie the vault ribs to continuous timber springing beams.
  // The beams define the long axis of the hall without enclosing the sky.
  for (const side of [-1, 1]) {
    box(vault.x + side * vaultRadius, 3.40, vault.z,
      0.22, 0.20, 8.58, vaultWood);
  }
  // Room I: a radial stone inlay echoes the open oculus above.
  // Flush segments remain decorative and leave the walking surface unchanged.
  const courtInlay = material(0x9da89b);
  for (let i = 0; i < 16; i++) {
    const angle = 2 * Math.PI * i / 16;
    const radius = 4.65;
    const segment = box(stoneCourt.x + radius * Math.cos(angle), 0.003,
      stoneCourt.z + radius * Math.sin(angle), 0.055, 0.006, 0.65, courtInlay);
    segment.rotation.y = -angle;
  }
  // Rain chains connect the planted loggia to its imagined water cycle.
  // Suspended copper links stay above the walking clearance.
  for (const side of [-1, 1]) {
    const px = loggia.x + side * 4.55;
    const pz = loggia.z - 5.55;
    box(px, 3.64, pz, 0.18, 0.12, 0.18, copper);
    for (let i = 0; i < 7; i++) {
      const link = box(px, 3.50 - i * 0.12, pz,
        0.095, 0.085, 0.035, copper);
      link.rotation.y = i % 2 * Math.PI / 2;
    }
  }
  // Wind rose relief: a brass compass above the rear wall of the steel hall.
  // The radial blades suggest airflow without adding moving geometry or colliders.
  const windBacking = material(0x263746);
  const windBrass = material(0xc3a16a);
  const windBlue = material(0x79aab8);
  const windX = shed.x, windZ = shed.z - 5.55;
  box(windX, 3.28, windZ, 2.2, 0.48, 0.12, windBacking);
  for (let i = 0; i < 9; i++) {
    const blade = box(windX + (i - 4) * 0.22, 3.28, windZ + 0.075,
      0.29, 0.045, 0.025, i === 4 ? windBlue : windBrass);
    blade.rotation.z = (i - 4) * 0.13;
  }
  // Loggia rainwater collector: a shallow copper gutter below the chains,
  // with a blue enamel channel suggesting the return flow to the planters.
  // The assembly remains above the rear wall and outside the central opening.
  const gutterWater = material(0x527f8b);
  for (const side of [-1, 1]) {
    const px = loggia.x + side * 4.55;
    const pz = loggia.z - 5.55;
    box(px, 2.70, pz, 0.32, 0.08, 0.32, copper);
    box(px, 2.75, pz, 0.24, 0.025, 0.24, gutterWater);
    // Raised copper rim retains the water while leaving the ripple surface open.
    for (const edge of [-1, 1]) {
      box(px + edge * 0.14, 2.76, pz, 0.04, 0.06, 0.32, copper);
      box(px, 2.76, pz + edge * 0.14, 0.24, 0.06, 0.04, copper);
    }
    // A short return pipe follows the wall rather than crossing the room.
    box(loggia.x + side * 4.075, 2.69, pz, 0.95, 0.07, 0.07, copper);
    box(loggia.x + side * 3.6, 3.02, pz, 0.07, 0.66, 0.07, copper);
    // Feed the rear end of the planting trough from the return riser.
    box(loggia.x + side * 3.6, 3.35, pz + 0.28, 0.07, 0.07, 0.56, copper);
    box(loggia.x + side * 3.6, 3.49, pz + 0.56, 0.07, 0.28, 0.07, copper);
    box(loggia.x + side * 3.6, 3.63, pz + 0.66, 0.07, 0.07, 0.20, copper);
  }
  // Room L: angled copper rain catchers feed the chains from the trellis.
  // Keep the catchers above the rear wall, leaving the sky aperture open.
  for (const side of [-1, 1]) {
    const px = loggia.x + side * 4.55;
    const pz = loggia.z - 5.55;
    for (const edge of [-1, 1]) {
      const catcher = box(px + edge * 0.23, 3.83, pz,
        0.48, 0.055, 0.42, copper);
      catcher.rotation.z = edge * 0.24;
      box(px + edge * 0.46, 3.89, pz, 0.045, 0.09, 0.42, copper);
    }
    box(px, 3.73, pz, 0.16, 0.12, 0.16, copper);
  }
  // Moss-covered ceramic tiles make the damp rear wall of the loggia visible
  // from eye level. Keep the relief against the wall, away from the doorways.
  const dampTile = material(0x394c48);
  const moss = [material(0x526a43), material(0x657b49), material(0x40583c)];
  for (const side of [-1, 1]) {
    const px = loggia.x + side * 4.55;
    const pz = loggia.z - 5.96;
    box(px, 1.72, pz, 0.72, 1.12, 0.08, dampTile);
    for (let i = 0; i < 6; i++) {
      const patch = box(px + ((i % 3) - 1) * 0.19,
        1.38 + Math.floor(i / 3) * 0.37 + (i % 2) * 0.08,
        pz + 0.055, 0.19, 0.24, 0.035, moss[i % moss.length]);
      patch.rotation.z = (i % 2 ? 1 : -1) * 0.16;
    }
  }
  // A suspended brass mobile in the steel hall makes the wind motif spatial.
  // The lowest element is above 3 m; the roof aperture and floor stay clear.
  const mobileRod = material(0x987653);
  for (const side of [-1, 1]) {
    const mx = shed.x + side * 2.775;
    const my = lowY + (highY - lowY) * (side * 2.775 + halfSpan) / (2 * halfSpan);
    box(mx, my - 0.28, shed.z + 2.1, 0.035, 0.56, 0.035, mobileRod);
    const armY = my - 0.58;
    box(mx, armY, shed.z + 2.1, 0.95, 0.035, 0.035, mobileRod);
    for (const end of [-1, 1]) {
      const px = mx + end * 0.43;
      box(px, armY - 0.10, shed.z + 2.1, 0.025, 0.20, 0.025, mobileRod);
      const vane = box(px, armY - 0.24, shed.z + 2.1,
        0.30, 0.18, 0.035, end === side ? windBlue : windBrass);
      vane.rotation.y = end * Math.PI / 5;
    }
  }
  // Steel hall: a high-level louvered wind screen makes the prevailing
  // airflow legible from below. The blades are attached to two rails and
  // leave the central roof opening, doorway and floor unobstructed.
  const screenX = shed.x + halfSpan - 0.12;
  for (const y of [3.82, 4.82]) {
    box(screenX, y, shed.z, 0.10, 0.10, 8.4, steel);
  }
  for (let i = -5; i <= 5; i++) {
    const blade = box(screenX, 4.32, shed.z + i * 0.72,
      0.045, 0.94, 0.34, i % 3 === 0 ? windBrass : steel);
    blade.rotation.y = Math.PI / 5;
  }
  // End brackets connect the screen rails to the existing roof columns.
  for (const dz of [-4.2, 4.2]) {
    for (const y of [3.82, 4.82]) {
      box(shed.x + halfSpan - 0.06, y, shed.z + dz,
        0.22, 0.12, 0.16, steel);
    }
  }
  // Room J: a timber-and-brass acoustic canopy, inspired by instrument ribs.
  // Small suspended resonator blocks follow the vault crown, above head height.
  const resonatorWood = material(0x9c7048);
  for (let i = -3; i <= 3; i++) {
    const dx = i * 0.72;
    const roofY = 3.4 + vaultRise * Math.sqrt(1 - (dx / vaultRadius) ** 2);
    const length = 0.24 + (3 - Math.abs(i)) * 0.10;
    const bottom = roofY - 0.22 - length;
    box(vault.x + dx, roofY - 0.11, vault.z, 0.025, 0.22, 0.025, brass);
    box(vault.x + dx, bottom + length / 2, vault.z,
      0.24, length, 0.30, resonatorWood);
    box(vault.x + dx, bottom + 0.04, vault.z, 0.25, 0.08, 0.31, brass);
  }
  // Stone Court: alternating radial joints turn the isolated floor marks
  // into a continuous annular pavement, echoing the stepped roof above.
  // Keep the ring flush and outside the central exhibit area.
  const courtPaving = material(0x788980);
  for (let i = 0; i < 16; i++) {
    const angle = 2 * Math.PI * (i + 0.5) / 16;
    const radius = 4.65;
    const paving = box(stoneCourt.x + radius * Math.cos(angle), 0.002,
      stoneCourt.z + radius * Math.sin(angle), 0.24, 0.004,
      2 * radius * Math.tan(Math.PI / 16) - 0.12, courtPaving);
    paving.rotation.y = -angle;
  }
  // Stone Court: a second, broken ring forms a compass-like pavement.
  // Four gaps align with the cardinal routes; no raised geometry or colliders.
  for (let i = 0; i < 16; i++) {
    if (i % 4 === 0) continue;
    const angle = 2 * Math.PI * i / 16;
    const radius = 4.18;
    const joint = box(stoneCourt.x + radius * Math.cos(angle), 0.003,
      stoneCourt.z + radius * Math.sin(angle), 0.10, 0.006, 0.42,
      i % 4 === 2 ? brass : courtInlay);
    joint.rotation.y = -angle;
  }
  // Room J: diagonal timber ties connect the vault ribs to the springing beams.
  // The short braces remain above the walls and clear of the suspended resonators.
  for (const side of [-1, 1]) {
    for (const dz of [-4.2, 4.2]) {
      const tie = box(vault.x + side * (vaultRadius - 0.38), 3.65,
        vault.z + dz, Math.hypot(0.76, 0.50), 0.12, 0.14, vaultWood);
      tie.rotation.z = -side * Math.atan2(0.50, 0.76);
    }
  }
  // Steel hall: paired diagonal ties in the low-side roof bays complete
  // the wind-bracing motif without adding floor obstacles.
  for (const centerZ of [-2.1, 2.1]) {
    const rise = 0.55;
    const tie = box(shed.x - halfSpan + 0.65, lowY + 0.25,
      shed.z + centerZ, 0.075, 0.075, Math.hypot(4.2, rise), steel);
    tie.rotation.x = Math.atan2(rise, 4.2) * (centerZ < 0 ? 1 : -1);
  }
  // A ceramic water-level gauge completes the loggia's rainwater story.
  // Mounted beside each collector, it remains above the walking clearance.
  for (const side of [-1, 1]) {
    const px = loggia.x + side * 4.95;
    const pz = loggia.z - 5.90;
    box(px, 2.72, pz, 0.20, 0.42, 0.055, dampTile);
    box(px, 2.65, pz + 0.04, 0.065, 0.22, 0.025, gutterWater);
    for (let i = 0; i < 4; i++) {
      box(px + 0.065, 2.58 + i * 0.09, pz + 0.04,
        0.045, 0.012, 0.025, brass);
    }
  }
  // Room J: a suspended acoustic reflector connects the resonator array
  // to the outer ribs, leaving the central crown and walking space open.
  for (const side of [-1, 1]) {
    for (const dz of [-2.1, 2.1]) {
      const dx = side * 3.6;
      const roofY = 3.4 + vaultRise * Math.sqrt(1 - (dx / vaultRadius) ** 2);
      box(vault.x + dx, roofY - 0.12, vault.z + dz,
        0.045, 0.24, 0.045, brass);
      const reflector = box(vault.x + dx, roofY - 0.30, vault.z + dz,
        0.72, 0.08, 1.10, resonatorWood);
      reflector.rotation.z = -side * 0.28;
    }
  }
  // Stone Court: a meridian inlay connects the oculus motif to the east wall.
  // Graduated marks suggest a solar observatory without claiming a live sundial.
  for (let i = -4; i <= 4; i++) {
    const length = i % 4 === 0 ? 0.38 : 0.19;
    box(stoneCourt.x + 5.35, 0.003, stoneCourt.z + i * 0.38,
      length, 0.006, 0.035, courtInlay);
  }
  box(stoneCourt.x + 5.35, 0.003, stoneCourt.z,
    0.035, 0.006, 3.15, brass);
  // A woven timber shade at the rear of the loggia links the rain garden
  // to its architecture. Open diamond cells admit sky and keep the roof light.
  for (let i = -3; i <= 3; i++) {
    for (const side of [-1, 1]) {
      const lattice = box(loggia.x + i * 0.95 + side * 0.2375, 3.48,
        loggia.z - 5.45, Math.hypot(0.475, 0.48), 0.055, 0.055, timber);
      lattice.rotation.z = side * Math.atan2(0.48, 0.475);
    }
  }
  // The stone court's open oculus is framed by a suspended armillary
  // silhouette: three concentric polygonal rings in the upper air.
  // Keep the centre open and the lowest point above the walking space.
  const armillary = material(0xb49a68);
  for (const [radius, tilt] of [[1.12, 0], [0.88, Math.PI / 3], [0.64, -Math.PI / 3]]) {
    const segments = 16;
    for (let i = 0; i < segments; i++) {
      const a = 2 * Math.PI * i / segments;
      const b = 2 * Math.PI * (i + 1) / segments;
      const ax = radius * Math.cos(a), bx = radius * Math.cos(b);
      const ay = radius * Math.sin(a) * Math.sin(tilt);
      const by = radius * Math.sin(b) * Math.sin(tilt);
      const az = radius * Math.sin(a) * Math.cos(tilt);
      const bz = radius * Math.sin(b) * Math.cos(tilt);
      const length = Math.hypot(bx - ax, by - ay, bz - az);
      const arc = box(stoneCourt.x + (ax + bx) / 2, 4.05 + (ay + by) / 2,
        stoneCourt.z + (az + bz) / 2, length + 0.012, 0.035, 0.035, armillary);
      arc.rotation.order = 'YXZ';
      arc.rotation.y = -Math.atan2(bz - az, bx - ax);
      arc.rotation.z = Math.atan2(by - ay, Math.hypot(bx - ax, bz - az));
    }
  }
  // A slender crossbeam supports the sculpture from the upper cornice.
  box(stoneCourt.x, 3.82, stoneCourt.z, 10.1, 0.055, 0.055, armillary);
  box(stoneCourt.x, 3.94, stoneCourt.z, 0.045, 0.24, 0.045, armillary);
  // Gallery A: a geometric ceiling frieze points from the entrance toward
  // the first north doorway. It is a static, non-colliding wayfinding feature.
  const wayfinding = material(0x8ab8c1);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const chevron = box(side * 0.36, 2.88, -4.65 + i * 0.42,
        0.82, 0.055, 0.065, wayfinding);
      chevron.rotation.y = -side * Math.PI / 6;
    }
  }
  // Room J: longitudinal suspension rails connect the acoustic reflectors
  // to the vault ribs instead of leaving their hangers floating in the air.
  for (const side of [-1, 1]) {
    const dx = side * 3.6;
    const roofY = 3.4 + vaultRise * Math.sqrt(1 - (dx / vaultRadius) ** 2);
    box(vault.x + dx, roofY, vault.z, 0.10, 0.12, 8.58, vaultWood);
  }
  // Steel hall: folded sheet-metal wind scoops connect the low roof edge
  // to the airflow theme. Their open mouths face the central sky aperture.
  for (const dz of [-3.15, -1.05, 1.05, 3.15]) {
    const sx = shed.x - halfSpan + 0.32;
    box(sx, lowY + 0.12, shed.z + dz, 0.72, 0.10, 0.10, steel);
    const scoop = box(sx + 0.35, lowY + 0.37, shed.z + dz,
      0.82, 0.055, 0.68, windBlue);
    scoop.rotation.z = 0.48;
    for (const edge of [-1, 1]) {
      const rim = box(sx + 0.35, lowY + 0.40, shed.z + dz + edge * 0.32,
        0.82, 0.07, 0.045, steel);
      rim.rotation.z = 0.48;
    }
  }
  return { partitions, cameraCutaways };
}
