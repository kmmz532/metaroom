// ホログラム表示プラグイン。スクリーン共通土台
// （src/plugins/screen/surface.js）の派生で、浮遊・半透明・発光・
// 投影台座を既定にしたもの。要素・レイアウト・クリック・裏表の仕組みは
// すべてスクリーン側にあり、ここは見た目の既定値だけを持つ。
//
//   const hologram = createHologram({ group, position: [0, 1.6, -3], hooks });
//   hologram.setContent({ elements: [
//     { type: 'text', text: '問題', size: 'title', align: 'center' },
//     { type: 'row', children: [
//       { type: 'button', label: 'A. …', onClick: () => choose(0) },
//       { type: 'button', label: 'B. …', tone: 'success', onClick: () => choose(1) }
//     ]}
//   ]});
//
// opacity / background / floating / glow / pedestal は生成オプションで
// 上書きできる。素のスクリーンが要るときは createScreen を使う。
import { createScreen } from '../screen/surface.js';

export {
  hitRect,
  normalizeScreenContent as normalizeHologramContent,
  screenLayout as hologramLayout,
  wrappedLineCount
} from '../screen/surface.js';

export function createHologram(options = {}) {
  const api = createScreen({
    opacity: 0.92,
    background: 'rgba(8, 32, 48, 0.82)',
    floating: true,
    glow: true,
    pedestal: true,
    ...options
  });
  // Holograms share the transparent render pass with translucent avatar parts.
  // Render the panel first and write its depth so nearer avatar fragments can
  // cover it, while fragments behind the panel remain occluded.
  api.panel.renderOrder = -1;
  api.panel.material.depthTest = true;
  api.panel.material.depthWrite = true;
  if (api.backPanel) {
    api.backPanel.renderOrder = -1;
    api.backPanel.material.depthTest = true;
    api.backPanel.material.depthWrite = true;
  }
  api.panel.material.needsUpdate = true;
  return api;
}

export default function hologram(options = {}) {
  const { id = 'hologram', ...rest } = options;
  return {
    id,
    setup(context) {
      const api = createHologram({ hooks: context.hooks, camera: context.render.camera ?? null, ...rest });
      context.onDispose?.(() => api.dispose());
      return api;
    }
  };
}
