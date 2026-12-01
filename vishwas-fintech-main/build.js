/* Builds the whole site into one file: docs/index.html. Plain Node, no packages needed. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const src = p => fs.readFileSync(path.join(__dirname, 'src', p), 'utf8');
/* order matters: shared pieces first, then the screens */
const LIBS = ['logic.js', 'i18n.js', 'avatar.js', 'backend.js', 'platform.js', 'store.js', 'docs.js'];
const APP = ['app-core.js', 'app-money.js', 'app-health.js', 'app-ins.js', 'app-receipts.js', 'app-end.js'];

const libs = LIBS.map(src).join('\n;\n');
const app = "(() => {\n'use strict';\n" + APP.map(src).join('\n') + '\n})();';
const scripts = libs + '\n;\n' + app;
if (scripts.includes('</script')) throw new Error('A script contains a closing script tag');
new vm.Script(scripts, { filename: 'vishwas-app.js' }); /* stops the build on a syntax error */

const html = src('index.template.html')
  .replace('/*STYLES*/', () => src('styles.css'))
  .replace('/*SCRIPTS*/', () => scripts);
const out = path.join(__dirname, 'docs');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'index.html'), html);
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log('built docs/index.html', (Buffer.byteLength(html) / 1024).toFixed(1) + ' KB');
