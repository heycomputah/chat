import { type LookupAddress, lookup } from "node:dns";
import { BlockList, isIP, type LookupFunction } from "node:net";

/** Everything in IPv4 that is not a public, unicast address. */
const blocked = new BlockList();
for (const [network, prefix] of [
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.88.99.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 4],
	["240.0.0.0", 4],
] as const)
	blocked.addSubnet(network, prefix, "ipv4");

// Within the public range of IPv6, but reserved or wrapping an IPv4 address.
for (const [network, prefix] of [
	["2001::", 23],
	["2001:db8::", 32],
	["2002::", 16],
	["3fff::", 20],
] as const)
	blocked.addSubnet(network, prefix, "ipv6");

/** The only range IPv6 hands out for public use: loopback, link-local, unique
 * local, and mapped or translated IPv4 addresses are all outside of it. */
const publicIpv6 = new BlockList();
publicIpv6.addSubnet("2000::", 3, "ipv6");

const LOCAL_SUFFIXES = [
	"localhost",
	"local",
	"internal",
	"intranet",
	"lan",
	"home",
	"home.arpa",
];

export class BlockedHostError extends Error {
	override name = "BlockedHostError";
}

/**
 * Keeps requests made on a user's behalf out of the server's own network.
 */
export const HostUtils = {
	/** Whether an IP address is on the public internet. */
	isPublicAddress: (address: string) => {
		switch (isIP(address)) {
			case 4:
				return !blocked.check(address, "ipv4");
			case 6:
				return (
					publicIpv6.check(address, "ipv6") && !blocked.check(address, "ipv6")
				);
			default:
				return false;
		}
	},

	/** A URL's host as a connection takes it: an IPv6 address without brackets. */
	getHostname: (url: URL) =>
		url.hostname.replace(/^\[(.*)\]$/, "$1").replace(/\.$/, ""),

	/**
	 * Throws for a URL that is local on its face. A name can still resolve to a
	 * local address, which only {@link HostUtils.lookup} sees.
	 */
	assertPublic: (url: URL) => {
		if (url.protocol !== "http:" && url.protocol !== "https:")
			throw new BlockedHostError(`Unsupported protocol: ${url.protocol}`);
		const hostname = HostUtils.getHostname(url).toLowerCase();
		const local = isIP(hostname)
			? !HostUtils.isPublicAddress(hostname)
			: !hostname ||
				LOCAL_SUFFIXES.some(
					(suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`),
				);
		if (local)
			throw new BlockedHostError(`Local hosts are not allowed: ${hostname}`);
	},

	/**
	 * A connection's `lookup` that refuses names with a local address. Checked
	 * here, on the addresses that are then connected to, so a name can't resolve
	 * to a public address for the check and a local one for the connection.
	 */
	lookup: ((hostname, options, callback) => {
		lookup(
			hostname,
			{ ...options, all: true },
			(error, addresses: LookupAddress[]) => {
				if (error) return callback(error, "", 0);
				if (
					!addresses.length ||
					addresses.some(({ address }) => !HostUtils.isPublicAddress(address))
				)
					return callback(
						new BlockedHostError(`Local hosts are not allowed: ${hostname}`),
						"",
						0,
					);
				if (options.all) return callback(null, addresses);
				callback(null, addresses[0].address, addresses[0].family);
			},
		);
	}) satisfies LookupFunction as LookupFunction,
} as const;
