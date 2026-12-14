// The pure functions of "Check for updates" (main/update.ts): the number of a tag, the choice of the release, the addresses a
// download may come from (with GitHub's real redirect to release-assets.githubusercontent.com), and the "installed" test.
// The end-to-end test (test/smoke/run-updater.mts) lifts the address check with its probe seam, so these are tested here.
import '../unit/test-names.ts';
import { describe, expect, it } from 'vite-plus/test';
import { canInstall, downloadAllowed, parseVersion, pickRelease } from '../../main/update.ts';

const REPO_HTML = 'https://github.com/delorostislavbiz/kermach/releases/tag/';
const PAGE_DEFAULT = 'https://github.com/delorostislavbiz/kermach/releases';
const exe = { name: 'Kermach-Setup.exe', digest: `sha256:${'a'.repeat(64)}` };
const rel = (tag: string, assets: object[] = [exe], extra: object = {}) => ({
  tag_name: tag,
  draft: false,
  prerelease: false,
  html_url: `${REPO_HTML}${tag}`,
  assets,
  ...extra,
});

describe('parseVersion', () => {
  it('reads the number of an ordinary tag, with or without v', () => {
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('1.2.0')).toEqual([1, 2, 0]);
    expect(parseVersion(' V2 ')).toEqual([2]);
    expect(parseVersion('v1.0.9.1')).toEqual([1, 0, 9, 1]);
  });
  it('reads the -mac suffix as a number too (the choice is made by the release file, not by the tag)', () => {
    expect(parseVersion('v1.0.1-mac')).toEqual([1, 0, 1]);
  });
  it('does not read another suffix, a channel tag or nothing', () => {
    for (const tag of ['next-v1.0.0', 'v1.0.0-beta', 'v1.0.0-mac-x', 'latest', '', null, undefined])
      expect(parseVersion(tag)).toBeNull();
  });
});

describe('pickRelease', () => {
  it('takes the newest number, comparing part by part: 1.0.10 is newer than 1.0.9', () => {
    const r = pickRelease([rel('v1.0.9'), rel('v1.0.10'), rel('v1.0.2')], 'win32');
    expect(r?.version).toBe('1.0.10');
    expect(r?.asset.name).toBe('Kermach-Setup.exe');
  });
  it('skips drafts, pre-releases, channel tags and releases without the system file', () => {
    const r = pickRelease(
      [
        rel('v9.0.0', [exe], { draft: true }),
        rel('v8.0.0', [exe], { prerelease: true }),
        rel('next-v7.0.0'),
        rel('v6.0.0', []),
        rel('v5.0.0', [{ name: 'Kermach-Setup-5.0.0.exe' }]),
        rel('v1.1.1'),
      ],
      'win32',
    );
    expect(r?.version).toBe('1.1.1');
  });
  it('wants Kermach-Setup.exe on Windows and a .dmg on Mac, and nothing elsewhere', () => {
    const list = [rel('v2.0.0', [{ name: 'Kermach-2.0.0.dmg' }]), rel('v1.0.0')];
    expect(pickRelease(list, 'win32')?.version).toBe('1.0.0');
    expect(pickRelease(list, 'darwin')?.version).toBe('2.0.0');
    expect(pickRelease(list, 'linux')).toBeNull();
  });
  // divergence: D-030
  it('ignores a -mac tag on Windows by the tag, even with Kermach-Setup.exe in it; Mac takes it', () => {
    const list = [rel('v99.0.0-mac', [exe, { name: 'Kermach-99.0.0.dmg' }]), rel('v1.0.0')];
    expect(pickRelease(list, 'win32')?.version).toBe('1.0.0');
    expect(pickRelease([list[0]], 'win32')).toBeNull();
    expect(pickRelease(list, 'darwin')?.version).toBe('99.0.0');
  });
  it('answers null for no list, an empty list and a list that is not a list', () => {
    expect(pickRelease([], 'win32')).toBeNull();
    expect(pickRelease(null, 'win32')).toBeNull();
    expect(pickRelease({ message: 'rate limit' }, 'win32')).toBeNull();
    expect(pickRelease([null, 5, 'x'], 'win32')).toBeNull();
  });
  it('keeps the release page only when it is our repository; a foreign address becomes the general page', () => {
    expect(pickRelease([rel('v1.0.0')], 'win32')?.page).toBe(`${REPO_HTML}v1.0.0`);
    expect(pickRelease([rel('v1.0.0', [exe], { html_url: 'https://evil.example/kermach' })], 'win32')?.page).toBe(
      PAGE_DEFAULT,
    );
    expect(
      pickRelease(
        [rel('v1.0.0', [exe], { html_url: 'https://github.com/delorostislavbiz/kermach-evil/releases' })],
        'win32',
      )?.page,
    ).toBe(PAGE_DEFAULT);
  });
});

