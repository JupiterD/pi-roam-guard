import { cardTitle, nativeTools } from "./native.ts";
import {
	type Context,
	type RequestId,
	type SessionId,
	SessionRequests,
	SessionRequestWrites,
} from "@earendil-works/pi-roam/v1";
import {
	chord,
	defineDocFamily,
	type Harness,
	type HookApi,
	type TaskId,
	type ToolHookCall,
	type ToolTaskInput,
} from "@earendil-works/pi-roam/v1/worker";
import { guard, type Input } from "./plugin.ts";

type RecordOfCall = {
	tool: string;
	args: string;
	parent?: number;
	stopped?: boolean;
	request?: RequestId;
	decision: string;
	cwd?: string;
	writes?: string[];
	reasons: string[];
	result?: string;
};
// 每条模型消息独立存档。任务 memo 随任务结束消失，只在等待时用于恢复。
const history = defineDocFamily<{ calls: Record<string, RecordOfCall> }, null>({
	kind: guard.id("history"),
	version: 1,
	scope: "conversation",
	family: true,
	history: "latest",
	fork: "initial",
	checkpointWhen: (_data, _ops, info) => info.deltasSinceBase >= 32,
	initial: () => ({ calls: {} }),
});

export async function record(
	harness: Harness,
	api: HookApi,
	call: ToolHookCall,
	patch: Partial<RecordOfCall>,
	ctx: Context,
) {
	return harness.commit(async (tx) => {
		let id = api.taskId;
		let key = `task-${id}`;
		for (;;) {
			const task = await tx.task(id);
			if (!task || task.conversationId !== api.conversationId) break;
			const input = task.input as ToolTaskInput;
			if (input.kind === "model") {
				key = `message-${input.assistant}`;
				break;
			}
			if (input.kind !== "nested") break;
			id = input.parent;
		}
		const { calls } = await tx.doc(history, api.conversationId, key, null);
		calls[api.taskId] ??= {
			tool: call.name,
			args: JSON.stringify(call.arguments),
			decision: "未决策",
			reasons: [],
			...(call.parent && { parent: call.parent.taskId }),
		};
		// 新赋入的普通对象不再跟随文档更新，必须通过事务中的引用写入。
		const row = calls[api.taskId];
		Object.assign(row, patch);
		// 同一消息可以有多个脚本，沿实际父任务链标记，不把拒绝扩散到下一次脚本。
		let stopped = false;
		for (let id = row.parent; id !== undefined; id = calls[id]?.parent) {
			const parent = calls[id];
			if (parent?.tool !== "codemode") continue;
			if (patch.decision === "用户拒绝") parent.stopped = true;
			if (parent.stopped) stopped = true;
		}
		let queued: TaskId | undefined;
		let refused = false;
		const earlier: Input["earlier"] = [];
		const collectEarlier = patch.decision === "等待审批" && !patch.request;
		if (!collectEarlier) return { queued, refused, earlier, stopped };
		for (const [task, other] of Object.entries(calls)) {
			if (task === String(api.taskId)) continue;
			// 在同一事务里占位，防止并发工具各发一张无法撤回的服务端请求。
			if (other.decision === "用户拒绝" && other.parent === row.parent) refused = true;
			if (other.decision === "等待审批" && !other.result) {
				const owner = Number(task) as TaskId;
				const active = await tx.task(owner);
				if (active && active.state.status !== "terminal" && active.state.status !== "completing") queued = owner;
			}
			if (other.result && other.result !== "未执行" && other.tool !== "codemode") {
				const { tool } = other;
				const args = tool === "read" || nativeTools.has(tool) ? JSON.parse(other.args) : undefined;
				earlier.push({
					tool,
					...(tool === "read" && typeof args.path === "string" && { path: args.path }),
					writes: [...(other.writes ?? [])],
					completed: other.result === "完成",
					sent: tool.endsWith("__send"),
					...(nativeTools.has(tool) && { title: { en: cardTitle(tool, args, true), zh: cardTitle(tool, args) } }),
				});
			}
		}
		if (refused || queued) row.decision = refused ? "同批审批已拒绝" : "排队中";
		return { queued, refused, earlier, stopped };
	}, ctx);
}

export function withdraw(session: SessionId, requests: RequestId[], context: Context) {
	return chord(async (ctx) => {
		const read = await ctx.get(SessionRequests, { session });
		const writes = await ctx.get(SessionRequestWrites, { session });
		for (const request of requests) {
			if ((await read.read({ request }, ctx)).status === "open") await writes.withdraw({ request }, ctx);
		}
	}, context);
}
