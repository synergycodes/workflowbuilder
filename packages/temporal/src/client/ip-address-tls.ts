import type { ConnectionOptions } from '@temporalio/client';
import { isIP } from 'node:net';
import * as nodeTls from 'node:tls';

const SERVER_NAME_OPTION = 'grpc.ssl_target_name_override';

// Sent instead of the address. The .invalid domain is reserved, so it names no real server.
const PLACEHOLDER_SERVER_NAME = 'temporal.invalid';

/**
 * Keeps TLS to an IP address working on Node 25 and newer, which throw when the TLS server name
 * is an IP address. The certificate is still checked against the address itself. That check needs
 * Temporal SDK 1.27 or newer; an older one refuses the certificate.
 */
export function supportIpAddressOverTls(
  options: ConnectionOptions,
  nodeVersion: string = process.versions.node,
): ConnectionOptions {
  const tls = options.tls ?? options.apiKey !== undefined;
  const host = hostOf(options.address ?? '');
  if (!tls || isIP(host) === 0 || !refusesIpServerName(nodeVersion)) return options;

  const tlsConfig = tls === true ? {} : tls;
  if (tlsConfig.serverNameOverride || options.channelArgs?.[SERVER_NAME_OPTION]) return options;

  return {
    ...options,
    tls: {
      ...tlsConfig,
      verificationServerNames: tlsConfig.verificationServerNames ?? [host],
      // Temporal rejects verificationServerNames without an explicit CA.
      serverRootCACertificate: tlsConfig.serverRootCACertificate ?? defaultCaCertificates(),
    },
    channelArgs: { ...options.channelArgs, [SERVER_NAME_OPTION]: PLACEHOLDER_SERVER_NAME },
  };
}

function refusesIpServerName(nodeVersion: string): boolean {
  return Number.parseInt(nodeVersion, 10) >= 25;
}

function hostOf(address: string): string {
  const ipv6 = /^\[(.+)\](?::\d+)?$/.exec(address)?.[1];
  return ipv6 ?? address.replace(/:\d+$/, '');
}

// Added in Node 22.15.
type TlsWithCaLookup = typeof nodeTls & { getCACertificates?: (type: 'default') => string[] };

function defaultCaCertificates(): Uint8Array {
  // Unlike rootCertificates, this includes NODE_EXTRA_CA_CERTS.
  const certificates = (nodeTls as TlsWithCaLookup).getCACertificates?.('default') ?? nodeTls.rootCertificates;
  return Buffer.from(certificates.join('\n'));
}
