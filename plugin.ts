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
	invalid,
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
		invalidScope: "Invalid permission scope",
		changedAnswer: "Changes differ from the request",
		staleRules: "Rules changed. Review them again.",
		duplicateRule: "Duplicate rule ID.",
		ownerOnly: "Only the Pi owner can edit local configuration files.",
		wrongLocation: "Edit files in global or local project settings. Manage session permissions in the Guard menu.",
		staleFile: "File changed. Reopen it before editing.",
		workerOnly: "Only a session worker can create permission settings.",
		humanRequired: "Human confirmation required.",
		sessionOnly: "Can only save to this session.",
		missingScope: "Missing permission scope.",
		notAllowed: "The responder cannot manage permissions here.",
		scopeMismatch: "Permission scope mismatch.",
		notConfirmed: "Changes not confirmed.",
		wrongType: "Request type mismatch.",
		symlink: (path: string) => `Guard does not support symlinks: ${path}`,
		loadingPolicy: "Loading session permissions.",
		scopeChanged: "Permission scope changed.",
		rulesNotReady: "Rules not ready.",
		cannotRead: "Cannot read rules.",
		invalidJson: "Invalid JSON",
		invalidDefaults: "default must be ask or allow and autoAllow must be a boolean.",
		expectedObject: "Expected a JSON object.",
		unknownCategory: (key: string) => `Unknown category or invalid format: ${key}`,
		invalidRule: (key: string) => `Invalid rule: ${key}`,
		invalidDecision: (key: string) => `${key} requires allow, ask or deny`,
		invalidFlags: (key: string) => `Check locked and exact: ${key}`,
		invalidNative: (key: string) => `Cannot authorize by tool name: ${key}`,
		configError: (path: string) => `Invalid Guard configuration in ${path}`,
	},
	"zh-Hans": {
		title: "Guard · 会话授权",
		change: "Guard · 权限变更申请",
		files: "Guard",
		read: "查看规则",
		edit: "管理权限",
		settle: "应用已确认的规则",
		invalidScope: "授权范围无效",
		changedAnswer: "变更与申请不符",
		staleRules: "规则已变化，请重新查看。",
		duplicateRule: "规则 ID 重复。",
		ownerOnly: "只有 Pi 所有者可以编辑本机配置文件。",
		wrongLocation: "请在全局或本机项目设置中编辑文件。当前会话的授权可从底栏 Guard 管理。",
		staleFile: "文件已变化，请重新打开后再编辑。",
		workerOnly: "仅允许会话 Worker 创建权限配置。",
		humanRequired: "需要真人确认。",
		sessionOnly: "仅可保存到当前会话。",
		missingScope: "缺少授权位置。",
		notAllowed: "答复人无权管理此处的权限。",
		scopeMismatch: "授权范围不符。",
		notConfirmed: "变更未确认。",
		wrongType: "请求类型不符。",
		symlink: (path: string) => `Guard 配置不支持符号链接：${path}`,
		loadingPolicy: "正在加载会话权限。",
		scopeChanged: "权限位置已变化。",
		rulesNotReady: "规则尚未就绪。",
		cannotRead: "无法读取规则。",
		invalidJson: "JSON 格式错误",
		invalidDefaults: "default 只支持 ask 或 allow，autoAllow 只支持 true 或 false。",
		expectedObject: "请填写 JSON 对象。",
		unknownCategory: (key: string) => `未知分类或格式错误：${key}`,
		invalidRule: (key: string) => `规则格式错误：${key}`,
		invalidDecision: (key: string) => `${key} 需要 allow、ask 或 deny`,
		invalidFlags: (key: string) => `请检查锁定与完整匹配设置：${key}`,
		invalidNative: (key: string) => `无法按工具名授权：${key}`,
		configError: (path: string) => `Guard 配置有误：${path}`,
	},
});
export function guardError(message: ReturnType<typeof labels.message>) {
	return invalid("args", labels.in(undefined).render(message), { message });
}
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
	input: obj({ autoAllow: opt(bool()) }),
});
const Scope = obj({ thing: str(), workspace: WorkspaceId });
const earlierCall = obj({
	tool: str(),
	path: opt(str()),
	writes: arr(str()),
	completed: bool(),
	sent: bool(),
	title: opt(obj({ en: str(), zh: str() })),
});
const ordinary = obj({
	tool: str(),
	args: str(),
	cwd: opt(str()),
	scopes: arr(Scope),
	candidates: arr(obj(Target)),
	breaks: arr(int()),
	earlier: arr(earlierCall),
	partial: opt(bool()),
	reasons: arr(str()),
	highlights: arr(obj({ start: int(), end: int() })),
});
export type Input = Static<typeof ordinary>;
// 旧请求只保存了排版后的摘要。仅拆分已知标记，保留路径和工具原文。
function migrateEarlier(line: string): Input["earlier"][number] {
	const completed = / · (Completed \/ )?完成$/.test(line);
	const text = line.replace(/ · (Completed \/ |Failed \/ )?(完成|失败)$/, "");
	const [name, writes] = text.split(/ · 写入(?: \/ Writes)? /);
	const readPath = name.startsWith("read ") ? name.slice(5) : undefined;
	const title = name.match(/^([\u4e00-\u9fff].*?) \/ (.+)$/);
	return {
		tool: readPath ? "read" : title ? title[2] : name,
		...(readPath && { path: readPath }),
		...(title && { title: { zh: title[1], en: title[2] } }),
		writes: writes ? [writes] : [],
		completed,
		sent: /^(.*__send$|发送消息给其他会话|发送 Agent 消息|向终端输入)/.test(name),
	};
}
const answer = obj({ allow: bool(), save: opt(obj({ scope: Scope, candidates: arr(obj(Target)) })) });
export type Answer = Static<typeof answer>;
export function approvalTitle({ tool, args }: Input, english: boolean) {
	if (nativeTools.has(tool)) return cardTitle(tool, JSON.parse(args), english);
	return toolTitle(tool, english);
}
export function toolTitle(tool: string, english: boolean) {
	switch (tool) {
		case "bash": return english ? "Run shell command" : "运行 Shell 命令";
		case "read": return english ? "Read file" : "读取文件";
		case "edit": return english ? "Edit file" : "编辑文件";
		case "write": return english ? "Write file" : "写入文件";
		default: return tool.startsWith("mcp__") ? "MCP · " + tool.slice(5).replace("__", " / ") : tool;
	}
}
// Pi Roam 只接受固定的 waiting 字符串，具体状态由表单按查看者语言显示。
const waiting = "⏳";
export const approval = guard.request("execute", {
	version: 3,
	migrate: {
		input(old) {
			const input = old as Omit<Input, "earlier"> & { earlier: string[] };
			return { ...input, earlier: input.earlier.map(migrateEarlier) };
		},
		answer: (old) => old as Answer,
	},
	title: "Guard",
	input: ordinary,
	answer,
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	waiting,
	describe: (input) => approvalTitle(input, true),
	validateAnswer(input, result) {
		if (
			result.save &&
			(!input.candidates.length ||
				!input.scopes.some(
					(s) => s.thing === result.save?.scope.thing && s.workspace === result.save.scope.workspace,
				) ||
				JSON.stringify(input.candidates) !== JSON.stringify(result.save.candidates))
		)
			throw guardError(labels.message("invalidScope"));
	},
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
		if (result.confirm && JSON.stringify(input) !== JSON.stringify(result.update)) throw guardError(labels.message("changedAnswer"));
	},
	answeredBy: { atLeast: admin },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	waiting,
	describe: () => "🔐 Change persistent rules",
});

const FileLayer = obj({
	workspace: WorkspaceId, thing: str(), rules: List,
	default: opt(oneOf("ask", "allow")), autoAllow: opt(bool()),
});
export type FileLayer = Static<typeof FileLayer>;
export const Decision = obj({
	status: oneOf("resolved", "declined", "expired", "closed"),
	result: opt(answer),
});
export const Status = guard.remote("status", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { pending: arr(obj({ conversation: ConversationKey, request: str<RequestId>() })) },
	methods: {
		inspect: method(
			obj({ conversation: ConversationKey }),
			obj({ active: bool(), scopes: arr(Scope), files: arr(FileLayer) }),
		),
	},
	ticks: { read: { gives: ["inspect", "pending"] } },
});

// 创建位置只取自通过认证的 Worker。调用方不能指定其他会话或上层位置。
export const SessionPolicy = guard.remote("session-policy", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	methods: {
		ask: method(obj({ input: ordinary, key: str() }), str<RequestId>()),
		wait: method(obj({ request: str<RequestId>() }), Decision),
		ensure: method(obj({ autoAllow: bool() }), obj({ thing: ThingId })),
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
