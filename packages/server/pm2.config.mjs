export const apps = [
	{
		name: "server",
		script: "node",
		// V8 must collect well before pm2's limit: by default its heap may grow to
		// about half of RAM, so garbage alone crossed 512M and pm2 restarted it.
		args: "--max-old-space-size=384 ./src/server.ts",
		exec_mode: "fork",
		instances: 1,
		autorestart: true,
		watch: false,
		max_memory_restart: "768M",
	},
];
