// Execute após editar saude/index.html. O Apps Script usa uma cópia inline.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
fs.copyFileSync(path.join(root, 'index.html'), path.join(root, 'apps-script/Index.html'));
console.log('Index.html do Apps Script sincronizado.');
