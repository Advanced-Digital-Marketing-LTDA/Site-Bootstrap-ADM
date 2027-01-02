import * as fc from 'fast-check';
import { expect, test, vi } from 'vitest';

const digits = (characters: string) => fc.string({ unit: fc.constantFrom(...characters), minLength: 40, maxLength: 40 });
const sha = digits('0123456789abcdef');

async function build(commit: string | undefined) {
  vi.resetModules();
  vi.stubEnv('SOURCE_COMMIT', commit);
  return (await import('../src/pages/build.json')).GET().json();
}

test('the build says which commit it came from, or that it is a local one', () =>
  fc.assert(
    fc.property(fc.oneof(sha, fc.constantFrom('local', '', undefined)), async (commit) => {
      expect(await build(commit)).toEqual({ commit: commit || 'local' });
    }),
  ));

test('a build from something that is not a full commit SHA stops', () => {
  const wrong = fc.oneof(
    sha.map((commit) => commit.slice(1)),
    fc.tuple(sha, fc.constantFrom('a', '\n', ' ')).chain(([commit, more]) => fc.constantFrom(commit + more, more + commit)),
    fc.tuple(sha, fc.nat(39), fc.constantFrom('g', 'A', ' ')).map(([commit, at, mark]) => commit.slice(0, at) + mark + commit.slice(at + 1)),
  );
  return fc.assert(
    fc.property(wrong, async (commit) => {
      await expect(build(commit)).rejects.toThrow('SOURCE_COMMIT');
    }),
  );
});

test('the health check is answered by the running server each time, with text that nothing may store', async () => {
  const { GET, prerender } = await import('../src/pages/healthz');
  const answer = GET();
  expect(prerender).toBe(false);
  expect(answer.ok).toBe(true);
  expect(answer.headers.get('content-type')).toMatch(/^text\/plain/);
  expect(answer.headers.get('cache-control')).toBe('no-store');
  expect((await answer.text()).trim()).toBe('ok');
});
