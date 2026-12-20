// Stable extra search slot for the original gallery exhibit, independent of
// the three existing key/supply slots. Annex rooms use a different furnishing.
export const DISPLAY_POT_SLOT = 3;
export const hasDisplayPot = (plan, annex) => plan?.name === 'gallery' && !annex;
export const DISPLAY_POT_PROFILE = [[0, 0], [.115, 0], [.124, .016], [.205, .200], [.212, .290], [.160, .400], [.110, .430], [.108, .462], [.128, .480], [.112, .480], [.090, .440], [0, .420]];
