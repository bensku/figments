import { expect, test } from 'bun:test';
import { networkInterfaces } from 'node:os';
import { isPublicAddress, resolvePublic } from './address';

test.each([
    '1.1.1.1',
    '172.15.0.1',
    '172.32.0.1',
    '2606:4700:4700::1111',
])('%s is public', (address) => {
    expect(isPublicAddress(address)).toBe(true);
});

test.each([
    '0.0.0.0',
    '10.1.2.3',
    '100.100.100.100',
    '127.1.2.3',
    '169.254.169.254',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '224.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    '::ffff:1.1.1.1',
    '64:ff9b::7f00:1',
    'fd00::1',
    'fe80::1',
    'ff02::1',
    '2001:0:1234::1',
    '2002:7f00:1::1',
    'localhost',
    '',
])('%s is not public', (address) => {
    expect(isPublicAddress(address)).toBe(false);
});

test('addresses of this machine are never public', () => {
    for (const address of Object.values(networkInterfaces()).flat()) {
        expect(isPublicAddress(address?.address ?? '')).toBe(false);
    }
});

test('allows public addresses in URLs', async () => {
    expect(await resolvePublic(new URL('https://1.1.1.1/'))).toEqual([
        '1.1.1.1',
    ]);
    expect(
        await resolvePublic(new URL('http://[2606:4700:4700::1111]:8080/')),
    ).toEqual(['2606:4700:4700::1111']);
});

test.each([
    ['http://127.0.0.1/', 'is not public'],
    // Other forms of 127.0.0.1
    ['http://2130706433/', 'is not public'],
    ['http://0x7f.1/', 'is not public'],
    ['http://017700000001/', 'is not public'],
    ['http://127.0.0.1./', 'is not public'],
    ['http://[::1]/', 'is not public'],
    ['http://[::ffff:127.0.0.1]/', 'is not public'],
    // Through name resolution
    ['http://localhost/', 'is not public'],
    ['http://user:password@1.1.1.1/', 'credentials'],
    ['http://1.1.1.1:22/', 'port 22'],
    ['file:///etc/passwd', 'only http'],
])('does not allow %s', async (url, error) => {
    await expect(resolvePublic(new URL(url))).rejects.toThrow(error);
});
