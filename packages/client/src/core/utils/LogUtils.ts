/** The most kept of one line, in characters. */
const MAX_LINE = 50_000;

/** The most kept of one string. */
const MAX_STRING = 5_000;

const MAX_DEPTH = 16;

const formatSize = (bytes: number) =>
	bytes < 1024
		? `${bytes} B`
		: bytes < 1024 * 1024
			? `${(bytes / 1024).toFixed(1)} KB`
			: `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** A stand-in for raw bytes, which are of no use to read in a log. */
const describeBinary = (value: object) => {
	if (value instanceof ArrayBuffer || ArrayBuffer.isView(value))
		return `[${value.constructor.name} ${formatSize(value.byteLength)}]`;
	if (typeof Blob !== "undefined" && value instanceof Blob)
		return `[${value.constructor.name} ${value.type} ${formatSize(value.size)}]`;
};

export const LogUtils = {
	/**
	 * Copies logged values, leaving out binary data and cutting short what is
	 * large, so that the copy holds on to none of the original. Its work is
	 * bounded along with its size, however much was logged.
	 */
	compact: (values: unknown[], max = MAX_LINE) => {
		let size = 0;
		const parents = new Set<object>();

		const copyString = (value: string) => {
			const length = Math.min(
				value.length,
				MAX_STRING,
				Math.max(0, max - size),
			);
			size += length;
			if (length === value.length) return value;
			// Engines keep a slice as a view of the whole string, which would hold
			// all of it in memory: parsing it anew makes a string of its own.
			return JSON.parse(
				JSON.stringify(
					`${value.slice(0, length)}… (${value.length - length} more characters)`,
				),
			) as string;
		};

		/** Copies each entry until there is no more room, then says how many are left. */
		const copyEach = <T>(
			entries: Iterable<T>,
			total: number,
			add: (entry: T) => void,
			onRest: (rest: string) => void,
		) => {
			let count = 0;
			for (const entry of entries) {
				if (size >= max) {
					onRest(`… (${total - count} more)`);
					return;
				}
				add(entry);
				count++;
			}
		};

		const copyKeys = (value: object, target: Record<string, unknown>) => {
			const keys = Object.keys(value);
			copyEach(
				keys,
				keys.length,
				(key) => {
					size += key.length;
					let property: unknown;
					try {
						property = (value as Record<string, unknown>)[key];
					} catch {
						property = "[unreadable]";
					}
					// Defined, as assigning `__proto__` would set the prototype.
					Object.defineProperty(target, key, {
						value: copy(property),
						enumerable: true,
						configurable: true,
						writable: true,
					});
				},
				(rest) => {
					target["…"] = rest;
				},
			);
			return target;
		};

		const copyObject = (value: object): unknown => {
			if (Array.isArray(value)) {
				const result: unknown[] = [];
				copyEach(
					value,
					value.length,
					(item) => result.push(copy(item)),
					(rest) => result.push(rest),
				);
				return result;
			}
			if (value instanceof Map) {
				const result = new Map<unknown, unknown>();
				copyEach(
					value,
					value.size,
					([key, item]) => result.set(copy(key), copy(item)),
					(rest) => result.set("…", rest),
				);
				return result;
			}
			if (value instanceof Set) {
				const result = new Set<unknown>();
				copyEach(
					value,
					value.size,
					(item) => result.add(copy(item)),
					(rest) => result.add(rest),
				);
				return result;
			}
			if (value instanceof Error) {
				// Still an error, for its stack to be shown as one.
				const result = new Error(copyString(String(value.message)));
				const define = (key: string, property: unknown) =>
					Object.defineProperty(result, key, {
						value: property,
						configurable: true,
						writable: true,
					});
				define("name", copyString(String(value.name)));
				define("stack", value.stack && copyString(String(value.stack)));
				if (value.cause !== undefined) define("cause", copy(value.cause));
				if (value instanceof AggregateError)
					define("errors", copy(value.errors));
				return copyKeys(value, result as unknown as Record<string, unknown>);
			}
			// Dates, promises, and the like keep nothing in properties, and little
			// besides, so they are left as they are.
			const prototype = Object.getPrototypeOf(value);
			if (
				prototype !== null &&
				prototype !== Object.prototype &&
				!Object.keys(value).length
			)
				return value;
			return copyKeys(value, {});
		};

		const copy = (value: unknown): unknown => {
			if (typeof value === "string") return copyString(value);
			// Everything counts for something, for long lists of small values.
			size += 8;
			if (typeof value === "function")
				return `[Function ${value.name || "anonymous"}]`;
			if (typeof value !== "object" || value === null) return value;
			const binary = describeBinary(value);
			if (binary) return binary;
			if (parents.has(value)) return "[Circular]";
			if (parents.size >= MAX_DEPTH) return "[…]";
			parents.add(value);
			try {
				return copyObject(value);
			} catch {
				return "[unreadable]";
			} finally {
				parents.delete(value);
			}
		};

		return { data: values.map(copy), size };
	},
} as const;
