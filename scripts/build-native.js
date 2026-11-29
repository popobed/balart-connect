'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const source = path.join(root, 'engine', 'balart_core.c');
const windows = process.platform === 'win32';
const output = path.join(root, 'engine', windows ? 'balart_core.exe' : 'balart_core');
const configuredCompiler = process.env.CC;
const windowsCompiler = 'C:\\devkit\\w64devkit\\bin\\gcc.exe';
const compiler = configuredCompiler || (windows && fs.existsSync(windowsCompiler) ? windowsCompiler : 'gcc');

const result = spawnSync(compiler, [
  '-std=c11', '-O3', '-Wall', '-Wextra', '-Werror', '-pedantic',
  source, '-o', output
], {
  cwd: root,
  stdio: 'inherit',
  env: Object.assign({}, process.env, {
    PATH: path.dirname(compiler) + path.delimiter + (process.env.PATH || '')
  })
});

if (result.error) {
  console.error('[native-build] Échec du lancement du compilateur:', result.error.message);
  process.exit(1);
}
if (result.status !== 0) {
  console.error('[native-build] Compilation C11 échouée.');
  process.exit(result.status || 1);
}

console.log('[native-build] Binaire compilé:', path.relative(root, output));
