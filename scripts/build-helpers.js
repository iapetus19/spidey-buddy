const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

if (process.platform !== 'darwin') {
  console.log('[build-helpers] Skipping Swift helper compilation (non-macOS).');
  process.exit(0);
}

const SWIFTC = '/usr/bin/swiftc';
if (!fs.existsSync(SWIFTC)) {
  console.error('[build-helpers] /usr/bin/swiftc not found. Run: xcode-select --install');
  process.exit(1);
}

const ROOT = path.resolve(__dirname, '..');
const HELPERS_DIR = path.join(ROOT, 'helpers');
const OUT_DIR = path.join(HELPERS_DIR, 'bin');
const UNIVERSAL = process.argv.includes('--universal');
const MIN_MACOS = process.env.MACOS_DEPLOYMENT_TARGET || '13.0';

fs.mkdirSync(OUT_DIR, { recursive: true });

const swiftFiles = fs
  .readdirSync(HELPERS_DIR)
  .filter((f) => f.endsWith('.swift'))
  .sort();

if (swiftFiles.length === 0) {
  console.error('[build-helpers] No .swift files found in helpers/.');
  process.exit(1);
}

const tmpDir = UNIVERSAL ? fs.mkdtempSync(path.join(os.tmpdir(), 'spidey-helpers-')) : null;

try {
  for (const file of swiftFiles) {
    const name = path.basename(file, '.swift');
    const src = path.join(HELPERS_DIR, file);
    const out = path.join(OUT_DIR, name);

    if (UNIVERSAL) {
      const armOut = path.join(tmpDir, `${name}-arm64`);
      const x64Out = path.join(tmpDir, `${name}-x86_64`);

      execFileSync(SWIFTC, ['-O', '-target', `arm64-apple-macos${MIN_MACOS}`, src, '-o', armOut], {
        stdio: 'inherit',
      });
      execFileSync(SWIFTC, ['-O', '-target', `x86_64-apple-macos${MIN_MACOS}`, src, '-o', x64Out], {
        stdio: 'inherit',
      });
      execFileSync('lipo', ['-create', armOut, x64Out, '-output', out], {
        stdio: 'inherit',
      });
      fs.chmodSync(out, 0o755);
      console.log(`[build-helpers] Built universal binary: helpers/bin/${name}`);
    } else {
      execFileSync(SWIFTC, ['-O', src, '-o', out], { stdio: 'inherit' });
      fs.chmodSync(out, 0o755);
      console.log(`[build-helpers] Built native binary: helpers/bin/${name}`);
    }
  }
} finally {
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
}
