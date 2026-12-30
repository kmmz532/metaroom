// ほかのサーバー（別の URL の metaroom）へ移るプラグイン。出入口に近づいて操作するか、auto なら入っただけで移る。
// 移る先の URL には、着いた場所（spawn）と出発したページ（from）を付ける。着いた側は arrive で受け取る。
//
// options
//   links: 出入口の配列（後から add でも追加できる）。各要素は次のとおり
//     id: 一意の名前 / url: 移る先の URL / spawn: 省略可。移る先で着く場所の名前
//     room: 省略可。この部屋にいる間だけ使う / anchor: 近づく位置（three.js のオブジェクトか { x, z }）
//     rise: 省略可。使える高さの差（m）。上や下の階から使えないようにする（anchor に y が必要）
//     reach: 使える距離（既定 0.62 m）/ name・verb: 操作の案内の文言（文字列か、文字列を返す関数）
//     auto: true にすると、reach の中に入っただけで使う / confirm: false にすると、確認のダイアログを出さない
//     carry: true にすると、設定と標準アバターを引き継ぐ（src/carry.js）。新しいタブで開くときは、ファイルのアバターも渡す
//     newTab: true にすると、confirm: false のときに新しいタブで開く（確認のダイアログでは、利用者が選ぶ）
//   player: { group } / currentRoom(): 省略可。今いる部屋（既定は portal プラグインの部屋）
//   from: 省略可。出発したページとして送る URL（既定は今のページ。クエリは除く）
//   arrive({ spawn, from }): 省略可。spawn か from を付けて開かれたとき、最初の更新の前に呼ぶ（プレイヤーを着いた場所に置くなど）
//   navigate(url): 省略可。移る処理（既定は location.assign）
//   openTab(url): 省略可。新しいタブで開く処理。開いたウィンドウを返す（既定は window.open）
//
// フック: 判定 world-link:leave（出入口）、書き換え world-link:url（URL オブジェクト, 出入口）で送る値を足せる、
//         通知 world-link:leave（{ link, url }）・world-link:arrive（{ spawn, from }）
import { carryHash, offerLater } from '../../carry.js';
import en_us from './lang/en_us.json' with { type: 'json' };
import ja_jp from './lang/ja_jp.json' with { type: 'json' };

import { linkUrl, PARAMS, readArrival } from './link-url.js';

export const lang = { ja_jp, en_us };
export { linkUrl, PARAMS, readArrival };

const call = (value) => (typeof value === 'function' ? value() : value);

export default function worldLink({
  links = [],
  player: { group: player },
  currentRoom,
  from,
  arrive,
  navigate = (url) => window.location.assign(url),
  // 開いた先へ postMessage で値を渡すため、noopener を付けない（受け取った側で opener を外す）
  openTab = (url) => window.open(url, '_blank')
}) {
  return {
    id: 'world-link',
    lang,
    hooks: ['world-link:arrive', 'world-link:leave', 'world-link:url'],
    setup(context) {
      const { t, hooks } = context;
      links = [...links];
      // portal プラグインもなければ、部屋を問わず使う
      const portalRoom = () => context.plugin('portal', { optional: true })?.room();
      const room = () => (currentRoom ? currentRoom() : portalRoom());
      const point = player.position.clone();
      const anchorOf = (link) => (link.anchor.getWorldPosition ? link.anchor.getWorldPosition(point) : link.anchor);
      const inReach = (link) => {
        if (link.room && room() !== undefined && link.room !== room()) return false;
        const { x, y, z } = anchorOf(link), at = player.position;
        if (link.rise !== undefined && Math.abs(y - at.y) > link.rise) return false;
        return Math.hypot(x - at.x, z - at.z) <= (link.reach ?? 0.62);
      };
      let leaving = false;
      // 戻るボタンでこのページに戻ったとき（bfcache）は、また使えるようにする
      const reset = (e) => {
        if (e.persisted) leaving = false;
      };
      window.addEventListener('pageshow', reset);
      context.onDispose(() => window.removeEventListener('pageshow', reset));

      function go(link, newTab = false) {
        const here = new URL(window.location.href);
        here.search = '';
        here.hash = '';
        const url = hooks.applyFilters('world-link:url', linkUrl(link, { from: from ?? here.href, base: here }), link);
        if (link.carry) url.hash = carryHash({ channel: newTab });
        hooks.emit('world-link:leave', { link, url, newTab });
        if (!newTab) {
          leaving = true;
          navigate(url.href);
          return;
        }
        const opened = openTab(url.href);
        if (link.carry && opened) offerLater(opened, url.origin);
      }
      function use(id) {
        const link = links.find((candidate) => candidate.id === id);
        if (!link || leaving || !hooks.check('world-link:leave', link)) return false;
        if (link.confirm === false) {
          go(link, link.newTab === true);
          return true;
        }
        const button = (text, className, newTab) => {
          const element = Object.assign(document.createElement('button'), { type: 'button', className, textContent: text });
          element.addEventListener('click', () => {
            context.ui.dialog.closeDialog();
            go(link, newTab);
          });
          return element;
        };
        const buttons = document.createDocumentFragment();
        buttons.append(button(t('worldLink.newTab'), 'btn', true), button(t('worldLink.go'), 'btn btn-blue', false));
        const body = Object.assign(document.createElement('p'), {
          textContent: t('worldLink.confirm', { name: call(link.name) ?? link.url })
        });
        if (link.carry) body.append(document.createElement('br'), t('worldLink.carry'));
        return context.ui.dialog.openDialog('world-link', t('worldLink.title'), body, buttons);
      }

      // 着いたときは、最初の更新の前に着いた場所へ置き、URL から付けた値を外す
      const arrival = readArrival(window.location.search);
      if (arrival) {
        hooks.on(
          'player:before-update',
          () => {
            arrive?.(arrival);
            hooks.emit('world-link:arrive', arrival);
            const url = new URL(window.location.href);
            for (const key of Object.values(PARAMS)) url.searchParams.delete(key);
            window.history.replaceState(window.history.state, '', url.href);
          },
          { once: true }
        );
      }

      // auto の出入口は、届く距離に入ったら使う（出るまで同じ出入口は使わない）
      let inside = new Set();
      hooks.on('player:before-update', () => {
        const now = new Set(links.filter((link) => call(link.auto) && inReach(link)).map((link) => link.id));
        for (const id of now) if (!inside.has(id)) use(id);
        inside = now;
      }, { active: () => false });
      context.register('interactable', 'world-link', {
        stage: 'first',
        action: () => {
          const near = links.find((link) => !call(link.auto) && inReach(link));
          if (!near) return null;
          return {
            target: near.anchor,
            reach: near.reach ?? 0.62,
            verb: call(near.verb) ?? t('worldLink.verb'),
            name: call(near.name) ?? near.url,
            run: () => use(near.id)
          };
        }
      });
      // 出入口を追加する。取り消す関数を返す
      function add(link) {
        links.push(link);
        return () => {
          links = links.filter((other) => other !== link);
        };
      }
      return { add, list: () => [...links], use, arrival: () => arrival };
    }
  };
}
