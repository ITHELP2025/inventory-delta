'use strict';
// Build a single portable page, with CSP hashes for the exact styles and scripts.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

function build() {
  const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8').replace(/\r\n?/g, '\n');
  const hash = src => "'sha256-" + createHash('sha256').update(src).digest('base64') + "'";
  const css = read('style.css');
  const scripts = ['delta.js', 'app.js'].map(read);
  if (scripts.some(s => /<\/script/i.test(s)) || /<\/style/i.test(css)) throw new Error('Unexpected closing tag.');
  const html = read('index.html')
    .replace("script-src 'self'", 'script-src ' + scripts.map(hash).join(' '))
    .replace("style-src 'self'", 'style-src ' + hash(css))
    .replace('<link rel="stylesheet" href="style.css">', () => '<style>' + css + '</style>')
    .replace('<script src="delta.js"></script>', () => '<script>' + scripts[0] + '</script>')
    .replace('<script src="app.js"></script>', () => '<script>' + scripts[1] + '</script>');
  if (/<script src=|<link rel="stylesheet"|src 'self'/.test(html)) throw new Error('Page still depends on external files.');
  return html;
}

module.exports = build;
if (require.main === module) {
  const out = path.join(__dirname, '..', 'dist');
  fs.mkdirSync(out, { recursive: true });
  const file = path.join(out, 'inventory-delta.html');
  fs.writeFileSync(file, build());
  console.log(file);
}
