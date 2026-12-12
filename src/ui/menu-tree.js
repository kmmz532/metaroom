// host.menu（グループ名 → 項目）と host.settings に登録した項目を、表示する順に並べる。
//
// メニューの項目は radial-menu の項目と同じ形に、次を加えたもの。関数を登録すると、開くたびに呼んで項目（か配列）を得る
//   order: 並び順（小さいほど先。既定 50）/ visible(): 省略可。false なら出さない
//   menu: 子の階層のグループ名。そのグループに登録した項目を children に並べる（children() の結果の後ろ）
const byOrder = (a, b) => (a.order ?? 50) - (b.order ?? 50);

export function menuItems(menu, group) {
  return menu
    .list(group)
    .flatMap((entry) => (typeof entry === 'function' ? entry() : entry) ?? [])
    .filter((item) => item.visible?.() !== false)
    .sort(byOrder)
    .map((item) => {
      if (!item.menu) return item;
      const own = item.children;
      return { ...item, children: () => [...(own?.() ?? []), ...menuItems(menu, item.menu)] };
    });
}

// 最上位の階層。プラグインはフック menu:items でも項目を変えられる
export function menuRoot(menu, { label = 'Menu', group = 'root', hooks } = {}) {
  return {
    label,
    children: () => {
      const items = menuItems(menu, group);
      return hooks ? hooks.applyFilters('menu:items', items) : items;
    }
  };
}

// 設定画面の節を order の順に並べる
export const settingSections = (settings) => [...settings.list()].sort(byOrder);
