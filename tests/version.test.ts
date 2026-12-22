import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
it('bieżąca wersja jest opisana w CHANGELOG.md i trafia do programu', () => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  expect(__VERSION__).toBe(version);
  expect(readFileSync('CHANGELOG.md', 'utf8')).toContain(`\n## ${version} (`);
});
