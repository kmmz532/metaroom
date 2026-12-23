// PWA の更新確認・適用。読み込み直後に更新が見つかったらそのまま適用し、
// それ以外は通知とメニューから適用する。
import { startSamplePwa } from '../../pwa.js';

export default function pwaUpdate() {
  return {
    id: 'pwa-update',
    setup(context) {
      const { t, ui: { showToast } } = context;
      const pwa = import.meta.env.PROD ? startSamplePwa({
        onUpdate: () => {
          if (performance.now() < 20000 && !sessionStorage.getItem('metaroom-auto-update')) {
            sessionStorage.setItem('metaroom-auto-update', '1');
            pwa.update().catch(() => showToast(t('sample.update.available')));
          } else showToast(t('sample.update.available'));
        }
      }) : null;
      context.menu.add('tools', () => ({
        label: t('sample.update.check'),
        icon: 'arrows-rotate',
        order: 31,
        visible: () => Boolean(pwa) && context.plugin('portal', { optional: true })?.area() !== 'night-hotel',
        run: async () => {
          try {
            const status = await pwa.update();
            if (status === 'current') showToast(t('sample.update.current'));
          } catch { showToast(t('sample.update.error')); }
        }
      }));
      return { pwa };
    }
  };
}
