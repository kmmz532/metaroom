import { element, slotGrid } from './api/views.js';
import { canCarry, isSold, shopGoods } from './shop.js';
import { heartsOf, inventoryOf, rulesFor, difficultyOf } from './game.js';

// Why a member cannot buy an item, as a text key. null: it can be bought.
// full: the kinds whose effect would be lost, as only the member's own screen knows them.
export function refusal(s, id, room, { kind, index, price }, full = []) {
  if (isSold(s.sold, room, index)) return 'hotel.shop.sold';
  if (full.includes(kind) || kind === 'bandage' && heartsOf(s, id) >= rulesFor(difficultyOf(s)).hearts) return 'hotel.shop.needless';
  if (!['battery', 'glowstick', 'bandage'].includes(kind) && !canCarry(inventoryOf(s, id), kind)) return 'hotel.shop.full';
  return s.coins < price ? 'hotel.shop.short' : null;
}

export function shopView({ s, id, room, full, images, t, buy }) {
  const grid = slotGrid(shopGoods(s.seed, room, rulesFor(difficultyOf(s)).hearts > 0).map((item) => {
    const reason = refusal(s, id, room, item, full);
    return { title: t('hotel.' + item.kind), note: reason ? t(reason) : t('hotel.shop.price', { count: item.price }), disabled: Boolean(reason),
      image: images[item.kind], detail: t('hotel.shop.about.' + item.kind), run: () => buy(item.index) };
  }));
  grid.classList.add('hotel-shop-goods');
  return element('div', { className: 'night-hotel-terminal hotel-shop', children: [
    element('p', { className: 'hotel-shop-purse', text: t(s.party.length > 1 ? 'hotel.shop.purseTeam' : 'hotel.shop.purse', { count: s.coins }) }), grid
  ] });
}
