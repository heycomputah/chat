import { HostUtils } from "#server/features/proxy/utils/HostUtils.ts";

describe("HostUtils", () => {
	it.each([
		"http://localhost:8009",
		"http://api.localhost",
		"http://localhost.",
		"http://nas.local",
		"http://router.home.arpa",
		"http://metadata.google.internal",
		"http://127.0.0.1",
		// Other spellings of loopback.
		"http://127.1",
		"http://2130706433",
		"http://0x7f.0.0.1",
		"http://0",
		"http://10.1.2.3",
		"http://172.31.0.1",
		"http://192.168.1.1",
		"http://100.64.0.1",
		"http://169.254.169.254/latest/meta-data",
		"http://[::1]",
		"http://[::]",
		"http://[fe80::1]",
		"http://[fd00::1]",
		"http://[::ffff:127.0.0.1]",
		"http://[64:ff9b::7f00:1]",
		"http://[2002:7f00:1::]",
		"ftp://example.com",
		"file:///etc/passwd",
	])("refuses %s", (url) => {
		expect(() => HostUtils.assertPublic(new URL(url))).toThrow();
	});

	it.each([
		"https://example.com/mcp",
		"https://localhost.example.com",
		"http://172.32.0.1",
		"http://1.1.1.1:8080",
		"http://[2606:4700:4700::1111]",
	])("allows %s", (url) => {
		expect(() => HostUtils.assertPublic(new URL(url))).not.toThrow();
	});

	it("refuses a name that resolves to a local address", async () => {
		// Resolved by the system without a network, to loopback.
		for (const all of [true, false])
			await expect(
				new Promise((resolve, reject) =>
					HostUtils.lookup("localhost", { all }, (error, address) =>
						error ? reject(error) : resolve(address),
					),
				),
			).rejects.toThrow("Local hosts are not allowed");
	});
});
