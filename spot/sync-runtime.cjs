// Run only when the game code, font or audio changes. Level data stays in object storage.
const fs = require('node:fs');
const path = require('node:path');
const source = path.resolve(__dirname, process.argv[2] || '../../tabby-spots/minigame');
const modules = new Map();

function include(name) {
  if (modules.has(name)) return;
  const body = name === './cloud-config' ? 'module.exports = {};' :
    fs.readFileSync(path.join(source, 'src', name + '.js'), 'utf8').trimEnd();
  modules.set(name, body);
  for (const match of body.matchAll(/\brequire\(['"](\.\/[\w-]+)['"]\)/g)) include(match[1]);
}
include('./game');
const factories = Array.from(modules, ([name, body]) =>
  JSON.stringify(name) + ': function (require, module) {\n' + body + '\n}').join(',\n');
fs.writeFileSync(path.join(__dirname, 'runtime.js'), `// Generated from tabby-spots/minigame by sync-runtime.cjs
const factories = {
${factories}
};
const modules = new Map();
function require(name) {
  if (!modules.has(name)) {
    const module = { exports: {} };
    modules.set(name, module);
    factories[name](require, module);
  }
  return modules.get(name).exports;
}
export const { Game } = require('./game');
export const { GameAssets } = require('./assets');
export const { validateCatalog } = require('./catalog');
`);
const cloudAssets = path.join(__dirname, 'cloud', 'assets');
for (const folder of ['audio', 'fonts']) {
  fs.cpSync(path.join(source, 'assets', folder), path.join(cloudAssets, folder), { recursive: true });
}
fs.copyFileSync(path.join(__dirname, 'mark.svg'), path.join(cloudAssets, 'mark.svg'));
