import { cardTitle, nativeTools } from "./native.ts";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	Server,
	ThingId,
	Session,
	SessionId,
	admin,
	arr,
	bool,
	int,
	method,
	obj,
	oneOf,
	opt,
	participant,
	plugin,
	type RequestId,
	str,
	type Static,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";

export const guard = plugin("roam.guard");
export const labels = guard.messages({
	en: {
		title: "Guard · Session permissions",
		change: "Guard · Permission change",
		files: "Guard",
		read: "View rules",
		edit: "Manage permissions",
		settle: "Apply confirmed rules",
	},
	zh: {
		title: "Guard · 会话授权",
		change: "Guard · 权限变更申请",
		files: "Guard",
		read: "查看规则",
		edit: "管理权限",
		settle: "应用已确认的规则",
	},
});
export const Target = {
	kind: oneOf("read", "write", "edit", "shell", "mcp", "native"),
	target: str({ min: 1 }),
	exact: opt(bool()),
};
export const Rule = obj({
	...Target,
	id: str({ min: 1 }),
	decision: oneOf("allow", "ask", "deny"),
	locked: bool(),
});
export type Rule = Static<typeof Rule>;
export const List = arr(Rule);
export const Permissions = guard.thing("permissions", {
	version: 1,
	make: { atLeast: admin },
	state: { rules: List, autoAllow: bool() },
	methods: {
		replace: method(obj({ before: List, after: List })),
		setAutoAllow: method(obj({ enabled: bool() })),
		revoke: method(obj({ id: str() })),
		apply: method(obj({ request: str<RequestId>() })),
	},
	ticks: {
		read: { label: labels.message("read"), gives: ["rules", "autoAllow"], atLeast: viewer },
		edit: { label: labels.message("edit"), gives: ["read", "replace", "revoke", "setAutoAllow"], atLeast: admin, for: "people" },
		settle: { label: labels.message("settle"), gives: ["apply"], atLeast: viewer, for: "agents" },
	},
	input: obj({}),
});
const Scope = obj({ thing: str(), workspace: WorkspaceId });
const ordinary = obj({
	tool: str(),
	args: str(),
	cwd: opt(str()),
	scopes: arr(Scope),
	candidates: arr(obj(Target)),
	breaks: arr(int()),
	earlier: arr(str()),
	partial: opt(bool()),
	reasons: arr(str()),
	highlights: arr(obj({ start: int(), end: int() })),
});
export type Input = Static<typeof ordinary>;
const answer = obj({ allow: bool(), save: opt(obj({ scope: Scope, candidates: arr(obj(Target)) })) });
export type Answer = Static<typeof answer>;
export const approval = guard.request("execute", {
	version: 2,
	migrate: { input: (old) => old as Input, answer: (old) => old as Answer },
	title: "Guard",
	input: ordinary,
	answer,
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	describe: ({ tool, args }) => {
		if (nativeTools.has(tool)) {
			const values = JSON.parse(args);
			return cardTitle(tool, values, true) + " / " + cardTitle(tool, values);
		}
		switch (tool) {
			case "bash":
				return "Run shell command / 运行 Shell 命令";
			case "read":
				return "Read file / 读取文件";
			case "edit":
				return "Edit file / 编辑文件";
			case "write":
				return "Write file / 写入文件";
			default:
				return tool.startsWith("mcp__") ? "MCP · " + tool.slice(5).replace("__", " / ") : tool;
		}
	},
	validateAnswer(input, result) {
		if (
			result.save &&
			(!input.candidates.length ||
				!input.scopes.some(
					(s) => s.thing === result.save?.scope.thing && s.workspace === result.save.scope.workspace,
				) ||
				JSON.stringify(input.candidates) !== JSON.stringify(result.save.candidates))
		)
			throw Error("Invalid permission scope / 授权范围无效");
	},
	waiting: "Pending approval · Not yet run / 待审批 · 尚未执行",
});
export const proposal = obj({ scope: Scope, before: List, after: List });
export type Proposal = Static<typeof proposal>;
export const change = guard.request("change", {
	version: 2,
	migrate: { input: (old) => old as Proposal, answer: (old) => old as { confirm: boolean; update?: Proposal } },
	title: labels.message("change"),
	input: proposal,
	answer: obj({ confirm: bool(), update: opt(proposal) }),
	validateAnswer(input, result) {
		if (result.confirm && JSON.stringify(input) !== JSON.stringify(result.update)) throw Error("Changes differ from the request / 变更与申请不符");
	},
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	describe: () => "🔐 Change persistent rules / 🔐 修改长期规则",
	waiting: "Waiting for admin approval / 等待管理员确认权限变更",
});

const FileLayer = obj({ workspace: WorkspaceId, thing: str(), rules: List });
export type FileLayer = Static<typeof FileLayer>;
export const Status = guard.remote("status", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		inspect: method(
			obj({ conversation: ConversationKey }),
			obj({ active: bool(), scopes: arr(Scope), files: arr(FileLayer) }),
		),
	},
	ticks: { read: { gives: ["inspect"] } },
});

// 创建位置只取自通过认证的 Worker。调用方不能指定其他会话或上层位置。
export const SessionPolicy = guard.remote("session-policy", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	methods: {
		ensure: method(obj({}), obj({ thing: ThingId })),
		files: method(obj({ places: arr(WorkspaceId) }), arr(FileLayer)),
	},
});

const Snapshot = obj({ path: str(), text: str() });
export type Snapshot = Static<typeof Snapshot>;
export const Files = guard.thing("config", {
	version: 1,
	seed: { name: "Guard", input: {} },
	input: obj({}),
	state: {},
	methods: { load: method(obj({}), Snapshot), save: method(obj({ before: Snapshot, text: str() }), Snapshot) },
	ticks: { edit: { label: labels.message("edit"), gives: ["load", "save"], atLeast: admin, for: "people" } },
});
