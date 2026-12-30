// Joins the demo and the modules it imports into one file that opens with a
// double click and works offline. No dependencies, no minification.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const demo = new URL('../demo/', import.meta.url);

export function bundle() {
  const seen = new Set(), chunks = [], names = new Map();
  const visit = (url) => {
    if (seen.has(url.href)) return;
    seen.add(url.href);
    const code = readFileSync(url, 'utf8');
    for (const [, spec] of code.matchAll(/^import .*? from '(.+?)';$/gm)) visit(new URL(spec, url));
    const body = code.replace(/^import .*;\n/gm, '').replace(/^export (?=const|function|class)/gm, '');
    if (/^(import|export)\b/m.test(body)) throw new Error(`unsupported module syntax in ${url.pathname}`);
    const file = url.pathname.split('/').slice(-2).join('/');
    // Modules share one scope once joined, so top-level names must be unique.
    for (const [, name] of body.matchAll(/^(?:const|let|function|class) (\w+)/gm)) {
      if (names.has(name)) throw new Error(`"${name}" is defined in both ${names.get(name)} and ${file}`);
      names.set(name, file);
    }
    chunks.push(`// ---- ${file} ----\n${body}`);
  };
  visit(new URL('main.js', demo));
  return readFileSync(new URL('index.html', demo), 'utf8')
    .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${readFileSync(new URL('style.css', demo), 'utf8')}</style>`)
    .replace('<script type="module" src="main.js"></script>', () => `<script type="module">\n${chunks.join('\n')}</script>`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../dist/demo.html', import.meta.url), bundle());
  console.log('wrote dist/demo.html');
}
