/**
 * Shared URL validation & SSRF protection utilities used by both Electron main (PDF renderer)
 * and the background worker (open web connectors, RSS feeds, Readability extractor).
 */

function isPrivateOrReservedIpv4(a: number, b: number, c: number, d: number): boolean {
  if (
    !Number.isInteger(a) ||
    !Number.isInteger(b) ||
    !Number.isInteger(c) ||
    !Number.isInteger(d) ||
    a < 0 ||
    a > 255 ||
    b < 0 ||
    b > 255 ||
    c < 0 ||
    c > 255 ||
    d < 0 ||
    d > 255
  ) {
    return true;
  }

  // 0.0.0.0/8 ("this network"), 10.0.0.0/8 (RFC1918), 127.0.0.0/8 (loopback)
  if (a === 0 || a === 10 || a === 127) return true;
  // 100.64.0.0/10 (CGNAT / Shared Address Space)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 169.254.0.0/16 (Link-local & Cloud Metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments), 192.0.2.0/24 (TEST-NET-1), 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (Benchmarking), 198.51.100.0/24 (TEST-NET-2), 203.0.113.0/24 (TEST-NET-3)
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 (Multicast) & 240.0.0.0/4 (Reserved / Broadcast 255.255.255.255)
  if (a >= 224) return true;

  return false;
}

function isPrivateOrReservedIpv6(host: string): boolean {
  const lower = host.toLowerCase();

  // Loopback / unspecified (compressed or expanded)
  if (
    lower === '::' ||
    lower === '::1' ||
    /^0(:0){0,7}$/.test(lower) ||
    /^(0+:){7}0*1$/.test(lower)
  ) {
    return true;
  }

  // IPv4-mapped IPv6 in dotted form (e.g. ::ffff:127.0.0.1)
  const mappedDotted = lower.match(
    /^(?:::ffff:|(?:0+:){5}ffff:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/,
  );
  if (mappedDotted) {
    return isPrivateOrReservedIpv4(
      Number(mappedDotted[1]),
      Number(mappedDotted[2]),
      Number(mappedDotted[3]),
      Number(mappedDotted[4]),
    );
  }

  // IPv4-mapped IPv6 in WHATWG-normalized hex form (e.g. ::ffff:7f00:1)
  const mappedHex = lower.match(/^(?:::ffff:|(?:0+:){5}ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = Number.parseInt(mappedHex[1]!, 16);
    const lo = Number.parseInt(mappedHex[2]!, 16);
    return isPrivateOrReservedIpv4((hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff);
  }

  // Unique local (fc00::/7), link-local (fe80::/10 -> fe80..febf), multicast (ff00::/8)
  const firstGroup = lower.split(':')[0] ?? '';
  if (firstGroup.length >= 2) {
    const padded = firstGroup.padStart(4, '0');
    const firstByte = Number.parseInt(padded.slice(0, 2), 16);
    const firstTenBits = Number.parseInt(padded, 16) >> 6;
    if ((firstByte & 0xfe) === 0xfc) return true; // fc00::/7
    if (firstTenBits === 0x3fa) return true; // fe80::/10 (0b1111111010)
    if (firstByte === 0xff) return true; // ff00::/8
  }

  return false;
}

/**
 * Allows strictly http:// or https:// URLs (including localhost for local LLM endpoints).
 */
export function isHttpOrHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Rejects loopback, link-local, RFC1918/private, IPv4-mapped IPv6, multicast, and internal
 * addresses to prevent SSRF when scraping, probing, or rendering third-party URLs.
 */
export function isPublicHttpUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  if (parsed.username || parsed.password) {
    return false;
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }

  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    return !isPrivateOrReservedIpv4(
      Number(ipv4[1]),
      Number(ipv4[2]),
      Number(ipv4[3]),
      Number(ipv4[4]),
    );
  }

  if (host.includes(':')) {
    return !isPrivateOrReservedIpv6(host);
  }

  return true;
}
