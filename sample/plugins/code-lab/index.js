// code-lab: ワールド内でJavaScriptを書いて実行できるsampleプラグイン。
// 汎用部品（エディタ/実行系/物理/アニメーション/UIホスト/共有/課題判定の仕組み）は
// ここに置き、例題・課題の中身は利用側（部屋）が examples/challenges で渡す。
import { installCodeLab } from './panel.js';

export { installCodeLab, getCodeLabErrorLine } from './panel.js';
export { createCodeLabRuntime } from './runtime.js';
export { createCodeLabPhysics } from './physics.js';
export { createCodeLabAnimations } from './animations.js';
export { createCodeLabUIHost } from './ui-host.js';
export {
  getCodeLabCompletions, getCodeLabSignatureHelp,
  highlightCodeLabSyntax, applyCodeLabEditorKey
} from './editor.js';

// プラグインとして登録する形。配置（x/z/group）は部屋側の事情なので options で受ける。
//   host.use(codeLab({ x, z, group, examples, challenges, evaluateChallenge }));
export default function codeLab(options = {}) {
  return {
    id: 'code-lab',
    setup(context) {
      const localPlayer = options.localPlayer || context.player;
      const camera = options.camera || context.render?.camera;
      if (!options.group || !localPlayer?.group)
        throw new Error('code-lab プラグインには group と player が必要です: codeLab({ x, z, group, ... })');
      return installCodeLab({
        ...options, localPlayer, camera,
        hooks: options.hooks || context.hooks,
        host: options.host || context,
        context,
        app: options.app || context.app || null,
        scene: options.scene || context.render?.scene || null
      });
    }
  };
}
