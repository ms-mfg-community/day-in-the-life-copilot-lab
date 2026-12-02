import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

describe('the merged Lab Studio source manifest', () => {
  it('preserves canonical paths and LF-normalized source hashes for all 27 labs', () => {
    const expected = Object.fromEntries(Array.from({ length: 27 }, (_, index) => {
      const id = `lab${String(index + 1).padStart(2, '0')}`;
      const source = `labs/${id}.md`;
      const studio = `client/src/labs/${id}.tsx`;
      const markdown = readFileSync(join(ROOT, source), 'utf8').replace(/\r\n/g, '\n');
      expect(existsSync(join(ROOT, 'lab-studio', studio)), studio).toBe(true);
      return [id, {
        source,
        sourceHash: createHash('sha256').update(markdown).digest('hex').slice(0, 16),
        studio,
        studioExists: true,
      }];
    }));

    const manifest = JSON.parse(readFileSync(join(ROOT, 'lab-studio/lab-sources.json'), 'utf8'));
    expect(manifest).toEqual(expected);
  });
});
