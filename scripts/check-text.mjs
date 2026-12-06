// Text rules from SPEC 4.16, checked on every build.
// 1. No middle dot (U+00B7) in any UI string.
// 2. No Korean text hard-coded in source files: every visible string lives in src/i18n.
// 3. Every t('...') key used in source exists in ko.json.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const MIDDLE_DOT = '·';
const HANGUL = /[ㄱ-ㆎ가-힣]/;
const problems = [];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') out[key] = v;
    else flatten(v, key, out);
  }
  return out;
}

const ko = flatten(JSON.parse(readFileSync(join(root, 'src/i18n/ko.json'), 'utf8')));
for (const [key, value] of Object.entries(ko)) {
  if (value.includes(MIDDLE_DOT)) problems.push(`ko.json "${key}": 가운데 점이 있어요 -> ${value}`);
}

// 4. English and Japanese have exactly the same keys and placeholders as Korean.
const placeholders = (v) => [...new Set(v.match(/\{\w+\}/g) ?? [])].sort().join(',');
for (const id of ['en', 'ja']) {
  const other = flatten(JSON.parse(readFileSync(join(root, `src/i18n/${id}.json`), 'utf8')));
  for (const key of Object.keys(ko)) {
    if (!(key in other)) problems.push(`${id}.json: missing key "${key}"`);
    else if (placeholders(other[key]) !== placeholders(ko[key])) problems.push(`${id}.json "${key}": placeholders differ`);
  }
  for (const [key, value] of Object.entries(other)) {
    if (!(key in ko)) problems.push(`${id}.json: unknown key "${key}"`);
    if (value.includes(MIDDLE_DOT)) problems.push(`${id}.json "${key}": middle dot`);
  }
}

const sourceFiles = walk(join(root, 'src')).filter(
  (p) => /\.(svelte|ts)$/.test(p) && !p.includes(`${sep}i18n${sep}`) && !p.endsWith('.test.ts')
);
const keyPattern = /\bt\(\s*['"`]([\w.]+)['"`]/g;
for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8');
  const rel = relative(root, file);
  text.split(/\r?\n/).forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '').replace(/<!--.*?-->/g, '');
    if (HANGUL.test(code)) problems.push(`${rel}:${i + 1}: 한글 문구를 코드에 직접 썼어요. ko.json으로 옮기세요 -> ${line.trim()}`);
    if (code.includes(MIDDLE_DOT)) problems.push(`${rel}:${i + 1}: 가운데 점이 있어요`);
  });
  for (const m of text.matchAll(keyPattern)) {
    if (!(m[1] in ko)) problems.push(`${rel}: ko.json에 없는 키 "${m[1]}"`);
  }
}

if (problems.length) {
  console.error(`문구 검사 실패 (${problems.length}건)\n` + problems.map((p) => '  - ' + p).join('\n'));
  process.exit(1);
}
console.log(`문구 검사 통과: 문구 ${Object.keys(ko).length}개, 소스 파일 ${sourceFiles.length}개`);
