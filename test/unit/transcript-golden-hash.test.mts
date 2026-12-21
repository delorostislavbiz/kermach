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
  // The same with the other long values that hold digits: a tab's id and the conversation's id.
  const SID = `0a1b2c3d-${PORT}-4abc-8def-0123456789ab`;
  const tab = (s: string, secrets: Record<string, string>): string =>
    normalize([{ dir: 'd2c', msg: { sid: SID, s } }], secrets)[0]?.msg.s;
  it('names a tab whose id holds the digits of the port', () => {
    expect(tab(`tab ${SID}`, { port: PORT })).toBe('tab <sid1>');
  });
  it('still names the port outside the id of a tab', () => {
    expect(tab(`${SID} on 127.0.0.1:${PORT}`, { port: PORT })).toBe('<sid1> on 127.0.0.1:<port>');
  });
  it('names a conversation whose id holds the digits of the port', () => {
    const conversation = '11111111-2222-4333-8444-555555555555';
    expect(tab(`${conversation} 127.0.0.1:55555`, { port: '55555', conversation })).toBe(
      '<conversation> 127.0.0.1:<port>',
    );
  });
});
