import { reusableNative } from "./native.ts";
import { record, withdraw } from "./history.ts";
import { shell } from "./shell.ts";
import { resolve } from "node:path";
import {
	type Ctx,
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
	type HeldThing,
	HeldThings,
	type Holding,
	SessionHarness,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
	approval,
	change,
	guard,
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
type Pending = { request: RequestId; identity: string };
const changeName = "guard_change";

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
				uncertain: op.uncertain ?? "Bash preview only / 仅按 Bash 预览",
			})),
			{ kind: "tool", target: "Terminal", uncertain: "Unverified terminal shell dialect / 终端 Shell 方言未确认" },
		];
	}
	if (name === "pi__terminals__tools__send")
		return [{ kind: "tool", target: "Terminal", uncertain: "The foreground program may handle interactive input / 交互输入可能由前台程序处理" }];
	if (reusableNative(name)) return [{ kind: "native", target: name }];
	if (/^mcp__.+__.+$/.test(name)) return [{ kind: "mcp", target: name }];
	return [{ kind: "tool", target: name, uncertain: "Raw arguments only / 仅核对原始参数" }];
}

async function layers(
	session: WorkspaceId,
	source: NativeWatchable<Holding | null | undefined>,
	ctx: Ctx<PiRoamPrincipal>,
) {
	let held = source.value;
	if (!held) throw Error("Guard · Loading session permissions. / Guard · 正在加载会话权限。");
	if (!held.things.get(Permissions.name)?.some((item) => item.depth === 0)) {
		const { thing } = await (await ctx.get(SessionPolicy, {})).ensure({}, ctx);
		held = await until(
			source,
			(value) => !!value?.things.get(Permissions.name)?.some((item) => item.thing === thing),
			ctx,
		);
	}
	if (!held) throw Error("Guard · Loading session permissions. / Guard · 正在加载会话权限。");
	const list = held.things.get(Permissions.name) as readonly HeldThing<typeof Permissions>[] | undefined;
	const policies = await Promise.all(
		(list ?? []).map(async ({ thing, ref, depth, workspace }) => {
			for (let i = 0; i < depth; i++) {
				const parent = (await ctx.get(Workspace, { workspace })).info.value.parent;
				if (!parent) throw Error("Guard · Permission scope changed. / Guard · 权限位置已变化。");
				workspace = parent;
			}
			if (ref.state.value.kind !== "live") throw Error("Guard · Rules not ready. / Guard · 规则尚未就绪。");
			const read = withTicks(ref, "read");
			if (!read) throw Error("Guard · Cannot read rules. / Guard · 无法读取规则。");
			return { thing, workspace, ref, rules: read.rules.value, autoAllow: read.autoAllow.value };
		}),
	);
	const places: WorkspaceId[] = [];
	let parent = (await ctx.get(Workspace, { workspace: session })).info.value.parent;
	while (parent) {
		places.unshift(parent);
		parent = (await ctx.get(Workspace, { workspace: parent })).info.value.parent;
	}
	const files = await (await ctx.get(SessionPolicy, {})).files({ places }, ctx);
	const visible = [...places, session].flatMap((workspace) =>
		[...policies, ...files].filter((l) => l.workspace === workspace),
	);
	const autoAllow = policies.some((p) => p.workspace === session && p.autoAllow);
	function review(operations: Operation[]) {
		const result = decide(visible, operations);
		if (autoAllow && result.decision === "ask") {
			result.decision = "allow";
			result.reasons.push("Auto-allow for this session / 本会话自动允许");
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
			return {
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
		const session = part.registry(WorkerRuntime).value.session;
		const held = part.registry(HeldThings);
		const harness = part.registry(SessionHarness);
		const gate = hook(ToolTask, {
			async beforeTool(call, api, ctx) {
				const open = harness.value;
				if (!open) return { block: "Guard · Session not ready. / Guard · 会话尚未就绪。" };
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
					return { block: "Guard · A previous call was denied. Remaining calls in this script are blocked. / Guard · 此脚本已有调用被用户拒绝，后续工具不再执行。" };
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
						: [{ kind: name, target: args.path, uncertain: "Unresolved path / 路径未解析" }];
				} else operations = await analyze(name, args, breaks, location?.folder);
				const identity = JSON.stringify([call.name, call.arguments, location, operations]);
				if (previous && previous.identity !== identity) {
					await note("调用已变化");
					await withdraw(session, [previous.request], ctx);
					return { block: "Guard · Call changed. Submit again. / Guard · 调用已变化，请重新发起。" };
				}
				writes = operations.filter((op) => op.kind === "write" || op.kind === "edit").map((op) => op.target);
				if (
					operations.some(
						(op) => (op.kind === "write" || op.kind === "edit") && files.some((f) => f.thing === op.target),
					)
				) {
					await note("配置文件需由用户编辑");
					return { block: "Guard · The user must change permissions in Settings or the configuration file. / Guard · 请由用户在 Settings 或配置文件中修改权限。" };
				}
				const review = evaluate(operations);
				if (update) review.reasons = ["Separate permission change approval / 独立权限变更审批"];
				if (update) {
					const target = current.find(
						(l) => l.thing === update.scope.thing && l.workspace === update.scope.workspace,
					);
					if (!target || (!previous && !sameRules(target.rules, update.before))) {
						await note("规则已变化");
						if (previous) await withdraw(session, [previous.request], ctx);
						return { block: "Guard · Read the current rules first. / Guard · 请先读取当前规则。" };
					}
				} else if (!previous && review.decision !== "ask") {
					await note(review.decision === "deny" ? "规则拒绝" : "自动允许", review.reasons);
					return review.decision === "deny" ? { block: review.reasons.join("\n") } : undefined;
				}
				if (previous) {
					const signal = await api.readSignal(RequestSettled, previous.request, ctx);
					if (signal?.kind === "value") {
						const { status, result } = signal.value;
						if (status !== "resolved" || !result || typeof result !== "object") {
							const { waiting } = await note(
								!update && status === "declined" ? "用户拒绝" : status,
								review.reasons,
							);
							if (!update && status === "declined" && waiting.length) await withdraw(session, waiting, ctx);
							return { block: "Guard · Approval failed. / Guard · 审批未通过。" };
						}
						if (update && !("confirm" in result && result.confirm === true)) {
							await note("拒绝变更");
							return { block: "Guard · Changes rejected. / Guard · 已拒绝变更。" };
						}
						const accepted = !!update || ("allow" in result && result.allow === true);
						const { waiting } = await note(accepted ? "用户批准" : "用户拒绝", review.reasons);
						if (!accepted && waiting.length) await withdraw(session, waiting, ctx);
						const save = (result as Answer).save;
						const scope = update?.scope ?? save?.scope;
						if (scope) {
							const receipt = await chord(
								async (c) => (await c.get(SessionRequests, { session })).read({ request: previous.request }, c),
								ctx,
							);
							if (receipt.status !== "resolved" || receipt.type !== (update ? change : approval).name)
								return { block: "Guard · Approval record mismatch. / Guard · 审批记录不符。" };
							const target = current.find((l) => l.thing === scope.thing && l.workspace === scope.workspace);
							const writer = target && withTicks(target.ref, "settle");
							if (!writer) return { block: "Guard · Cannot save here. / Guard · 无法保存到该位置。" };
							const saved = target.rules.some((r) => r.id.startsWith(previous.request + "/"));
							if (
								save &&
								!saved &&
								(review.decision === "deny" ||
									JSON.stringify(save.candidates) !== JSON.stringify(review.candidates))
							) {
								return { block: "Guard · Effective rules changed. Submit again. / Guard · 生效规则已变化，请重新发起。" };
							}
							await writer.apply({ request: previous.request }, ctx);
						}
						if (!accepted) return { block: "Guard · Call not approved. / Guard · 本次调用未获批准。" };
						if (!update && review.decision === "deny") {
							await note("规则拒绝", review.reasons);
							return { block: review.reasons.join("\n") };
						}
						return;
					}
				}
				const invocation = { conversationId: api.conversationId, taskId: api.taskId, callId: call.id };
				const context = withRequestInvocation(invocation, ctx);
				const decision = update ? "等待变更确认" : "等待审批";
				const { earlier } = await note(decision, review.reasons);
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
				const receipt = update
					? await raiseAsAgents(change, { input: update, why: "" }, context)
					: await raiseAsAgents(approval, { input, why: "" }, context);
				if (receipt.status !== "open" && receipt.status !== "resolved") return { block: "Guard · Approval closed. / Guard · 审批已结束。" };
				if (!previous) await api.memo<Pending>(pendingKey, { identity, request: receipt.request }, ctx);
				await note(decision, review.reasons, receipt.request);
				return { sleep: { signals: [RequestSettled.key(receipt.request)] } };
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
			description: "List Guard permissions in inheritance order. Pass operation (kind, target) to explain a match. / 按继承顺序查看 Guard 权限。传入 operation（kind、target）可解释该操作的命中原因。",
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
								files: files.map(({ thing, rules }) => ({ path: thing, rules })),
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
				"Request a Guard permission change using scope from guard_rules, the full original list before and the new list after. Requires separate admin approval. Shell exact:true matches the original command, false matches a prefix of whole words. / 申请修改 Guard 权限。用 guard_rules 的 scope、完整原列表 before 和新列表 after，需管理员单独确认。Shell 规则 exact:true 匹配原文，false 匹配完整命令词前缀。",
			parameters: proposal,
			async execute() {
				return { output: [{ type: "text", text: "Permissions updated. / 权限已更新。" }] };
			},
		});
		part.contribute(HarnessPlugins, [
			defineExtension({ name: guard.id("gate"), hooks: [gate], tools: [list, request] }),
		]);
	});
});
