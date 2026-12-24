import { CommonUtils } from "#core/core/utils/CommonUtils.ts";
import type {
	MemorySearchResult,
	MemorySource,
	MemoryState,
} from "#core/features/data/types/memory.ts";
import type { MessageLike } from "#core/features/data/types/message.ts";
import type { zUser } from "#core/features/data/types/user.ts";
import { createEmbeddingCapability } from "#server/core/capabilities/createEmbeddingCapability.ts";
import { MemorySearchService } from "#server/features/chat/services/MemorySearchService.ts";
import { SearchUtils } from "#server/features/chat/utils/SearchUtils.ts";
import { EmbeddingService } from "#server/features/embedding/services/EmbeddingService.ts";

/** Sending a message waits on its embedding, so not for long. */
const EMBEDDING_TIMEOUT_MS = 10 * 1000;

const MEMORY_BOILERPLATE = `<memory id="" category="" stability="" learned="">\n\n</memory>`;

export const MemoryRetrievalService = {
	withinBudget: <
		T extends Pick<
			MemoryState,
			"fact" | "category" | "stability" | "createdAt"
		>,
	>(
		memories: T[],
		tokens: number,
	): T[] => {
		let remaining = tokens * 3;
		return memories.filter((memory) => {
			const size =
				MEMORY_BOILERPLATE.length +
				memory.fact.length +
				memory.category.length +
				memory.stability.length +
				CommonUtils.formatDate({ date: memory.createdAt, relative: true })
					.length;
			if (size > remaining) return false;
			remaining -= size;
			return true;
		});
	},

	embed: async ({
		user,
		text,
		message,
	}: {
		user: zUser;
		text: string;
		message?: MessageLike;
	}) => {
		const stored = await EmbeddingService.getMessageEmbedding({
			user,
			message,
		});
		if (stored) return stored;

		if (!text.trim() || !user.settings.embeddingConfig) return undefined;

		try {
			const capability = await createEmbeddingCapability({ user });
			// Unusable vectors are dropped here, as they could not be stored either.
			const embedding = SearchUtils.embedding(
				await capability.runEmbedding({
					text,
					signal: AbortSignal.timeout(EMBEDDING_TIMEOUT_MS),
				}),
			);

			if (embedding && message) {
				const id = typeof message === "string" ? message : message.id;
				await globalThis.db.orm.public.Message.where({
					id,
					userId: user.id,
				})
					.where((message) => message.embedding.isNull())
					.updateAndCount({ embedding });
			}

			return embedding;
		} catch (error) {
			console.warn(
				"[MemoryRetrievalService] embedding unavailable; using lexical retrieval",
				error,
			);
			return undefined;
		}
	},

	build: async ({
		user,
		text,
		message,
		tokens,
		embed = true,
		more,
	}: {
		user: zUser;
		text: string;
		message?: MessageLike;
		tokens: number;
		embed?: boolean;
		more: boolean;
	}): Promise<{ memories: MemorySearchResult[]; embedding?: number[] }> => {
		if (tokens <= 0) return { memories: [] };

		let embedding =
			embed && text.trim()
				? await MemoryRetrievalService.embed({
						user,
						text,
						message,
					})
				: undefined;

		const search = (searchEmbedding?: number[]) =>
			MemorySearchService.searchMemories({
				user,
				searchText: text,
				searchEmbedding,
				limit: more ? 300 : 100,
				minConfidence: more ? 0 : 0.5,
				tokens,
			});

		let memories: MemorySearchResult[];
		try {
			memories = await search(embedding);
		} catch (error) {
			if (!embedding) throw error;
			// The database takes only so many dimensions, for one.
			console.warn(
				"[MemoryRetrievalService] embedding unusable; using lexical retrieval",
				error,
			);
			embedding = undefined;
			memories = await search();
		}

		return {
			memories: MemoryRetrievalService.withinBudget(memories, tokens),
			embedding,
		};
	},

	retrieve: async ({
		user,
		messages,
		tokens,
	}: {
		user: zUser;
		messages: MemorySource[];
		tokens: number;
	}): Promise<MemorySearchResult[][]> => {
		if (tokens <= 0) return messages.map(() => []);

		const ids = messages.flatMap((source) => ("id" in source ? source.id : []));
		// Only the ids: a message's content, embedding and metadata can be many MB.
		const rows = ids.length
			? await globalThis.db.orm.public.Message.where({
					userId: user.id,
					author: "USER",
				})
					.where((message) => message.id.in([...new Set(ids)]))
					.select("id")
					.include("context", (memory) =>
						memory.select(
							"id",
							"fact",
							"category",
							"stability",
							"evidence",
							"confidence",
							"createdAt",
							"updatedAt",
						),
					)
					.all()
			: [];
		const contexts = new Map(rows.map((row) => [row.id, row.context]));

		const result = await Promise.all(
			messages.map(async (source): Promise<MemorySearchResult[]> => {
				if ("text" in source) {
					const { memories } = await MemoryRetrievalService.build({
						user,
						text: source.text.trim().length > 0 ? source.text : "a",
						tokens,
						embed: false,
						more: true,
					});
					return memories;
				}
				return MemoryRetrievalService.withinBudget(
					contexts.get(source.id) ?? [],
					tokens,
				);
			}),
		);

		const seen = new Set<string>();
		return result.map((memories) =>
			memories.filter((memory) => {
				if (seen.has(memory.id)) return false;
				seen.add(memory.id);
				return true;
			}),
		);
	},
} as const;
