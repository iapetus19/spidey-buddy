const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');

const SWIFTC = '/usr/bin/swiftc';
const pending = new Map();

function hasSwiftCompiler() {
  return fs.existsSync(SWIFTC);
}

function isExecutable(filePath) {
  try {
    fs.accessSync(filePath, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function resolvePrebuiltHelper(sourcePath, binaryName) {
  // 1. Packaged .app Resources (extraResources -> helpers-bin/)
  if (process.resourcesPath) {
    const packagedBin = path.join(process.resourcesPath, 'helpers-bin', binaryName);
    if (isExecutable(packagedBin)) return packagedBin;
  }

  // 2. Local pre-compiled helpers/bin/ (use if newer than source, or if source is absent)
  if (sourcePath) {
    const localBin = path.join(path.dirname(sourcePath), 'bin', binaryName);
    if (isExecutable(localBin)) {
      if (!fs.existsSync(sourcePath)) return localBin;
      try {
        const srcStat = fs.statSync(sourcePath);
        const binStat = fs.statSync(localBin);
        if (binStat.mtimeMs >= srcStat.mtimeMs) return localBin;
      } catch {
        return localBin;
      }
    }
  }

  return null;
}

function ensureCompiledHelper(sourcePath, binaryName, userDataPath) {
  const prebuilt = resolvePrebuiltHelper(sourcePath, binaryName);
  if (prebuilt) return Promise.resolve(prebuilt);

  if (!hasSwiftCompiler() || !sourcePath || !fs.existsSync(sourcePath) || !userDataPath) {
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

module.exports = { hasSwiftCompiler, resolvePrebuiltHelper, ensureCompiledHelper };
