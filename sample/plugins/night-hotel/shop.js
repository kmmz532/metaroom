// The coins found in drawers, the goods they buy, and the items a member can carry.
// Independent of the DOM and three.js.
import { SHOP_GOODS, shopStock } from '../../rooms/night-hotel/room-plan.js';

// The letter of each item in a member's inventory string.
export const ITEM_CODES = Object.freeze({ lockpick: 'P', lighter: 'L', watch: 'W', salt: 'S' });
const SINGLE = ['L', 'W'];
export const INVENTORY_CAPACITY = 5;
export const validInventory = (value) => typeof value === 'string' && /^F[PLWS]{0,4}$/.test(value) &&
  SINGLE.every((code) => value.split(code).length <= 2);
export const canCarry = (bag, kind) => {
  const code = ITEM_CODES[kind];
  return Boolean(code) && bag.length < INVENTORY_CAPACITY && !(SINGLE.includes(code) && bag.includes(code));
};

export const PRICES = Object.freeze({ battery: 40, lockpick: 60, lighter: 60, glowstick: 30, watch: 100, salt: 200, bandage: 50 });
// Consumed on the spot, so everyone may buy them. The others are one of a kind per shop.
export const RESTOCKED = Object.freeze(['battery', 'glowstick', 'bandage']);
export const MAX_COINS = 9999;
// A run resumed from a checkpoint has passed the drawers before it.
export const startCoins = (start) => (start > 1 ? 80 : 0);

// Bandages are useless where hearts do not exist.
export const shopGoods = (seed, room, hearts) => shopStock(seed, room).map((kind, index) => ({ kind, index, price: PRICES[kind] }))
  .filter(({ kind }) => kind !== 'bandage' || hearts);
const soldBit = (room, index) => SHOP_GOODS.rooms.indexOf(room) * SHOP_GOODS.slots + index;
export const SOLD_LIMIT = 2 ** (SHOP_GOODS.rooms.length * SHOP_GOODS.slots);
export const isSold = (sold, room, index) => Math.floor(sold / 2 ** soldBit(room, index)) % 2 === 1;
export const markSold = (sold, room, index) => (isSold(sold, room, index) ? sold : sold + 2 ** soldBit(room, index));

// What a drawer holds besides the keys and items of the room plan.
export function drawerCoins(seed, room, index) {
  let hash = Math.imul(seed ^ Math.imul(room, 0x9e3779b9) ^ Math.imul(index + 1, 0x632be5ab), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  const roll = ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
  return roll < 0.2 ? 10 : roll < 0.36 ? 15 : roll < 0.45 ? 25 : roll < 0.48 ? 50 : 0;
}
