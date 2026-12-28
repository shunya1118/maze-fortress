// dist/ にある全ファイルの一覧と、中身から決まる版をサービスワーカーに埋める。
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const template = readFileSync(join(root, 'pwa/sw.js'), 'utf8');

const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name !== 'sw.js' && !entry.name.startsWith('.'))
  .map((entry) => relative(dist, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .sort();
if (!files.includes('index.html')) throw new Error('dist/index.html がありません。先に vite build を実行してください');

const hash = createHash('sha256').update(template);
for (const file of files) hash.update(file).update('\0').update(readFileSync(join(dist, file)));
const version = hash.digest('hex').slice(0, 12);

const fill = (text, mark, value) => {
  if (!text.includes(mark)) throw new Error(`${mark} が見つかりません`);
  return text.replace(mark, () => value);
};
const output = fill(fill(template, "'__VERSION__'", JSON.stringify(version)), "['__FILES__']", JSON.stringify(files));
writeFileSync(join(dist, 'sw.js'), output);
console.log(`sw.js：${files.length}ファイル、版 ${version}`);
