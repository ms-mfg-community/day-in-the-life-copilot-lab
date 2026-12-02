import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();
const TRACK5_REMEDIATED = ['21', '22', '23', '24', '26'] as const;

const read = (number: string): string =>
  readFileSync(join(ROOT, 'labs', `lab${number}.md`), 'utf8').replace(/\r\n/g, '\n');

describe('Track 5 privilege and admin boundaries', () => {
  it('puts a complete local-versus-admin banner before the numbered lab sections, with the Lab 21 Windows path', () => {
    for (const number of TRACK5_REMEDIATED) {
      const lab = read(number);
      const top = lab.split(/^##\s/m, 1)[0] ?? '';

      expect(top, `Lab ${number}: banner is at the top of the lab`).toContain(
        '🔐 **Privilege & Admin Requirements (What runs locally vs. what needs an admin)**',
      );
      expect(top, `Lab ${number}: local steps are explicit`).toMatch(
        /^> - \*\*100% Local \(no admin/mu,
      );
      expect(top, `Lab ${number}: elevated steps are explicit`).toMatch(
        /^> - \*\*Requires [^\n]+(?:Admin|Owner|Write|agent|Path)/m,
      );
    }

    const lab21 = read('21').split(/^##\s/m, 1)[0] ?? '';
    expect(lab21).toContain(
      '%ProgramFiles%\\GitHubCopilot\\managed-settings.json',
    );
  });
});
