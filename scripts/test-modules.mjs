// テストで、サブモジュールの extrapack/ が読み込む metaroom/… を、このリポジトリの src/ に解決する（node --import で使用する）
import { registerHooks } from 'node:module';

const here = import.meta.url;
registerHooks({
  resolve: (specifier, context, next) => next(specifier, /^metaroom(\/|$)/.test(specifier) ? { ...context, parentURL: here } : context)
});
