// 自分のアバターの表示の設定（ブラウザーに保存する）
import { loadPref, savePref } from '../prefs.js';

//   pref(name): 保存する名前 / showArms: 1人称の腕の表示の既定
export function createDisplaySettings({ t, showToast, pref, showArms }) {
  // 透け眉（前髪越しに眉毛を見せる）と、1人称の腕の表示
  const display = {
    brow: loadPref(pref('brow-overlay'), false, undefined, { share: 'brow-overlay' }),
    arms: loadPref(pref('first-person-hands'), showArms, undefined, { share: 'first-person-hands' }),
    // 2人称・3人称で、顔をカメラの方へ向ける
    headLook: loadPref(pref('head-look'), true, undefined, { share: 'head-look' })
  };
  function toggleBrowOverlay() {
    savePref(pref('brow-overlay'), (display.brow = !display.brow));
    showToast(t(display.brow ? 'metaroom.player.brow.on' : 'metaroom.player.brow.off'));
  }
  function toggleHeadLook() {
    savePref(pref('head-look'), (display.headLook = !display.headLook));
    showToast(t(display.headLook ? 'metaroom.player.headLook.on' : 'metaroom.player.headLook.off'));
  }
  function setArms(on) {
    savePref(pref('first-person-hands'), (display.arms = on));
  }
  return { display, toggleBrowOverlay, toggleHeadLook, setArms };
}
