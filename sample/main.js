// metaroom のサンプルの部屋。metaroom の部品だけで、歩ける部屋とプラグインを組み立てる
import 'metaroom/ui/style.css';
import './style.css';
import { createPlayer, createMetaroom } from 'metaroom';
import * as THREE from 'three';
import help from './plugins/help/index.js';
import { createLobby } from './rooms/lobby/index.js';
import { GARDEN, HOTEL_SITE, createGarden } from './rooms/garden/index.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';
import { AVATAR_FILE_ACCEPT } from 'metaroom/avatar/avatar-loader.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { bindFileDrop, bindFileInputs } from 'metaroom/ui/file-drop.js';
import aiCompanion, { lang as aiCompanionLang } from './plugins/ai-companion/index.js';
import avatarCustomize, { lang as avatarCustomizeLang } from 'metaroom/plugins/avatar-customize';
import chat, { lang as chatLang } from 'metaroom/plugins/chat';
import emotes, { lang as emoteLang } from 'metaroom/plugins/emotes';
import emoteCustomize, { lang as emoteCustomizeLang } from 'metaroom/plugins/emote-customize';
import expressionCustomize, { lang as expressionCustomizeLang } from 'metaroom/plugins/expression-customize';
import multiplayer, { lang as multiplayerLang } from 'metaroom/plugins/multiplayer';
import surprised from './plugins/surprised/index.js';
import { startSamplePwa } from './pwa.js';
import assets, { shaders } from 'virtual:metaroom-assets';
import avatars from 'virtual:metaroom-avatars';
import audio from 'metaroom/plugins/audio';
import screen from 'metaroom/plugins/screen';
import paint, { lang as paintLang } from 'metaroom/plugins/paint';
import spatialPen from 'metaroom/plugins/spatial-pen';
import ball from 'metaroom/plugins/ball';
import mirror from 'metaroom/plugins/mirror';
import portal from 'metaroom/plugins/portal';
import portalGate from './plugins/portal-gate/index.js';
import shaderStyles from 'metaroom/plugins/shaders';
import worldLink, { lang as worldLinkLang } from 'metaroom/plugins/world-link';
import nightHotel, { lang as hotelLang } from './plugins/night-hotel/index.js';

// ---- 土台（言語・プラグインのホスト・描画・画面の枠・通知・ダイアログ・キー操作・設定画面。metaroom の createMetaroom） ----
const app = createMetaroom({
  title: 'metaroom sample',
  assets,
  shaders,
  lang: [
    { ja_jp, en_us },
    chatLang,
    emoteLang,
    emoteCustomizeLang,
    expressionCustomizeLang,
    avatarCustomizeLang,
    multiplayerLang,
    worldLinkLang,
    aiCompanionLang,
    hotelLang,
    paintLang
  ],
  background: 0x1f2937,
  keys: { load: () => loadPref('sample:keys', {}), save: (value) => savePref('sample:keys', value) }
});
const { t, frame, scene, host, hooks, dialog, showToast } = app;
const settings = app.settings;
app.hooks.filter('settings:quality', items => [...items, {
  type: 'select', label: '水面の描画品質（再読み込み後に反映）',
  options: { auto: '自動', low: '低', high: '高' },
  value: () => localStorage.getItem('sample:water-quality') ?? 'auto',
  set: value => { if (['auto', 'low', 'high'].includes(value)) localStorage.setItem('sample:water-quality', value); }
}]);
const menu = app.menu;
host.use(help({frame}));
frame.toolbar.append(document.getElementById('toolbar-items').content.cloneNode(true));
frame.addButton({ area: 'toolbarEnd', id: 'btn-settings', icon: 'gear', label: t('sample.menu.settings') });
frame.addButton({ area: 'toolbarEnd', id: 'btn-help', label: t('sample.bar.help'), onClick: () => frame.toggleHelp() });
frame.addButton({ area: 'action', id: 'btn-action', className: 'hidden' });
frame.addButton({ area: 'action', id: 'btn-sit-sub', className: 'hidden' });
frame.addButton({ area: 'view', id: 'btn-action-menu', label: t('sample.menu.title'), shortcut: 'menu' });
frame.addButton({ area: 'view', id: 'btn-photo', label: t('sample.bar.photo'), shortcut: 'photo' });
frame.addButton({ area: 'view', id: 'btn-view' });
for (const element of document.querySelectorAll('[data-t]')) element.textContent = t(element.dataset.t);
for (const element of document.querySelectorAll('[data-t-placeholder]'))
  element.placeholder = t(element.dataset.tPlaceholder);

// ---- 描画 ----
const samplePwa=import.meta.env.PROD?startSamplePwa({onUpdate:()=>showToast(t('sample.update.available'))}):null;
// 天井からの光は、影を付ける見た目（shaders プラグイン）のときだけ点ける
const ceilingLight = new THREE.DirectionalLight(0xffffff, 0);
ceilingLight.userData.shadowIntensity = 1;
scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 1.2), ceilingLight);

