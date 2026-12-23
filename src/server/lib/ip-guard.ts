import net from 'node:net';
import ipaddr from 'ipaddr.js';

// Explicit IPv4 deny-list (ROADMAP §8.2). Anything ipaddr.js does not classify as `unicast` is denied too.
const BLOCKED_V4: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
  ['255.255.255.255', 32],
];
const V4_RANGES = BLOCKED_V4.map(([a, bits]) => [ipaddr.IPv4.parse(a), bits] as const);
const V6_GLOBAL_UNICAST = ipaddr.IPv6.parseCIDR('2000::/3');
const V6_BLOCKED = ['2001:db8::/32', '2002::/16', '64:ff9b::/96', '100::/64', '2001::/23'].map((c) =>
  ipaddr.IPv6.parseCIDR(c),
);

/** True only for public, globally routable unicast addresses. Invalid input → false. */
export function isPublicAddress(address: string): boolean {
  const bare = address.replace(/^\[|\]$/g, '').split('%')[0]!;
  if (!net.isIP(bare)) return false;
  let ip: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    ip = ipaddr.parse(bare);
  } catch {
    return false;
  }
  if (ip.kind() === 'ipv6') {
    const v6 = ip as ipaddr.IPv6;
    // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d) are unwrapped and checked as IPv4.
    if (v6.isIPv4MappedAddress()) return isPublicV4(v6.toIPv4Address());
    const parts = v6.parts;
    if (parts.slice(0, 6).every((p) => p === 0) && (parts[6] !== 0 || parts[7]! > 1)) {
      return isPublicV4(
        ipaddr.IPv4.parse(`${parts[6]! >> 8}.${parts[6]! & 255}.${parts[7]! >> 8}.${parts[7]! & 255}`),
      );
    }
    if (!v6.match(V6_GLOBAL_UNICAST)) return false;
    if (V6_BLOCKED.some((r) => v6.match(r))) return false;
    return v6.range() === 'unicast';
  }
  return isPublicV4(ip as ipaddr.IPv4);
}

function isPublicV4(ip: ipaddr.IPv4): boolean {
  if (V4_RANGES.some(([range, bits]) => ip.match(range, bits))) return false;
  return ip.range() === 'unicast';
}
