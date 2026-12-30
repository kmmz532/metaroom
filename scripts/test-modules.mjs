// テストで、サブモジュールの extrapack/ が読み込む metaroom/… を、このリポジトリの src/ に解決し、
// ビルドで取り込む CSS の import を空のモジュールとして扱う（node --import で使用する）
import { registerHooks } from 'node:module';

const here = import.meta.url;
registerHooks({
  resolve: (specifier, context, next) => next(specifier, /^metaroom(\/|$)/.test(specifier) ? { ...context, parentURL: here } : context),
  load: (url, context, next) => url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : next(url, context)
});