// ---- 部屋（幅 8 m × 奥行き 8 m、天井 2.8 m） ----
// 部屋と庭は別のエリア。それぞれのグループに入れ、今いるエリアだけを表示する
const roomGroup = new THREE.Group();
const gardenGroup = new THREE.Group();
scene.add(roomGroup, gardenGroup);
const HALF = 4;
const CEILING = 2.8;
const { colliders, seats } = createLobby(roomGroup, HALF, CEILING);

// ---- 庭（部屋から離れた場所にある、もう1つのエリア。幅 48 m × 奥行き 48 m） ----
const garden = createGarden(gardenGroup);
hooks.on('frame', garden.update);
host.use(screen());
const gardenScreens = host.plugins.get('screen');
gardenScreens.add('garden-stage', { mesh: garden.screen, size: [7.2, 2.4] });
host.use(paint({
  id: 'garden-paint',
  texture: garden.boardTexture,
  storageKey: 'sample:garden-board',
  sharedKey: 'garden.board',
  openDialog: (...args) => dialog.openDialog(...args),
  onDialogClose: (fn) => dialog.onDialogClose(fn),
  showToast
}));
const gardenVideo = document.createElement('video');
gardenVideo.playsInline = true;
gardenVideo.crossOrigin = 'anonymous';
host.registries.register('interactable', 'garden-equipment', { action: () => [
  {
    target: { x: GARDEN.x - 16, z: GARDEN.z + 5.5 },
    name: 'ホワイトボード',
    verb: '描く',
    reach: 2,
    label: 'Garden: Whiteboard',
    visible: () => host.plugins.get('portal')?.area() === 'garden',
    dialog: true,
    run: () => host.plugins.get('garden-paint').open()
  },
  {
    target: { x: GARDEN.x + 8.5, z: GARDEN.z + 16.5 },
    name: 'ステージスクリーン',
    verb: '動画再生',
    reach: 2.5,
    label: 'Garden: Video',
    visible: () => host.plugins.get('portal')?.area() === 'garden',
    dialog: true,
    run: () => {
      const panel = document.createElement('div');
      const url = document.createElement('input');
      url.type = 'url';
      url.placeholder = 'YouTube URL / https://example.org/video.mp4';
      const play = document.createElement('button');
      play.textContent = '再生';
      play.onclick = async () => {
        try {
          const source = new URL(url.value);
          if (source.protocol !== 'https:' || source.username || source.password) throw new Error('HTTPS URL required');
          const hostname = source.hostname.toLowerCase();
          const youtube = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be', 'www.youtube-nocookie.com'].includes(hostname);
          if (youtube) {
            const id = hostname === 'youtu.be' ? source.pathname.split('/')[1] : source.pathname === '/watch' ? source.searchParams.get('v') : /^\/(embed|shorts|live)\//.test(source.pathname) ? source.pathname.split('/')[2] : null;
            if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) throw new Error('Invalid YouTube video ID');
            gardenVideo.pause();
            gardenVideo.removeAttribute('src');
            gardenVideo.load();
            const frame = document.createElement('iframe');
            frame.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&playsinline=1';
            frame.title = 'YouTube';
            frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
            frame.referrerPolicy = 'strict-origin-when-cross-origin';
            Object.assign(frame.style, { width: '100%', height: '100%', border: '0' });
            gardenScreens.showElement('garden-stage', frame);
            return;
          }
          gardenVideo.src = source.href;
          gardenScreens.showVideo('garden-stage', gardenVideo);
          await gardenVideo.play();
        } catch {
          showToast('動画を再生できない');
        }
      };
      const stop = document.createElement('button');
      stop.textContent = '停止';
      stop.onclick = () => {
        gardenVideo.pause();
        gardenVideo.removeAttribute('src');
        gardenVideo.load();
        gardenScreens.clear('garden-stage');
      };
      panel.append(url, play, stop);
      dialog.openDialog('garden-video', '動画プレーヤー', panel);
    }
  }
].filter(item => gardenGroup.visible && (item.visible?.() ?? true)) });
hooks.on('frame', () => {
  if (!gardenGroup.visible) {
    if (!gardenVideo.paused) gardenVideo.pause();
    if (gardenScreens.get('garden-stage')?.element) gardenScreens.clear('garden-stage');
  }
});

// ---- エリア（歩ける空間。createPlayer が今いるエリアの範囲にプレイヤーとカメラを収める） ----
host.registries.register('area', 'room', {
  bounds: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF },
  group: roomGroup,
  camera: { bounds: { minX: -HALF, maxX: HALF, minZ: -HALF - 0.65, maxZ: HALF } },
  colliders: () => colliders,
  supports: () => colliders.filter((box) => box.topY !== undefined)
});
host.registries.register('area', 'garden', {
  group: gardenGroup,
  bounds: {
    minX: GARDEN.x - GARDEN.half,
    maxX: GARDEN.x + GARDEN.half,
    minZ: GARDEN.z - GARDEN.north,
    maxZ: GARDEN.z + GARDEN.half
  },
  colliders: () => garden.colliders
});