describe('downloadAllowed', () => {
  const FIRST = 'https://github.com/delorostislavbiz/kermach/releases/download/v1.1.1/Kermach-Setup.exe';
  // What GitHub answers to FIRST: the file lies in its release storage, with a signed query.
  const REAL_REDIRECT =
    'https://release-assets.githubusercontent.com/github-production-release-asset/1234567/6b8c1f0e-0000-4000-8000-000000000000?sp=r&sv=2018-11-09&sr=b&spr=https&se=2026-12-14T20%3A00%3A00Z&rscd=attachment%3B+filename%3DKermach-Setup.exe&rsct=application%2Foctet-stream&skoid=00000000-0000-0000-0000-000000000000';

  it('lets the first address be only our repository releases on github.com over https', () => {
    expect(downloadAllowed(FIRST)).toBe(true);
    expect(downloadAllowed(FIRST, true)).toBe(true);
  });
  it('refuses a first address of another repository, a similar name, another page of ours, http, a port and a login', () => {
    for (const url of [
      'https://github.com/other/kermach/releases/download/v1/Kermach-Setup.exe',
      'https://github.com/delorostislavbiz/kermach-evil/releases/download/v1/Kermach-Setup.exe',
      'https://github.com/delorostislavbiz/kermach/archive/main.zip',
      'http://github.com/delorostislavbiz/kermach/releases/download/v1/Kermach-Setup.exe',
      'https://github.com:8443/delorostislavbiz/kermach/releases/download/v1/Kermach-Setup.exe',
      'https://user:pw@github.com/delorostislavbiz/kermach/releases/download/v1/Kermach-Setup.exe',
      'https://example.com/delorostislavbiz/kermach/releases/download/v1/Kermach-Setup.exe',
      'not a url',
      '',
    ])
      expect(downloadAllowed(url)).toBe(false);
  });
  it('lets a first address not lead straight to githubusercontent.com', () => {
    expect(downloadAllowed(REAL_REDIRECT)).toBe(false);
    expect(downloadAllowed('https://objects.githubusercontent.com/x')).toBe(false);
  });
  it("lets GitHub's real redirect to release-assets.githubusercontent.com pass as a redirect", () => {
    expect(downloadAllowed(REAL_REDIRECT, false)).toBe(true);
    expect(
      downloadAllowed('https://objects.githubusercontent.com/github-production-release-asset-2e65be/1/2', false),
    ).toBe(true);
  });
  it('refuses a redirect to a similar host, to http, to a port, with a login, or to another site', () => {
    for (const url of [
      'https://evilgithubusercontent.com/x',
      'https://githubusercontent.com.evil.example/x',
      'https://release-assets.githubusercontent.com.evil.example/x',
      'http://release-assets.githubusercontent.com/x',
      'https://release-assets.githubusercontent.com:8443/x',
      'https://user:pw@release-assets.githubusercontent.com/x',
      'https://example.com/x',
    ])
      expect(downloadAllowed(url, false)).toBe(false);
  });
});

describe('canInstall', () => {
  const dir = String.raw`C:\Users\someone\AppData\Local\Programs\Kermach`;
  it('is true on Windows when the exe folder is an InstallLocation of the registry', () => {
    expect(canInstall({ platform: 'win32', execDir: dir, locations: [String.raw`D:\Other`, dir] })).toBe(true);
  });
  it('ignores letter case and a trailing slash', () => {
    expect(canInstall({ platform: 'win32', execDir: dir, locations: [`${dir.toUpperCase()}\\`] })).toBe(true);
    expect(canInstall({ platform: 'win32', execDir: `${dir}\\`, locations: [dir.toLowerCase()] })).toBe(true);
  });
  it('is false for another folder, even one that starts the same, and for an empty list', () => {
    expect(canInstall({ platform: 'win32', execDir: dir, locations: [`${dir}-next`] })).toBe(false);
    expect(canInstall({ platform: 'win32', execDir: `${dir}\\bin`, locations: [dir] })).toBe(false);
    expect(canInstall({ platform: 'win32', execDir: dir, locations: [] })).toBe(false);
  });
  it('is false off Windows, with no exe folder, and an empty location does not match an empty folder', () => {
    expect(canInstall({ platform: 'darwin', execDir: dir, locations: [dir] })).toBe(false);
    expect(canInstall({ platform: 'linux', execDir: dir, locations: [dir] })).toBe(false);
    expect(canInstall({ platform: 'win32', execDir: '', locations: [''] })).toBe(false);
    expect(canInstall({ platform: 'win32', execDir: dir, locations: [''] })).toBe(false);
  });
});
