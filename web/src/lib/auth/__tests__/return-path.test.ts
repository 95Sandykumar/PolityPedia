/**
 * Issue 65-join-link-survives-sign-in: the "return to" path.
 *
 * It travels through sign-in as `?next=`, so it is attacker-controlled input
 * and the thing that decides where a freshly signed-in browser is sent. Every
 * hostile shape must come back null (the caller then uses `/`).
 */
import { describe, expect, it } from 'vitest';
import { RETURN_PARAM, safeReturnPath, signInPathFor } from '../return-path';

const TEACHER = '11111111-1111-4111-8111-111111111111';

describe('safeReturnPath: what is allowed', () => {
  it.each([
    ['/join/ABC234'],
    ['/join/abc234'],
    [`/t/${TEACHER}`],
    [`/t/${TEACHER}/mocks`],
    [`/t/${TEACHER}/papers`],
  ])('keeps %s', (path) => {
    expect(safeReturnPath(path)).toBe(path);
  });
});

describe('safeReturnPath: hostile values fall back to null', () => {
  it.each([
    ['protocol-relative', '//evil.com'],
    ['protocol-relative on an allowed prefix', '//join/ABC234'],
    ['absolute https', 'https://evil.com'],
    ['absolute http', 'http://evil.com/join/ABC234'],
    ['javascript scheme', 'javascript:alert(1)'],
    ['data scheme', 'data:text/html,<script>alert(1)</script>'],
    ['backslash after the slash', '/\\evil.com'],
    ['double backslash', '\\\\evil.com'],
    ['backslash inside an allowed path', '/join/ABC234\\evil.com'],
    ['backslash trick on /t', '/t/\\evil.com'],
    ['encoded double slash', '/%2F%2Fevil.com'],
    ['encoded slash only', '%2F%2Fevil.com'],
    ['encoded backslash', '/%5Cevil.com'],
    ['encoded dot segments', '/join/%2e%2e/%2e%2e/evil'],
    ['encoded dot segments under /t', `/t/${TEACHER}/%2E%2E/%2E%2E`],
    ['plain dot segments', `/t/${TEACHER}/../../evil`],
    ['dot segments in join', '/join/../evil'],
    ['double slash inside the path', '/join/ABC234//evil.com'],
    ['tab to hide the second slash', '/\t/evil.com'],
    ['newline', '/join/ABC234\n'],
    ['carriage return', '/join/ABC234\r\nLocation: https://evil.com'],
    ['leading space', ' /join/ABC234'],
    ['trailing space', '/join/ABC234 '],
    ['query string', '/join/ABC234?x=https://evil.com'],
    ['fragment', '/join/ABC234#//evil.com'],
    ['userinfo trick', '/join/ABC234@evil.com'],
    ['not in the allow-list: home', '/'],
    ['not in the allow-list: admin', '/admin'],
    ['not in the allow-list: teacher area', '/teacher/batches'],
    ['not in the allow-list: sign-in', '/sign-in'],
    ['prefix lookalike', '/joiner/ABC234'],
    ['prefix lookalike /t', '/tx/abc'],
    ['no code after /join', '/join/'],
    ['bare /join', '/join'],
    ['bare /t', '/t'],
    ['no slash at all', 'join/ABC234'],
    ['empty', ''],
    ['very long', '/join/' + 'A'.repeat(500)],
  ])('%s', (_label, raw) => {
    expect(safeReturnPath(raw)).toBeNull();
  });

  it.each([[null], [undefined], [42], [{}], [['/join/ABC234']], [true]])(
    'ignores a value that is not a string: %j',
    (raw) => {
      expect(safeReturnPath(raw)).toBeNull();
    },
  );
});

describe('signInPathFor', () => {
  it('puts a safe return path on the sign-in URL', () => {
    expect(signInPathFor('/join/ABC234')).toBe('/sign-in?' + RETURN_PARAM + '=%2Fjoin%2FABC234');
  });

  it('gives the plain sign-in path when the return path is hostile', () => {
    expect(signInPathFor('//evil.com')).toBe('/sign-in');
    expect(signInPathFor('https://evil.com')).toBe('/sign-in');
    expect(signInPathFor(undefined)).toBe('/sign-in');
  });
});