// ---- ポータル（portal プラグイン。入ると、もう一方のエリアのポータルの前へ移る） ----
const gates = [
  { id: 'to-garden', areas: ['room', 'garden'], at: [-2.5, -HALF + 0.3], rotation: 0, color: 0x38bdf8 },
  {
    id: 'to-room',
    areas: ['garden', 'room'],
    at: [GARDEN.x, GARDEN.z + GARDEN.half - 0.5],
    rotation: Math.PI,
    color: 0xf472b6
  }
];
host.use(portalGate());
for (const def of gates) {
  def.gate = host.plugins.get('portal-gate').create({ color: def.color });
  def.gate.position.set(def.at[0], 0, def.at[1]);
  def.gate.rotation.y = def.rotation;
  (def.areas[0] === 'room' ? roomGroup : gardenGroup).add(def.gate);
}
// 移った先は、向こうのポータルの 1.2 m 手前で、ポータルに背を向ける
const exitOf = (id) => {
  const { at, rotation } = gates.find((g) => g.id === id);
  return { x: at[0] + Math.sin(rotation) * 1.2, z: at[1] + Math.cos(rotation) * 1.2, facing: rotation };
};
// ---- エモート（emotes プラグイン。メニューから選ぶ） ----
host.use(emotes());
// 自分と参加者の足音（audio プラグイン）
host.use(audio({ volumeKey: 'sample:volume', effects: { 'audio/ball-bounce': { url: 'data:audio/wav;base64,UklGRuQSAABXQVZFZm10IBAAAAABAAEAgD4AAAB9AAACABAAZGF0YcASAAAAANEElglJDuUSZBfBG/cfAiTcJ4Ir7y4gMhE1vzcnOkc8HT6nP+RA0kFyQsNCxEJ3Qt1B9kDEP0k+hzyAOjg4sjXwMvYvySxsKeMlMyJgHm8aZRZGEhcO3gmeBV4BIv3u+Mj0tPC37NToEuVy4frdrtqP16PU69FrzyXNG8tPycPHecZwxavEKcTqw+/DN8TBxI3Fmcbjx2nJK8skzVPPttFI1AfX8Nn/3DHggePs5m/qBO6p8Vn1D/nJ/IEAMwTdB3kLBA96EtgVGhk9HD0fGCLKJFEnqynVK80tki8hMXoynDOFNDU1qzXnNes1tDVGNZ80wTOuMmcx7S9DLmosZSo2KN8lZCPHIAseMxtCGDwVJBL8DskLjghOBQ0Czv6U+2P4PvUn8iTvNexe6aPmBOSG4Svf89zj2vvYPder1UbUENMI0jHRitAU0M/PvM/ZzybQpNBQ0SvSMtNm1MPVSdf22MjavdzS3gbhVuPA5UHo1up87TLw9PLA9ZL4aPs+/hMB4wOsBmsJHQy/DlARzRMzFoAYsxrIHL8eliBKItsjRyWNJqwnoyhyKRgqlCrmKg8rDivjKpAqFCpwKaUotCefJmYlCySPIvQgPB9oHXobdRlaFywV7BKdEEIO3AtuCfoGggQKApL/Hv2w+kr47/Wf817xLu8Q7QfrE+k453blzuNE4tbgiN9Z3krdXdyT2+vaZtoE2sbZq9mz2d/ZLtqf2jHb5du43KvdvN7q3zThmOIV5KrlVecT6eXqx+y57rfwwfLU9O/2D/kz+1n9fv+hAcAD2AXpB/AJ7AvbDboPihFHE/IUhxYGGG4Zvhr1GxEdEh73HsAfayD5IGohvCHwIQYi/iHZIZUhNSG4IB8gax+cHrMdshyYG2kaIxnJF10W3xRQE7MRCBBSDpEMyAr3CCEHSAVsA48BtP/b/Qb8N/pv+K/2+vRR87TxJvCn7jnt3OuT6l3pPOgx5zzmXuWX5OnjVOPX4nTiKuL54ePh5eEB4jbihOLq4mjj/uOq5GzlQ+Yv5y/oQell6pnr3ewv7o/v+vBw8u/zd/UF95n4MfrM+2n9Bf+gADkCzgNeBecGaQjiCVELtgwODlgPlRDDEeAS7RPoFNEVpxZqFxkYsxg4GakZBBpJGnkakxqYGocaYRolGtUZcRn4GGwYzRccF1kWhRWhFK0TqxKbEX8QVg8jDuYMoQtTCv8IpgdIBucEgwMfAroAV//2/Zj8P/vr+Z74WPca9ub0vPOd8orxg/CK75/uw+337Drsjevy6mfq7umH6TLp7+i+6KDolOia6LLo3egZ6Wbpxek06rTqQ+vi64/sS+0U7uvuze+68LLxtPK/89L07PUN9zP4XvmM+r378Pwj/lf/iQC6AegCEgQ4BVgGcgeFCJEJlAqNC30MYg08DgoPyw+AECgRwRFNEsoSOROZE+kTKhRcFH4UkBSTFIcUbBRBFAcUvxNoEwQTkRISEoUR7BBIEJgP3Q4YDkoNcwyUC60KvwnLCNIH1QbUBc8EyAPAArcBrgCm/5/+mv2Z/Jv7ovqu+b/42Pf39h32TfWE9MbzEfNm8sbxMfGo8Crwue9U7/vur+5w7j7uGu4C7vft+u0J7ibuT+6F7sfuFe9v79TvRfDA8EXx1fFu8hDzu/Nt9Cf16PWv9nv3Tfgk+f752/q7+538gf1l/kn/LAAPAe8BzQKoA4AEUwUhBuoGrQdqCCAJzwl2ChULqws4DLwMNw2oDQ4Oag68DgMPPw9wD5YPsQ/BD8UPvw+uD5IPaw86D/4OuA5oDg8OrA1ADcwMTwzKCz4LqwoQCnAJyggfCG8HugYCBkYFiATIAwUDQgJ+AboA9v80/3P+s/33/D38h/vU+ib6ffnZ+Dv4o/cR94b2AvaG9RH1pfRA9OTzkfNH8wXzzfKe8njyW/JI8j/yPvJH8lrydfKZ8sfy/fI784Lz0fMn9Ib06/RY9cv1RPbE9kn30/di+Pb4jfko+sf6aPsL/LD8V/3//af+T//3/54ARAHpAYsCKwPIA2IE+ASKBRgGoQYlB6MHHAiPCPwIYgnCCRsKbQq3CvoKNQtpC5ULuQvWC+oL9wv7C/gL7AvZC78LnQtzC0ILCgvLCoUKOArlCY0JLgnKCGAI8gd/BwcHjAYNBooFBQV9BPMDZgPYAkkCugEpAZkACQB6/+v+Xv7T/Ur9w/w//L77QPvG+lD63vlx+Qj5pfhG+O33mvdM9wT3w/aH9lL2JPb89dr1wPWs9Z71mPWY9Z71rPXA9dr1+vUh9k72gfa69vj2PPeF99P3Jvh++Nr4Ovme+QX6cPre+k77wfs2/K38Jv2g/Rr+lv4R/43/CACDAP0AdQHsAWIC1QJGA7UDIASJBO4ETwWtBQcGXAauBvoGQgeFB8MH/AcwCF4IhwiqCMgI4AjyCP8IBgkHCQMJ+QjqCNUIuwibCHcITQgeCOsHsgd2BzUH7wamBlkGCQa1BV4FBAWnBEgE5gODAx4DuAJQAugBfgEVAasAQQDY/2//B/+g/jv+1/10/RT9tvxb/AL8rPtZ+wn7vfp0+i/67vmx+Xj5RPkT+ef4wPid+H/4ZvhR+EL4N/gw+C/4Mvg6+Ef4WPhu+In4qPjL+PL4HflN+YD5t/ny+TD6cfq1+vz6RvuS++H7MfyE/Nj8Lv2F/d79N/6R/uv+Rf+g//r/VACtAAYBXQGzAQgCWwKtAvwCSQOUA90DIgRlBKUE4gQcBVIFhQW1BeEFCQYtBk0GagaCBpcGqAa0Br0GwQbBBr4GtgaqBpsGiAZwBlYGNwYVBvAFxwWbBWsFOQUEBcwEkgRVBBYE1QOSA00DBgO+AnUCKwLfAZMBRgH5AKwAXwARAMX/eP8s/+L+mP5P/gj+wv19/Tv9+/y8/ID8RvwO/Nr7p/t4+0v7Ivv7+tj6t/qa+oH6avpX+kj6O/oz+i36K/ot+jL6OvpF+lT6Zvp7+pT6r/rN+u/6E/s5+2P7jvu9++37IPxU/Iv8w/z9/Dj9df2z/fH9Mf5y/rP+9f42/3j/u//8/z4AfwDAAAABPwF8AbkB9QEvAmgCnwLUAgcDOANoA5UDwAPoAw4EMgRTBHEEjASlBLwEzwTfBO0E+AT/BAQFBgUFBQIF+wTyBOUE1wTFBLEEmgSABGUERgQmBAME3gO3A48DZAM4AwoD2gKpAncCQwIPAtoBowFtATUB/QDFAI0AVAAcAOT/rP91/z7/CP/T/p7+a/45/gj+2P2q/X39Uv0p/QH93Py4/Jb8d/xZ/D78JfwO/Pr76PvY+8v7wPu3+7H7rvut+677svu4+8H7zPvZ++n7+/sP/CX8PfxX/HP8kfyx/NL89fwa/UD9Z/2Q/br95f0R/j3+a/6Z/sj+9/4n/1f/h/+3/+f/FwBHAHYApADTAAABLQFZAYQBrgHWAf4BJAJJAmwCjgKvAs0C6wIGAx8DNwNNA2ADcgOCA5ADnAOlA60DswO2A7cDtwO0A68DqQOgA5UDiQN6A2oDVwNEAy4DFwP+AuMCxwKqAosCawJKAigCBQLgAbsBlQFvAUgBIAH4AM8ApwB+AFUALAADANr/sv+K/2L/O/8U/+7+yf6l/oL+X/4+/h7+//3h/cX9qf2Q/Xf9Yf1L/Tj9Jv0V/Qf9+vzu/OX83fzX/NP80PzP/ND80/zX/N385fzu/Pn8Bv0U/ST9Nf1I/Vz9cf2I/aD9uf3T/e/9C/4o/kb+Zf6F/qX+xv7n/gn/LP9O/3H/lP+3/9r//P8fAEIAZACGAKcAyADoAAgBJwFFAWIBfwGaAbUBzgHnAf4BFAIpAj0CTwJgAm8CfgKLApYCoAKoAq8CtQK5ArsCvQK8AroCtwKyAqwCpAKbApEChQJ4AmoCWgJKAjgCJQIRAvwB5gHPAbcBngGFAWsBUAE1ARkB/QDgAMMApgCIAGsATQAvABEA9P/W/7n/nP9//2P/R/8s/xH/9/7e/sX+rf6W/oD+a/5W/kP+Mf4f/g/+AP7y/eX92f3P/cb9vv23/bH9rf2q/aj9qP2o/ar9rv2y/bj9v/3H/dD92v3l/fL9//0O/h3+Lv4//lH+ZP54/oz+of63/s3+5P77/hP/K/9E/13/df+P/6j/wf/b//T/DQAmAD8AWABwAIgAoAC3AM4A5AD5AA4BIwE2AUkBWwFtAX0BjQGcAakBtgHCAc0B1wHgAegB7wH1AfkB/QEAAgECAgIBAgAC/QH5AfUB7wHoAeEB2AHOAcQBuAGsAZ8BkQGDAXQBZAFTAUIBMAEdAQoB9wDjAM8AuwCmAJEAfABmAFEAOwAmABAA+v/l/9D/u/+m/5L/ff9p/1b/Q/8w/x7/Df/8/uz+3P7N/r/+sf6k/pj+jf6D/nn+cP5o/mH+W/5W/lH+Tv5L/kn+Sf5J/kr+S/5O/lL+Vv5c/mL+af5x/nn+gv6M/pf+o/6v/rv+yf7X/uX+9P4D/xP/JP80/0X/V/9o/3r/jP+e/7D/w//V/+f/+v8MAB4AMABCAFMAZQB2AIcAlwCnALcAxgDVAOMA8QD+AAoBFgEiASwBNgFAAUkBUQFYAV4BZAFpAW4BcQF0AXYBdwF4AXcBdgF1AXIBbwFrAWYBYQFbAVQBTQFFATwBMwEpAR4BEwEIAfwA8ADjANYAyAC6AKwAngCPAIAAcQBiAFIAQwAzACMAFAAEAPX/5f/W/8f/uP+p/5r/jP9+/3H/Y/9W/0r/Pv8y/yf/HP8S/wj///73/u/+5/7h/tr+1f7Q/sz+yP7F/sL+wf7A/r/+v/7A/sL+xP7G/sr+zv7S/tf+3f7j/ur+8f75/gL/Cv8U/x3/J/8y/z3/SP9T/1//a/93/4T/kf+d/6r/uP/F/9L/3//t//r/BwAUACEALgA7AEgAVABgAGwAeACDAI4AmQCjAK0AtwDAAMkA0QDZAOAA5wDuAPQA+QD+AAIBBgEKAQwBDwEQAREBEgESAREBEAEPAQ0BCgEHAQMB/wD6APUA7wDpAOMA3ADVAM0AxQC8ALQAqgChAJcAjgCDAHkAbgBkAFkATgBDADcALAAhABYACgD///T/6f/e/9P/yP+9/7P/qf+f/5X/i/+C/3n/cP9o/2D/WP9R/0r/RP8+/zj/M/8u/yn/Jf8i/x//HP8a/xj/F/8X/xb/Fv8X/xj/Gv8c/x7/If8k/yj/LP8x/zb/O/9B/0f/Tf9U/1v/Yv9q/3H/ev+C/4r/k/+c/6X/rv+3/8H/yv/U/93/5//x//r/BAANABcAIAApADMAPABEAE0AVgBeAGYAbgB1AHwAgwCKAJEAlwCcAKIApwCsALAAtAC4ALsAvgDBAMMAxADGAMcAxwDHAMcAxgDFAMQAwgDAAL4AuwC3ALQAsACsAKcAogCdAJgAkgCMAIYAfwB4AHIAawBjAFwAVABNAEUAPQA1AC0AJQAcABQADAAEAPz/9P/s/+T/3P/U/83/xf++/7f/sP+p/6L/nP+V/5D/iv+E/3//ev92/3H/bf9q/2b/Y/9g/17/XP9a/1n/V/9X/1b/Vv9W/1f/WP9Z/1r/XP9e/2H/ZP9n/2r/bv9y/3b/ev9//4T/if+O/5P/mf+f/6X/q/+x/7j/vv/F/8z/0//Z/+D/5//u//X//P8DAAoAEQAXAB4AJQArADIAOAA+AEQASgBPAFUAWgBfAGQAaQBtAHEAdQB5AHwAgACDAIUAiACKAIwAjQCOAI8AkACRAJEAkQCQAJAAjwCNAIwAigCIAIYAgwCAAH0AegB3AHMAbwBrAGcAYgBeAFkAVABPAEkARAA/ADkANAAuACgAIgAcABcAEQALAAUA///5//P/7v/o/+L/3f/X/9L/zf/H/8L/vv+5/7T/sP+s/6j/pP+g/53/mv+X/5T/kf+P/43/i/+K/4j/h/+G/4X/hf+F/4X/hf+G/4b/h/+I/4r/jP+N/5D/kv+U/5f/mv+d/6D/pP+n/6v/r/+z/7f/u//A/8T/yf/N/9L/1//c/+H/5v/r//D/9f/6////BAAJAA4AEwAXABwAIQAlACoALgAzADcAOwA/AEIARgBKAE0AUABTAFYAWABbAF0AXwBhAGMAZABmAGcAZwBoAGkAaQBpAGkAaABoAGcAZgBlAGQAYgBhAF8AXQBbAFgAVgBTAFAATQBKAEcAQwBAADwAOQA1ADEALQApACUAIQAdABkAFAAQAAwACAADAP//+//3//L/7v/q/+b/4v/e/9v/1//T/9D/zP/J/8b/w//A/73/u/+4/7b/tP+y/7D/rv+t/6v/qv+p/6j/qP+n/6f/p/+n/6f/p/+o/6j/qf+q/6z/rf+u/7D/sv+0/7b/uP+6/73/v//C/8X/yP/L/87/0f/U/9f/2//e/+L/5f/p/+z/8P/0//f/+//+/wIABgAJAA0AEAA=', gain: 0.65 } } }));

