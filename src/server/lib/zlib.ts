import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';

export const zlib = {
  async gzipFile(src: string, dest: string) {
    await pipeline(fs.createReadStream(src), createGzip({ level: 6 }), fs.createWriteStream(dest));
  },
  /** tar + gzip a directory using the system `tar` (present in the Debian base image). */
  tarGz(dir: string, dest: string) {
    return new Promise<void>((resolve, reject) => {
      const p = spawn('tar', ['-czf', dest, '-C', path.dirname(dir), path.basename(dir)], {
        stdio: 'inherit',
      });
      p.on('error', reject);
      p.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`tar exited with ${code}`))));
    });
  },
};
