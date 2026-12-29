const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const SWIFTC = '/usr/bin/swiftc';
const pending = new Map();

function hasSwiftCompiler() {
  return fs.existsSync(SWIFTC);
}

function ensureCompiledHelper(sourcePath, binaryName, userDataPath) {
  if (!hasSwiftCompiler() || !fs.existsSync(sourcePath) || !userDataPath) {
    return Promise.resolve(null);
  }

  const binDir = path.join(userDataPath, 'bin');
  const binPath = path.join(binDir, binaryName);

  try {
    if (fs.existsSync(binPath)) {
      const srcStat = fs.statSync(sourcePath);
      const binStat = fs.statSync(binPath);
      if (binStat.mtimeMs >= srcStat.mtimeMs) {
        return Promise.resolve(binPath);
      }
    }
  } catch {
    // Recompile below.
  }

  if (pending.has(binPath)) return pending.get(binPath);

  const job = new Promise((resolve) => {
    try {
      fs.mkdirSync(binDir, { recursive: true });
    } catch {
      return resolve(null);
    }

    execFile(SWIFTC, ['-O', sourcePath, '-o', binPath], { timeout: 60000 }, (err) => {
      pending.delete(binPath);
      if (err) {
        console.error(`[SwiftHelper] Failed to compile ${binaryName}:`, err.message);
        return resolve(null);
      }
      console.log(`[SwiftHelper] Compiled ${binaryName}`);
      resolve(binPath);
    });
  });

  pending.set(binPath, job);
  return job;
}

module.exports = { hasSwiftCompiler, ensureCompiledHelper };