// ---- プレイヤー（metaroom の createPlayer。アバター・移動・座る・視点・写真・Webカメラ追跡） ----
// アバターは VRM・GLB・FBX・MMD・ZIP・unitypackage・フォルダを読み込める
const SPAWN = new THREE.Vector3(0, 0, 2);
const avatarName = document.getElementById('avatar-name-label');
const resetAvatar = document.getElementById('btn-reset-avatar');
const clothButton = document.getElementById('btn-cloth');
const areaSeats = () => {
  const area = host.plugins.get('portal')?.area() ?? 'room';
  return area === 'garden' ? garden.seats : area === 'room' ? seats : [];
};
const me = createPlayer(app, {
  spawn: SPAWN.toArray(),
  ceiling: CEILING,
  // 歩ける範囲と当たり判定は、上で登録したエリアから決まる
  seats: areaSeats,
  prefPrefix: 'sample:',
  blocked: () => menu.state.open || roomDialog.open || chatUi.overlay.isOpen(),
  avatar: {
    // sample/avatars/ に置いた VRM（表示名と身長は avatars.json）。動作確認用に、URL に ?noavatar を付けると読み込まない
    defaultModels: new URLSearchParams(location.search).has('noavatar') ? [] : avatars,
    session: { dbName: 'metaroom-sample', cookieName: 'metaroom_sample_avatar' },
    onChange({ name, isDefault, hasClothVariants }) {
      avatarName.textContent = name;
      resetAvatar.classList.toggle('hidden', isDefault);
      clothButton.classList.toggle('hidden', !hasClothVariants);
    }
  },
  photo: { filePrefix: 'metaroom-sample' }
});
const { avatar, movement, sitState } = me;
const player = me.group;
host.use(avatarCustomize({ player: me, storageKey: 'sample:avatar-custom' }));
// エモートと表情のカスタマイズ（メニューの「エモート」「表情」に項目を加える）
host.use(emoteCustomize({ player: me }));
host.use(expressionCustomize({ player: me }));
// ポータルはプレイヤーを動かすため、createPlayer の後で使う
host.use(
  portal({
    area: 'room',
    player: { group: player },
    posture: {
      isSitting: () => sitState.active,
      isJumping: () => movement.jump.active,
      isProne: () => movement.isProne()
    },
    portals: gates.map(({ id, areas, gate }) => {
      const other = id === 'to-garden' ? 'to-room' : 'to-garden';
      return {
        id,
        areas,
        anchor: gate,
        reach: 0.5,
        auto: true,
        teleport: true,
        destination: () => exitOf(other),
        facing: () => exitOf(other).facing
      };
    })
  })
);

