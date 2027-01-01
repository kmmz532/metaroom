// 自分のアバターの読み込み（avatar/avatar-loader.js）を、アプリの描画・フック・設定の保存先に接続する
import { createAppearanceProvider } from '../avatar/appearance-model.js';
import { createAvatarLoader } from '../avatar/avatar-loader.js';
import { compileObjects } from '../shader-readiness.js';
import { compileShadows, resetLights } from '../shader-warmup.js';

// pref(name): 設定を保存する名前 / options: createPlayer の avatar
export function createLocalAvatar({ app, parent, pref, options }) {
  const { scene, camera, renderer, t, showToast, hooks } = app;
  return createAvatarLoader({
    scene,
    camera,
    renderer,
    parent,
    t,
    showToast,
    choiceKey: pref('default-avatar'),
    heightScaleKey: pref('avatar-height-scale'),
    // 標準アバターのカスタマイズは、プラグイン（avatar-customize）がフックで設定を渡し、変更を保存する
    // カスタマイズプラグインが無くても、モデル定義の初期の衣装だけは適用する
    // （URLだけ指定したときに全衣装が重なって出ないように）。avatar.appearance で上書き可
    appearance: () =>
      hooks.applyFilters('avatar:appearance', null) ??
      createAppearanceProvider(() => app.invalidate?.()),
    customValue: (id) => hooks.applyFilters('avatar:custom', null, id),
    onCustomize: (id, value) => hooks.emit('avatar:customize', id, value),
    // 組み上がった後の最初のフレームで、計算する光源が決まる。それより前に準備すると、使わないシェーダーを作る
    settled: async () => {
      if (!app.host?.building) return;
      await app.host.built();
      await new Promise((resolve) => {
        // 最初のフレームが来るまで描画を続ける必要があるため、active を宣言する
        const off = hooks.on('frame', () => { off(); resolve(); }, { active: () => true });
      });
    },
    // 影や画面全体の効果が変えるライトの設定もシェーダーの一部のため、実際の描画と同じフックを通して準備する
    compile: (objects, root) => {
      let shadows = null;
      hooks.applyFilters(
        'render:frame',
        () => {
          compileObjects(renderer, scene, camera, objects);
          if (root && renderer.shadowMap.enabled) shadows = compileShadows(renderer, scene, camera, root);
          // ここで描くと、作り始めたシェーダーの完成を待って画面が止まる
          resetLights(renderer, scene, camera);
        },
        camera
      )();
      return shadows;
    },
    ...options,
    onChange: (state) => {
      options.onChange?.(state);
      hooks.emit('avatar:change', state);
    }
  });
}
