const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build']);

function walk(dir, ext, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), ext, out);
    } else if (entry.name.endsWith(ext)) {
      out.push(path.join(dir, entry.name));
    }
  }
  return out;
}

let failed = false;

// 1. Syntax-check all JS files
const jsFiles = walk(ROOT, '.js').sort();
for (const file of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
  } catch (err) {
    failed = true;
    console.error('[JS FAIL] ' + path.relative(ROOT, file));
    if (err.stderr) console.error(err.stderr.toString().trim());
  }
}
console.log('Checked ' + jsFiles.length + ' JS file(s).');

// 2. Type-check all Swift helpers (if swiftc is available)
const swiftFiles = fs.existsSync(path.join(ROOT, 'helpers'))
  ? walk(path.join(ROOT, 'helpers'), '.swift').sort()
  : [];
let hasSwiftc = true;
try {
  execFileSync('which', ['swiftc'], { stdio: 'ignore' });
} catch {
  hasSwiftc = false;
}
if (hasSwiftc && swiftFiles.length > 0) {
  for (const file of swiftFiles) {
    try {
      execFileSync('swiftc', ['-typecheck', file], { stdio: 'pipe' });
    } catch (err) {
      failed = true;
      console.error('[SWIFT FAIL] ' + path.relative(ROOT, file));
      if (err.stderr) console.error(err.stderr.toString().trim());
    }
  }
  console.log('Type-checked ' + swiftFiles.length + ' Swift file(s).');
} else if (swiftFiles.length > 0) {
  console.log('Skipped Swift typecheck (swiftc not found).');
}

// 3. Warn if preload sends a channel that is missing from shared/ipc.js
const { IPC_SEND, IPC_ON } = require(path.join(ROOT, 'shared', 'ipc.js'));
const preloadSrc = fs.readFileSync(path.join(ROOT, 'preload.js'), 'utf8');
const knownSend = new Set(Object.values(IPC_SEND));
const knownOn = new Set(Object.values(IPC_ON));
const sendRe = /ipcRenderer\.send\(['"](buddy:[^'"]+)['"]/g;
const onRe = /subscribe\(['"](buddy:[^'"]+)['"]/g;
let m;
while ((m = sendRe.exec(preloadSrc)) !== null) {
  if (!knownSend.has(m[1])) {
    console.warn('[IPC WARN] Unlisted send channel in preload.js: ' + m[1]);
  }
}
while ((m = onRe.exec(preloadSrc)) !== null) {
  if (!knownOn.has(m[1])) {
    console.warn('[IPC WARN] Unlisted on channel in preload.js: ' + m[1]);
  }
}

if (failed) process.exit(1);
console.log('All checks passed.');