// ---- 庭の鏡（mirror プラグイン） ----
host.use(mirror({ prefPrefix: 'sample:' }));
const gardenMirror = host.plugins.get('mirror').create({ width: 8, height: 2.8, frame: 0x505b61 });
gardenMirror.position.set(GARDEN.x + 18.05, 0.1, GARDEN.z);
gardenMirror.rotation.y = -Math.PI / 2;
gardenGroup.add(gardenMirror);

// ---- ほかのワールドへのポータル（world-link プラグイン） ----
// 部室のワールドへつなぐ。spawn に world-gate を付けて開かれたときは、庭のこのポータルの前に着く
const WORLD_GATE = { x: GARDEN.x + 3, z: GARDEN.z - GARDEN.half + 0.5 };
const worldGate = host.plugins.get('portal-gate').create({ color: 0xa78bfa });
worldGate.position.set(WORLD_GATE.x, 0, WORLD_GATE.z);
gardenGroup.add(worldGate);
host.use(
  worldLink({
    player: { group: player },
    links: [
      {
        id: 'clubroom',
        url: 'https://osu-denken.net/clubroom-walkthrough/',
        carry: true,
        area: 'garden',
        anchor: worldGate,
        reach: 0.5,
        auto: true,
        name: () => t('sample.world.clubroom')
      }
    ],
    arrive: ({ spawn }) => {
      if (spawn !== 'world-gate') return;
      host.plugins.get('portal').setArea('garden');
      player.position.set(WORLD_GATE.x, 0, WORLD_GATE.z + 1.2);
      player.rotation.y = 0;
      me.view.setYaw(0);
    }
  })
);

