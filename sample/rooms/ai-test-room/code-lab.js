// AIルーム展示としてのCode Lab。汎用部品はsampleプラグイン
// （sample/plugins/code-lab）に置き、ここには例題・課題の中身だけを渡す。
import { installCodeLab as install } from '../../plugins/code-lab/index.js';
import { CODE_LAB_EXAMPLES, CODE_LAB_CHALLENGES, evaluateCodeLabChallenge } from './code-lab-content.js';

export { CODE_LAB_EXAMPLES, CODE_LAB_CHALLENGES, evaluateCodeLabChallenge };
export {
  createCodeLabRuntime, getCodeLabErrorLine, getCodeLabCompletions,
  getCodeLabSignatureHelp, highlightCodeLabSyntax, applyCodeLabEditorKey
} from '../../plugins/code-lab/index.js';

export function installCodeLab(options) {
  return install({
    ...options,
    examples: CODE_LAB_EXAMPLES,
    challenges: CODE_LAB_CHALLENGES,
    evaluateChallenge: evaluateCodeLabChallenge
  });
}
