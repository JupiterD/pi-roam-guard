import { reusableNative } from "./native.ts";
import { record, withdraw } from "./history.ts";
import { shell } from "./shell.ts";
import { resolve } from "node:path";
import {
	type Ctx,
	withCancel,
	reportError,
	type Context,
	type NativeWatchable,
	until,
	type PiRoamPrincipal,
	Workspace,
	contribute,
	defineFacet,
	obj,
	opt,
	type RequestId,
	type WorkspaceId,
	SessionRequests,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationId, conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	admitBySessionAccess,
	chord,
	defineExtension,
	defineSignal,
	type TaskGraph,
	type Harness,
	defineTool,
	hook,
	raiseAsAgents,
	RequestSettled,
	ToolTask,
	WorkerRuntime,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import {
	HarnessPlugins,
	type OpenHarness,
	type HeldThing,
	HeldThings,
	type Holding,
	SessionHarness,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	Decision,
	approval,
	change,
	guard,
	guardError,
	labels,
	Permissions,
	SessionPolicy,
	Status,
	Target,
	proposal,
	type Answer,
	type Proposal,
} from "./plugin.ts";
import { decide, sameRules, type Operation } from "./rules.ts";

const pendingKey = guard.id("pending");
type Pending = { floating?: boolean; request: RequestId; identity: string };
const changeName = "guard_change";

const Reviewed = defineSignal({ name: guard.id("reviewed"), version: 1, schema: Decision });
const Released = defineSignal({ name: guard.id("released"), version: 1, schema: obj({}) });

// 以已持久化的休眠信号为准。重启后从任务图恢复，停止或切换 Harness 时取消等待。
function pending(graph: TaskGraph) {
	return Object.values(graph.tasks).flatMap(({ id, conversationId, abortRequested, state }) => {
		if (abortRequested || state.status !== "sleeping") return [];
		return (state.signals ?? []).map(({ signal, key }) => ({ id, conversation: conversationKey(conversationId), signal, key }));
	});
}

async function followApprovals(runtime: WorkerRuntime, durable: Harness, context: Context) {
	const graph = await durable.watchTaskGraph(context);
	const watching = new Map<string, ReturnType<typeof withCancel>>();
	function refresh() {
		const { tasks } = graph.value;
		const live = new Set<string>();
		for (const { id, signal, key } of pending(graph.value)) {
			if (signal !== Reviewed.name && signal !== Released.name) continue;
			if (signal === Released.name && tasks[key]) continue;
			const name = `${id}/${key}`;
			live.add(name);
			if (watching.has(name)) continue;
			const wait = withCancel(context);
			watching.set(name, wait);
			const ctx = wait.context;
			async function deliver() {
				if (signal === Released.name) return durable.signal(id, Released, key, {}, ctx);
				const request = key as RequestId;
				const answer = await runtime.host.root(async (c) => {
					const requests = await c.get(SessionRequests, { session: runtime.session });
					const row = await requests.read({ request }, c);
					if (row.type !== approval.name) return { status: "closed" as const };
					return (await c.get(SessionPolicy, {})).wait({ request }, c);
				}, ctx);
				return durable.signal(id, Reviewed, key, answer, ctx);
			}
			void deliver().catch((error) => {
				if (ctx.abortSignal?.aborted) return;
				reportError("Guard approval", error, ctx);
				const retry = setTimeout(() => { watching.delete(name); refresh(); }, 2000);
				ctx.abortSignal?.addEventListener("abort", () => clearTimeout(retry), { once: true });
			});
		}
		for (const [name, wait] of watching) {
			if (live.has(name)) continue;
			watching.delete(name);
			wait.cancel();
		}
	}
	try {
		graph.start(async () => refresh());
		refresh();
		await graph.closed;
	} finally {
		for (const wait of watching.values()) wait.cancel();
		await graph.stop();
	}
}

async function analyze(
	name: string,
	args: Record<string, unknown>,
	breaks: number[],
	cwd?: string,
): Promise<Operation[]> {
	if (name === "bash" && cwd?.startsWith("/")) return shell(String(args.command), cwd, breaks);
	if (name === "pi__terminals__tools__open" && typeof args.command === "string") {
		const dir = cwd && typeof args.cwd === "string" ? resolve(cwd, args.cwd) : cwd;
		return [
			...(await shell(args.command, dir, breaks)).map((op) => ({
				...op,
				uncertain: op.uncertain ?? "Bash preview only",
			})),
			{ kind: "tool", target: "Terminal", uncertain: "Unverified terminal shell dialect" },
		];
	}
	if (name === "pi__terminals__tools__send")
		return [{ kind: "tool", target: "Terminal", uncertain: "The foreground program may handle interactive input" }];
	if (reusableNative(name)) return [{ kind: "native", target: name }];
	if (/^mcp__.+__.+$/.test(name)) return [{ kind: "mcp", target: name }];
	return [{ kind: "tool", target: name, uncertain: "Raw arguments only" }];
}

async function layers(
	session: WorkspaceId,
	source: NativeWatchable<Holding | null | undefined>,
	ctx: Ctx<PiRoamPrincipal>,
) {
	let held = source.value;
	if (!held) throw guardError(labels.message("loadingPolicy"));
	const places: WorkspaceId[] = [];
	let parent = (await ctx.get(Workspace, { workspace: session })).info.value.parent;
	while (parent) {
		places.unshift(parent);
		parent = (await ctx.get(Workspace, { workspace: parent })).info.value.parent;
	}
	const files = await (await ctx.get(SessionPolicy, {})).files({ places }, ctx);
	if (!held.things.get(Permissions.name)?.some((item) => item.depth === 0)) {
		const autoAllow = files.findLast((file) => file.autoAllow !== undefined)?.autoAllow ?? false;
		const { thing } = await (await ctx.get(SessionPolicy, {})).ensure({ autoAllow }, ctx);
		held = await until(
			source,
			(value) => !!value?.things.get(Permissions.name)?.some((item) => item.thing === thing),
			ctx,
		);
	}
	if (!held) throw guardError(labels.message("loadingPolicy"));
	const list = held.things.get(Permissions.name) as readonly HeldThing<typeof Permissions>[] | undefined;
	const policies = await Promise.all(
		(list ?? []).map(async ({ thing, ref, depth, workspace }) => {
			for (let i = 0; i < depth; i++) {
				const parent = (await ctx.get(Workspace, { workspace })).info.value.parent;
				if (!parent) throw guardError(labels.message("scopeChanged"));
				workspace = parent;
			}
			if (ref.state.value.kind !== "live") throw guardError(labels.message("rulesNotReady"));
			const read = withTicks(ref, "read");
			if (!read) throw guardError(labels.message("cannotRead"));
			return { thing, workspace, ref, rules: read.rules.value, autoAllow: read.autoAllow.value };
		}),
	);
	const visible = [...places, session].flatMap((workspace) =>
		[...policies, ...files].filter((l) => l.workspace === workspace),
	);
	const autoAllow = policies.some((p) => p.workspace === session && p.autoAllow);
	function review(operations: Operation[]) {
		const result = decide(visible, operations);
		if (autoAllow && result.decision === "ask") {
			result.decision = "allow";
			result.reasons.push("Auto-allow for this session");
		}
		return result;
	}
	return { policies, files, autoAllow, review };
}

export default defineFacet((host, self) => {
	// 提供 part 才会订阅该类型的 Thing。Hook 独立常驻。
	thingHarness(self, Permissions, () => ({}));
	host.serve(
		Status,
		({ session }, _principal, _admission, self) => {
			const opened = self.registry(SessionHarness);
			const held = self.registry(HeldThings);
			const graph = self.follow(opened, (open: OpenHarness, observer, ctx) => open.durable.observeTaskGraph(observer, ctx));
			return {
				pending: () => self.derive([graph], ([value]) => pending(value as TaskGraph)
					.filter(({ signal }) => signal === Reviewed.name)
					.map(({ conversation, key }) => ({ conversation, request: key as RequestId }))),
				async inspect({ conversation }, ctx) {
					const harness = opened.value;
					if (!harness || harness.closing) return { active: false, scopes: [], files: [] };
					await harness.ready(ctx);
					const chat = await harness.durable.conversation(conversationId(conversation), ctx);
					const agent = await chat?.agent(ctx);
					const active = !!agent?.extensions.some((ext) => ext.name === guard.id("gate"));
					const { policies, files } = await layers(session, held, ctx);
					const scopes = policies.map(({ thing, workspace }) => ({
						thing,
						workspace,
					}));
					return { active, scopes, files };
				},
			};
		},
		{ admit: admitBySessionAccess(Status) },
	);
	contribute(host, guard.id("runtime"), (part) => {
		const runtime = part.registry(WorkerRuntime).value;
		const { session } = runtime;
		const held = part.registry(HeldThings);
		const harness = part.registry(SessionHarness);
		part.onLive(async (ctx) => {
			const opened = await harness.watch(ctx);
			let active: ReturnType<typeof withCancel> | undefined;
			function attach() {
				active?.cancel();
				const open = opened.value;
				if (!open) return;
				const run = withCancel(ctx);
				active = run;
				void followApprovals(runtime, open.durable, run.context).catch((error) => {
					if (!run.context.abortSignal?.aborted) reportError("Guard task graph", error, ctx);
				});
			}
			opened.start(async () => attach());
			attach();
			await opened.closed;
			active?.cancel();
		});
		const gate = hook(ToolTask, {
			async beforeTool(call, api, ctx) {
				const open = harness.value;
				if (!open) return { block: "Guard · Session not ready." };
				const durable = open.durable;
				const location = await open.location(conversationKey(api.conversationId), ctx);
				let writes: string[] = [];
				const note = (decision: string, reasons: string[] = [], request?: RequestId) =>
					record(
						durable,
						api,
						call,
						{ decision, reasons, writes, ...(location && { cwd: location.folder }), ...(request && { request }) },
						ctx,
					);
				const previous = await api.memo<Pending>(pendingKey, ctx);
				if (!previous && call.parent && (await note("检查父任务")).stopped) {
					await note("同一脚本已有调用被拒绝");
					return { block: "Guard · A previous call was denied. Remaining calls in this script are blocked." };
				}
				if (!previous && call.name === "codemode") {
					await note("沙箱容器");
					return;
				}
				const { policies: current, files, review: evaluate } = await chord((c) => layers(session, held, c), ctx);

				const update = call.name === changeName ? (call.arguments as Proposal) : undefined;
				const { name, arguments: args } = call;
				const breaks: number[] = [];
				let operations: Operation[];
				if (
					(name === "read" || name === "write" || name === "edit") &&
					typeof args.path === "string" &&
					location
				) {
					const env = await open.env(location, ctx);
					const path = await env?.absolutePath(args.path, ctx);
					operations = path?.ok
						? [{ kind: name, target: path.value }]
						: [{ kind: name, target: args.path, uncertain: "Unresolved path" }];
				} else operations = await analyze(name, args, breaks, location?.folder);
				const identity = JSON.stringify([call.name, call.arguments, location, operations]);
				if (previous && previous.identity !== identity) {
					await note("调用已变化");
					if (!previous.floating) await withdraw(session, [previous.request], ctx);
					return { block: "Guard · Call changed. Submit again." };
				}
				writes = operations.filter((op) => op.kind === "write" || op.kind === "edit").map((op) => op.target);
				if (
					operations.some(
						(op) => (op.kind === "write" || op.kind === "edit") && files.some((f) => f.thing === op.target),
					)
				) {
					await note("配置文件需由用户编辑");
					return { block: "Guard · The user must change permissions in Settings or the configuration file." };
				}
				const review = evaluate(operations);
				if (update) review.reasons = ["Separate permission change approval"];
				if (update) {
					const target = current.find(
						(l) => l.thing === update.scope.thing && l.workspace === update.scope.workspace,
					);
					if (!target || (!previous && !sameRules(target.rules, update.before))) {
						await note("规则已变化");
						if (previous && !previous.floating) await withdraw(session, [previous.request], ctx);
						return { block: "Guard · Read the current rules first." };
					}
				} else if (!previous && review.decision !== "ask") {
					await note(review.decision === "deny" ? "规则拒绝" : "自动允许", review.reasons);
					return review.decision === "deny" ? { block: review.reasons.join("\n") } : undefined;
				}
				if (previous) {
					const signal = previous.floating
						? await api.readSignal(Reviewed, previous.request, ctx)
						: await api.readSignal(RequestSettled, previous.request, ctx);
					if (signal?.kind === "value") {
						const { status, result } = signal.value;
						if (status !== "resolved" || !result || typeof result !== "object") {
							await note(
								!update && status === "declined" ? "用户拒绝" : status,
								review.reasons,
							);
							return { block: "Guard · Approval failed." };
						}
						if (update && !("confirm" in result && result.confirm === true)) {
							await note("拒绝变更");
							return { block: "Guard · Changes rejected." };
						}
						const accepted = !!update || ("allow" in result && result.allow === true);
						await note(accepted ? "用户批准" : "用户拒绝", review.reasons);
						const save = (result as Answer).save;
						const scope = update?.scope ?? save?.scope;
						if (scope) {
							const receipt = await chord(
								async (c) => (await c.get(SessionRequests, { session })).read({ request: previous.request }, c),
								ctx,
							);
							if (receipt.status !== "resolved" || receipt.type !== (update ? change : approval).name)
								return { block: "Guard · Approval record mismatch." };
							const target = current.find((l) => l.thing === scope.thing && l.workspace === scope.workspace);
							const writer = target && withTicks(target.ref, "settle");
							if (!writer) return { block: "Guard · Cannot save here." };
							const saved = target.rules.some((r) => r.id.startsWith(previous.request + "/"));
							if (
								save &&
								!saved &&
								(review.decision === "deny" ||
									JSON.stringify(save.candidates) !== JSON.stringify(review.candidates))
							) {
								return { block: "Guard · Effective rules changed. Submit again." };
							}
							await writer.apply({ request: previous.request }, ctx);
						}
						if (!accepted) return { block: "Guard · Call not approved." };
						if (!update && review.decision === "deny") {
							await note("规则拒绝", review.reasons);
							return { block: review.reasons.join("\n") };
						}
						return;
					}
					const token = previous.floating ? Reviewed : RequestSettled;
					return { sleep: { signals: [token.key(previous.request)] } };
				}
				const decision = update ? "等待变更确认" : "等待审批";
				const { earlier, queued, refused } = await note(decision, review.reasons);
				if (refused) return { block: "Guard · Another call in this batch was declined." };
				if (queued) return { sleep: { signals: [Released.key(String(queued))] } };
				const input = {
					breaks,
					earlier,
					tool: call.name,
					args: JSON.stringify(call.arguments, null, 2),
					...(location && { cwd: location.folder }),
					scopes: current
						.filter((l) => l.workspace === session)
						.slice(-1)
						.map(({ thing, workspace }) => ({ thing, workspace })),
					candidates: review.candidates,
					partial: review.partial,
					highlights: review.highlights,
					reasons: review.reasons,
				};
				let request: RequestId;
				if (update) {
					const invocation = { conversationId: api.conversationId, taskId: api.taskId, callId: call.id };
					const context = withRequestInvocation(invocation, ctx);
					const receipt = await raiseAsAgents(change, { input: update, why: "" }, context);
					if (receipt.status !== "open" && receipt.status !== "resolved") return { block: "Guard · Approval closed." };
					request = receipt.request;
				} else {
					const key = `${session}/${api.conversationId}/${api.taskId}/${call.id}`;
					request = await chord(async (c) => (await c.get(SessionPolicy, {})).ask({ input, key }, c), ctx);
				}
				await api.memo<Pending>(pendingKey, { identity, request, floating: !update }, ctx);
				await note(decision, review.reasons, request);
				return { sleep: { signals: [(update ? RequestSettled : Reviewed).key(request)] } };
			},
			async afterTool(call, result, api, ctx) {
				const diagnostic = result.diagnostics?.[0]?.code;
				const skipped =
					diagnostic === "blocked" || diagnostic === "invalid_arguments" || diagnostic === "tool_unavailable";
				await record(
					harness.value!.durable,
					api,
					call,
					{ result: skipped ? "未执行" : result.isError ? "失败" : "完成" },
					ctx,
				);
				return undefined;
			},
		});
		const list = defineTool({
			name: "guard_rules",
			description: "List Guard permissions in inheritance order. Pass operation (kind, target) to explain a match.",
			parameters: obj({ operation: opt(obj(Target)) }),
			async execute({ operation }, api, ctx) {
				const operations =
					operation?.kind === "shell"
						? await shell(
								operation.target,
								(await harness.value?.location(conversationKey(api.conversationId), ctx))?.folder,
							)
						: operation
							? [operation]
							: [];
				const { review, policies, files, autoAllow } = await chord((c) => layers(session, held, c), ctx);
				const rules = policies.map(({ thing, workspace, rules }) => ({ scope: { thing, workspace }, rules }));
				return {
					output: [
						{
							type: "text",
							text: JSON.stringify({
								autoAllow,
								rules,
								files: files.map(({ thing, workspace, ...config }) => ({ path: thing, ...config })),
								review: operation && review(operations),
							}),
						},
					],
				};
			},
		});
		const request = defineTool({
			name: changeName,
			description:
				"Request a Guard permission change using scope from guard_rules, the full original list before and the new list after. Requires separate admin approval. Shell exact:true matches the original command, false matches a prefix of whole words.",
			parameters: proposal,
			async execute() {
				return { output: [{ type: "text", text: "Permissions updated." }] };
			},
		});
		part.contribute(HarnessPlugins, [
			defineExtension({ name: guard.id("gate"), hooks: [gate], tools: [list, request] }),
		]);
	});
});