avatarName.textContent = avatar.name;
const avatarInput = document.getElementById('avatar-input');
avatarInput.accept = AVATAR_FILE_ACCEPT;
resetAvatar.addEventListener('click', () => avatar.reset());
clothButton.addEventListener('click', () => avatar.cycleClothTexture());
bindFileInputs([avatarInput, document.getElementById('avatar-folder')], (files) => avatar.loadFiles(files));
bindFileDrop({ overlay: document.getElementById('drop-overlay'), onFiles: (files) => avatar.loadFiles(files) });
void avatar.restore();

// ---- プラグイン ----
host.use(shaderStyles({ prefPrefix: 'sample:' }));

// ---- チャット（chat プラグインの画面。送受信はマルチプレイが行う） ----
host.use(chat({ t, toolbar: document.querySelector('.toolbar') }));
const chatUi = host.plugins.get('chat');
// ---- マルチプレイ（multiplayer プラグイン。パネルとボタンはプラグインが作り、プレイヤーとチャットにもつなぐ） ----
host.use(
  multiplayer({
    idPrefix: 'metaroom-sample-',
    bounds:{x:2048,yMin:-32,yMax:32,z:2048},
    nameStorageKey: 'metaroom-sample:player-name',
    sharePreferenceKey: 'metaroom-sample:avatar-sharing:v1',
    toolbar: document.querySelector('.toolbar')
  })
);
const mp = host.plugins.get('multiplayer');
// AIの仲間。設定画面で有効にするまで、姿・メニュー・会話モデルは用意しない
host.use(aiCompanion({ avatars, seats: areaSeats }));
let memberBoardKey = '';
hooks.on('frame', () => {
  if (!gardenGroup.visible) return;
  const mp = host.plugins.get('multiplayer');
  const ai = host.plugins.get('ai-companion')?.participant();
  const members = mp.isConnected() ? mp.members().map(id => mp.memberLabel(id)) : [];
  const rows = ['参加者: ' + (1 + members.length + Number(Boolean(ai))), 'You', ...members];
  if (ai) rows.push(ai.name + ' (AI)');
  const key = JSON.stringify(rows);
  if (key !== memberBoardKey) {
    memberBoardKey = key;
    garden.updateMembers(rows);
  }
});
host.use(spatialPen({
  group: gardenGroup,
  area: 'garden',
  spawn: { x: GARDEN.x - 16, y: 0.87, z: GARDEN.z + 6.5 },
  bounds: { minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half, minZ: GARDEN.z - GARDEN.north, maxZ: GARDEN.z + GARDEN.half }
}));
host.use(spatialPen({
  key: 'garden-pen-2',
  group: gardenGroup,
  area: 'garden',
  spawn: { x: GARDEN.x - 15.65, y: 0.87, z: GARDEN.z + 6.5 },
  bounds: { minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half, minZ: GARDEN.z - GARDEN.north, maxZ: GARDEN.z + GARDEN.half },
  initialColor: 1
}));
host.use(spatialPen({
  key: 'garden-pen-3',
  group: gardenGroup,
  area: 'garden',
  spawn: { x: GARDEN.x - 16.35, y: 0.87, z: GARDEN.z + 6.5 },
  bounds: { minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half, minZ: GARDEN.z - GARDEN.north, maxZ: GARDEN.z + GARDEN.half },
  initialColor: 2
}));
host.use(ball({
  group: gardenGroup,
  area: 'garden',
  spawn: { x: GARDEN.x - 16, z: GARDEN.z + 12 },
  storage: { x: GARDEN.x - 14.55, y: 0.22, z: GARDEN.z + 10 },
  bounds: { minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half, minZ: GARDEN.z - GARDEN.north, maxZ: GARDEN.z + GARDEN.half },
  colliders: () => garden.colliders
}));
host.use(ball({
  id: 'garden-ball-2',
  label: '小さいボール',
  group: gardenGroup,
  area: 'garden',
  spawn: { x: GARDEN.x - 12, z: GARDEN.z + 12 },
  storage: { x: GARDEN.x - 13.45, y: 0.22, z: GARDEN.z + 10 },
  restitution: 0.8,
  friction: 1.4,
  color: '#72a9df',
  bounds: { minX: GARDEN.x - GARDEN.half, maxX: GARDEN.x + GARDEN.half, minZ: GARDEN.z - GARDEN.north, maxZ: GARDEN.z + GARDEN.half },
  colliders: () => garden.colliders,
  radius: 0.16
}));
host.use(nightHotel({
  roomGroup,
  extraEntrances: [{
    area: 'garden',
    group: gardenGroup,
    entrance: { x: GARDEN.x + HOTEL_SITE.x, z: GARDEN.z + HOTEL_SITE.z + 1.35 },
    returnPosition: { x: GARDEN.x + HOTEL_SITE.x, z: GARDEN.z + HOTEL_SITE.z + 3.5 }
  }]
}));
host.use(surprised({ player: me }));
const roomDialog = {
  get open() {
    return mp.isPanelOpen();
  }
};

