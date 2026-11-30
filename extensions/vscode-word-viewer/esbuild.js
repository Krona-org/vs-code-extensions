const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const esbuildExe = path.join(__dirname, 'bin', 'esbuild.exe');

console.log('Compiling Word Document Viewer...');

fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.mkdirSync(path.join(__dirname, 'media'), { recursive: true });

// Compile extension
execFileSync(esbuildExe, [
    path.join(__dirname, 'src', 'extension.ts'),
    '--bundle',
    `--outfile=${path.join(__dirname, 'dist', 'extension.js')}`,
    '--external:vscode',
    '--format=cjs',
    '--platform=node',
    '--target=es2022',
    '--sourcemap'
], { stdio: 'inherit' });

// Compile webview
execFileSync(esbuildExe, [
    path.join(__dirname, 'src', 'webview', 'main.ts'),
    '--bundle',
    `--outfile=${path.join(__dirname, 'media', 'viewer.js')}`,
    '--format=iife',
    '--platform=browser',
    '--target=es2022',
    '--sourcemap'
], { stdio: 'inherit' });

// Copy styles
fs.copyFileSync(
    path.join(__dirname, 'src', 'webview', 'styles.css'),
    path.join(__dirname, 'media', 'viewer.css')
);

console.log('Build completed successfully!');
