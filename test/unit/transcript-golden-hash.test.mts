// Issue #323: normalize of test/golden/transcript.ts put the port's placeholder before it hid the hashes, so a hash that
// happened to hold the port's five digits was cut and no longer matched its rule (run 50904890886, scenarios (electron)).
import { describe, expect, it } from 'vite-plus/test';
import { normalize } from '../golden/transcript.ts';

const PORT = '51234';
const HASH = `sha256:${'a'.repeat(30)}${PORT}${'b'.repeat(29)}`;
const read = (s: string): string => normalize([{ dir: 'd2c', msg: { s } }], { port: PORT })[0]?.msg.s;

describe('the normalizer of the golden transcript', () => {
  it('hides a hash that holds the digits of the port', () => {
    expect(HASH).toHaveLength('sha256:'.length + 64);
    expect(read(`trusted_hash="${HASH}"`)).toBe('trusted_hash="sha256:<hash>"');
  });
  it('still names the port outside a hash', () => {
    expect(read(`http://127.0.0.1:${PORT}/hook/claude ${HASH}`)).toBe(
      'http://127.0.0.1:<port>/hook/claude sha256:<hash>',
    );
  });
});
