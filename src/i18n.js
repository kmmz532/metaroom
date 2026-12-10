// 言語ファイル（lang/ja_jp.json など）の文字列を、キー（<id>.<項目>）で引く。
// 文字列の {name} は、t() に渡した値で置き換える
export const DEFAULT_LOCALE = 'ja_jp';

// navigator.language（例: ja-JP、en）を、言語ファイルの名前（例: ja_jp、en_us）に変換する
export function localeFromLanguage(language = '', available = [DEFAULT_LOCALE]) {
  const exact = language.toLowerCase().replace('-', '_');
  if (available.includes(exact)) return exact;
  const prefix = exact.split('_')[0];
  return available.find((name) => name.split('_')[0] === prefix) || DEFAULT_LOCALE;
}

export function createTranslator(locale = DEFAULT_LOCALE) {
  const tables = new Map(); // 言語 → { キー: 文字列 }
  const table = (name) => {
    if (!tables.has(name)) tables.set(name, {});
    return tables.get(name);
  };
  return {
    locale,
    // 言語ファイルの内容を追加する（プラグインごとに呼んでよい）
    add(name, entries) {
      Object.assign(table(name), entries);
    },
    // 現在の言語に文字列がなければ既定の言語、それもなければキーをそのまま返す
    t(key, values = {}) {
      const text = table(locale)[key] ?? table(DEFAULT_LOCALE)[key] ?? key;
      return text.replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match));
    }
  };
}
