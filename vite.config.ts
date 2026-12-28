import { defineConfig } from 'vitest/config';

export default defineConfig({
  // どのサブパスに置いても動くように、ファイルの場所を相対パスで書く（GitHub Pagesはリポジトリ名の下で配信される）。
  base: './',
  // Phaser本体だけで1MBを超えるため、警告のしきい値を実態に合わせる。
  build: { chunkSizeWarningLimit: 1600 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
