// 家具のプラグイン。context.world の家具を、編集・持ち運びできるようにする
import { createFurniture } from './furniture.js';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };
export { createFurniture };
