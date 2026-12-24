import { defineConfig } from 'vite';

// 本体のサンプルと同時に起動できるよう、依存関係のキャッシュを分ける
export default defineConfig({ cacheDir: '../../node_modules/.vite-object-classes' });
