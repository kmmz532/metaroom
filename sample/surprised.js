// アクションメニューの「表情」に「驚き」を加える、サンプル用のプラグイン。
// 目の揺らぎは、ホテル（night-hotel）の怖がる場面と同じ動きを使う。ホテルの値と比べて強い方にするため、night-hotel の後に使う。
// 付属のアバターは「驚き」の表情を持たないため、目・眉・口を個別に動かして作る（カスタマイズした表情と同じ仕組みで、参加者にも伝わる）
import {
  adjustableExpressions,
  availableExpressions,
  CUSTOM_EXPRESSION,
  getActiveExpression,
  getCustomExpression,
  setCustomExpression,
  setExpression
} from '@metaroom/avatar/avatar-expression-state.js';

const WEIGHTS = { eyeWide: 1, browUp: 0.85, mouthO: 0.65 };

const GAZE = 0.8;

export default function surprised({ player }) {
  return {
    id: 'surprised',
    setup(context) {
      // 驚く前の調節。驚きをやめたときに戻す
      let previous = null;
      const isActive = () =>
        previous !== null &&
        getActiveExpression() === CUSTOM_EXPRESSION &&
        Object.entries(WEIGHTS).every(([id, weight]) => getCustomExpression()[id] === weight);
      function restore() {
        setCustomExpression(previous);
        previous = null;
      }
      function toggle() {
        if (isActive()) {
          setExpression(CUSTOM_EXPRESSION);
          restore();
          return;
        }
        previous = getCustomExpression();
        setCustomExpression(WEIGHTS);
        if (getActiveExpression() !== CUSTOM_EXPRESSION) setExpression(CUSTOM_EXPRESSION);
      }
      const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
      const gaze = () => (!reducedMotion.matches && isActive() ? GAZE : 0);
      context.hooks.filter('player:pose-context', (pose) => ({
        ...pose,
        anxiousGaze: Math.max(pose.anxiousGaze ?? 0, gaze())
      }));
      // 参加者の画面でも、同じ時刻の揺らぎを見せる
      context.hooks.filter('multiplayer:action', (action) =>
        gaze() > (action.hotelGaze ?? 0)
          ? { ...action, hotelGaze: gaze(), hotelGazeTime: Math.round(player.controller.eyes.time * 1000) / 1000 }
          : action
      );
      context.menu.add('expression', () => {
        // ほかの表情へ切り替えていたら、調節を元に戻しておく
        if (previous && getActiveExpression() !== CUSTOM_EXPRESSION) restore();
        const parts = new Set(adjustableExpressions().map(({ id }) => id));
        // アバターが自分の「驚き」を持つときは、そちらがメニューに出る
        if (availableExpressions().some(({ id }) => id === 'surprised')) return [];
        if (!Object.keys(WEIGHTS).every((id) => parts.has(id))) return [];
        return [
          { label: context.t('sample.expression.surprised'), icon: 'face-surprise', order: 50, active: isActive(), run: toggle }
        ];
      });
    }
  };
}