// ---- キー操作（調べる・チャット。メニューは createMetaroom、移動・姿勢・視点・写真は createPlayer が登録する） ----
const SAMPLE_KEYS = { interact: 'KeyE' };
for (const [id, key] of Object.entries(SAMPLE_KEYS))
  host.registries.register('keybind', id, { key, label: t(`sample.keys.${id}`), group: t('sample.settings.other') });

// ---- 設定（画質・キー設定は createMetaroom、表示・アバターは createPlayer、サウンドは audio プラグインが加える） ----
document.getElementById('btn-settings').addEventListener('click', () => settings.open());
// ---- アクションメニュー（R） ----
// 部屋のパネルやチャットを開いている間は開かない
hooks.guard('menu:open', () => !roomDialog.open && !chatUi.overlay.isOpen());
// 表情・エモート・速度・視点・アバター・座るは createPlayer が加える。ここではサンプルの項目を加える
host.menu.add('tools', () => [
  { label: t('sample.update.check'), icon: 'arrows-rotate', order: 31, visible: () => Boolean(samplePwa) && host.plugins.get('portal').area()!=='night-hotel', run: async () => {
    try {const status=await samplePwa.update();if(status==='current')showToast(t('sample.update.current'));}
    catch {showToast(t('sample.update.error'));}
  } },
  { label: t('sample.menu.avatar'), icon: 'user-gear', order: 20, dialog: true, run: () => avatarInput.click() },
  {
    label: t('sample.menu.avatarReset'),
    icon: 'rotate-left',
    order: 21,
    visible: () => avatar.hasSource(avatar.root),
    run: () => avatar.reset()
  },
  { label: t('sample.menu.respawn'), icon: 'house', order: 30, run: () => {
    const portalApi = host.plugins.get('portal');
    if (portalApi.isUsing()) return;
    host.plugins.get('night-hotel').leave();
    portalApi.setArea('room');
    player.position.copy(SPAWN);
  } }
]);
// 右下のバーのメニューのボタンは createMetaroom、視点と写真のボタンは createPlayer が扱う
// キー操作は createPlayer が行う。部屋のパネルやチャットを開いている間は渡さず、Enter でチャットを開く
hooks.guard('input:keydown', (e) => {
  if (roomDialog.open || chatUi.overlay.isOpen()) return false;
  if (e.code !== 'Enter' || e.repeat || dialog.isDialogOpen() || e.target.closest?.('input, textarea')) return true;
  e.preventDefault();
  chatUi.overlay.open();
  return false;
});

// ---- 調べる ----
// 近くの操作は、登録先 interactable から createPlayer が選び、案内のボタン（btn-action）に出す

// ---- 毎フレーム ----
// 移動・ポーズ・カメラ・描画は createPlayer の update が行う
app.start((dt) => me.update(dt));
