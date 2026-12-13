import { createHash } from 'node:crypto';
import { readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { DataError } from './report.mjs';

export function createRoseRateLimiter({ limit = 30, interval = 60_000, now = Date.now } = {}) {
  let window = -1;
  const attempts = new Map();
  return address => {
    const current = Math.floor(now() / interval);
    if (current !== window) {
      attempts.clear();
      window = current;
    }
    const used = attempts.get(address) ?? 0;
    if (used >= limit) return false;
    attempts.set(address, used + 1);
    return true;
  };
}

export function createFlowerStore(file) {
  let writes = Promise.resolve();

  async function read() {
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return {};
      throw new DataError(500, 'Flower counts are temporarily unavailable.');
    }
  }

  function visitorKey(visitor) {
    if (typeof visitor !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(visitor)) {
      throw new DataError(400, 'Open a tombstone to leave a flower.');
    }
    return visitor.toLowerCase();
  }

  function flowerKey(mint, visitor) {
    return createHash('sha256').update(mint + ':' + visitorKey(visitor)).digest('hex');
  }

  async function status(mint, visitor) {
    const key = flowerKey(mint, visitor);
    const keys = (await read())[mint] ?? [];
    return { count: keys.length, left: keys.includes(key) };
  }

  function leave(mint, visitor) {
    const key = flowerKey(mint, visitor);
    const job = writes.then(async () => {
      const flowers = await read();
      const keys = flowers[mint] ?? [];
      if (keys.includes(key)) return { count: keys.length, left: true };
      flowers[mint] = [...keys, key];
      const temporary = file + '.tmp';
      try {
        await writeFile(temporary, JSON.stringify(flowers) + '\n', { mode: 0o600 });
        await rename(temporary, file);
      } catch {
        await unlink(temporary).catch(() => {});
        throw new DataError(500, 'The flower could not be saved. Try again.');
      }
      return { count: keys.length + 1, left: true };
    });
    writes = job.catch(() => {});
    return job;
  }

  async function counts() {
    return Object.fromEntries(Object.entries(await read()).map(([mint, keys]) => [mint, keys.length]));
  }

  return { status, leave, counts };
}
