import { PlanService } from "#core/features/agent/services/PlanService.ts";
import type { zData, zDataPart } from "#core/features/data/types/part.ts";

const call = (id: string, name: string, input: unknown): zDataPart =>
	({ id, type: "toolCall", name, input }) as zDataPart;

const result = (
	id: string,
	name: string,
	value: unknown,
	error?: boolean,
): zDataPart =>
	({
		id,
		type: "toolResult",
		name,
		output: [{ id: `${id}-out`, type: "json", value }],
		...(error ? { error } : {}),
	}) as zDataPart;

const of = (...parts: zDataPart[]): { data: zData }[] => [{ data: [parts] }];

const proposal = {
	plan: "# Tidy\n\nWeed, then mow.",
	steps: ["Weed the beds", "Mow the lawn"],
};

describe("PlanService.getCurrent", () => {
	it("is null without a plan", () => {
		expect(PlanService.getCurrent(of())).toBeNull();
	});

	it("waits on a proposal with no result yet", () => {
		expect(
			PlanService.getCurrent(of(call("p1", "propose_plan", proposal))),
		).toEqual({
			id: "p1",
			plan: proposal.plan,
			steps: [
				{ content: "Weed the beds", status: "pending" },
				{ content: "Mow the lawn", status: "pending" },
			],
			status: "proposed",
		});
	});

	it("follows a proposal from revising to accepted, then its progress", () => {
		const plan = PlanService.getCurrent(
			of(
				call("p1", "propose_plan", proposal),
				result("p1", "propose_plan", { accepted: false, notes: "Edge too" }),
				call("p2", "propose_plan", {
					...proposal,
					steps: [...proposal.steps, "Edge the lawn"],
				}),
				result("p2", "propose_plan", { accepted: true }),
				call("u1", "update_plan", {
					steps: [
						{ step: "Weed the beds", status: "completed" },
						{ step: "Mow the lawn", status: "in_progress" },
						{ step: "Edge the lawn", status: "cancelled" },
					],
				}),
			),
		);
		expect(plan).toMatchObject({
			id: "p2",
			status: "accepted",
			steps: [
				{ status: "completed" },
				{ status: "in_progress" },
				{ status: "cancelled" },
			],
		});
	});

	it("marks a proposal sent back for changes as revising", () => {
		expect(
			PlanService.getCurrent(
				of(
					call("p1", "propose_plan", proposal),
					result("p1", "propose_plan", { accepted: false }),
				),
			)?.status,
		).toBe("revising");
	});

	it("reads other agents' plans and to-do lists", () => {
		expect(
			PlanService.getCurrent(
				of(
					call("t1", "TodoWrite", {
						todos: [{ content: "Look around", status: "completed" }],
					}),
					call("e1", "ExitPlanMode", { plan: "Do it" }),
					result("e1", "ExitPlanMode", "ok"),
				),
			),
		).toEqual({
			id: "e1",
			plan: "Do it",
			// A proposal without steps keeps the list it follows.
			steps: [{ content: "Look around", status: "completed" }],
			status: "accepted",
		});
	});
});
