import type { ConnectionOptions } from '@temporalio/client';
import * as nodeTls from 'node:tls';
import { describe, expect, it, onTestFinished } from 'vitest';

import { supportIpAddressOverTls } from '../src/client/ip-address-tls';

const NODE_24 = '24.24.0';
const NODE_26 = '26.15.1';
const CA = Buffer.from('private CA');

// Added in Node 22.15 and 22.19.
const { rootCertificates, getCACertificates, setDefaultCACertificates } = nodeTls as typeof nodeTls & {
  getCACertificates?: (type: 'default') => string[];
  setDefaultCACertificates?: (certificates: readonly string[]) => void;
};

describe('supportIpAddressOverTls', () => {
  it.each([
    ['10.0.0.5:7233', '10.0.0.5'],
    ['10.0.0.5', '10.0.0.5'],
    ['[fd00::5]:7233', 'fd00::5'],
    ['[fd00::5]', 'fd00::5'],
  ])('checks the certificate of %s against %s and sends no address as the server name', (address, host) => {
    const options = supportIpAddressOverTls({ address, tls: { serverRootCACertificate: CA } }, NODE_26);

    expect(options).toEqual({
      address,
      tls: { serverRootCACertificate: CA, verificationServerNames: [host] },
      channelArgs: { 'grpc.ssl_target_name_override': 'temporal.invalid' },
    });
  });

  it('keeps the client certificate, the API key and other channel options', () => {
    const clientCertPair = { crt: Buffer.from('crt'), key: Buffer.from('key') };
    const options = supportIpAddressOverTls(
      {
        address: '10.0.0.5:7233',
        apiKey: 'synthetic-key',
        tls: { serverRootCACertificate: CA, clientCertPair },
        channelArgs: { 'grpc.keepalive_time_ms': 1000 },
      },
      NODE_26,
    );

    expect(options).toMatchObject({
      apiKey: 'synthetic-key',
      tls: { clientCertPair },
      channelArgs: { 'grpc.keepalive_time_ms': 1000 },
    });
  });

  it.each<[string, ConnectionOptions]>([
    ['tls: true', { address: '10.0.0.5:7233', tls: true }],
    ['an API key, which turns TLS on', { address: '10.0.0.5:7233', apiKey: 'synthetic-key' }],
  ])('trusts the default CAs with %s', (_label, connectionOptions) => {
    const { tls } = supportIpAddressOverTls(connectionOptions, NODE_26);

    if (typeof tls !== 'object' || tls === null) throw new Error('expected a TLS config');
    expect(tls.verificationServerNames).toEqual(['10.0.0.5']);
    expect(Buffer.from(tls.serverRootCACertificate ?? []).toString()).toContain(rootCertificates[0]);
  });

  it('trusts the CAs Node trusts by default, not only the bundled ones', ({ skip }) => {
    if (!getCACertificates || !setDefaultCACertificates) return skip();

    const defaultCertificates = getCACertificates('default');
    onTestFinished(() => setDefaultCACertificates(defaultCertificates));
    setDefaultCACertificates(rootCertificates.slice(0, 1));

    const { tls } = supportIpAddressOverTls({ address: '10.0.0.5:7233', tls: true }, NODE_26);

    expect(tls).toMatchObject({ serverRootCACertificate: Buffer.from(getCACertificates('default').join('\n')) });
  });

  it('applies from Node 25.0.0', () => {
    const { tls } = supportIpAddressOverTls({ address: '10.0.0.5:7233', tls: true }, '25.0.0');

    expect(tls).toMatchObject({ verificationServerNames: ['10.0.0.5'] });
  });

  it('keeps the names the caller wants the certificate checked against', () => {
    const verificationServerNames = ['temporal.internal'];
    const { tls } = supportIpAddressOverTls(
      { address: '10.0.0.5:7233', tls: { serverRootCACertificate: CA, verificationServerNames } },
      NODE_26,
    );

    expect(tls).toMatchObject({ verificationServerNames });
  });

  it.each<[string, ConnectionOptions, string]>([
    ['Node 24, which still accepts an address', { address: '10.0.0.5:7233', tls: true }, NODE_24],
    ['a host name', { address: 'temporal.internal:7233', tls: true }, NODE_26],
    ['no address', { tls: true }, NODE_26],
    ['plaintext', { address: '10.0.0.5:7233' }, NODE_26],
    ['plaintext asserted next to an API key', { address: '10.0.0.5:7233', tls: false, apiKey: 'key' }, NODE_26],
    ['serverNameOverride', { address: '10.0.0.5:7233', tls: { serverNameOverride: 'temporal.internal' } }, NODE_26],
    [
      'a server name set as a channel option',
      { address: '10.0.0.5:7233', tls: true, channelArgs: { 'grpc.ssl_target_name_override': 'temporal.internal' } },
      NODE_26,
    ],
  ])('changes nothing for %s', (_label, options, nodeVersion) => {
    expect(supportIpAddressOverTls(options, nodeVersion)).toBe(options);
  });
});
