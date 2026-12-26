import { readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

/**
 * The rollback steps in CLAUDE.md are only used in an emergency, so nothing
 * else would notice if an edit elsewhere broke them. What the file itself does
 * in a browser is tested in e2e/offline.spec.ts.
 */
describe('service worker rollback kit', () => {
  const steps = readFileSync('CLAUDE.md', 'utf8').split('## Removing the service worker (rollback)')[1];

  it('the sed command in CLAUDE.md still matches next.config.js, exactly once', () => {
    const [, from, to] = steps.match(/sed -i '' "s\/(.+?)\/(.+?)\/" next\.config\.js/)!;
    expect(to).toBe('disable: true');
    expect(readFileSync('next.config.js', 'utf8').split(from)).toHaveLength(2);
  });

  it('the removal file is where the steps say, with the first line they check', () => {
    expect(steps).toContain('scripts/rollback/sw.js');
    const file = readFileSync('scripts/rollback/sw.js', 'utf8');
    expect(file.split('\n')[0]).toContain('Removes the service worker');
    expect(steps.replace(/\s+/g, ' ')).toContain('must say "Removes the service worker"');
  });
});
