/**
 * TLS verification for connections to a Lutron processor (LEAP and IPL).
 *
 * The chain is checked against the CA configured for the host. That alone does
 * not identify the processor: the CA is Lutron's root, which signs every
 * processor, and processors are reached by IP while their certificates name
 * them `radiora3-<mac>-server`. So the certificate must also carry the
 * `serverName` configured for the host.
 */

import { readFileSync } from "fs";
import { resolve } from "path";
import { type ConnectionOptions, checkServerIdentity } from "tls";
import { config, ROOT } from "./config";

/** `ca`, `rejectUnauthorized` and `checkServerIdentity` for a processor at `host`. */
export function processorTlsVerify(
  host: string,
): Pick<
  ConnectionOptions,
  "ca" | "rejectUnauthorized" | "checkServerIdentity"
> {
  const proc = config.processors[host];
  if (!proc?.ca) {
    throw new Error(
      `No CA configured for ${host}: set processors["${host}"].ca in config.json`,
    );
  }
  return {
    ca: readFileSync(resolve(ROOT, proc.ca)),
    rejectUnauthorized: true,
    checkServerIdentity: serverIdentityCheck(host, proc.serverName),
  };
}

/**
 * The identity check for a processor: the certificate must name `expected`.
 * Node runs it only after the chain has verified, so with no `expected` it
 * reports the name the processor presented, for the user to confirm and pin.
 */
export function serverIdentityCheck(
  host: string,
  expected: string | undefined,
): NonNullable<ConnectionOptions["checkServerIdentity"]> {
  return (_host, cert) => {
    if (!expected) {
      return new Error(
        `${host} presented a Lutron-signed certificate for "${cert.subject.CN}" but config.json ` +
          `has no serverName for it. If that is your processor, set processors["${host}"].serverName to it.`,
      );
    }
    return checkServerIdentity(expected, cert);
  };
}

/** The Designer-issued client certificate the IPL tools authenticate with. */
export function iplClientCert() {
  const dir = resolve(ROOT, "certs", "designer");
  return {
    cert: readFileSync(resolve(dir, "ipl_client_cert.pem")),
    key: readFileSync(resolve(dir, "ipl_client_key.pem")),
  };
}
