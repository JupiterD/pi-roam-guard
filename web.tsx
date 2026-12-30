import styles from "./guard.module.css";
import { nativeTools } from "./native.ts";
import { parseConfig, presetOf, presetText, type Preset } from "./config.ts";
import { defineFacet, idOf, type IdOf, type RequestId, Translations, Workspace } from "@earendil-works/pi-roam/v1";
import {
	useMessages,
	useRequest,
	useErrorText,
	PluginTexts,
	LockIcon,
	requestForm,
	type RequestFormProps,
	thingPage,
	type ThingSettingsProps,
	useAction,
	useLinks,
	useCodeColors,
	useHeld,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { composerPart, type ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { useEffect, useRef, useState } from "react";
import {
	approval,
	approvalTitle,
	toolTitle,
	Files,
	type Snapshot,
	type FileLayer,
	change,
	labels,
	Permissions,
	Status,
	type Answer,
	type Input,
	type Proposal,
	type Rule,
} from "./plugin.ts";

const stack = { display: "grid", gap: 10, minWidth: 0, overflowWrap: "anywhere" } as const;
const row = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 } as const;
const previewCode = {
	whiteSpace: "pre-wrap",
	margin: 0,
	maxHeight: "var(--guard-preview-limit, 42vh)",
	overflow: "auto",
	fontSize: 12,
	lineHeight: 1.6,
	padding: "8px 10px",
	border: "1px solid #8882",
	borderRadius: 6,
	background: "#8881",
} as const;
const button = {
	borderRadius: 7,
	border: "1px solid #8886",
	padding: "5px 10px",
	cursor: "pointer",
	color: "inherit",
};
type Copy = <E extends string, Z extends string>(en: E, zh: Z) => E | Z;
function useCopy(): Copy {
	const { locale } = useMessages(labels);
	return locale === "zh-Hans" ? (_, zh) => zh : (en) => en;
}

const presetNames = (t: Copy) => ({
	ask: t("Default allowlist", "默认白名单"),
	allow: t("Default blocklist", "默认黑名单"),
	inherit: t("Inherit global", "继承全局"),
	custom: t("Custom", "自定义"),
});

const verbs = (t: Copy) => ({ allow: t("Allow", "允许"), deny: t("Deny", "拒绝"), ask: t("Ask", "询问") });
function displayPath(t: Copy, path: string, cwd?: string) {
	if (cwd && /\/Pi\/scratch\/[a-f0-9-]{36}$/.test(cwd) && (path === cwd || path.startsWith(cwd + "/")))
		return t("Session temp folder", "会话临时目录") + path.slice(cwd.length);
	return path;
}
function targetLabel(t: Copy, r: Input["candidates"][number], cwd?: string) {
	switch (r.kind) {
		case "native":
			return (nativeTools.get(r.target)?.[t("en", "title")] ?? r.target) + t(" (all arguments)", "（所有参数）");
		case "shell":
			return r.exact ? r.target : `${r.target} *`;
		case "mcp":
			return `${r.target}${t(" (all arguments)", "（所有参数）")}`;
		default:
			return `${{ read: t("Read", "读取"), write: t("Write", "写入"), edit: t("Edit", "编辑") }[r.kind]} ${displayPath(t, r.target, cwd)}`;
	}
}
const describe = (t: Copy, r: Rule, cwd?: string) =>
	`${r.locked ? t("Locked · ", "锁定 · ") : ""}${verbs(t)[r.decision]} ${targetLabel(t, r, cwd)}`;
const read = ["rules", "autoAllow"] as const;
type Scope = Proposal["scope"];
type Settings = ThingSettingsProps<typeof Permissions, typeof read>;
function usePolicy(scope: Scope) {
	return useThing(Permissions, scope.workspace, scope.thing as IdOf<typeof Permissions>, read);
}
function Place({ scope }: { scope: Scope }) {
	const t = useCopy();
	const info = useHeld(Workspace, { workspace: scope.workspace }, ["info"]);
	return <span>{info.kind === "ready" ? info.held.data.info.name : t("Loading location…", "正在读取位置…")}</span>;
}
const surface = { ...stack, gap: 14, fontSize: 13, lineHeight: 1.5 } as const;
const divider = "1px solid #8883";
const muted = { fontSize: 12, color: "var(--semantic-color-text-secondary)" } as const;
function RuleLabel({ rule, cwd }: { rule: Rule; cwd?: string }) {
	const t = useCopy();
	const tint = { allow: "#269b7820", deny: "#d6635923", ask: "#d59a2224" }[rule.decision];
	return (
		<>
			<span style={{ background: tint, fontSize: 12, padding: "1px 6px", borderRadius: 5 }}>
				{rule.locked && t("Locked · ", "锁定 · ")}{verbs(t)[rule.decision]}
			</span>
			<span style={{ flex: 1, minWidth: 0 }}>
				{rule.kind === "native" ? targetLabel(t, rule) : <code style={{ fontSize: 12 }}>{targetLabel(t, rule, cwd)}</code>}
			</span>
		</>
	);
}
function Rules({
	held,
	only,
	readOnly,
	cwd,
}: Pick<Settings, "held" | "readOnly"> & { only?: string; cwd?: string }) {
	const t = useCopy();
	const action = useAction(held);
	const edit = !readOnly && held.can.edit;
	const rules = held.data.rules.filter((r) => !only || r.id.startsWith(only + "/"));
	return (
		<div style={{ ...stack, gap: 4 }}>
			{!rules.length && <span style={muted}>{t("No saved rules", "暂无已保存的规则")}</span>}
			{rules.map((r) => (
				<div style={{ ...row, paddingBlock: 3 }} key={r.id}>
					<RuleLabel rule={r} cwd={cwd} />
					{edit && (
						<button
							style={linkButton}
							aria-label={`${t("Revoke ", "撤销")}${describe(t, r, cwd)}`}
							disabled={action.pending}
							onClick={() => action.run((ctx) => edit.revoke({ id: r.id }, ctx))}
						>
							{t("Revoke", "撤销")}
						</button>
					)}
				</div>
			))}
			{action.error && <div role="alert">{action.error}</div>}
		</div>
	);
}
function FileSettings(props: ThingSettingsProps<typeof Files>) {
	const t = useCopy();
	const { workspace, thing } = props;
	const place = useHeld(Workspace, { workspace }, ["info"]);
	const links = useLinks();
	if (place.kind !== "ready") return <p>{t("Loading configuration location…", "正在读取配置位置…")}</p>;
	const { parent, kind } = place.held.data.info;
	if (parent && kind === SessionWorkspace.name)
		return (
			<section style={surface}>
				<strong>{t("Session permissions", "会话权限")}</strong>
				<div style={muted}>{t("Open Guard in the composer to toggle auto-allow or revoke session rules.", "在输入框底栏打开 Guard，可切换自动允许，或撤销本会话保存的规则。")}</div>
				<a href={links.href({ kind: "thing", workspace: parent, thing }, { kind: "settings" })}>
					{t("Edit parent Guard settings", "编辑上一级 Guard 配置")}
				</a>
			</section>
		);
	return <FileEditor {...props} global={!parent} />;
}
function FileEditor({ held, workspace, global }: ThingSettingsProps<typeof Files> & { global: boolean }) {
	const t = useCopy();
	const errorText = useErrorText();
	const edit = held.can.edit;
	const action = useAction(held);
	const [snapshot, setSnapshot] = useState<Snapshot>();
	const [draft, setDraft] = useState("");
	const [lastValid, setLastValid] = useState("");
	const [saved, setSaved] = useState<"" | "preset" | "draft">("");
	const { overlap } = action;
	useEffect(() => {
		if (!edit) return;
		let active = true;
		overlap((ctx) => edit.load({}, ctx)).then((result) => {
			if (active && result.kind === "done") {
				setSnapshot(result.value);
				setDraft(result.value.text);
			}
		});
		return () => {
			active = false;
		};
	}, [workspace, edit, overlap]);
	if (!edit) return <p>{t("Only admins can edit Guard settings.", "只有管理员可编辑 Guard 配置。")}</p>;
	if (!snapshot) return <p>{action.error ?? t("Loading settings…", "正在读取配置…")}</p>;
	const before = snapshot;
	const level = global ? t("Global", "全局") : t("Project", "项目");
	const savedMessage = !saved ? "" : saved === "preset" ? t("Defaults restored", "已恢复预设") : t("Saved.", "已保存");
	const dirty = draft !== snapshot.text;
	let error = "";
	let count = 0;
	let mode: Preset | "custom" = "custom";
	let restore: Preset = global ? "ask" : "inherit";
	let auto = global ? "false" : "";
	try {
		const config = parseConfig(draft);
		count = config.rules.length;
		mode = presetOf(config, global);
		restore = config.default ?? restore;
		if (config.autoAllow !== undefined) auto = String(config.autoAllow);
	} catch (e) {
		error = errorText(e);
		if (lastValid) {
			const previous = parseConfig(lastValid);
			restore = previous.default ?? restore;
			if (previous.autoAllow !== undefined) auto = String(previous.autoAllow);
		}
	}
	const names = presetNames(t);
	function template(key: Preset) {
		return presetText(key, auto === "" ? undefined : auto === "true");
	}
	function changeAuto(value: string) {
		const config = JSON.parse(draft);
		config.autoAllow = value === "" ? undefined : value === "true";
		setDraft(JSON.stringify(config, null, 2) + "\n");
		setSaved("");
	}
	async function save(text: string, restoring = false) {
		if (!edit) return;
		const result = await action.run((ctx) => edit.save({ before, text }, ctx));
		if (result.kind === "done") {
			setSnapshot(result.value);
			setDraft(text);
			setSaved(restoring ? "preset" : "draft");
		}
	}
	return (
		<section className={styles.panel} style={surface}>
			<div style={{ ...stack, gap: 4 }}>
				<div style={actionRow}>
					<strong style={{ fontSize: 15 }}>{level}{t(" rules", "规则")}</strong>
					<span style={muted}>{error ? t("Invalid settings", "配置有误") : t(`${count} ${count === 1 ? "rule" : "rules"}`, `${count} 条规则`)}</span>
				</div>
				<code style={muted}>{snapshot.path}</code>
			</div>
			<label style={actionRow}>
				{t("Permission preset", "权限预设")}
				<select disabled={action.pending} value={mode} onChange={(e) => {
					setDraft(template(e.target.value as Preset));
					setSaved("");
				}}>
					{!global && <option value="inherit">{names.inherit}</option>}
					<option value="ask">{names.ask}</option>
					<option value="allow">{names.allow}</option>
					{mode === "custom" && <option value="custom" disabled>{names.custom}</option>}
				</select>
			</label>
			<div style={muted}>{t("Selecting a preset replaces the rules below. Save to update the file. Editing the rules makes them custom.", "选择预设会替换下方规则，保存后写入文件。修改规则后会显示为自定义。")}</div>
			<label style={actionRow}>
				{t("Auto-allow for new sessions", "新会话默认开启自动允许")}
				<select disabled={action.pending || !!error} value={auto} onChange={(e) => changeAuto(e.target.value)}>
					{!global && <option value="">{t("Inherit global", "继承全局")}</option>}
					<option value="false">{t("Off", "关闭")}</option>
					<option value="true">{t("On", "开启")}</option>
				</select>
			</label>
			<div style={muted}>{t("Auto-allow skips all prompts including locked ask rules. Deny and permission changes still apply. Toggle it in the composer.", "自动允许会跳过所有询问，包括锁定的 ask。deny 和权限变更确认仍生效。可在会话底栏单独关闭。")}</div>
			<textarea
				aria-label={t("Guard JSON settings", "Guard JSON 配置")}
				aria-invalid={!!error}
				spellCheck={false}
				disabled={action.pending}
				style={{
					...previewCode,
					fontFamily: "ui-monospace, monospace",
					tabSize: 2,
					width: "100%",
					boxSizing: "border-box",
					color: "inherit",
					border: error ? "1px solid #d66359" : divider,
					resize: "vertical",
					minHeight: 200,
				}}
				rows={16}
				value={draft}
				onChange={(event) => {
					if (!error) setLastValid(draft);
					setDraft(event.target.value);
					setSaved("");
				}}
			/>
			{(error || action.error) && <div role="alert">{error || action.error}</div>}
			<div style={actionRow}>
				<span style={muted} role="status">{action.pending ? t("Saving…", "正在保存…") : dirty ? t("Unsaved changes", "有未保存的修改") : savedMessage}</span>
				<button style={accept} disabled={action.pending || !!error || !dirty} onClick={() => save(draft)}>
					{t("Save changes", "保存修改")}
				</button>
			</div>
			<details style={{ borderTop: divider, paddingTop: 6 }}>
				<summary>{t("JSON format and examples", "JSON 格式与示例")}</summary>
				<pre style={previewCode}>
					{JSON.stringify(
						{
							shell: { "git status": "allow", "git push": { decision: "ask", locked: true } },
							native: { pi__control__plugins__list: "allow" },
						},
						null,
						2,
					)}
				</pre>
				<small>
					{t("Use allow, ask or deny. Shell rules match command prefixes by default. Set exact to true for a full match. Use absolute file paths or * for all files.", "支持 allow、ask、deny。Shell 默认按命令前缀匹配，exact 为 true 时匹配完整命令。文件使用绝对路径，* 匹配所有文件。")}
				</small>
			</details>
			<div style={{ ...actionRow, borderTop: divider, paddingTop: 12 }}>
				<span style={{ ...muted, flex: "1 1 180px" }}>{t(`Restore immediately writes “${names[restore]}” to the ${level} file and keeps the auto-allow setting.`, `恢复预设会立即用「${names[restore]}」覆盖${level}配置，保留自动允许设置。`)}</span>
				<button style={choice} disabled={action.pending} onClick={() => save(template(restore), true)}>{t("Restore defaults", "恢复预设")}</button>
			</div>
		</section>
	);
}
function SettingsPage({ held, readOnly }: Settings) {
	const t = useCopy();
	return (
		<section className={styles.panel} style={surface}>
			<strong>{t("Saved permissions", "已保存的授权")} · {held.data.rules.length}</strong>
			<Rules held={held} readOnly={readOnly} />
		</section>
	);
}

type Form = RequestFormProps<Input, Answer>;
const compact = { ...stack, gridTemplateColumns: "minmax(0,1fr)", gap: 6, fontSize: 13, lineHeight: 1.5 } as const;
const quiet = { fontSize: 12, opacity: 0.78 } as const;
const choice = { ...button, background: "transparent", fontSize: 13, fontWeight: 500, padding: "5px 12px" };
const accept = { ...choice, background: "#166452", borderColor: "transparent", color: "white" };
const linkButton = { ...choice, border: "none", fontSize: 12, fontWeight: 400, padding: "3px 6px" };
const actionRow = { ...row, justifyContent: "space-between", gap: 6 } as const;
const pair = {
	marginLeft: "auto",
	display: "grid",
	gridTemplateColumns: "repeat(2,minmax(78px,1fr))",
	gap: 6,
} as const;
function Patterns({ input }: { input: Input }) {
	const t = useCopy();
	const { candidates, cwd } = input;
	const base = cwd && (cwd.endsWith("/") ? cwd : cwd + "/");
	const commands = candidates.filter((c) => c.kind === "shell");
	const chip = {
		background: "#8882",
		borderRadius: 4,
		padding: "1px 5px",
		whiteSpace: "pre-wrap",
		minWidth: 0,
	} as const;
	return (
		<div style={{ ...stack, gap: 4, fontSize: 12 }}>
			{[false, true].map((exact) => {
				const group = commands.filter((c) => !!c.exact === exact);
				return (
					group.length > 0 && (
						<div key={String(exact)} style={{ ...row, gap: 4 }}>
							{group.map((c) => (
								<code key={c.target} style={chip}>
									{targetLabel(t, c)}
								</code>
							))}
						</div>
					)
				);
			})}
			{(["read", "write", "edit"] as const).map((kind) => {
				const paths = candidates.filter((c) => c.kind === kind);
				return (
					paths.length > 0 && (
						<div key={kind} style={{ ...row, gap: 4 }}>
							<code>{kind}</code>
							{paths.map(({ target }) => (
								<code key={target} title={target} style={chip}>
									{base && target.startsWith(base) && target !== base ? target.slice(base.length) : target}
								</code>
							))}
						</div>
					)
				);
			})}
		</div>
	);
}
function Save({ scope, form }: { scope: Scope; form: Form }) {
	const t = useCopy();
	const policy = usePolicy(scope);
	if (policy.kind !== "ready") return null;
	if (form.status !== "open") {
		const count = policy.held.data.rules.filter((r) => r.id.startsWith(form.request + "/")).length;
		if (!count) return null;
		const rules = <Rules held={policy.held} readOnly={false} only={form.request} cwd={form.input.cwd} />;
		return (
			<div style={{ ...compact, borderTop: "1px solid #8883", paddingTop: 8 }}>
				<span style={quiet}>{t(`Saved session rules: ${count}`, `本会话已保存 ${count} 条规则`)}</span>
				{rules}
			</div>
		);
	}
	if (!form.canAnswer || !policy.held.can.edit) return null;
	const save = { scope, candidates: form.input.candidates };
	const { input } = form;
	const { tool } = input;
	const shell = tool === "bash";
	const summary = shell
		? ""
		: nativeTools.has(tool) && tool.endsWith("__switch")
			? t("Both enabling and disabling", "包括启用和停用")
			: nativeTools.has(tool) || tool.startsWith("mcp__")
				? t("All arguments for this tool", "此工具的所有参数")
				: t("This file only", "仅此文件");
	return (
		<div style={{ ...compact, borderTop: "1px solid #8883", paddingTop: 7, gap: 5 }}>
			<div className={styles.saveRow} style={actionRow}>
				<div className={styles.targets} style={{ ...compact, gap: 4, flex: "1 1 140px" }}>
					<span style={quiet}>
						{t("This session", "本会话")}{summary && ` · ${summary}`}
						{input.partial && t(" · Ask for the rest", " · 其余仍询问")}
					</span>
					{shell && <Patterns input={input} />}
				</div>
				<div style={pair}>
					{[false, true].map((allow) => (
						<button
							key={String(allow)}
							style={linkButton}
							disabled={form.pending}
							onClick={() => form.answer({ allow, save })}
						>
							{allow ? t("Always allow", "始终允许") : t("Always deny", "始终拒绝")}
						</button>
					))}
				</div>
			</div>
		</div>
	);
}
function shortDirectory(t: Copy, path: string) {
	if (displayPath(t, path, path) !== path) return t("Session temp folder", "会话临时目录");
	const parts = path.split("/");
	return parts.length > 3 ? "…/" + parts.slice(-2).join("/") : path;
}
function Command({ command, input }: { command: string; input: Input }) {
	const t = useCopy();
	const [raw, setRaw] = useState(false);
	const [copied, setCopied] = useState(false);
	const colors = useCodeColors(command, "bash", { from: 0, to: command.split("\n").length });
	const cuts = [...input.breaks, ...input.highlights.flatMap((h) => [h.start, h.end])];
	let offset = 0;
	return (
		<div style={{ ...compact, gap: 2 }}>
			<div style={actionRow}>
				<span
					style={{
						...quiet,
						flex: "1 1 0",
						minWidth: 0,
						overflow: "hidden",
						whiteSpace: "nowrap",
						textOverflow: "ellipsis",
						direction: "rtl",
						textAlign: "left",
					}}
					title={input.cwd}
				>
					<bdi dir="ltr">{input.cwd && shortDirectory(t, input.cwd)}</bdi>
				</span>
				<div style={{ ...row, gap: 0 }}>
					<button style={linkButton} onClick={() => setRaw(!raw)}>
						{raw ? t("Highlight", "高亮") : t("Raw", "原文")}
					</button>
					<button
						style={linkButton}
						onClick={async () => {
							await navigator.clipboard.writeText(command);
							setCopied(true);
						}}
					>
						{copied ? t("Copied", "已复制") : t("Copy", "复制")}
					</button>
				</div>
			</div>
			<pre className={styles.command} style={previewCode}>
				{raw
					? command
					: command.split("\n").map((line, i) => {
							const tokens = colors.lines[i - colors.from];
							const parts =
								tokens?.map((t) => t.content).join("") === line ? tokens : [{ content: line, color: undefined }];
							const shown = parts.map((t) => {
								const start = offset;
								offset += t.content.length;
								const end = offset;
								const bounds = [
									start,
									...new Set(cuts.filter((c) => c > start && c < end).sort((a, b) => a - b)),
									end,
								];
								return bounds.slice(1).map((b, n) => {
									const a = bounds[n];
									const mark = input.highlights.some((h) => h.start <= a && a < h.end);
									return (
										<span key={a} style={{ color: t.color }}>
											{input.breaks.includes(a) && "\n  "}
											{mark ? (
												<span style={{ background: "#e8aa3538" }}>{command.slice(a, b)}</span>
											) : (
												command.slice(a, b)
											)}
										</span>
									);
								});
							});
							offset++;
							return (
								<span key={i}>
									{i > 0 && "\n"}
									{shown}
								</span>
							);
						})}
			</pre>
		</div>
	);
}

const fieldLabels: Record<string, [string, string]> = {
	session: ["Session", "会话"],
	message: ["Message", "消息"],
	steer: ["Steer current task", "引导当前任务"],
	entries: ["Entries", "记录数"],
	cursor: ["Page cursor", "分页位置"],
	workspace: ["Workspace", "工作区"],
	disabled: ["Disabled", "禁用的工具"],
	thing: ["Item", "对象"],
	tool: ["Tool", "工具"],
	on: ["Enabled", "启用"],
	inbox: ["Inbox", "收件箱"],
	name: ["Name", "名称"],
	board: ["Board", "画板"],
	region: ["Region", "区域"],
	after: ["After", "起始位置"],
	items: ["Items", "元素"],
	kind: ["Kind", "类型"],
	text: ["Text", "文本"],
	item: ["Item", "元素"],
	folder: ["Folder", "目录"],
	machine: ["Machine", "机器"],
	model: ["Model", "模型"],
	thinking: ["Reasoning effort", "推理强度"],
	private: ["Private", "私密"],
	query: ["Query", "查询"],
	before: ["Before", "之前"],
	limit: ["Limit", "数量上限"],
	mode: ["Mode", "模式"],
	around: ["Around", "定位记录"],
	from: ["From", "起点"],
	to: ["To", "目标"],
	count: ["Count", "数量"],
	searchLimit: ["Search limit", "搜索上限"],
	check: ["Check", "校验设置"],
	plugin: ["Plugin", "插件"],
	plugins: ["Plugins", "插件"],
	others: ["Related plugins", "关联插件"],
	source: ["Source", "来源"],
	turnOn: ["Turn on", "同时启用"],
	title: ["Title", "标题"],
	description: ["Description", "说明"],
	prefix: ["Prefix", "名称前缀"],
	doc: ["Doc", "文档"],
	section: ["Section", "章节"],
	part: ["Part", "分段"],
	outline: ["Outline", "仅目录"],
	page: ["Page", "页码"],
	enabled: ["Enabled", "启用"],
	maxOutputTokens: ["Max output tokens", "输出 Token 上限"],
	html: ["HTML source", "HTML 源码"],
	widget: ["Widget", "组件"],
	edits: ["Edits", "编辑内容"],
	version: ["Version", "版本"],
	ops: ["Operations", "修改操作"],
	frame: ["Frame", "页面实例"],
	code: ["Code", "执行代码"],
	waitMs: ["Wait (ms)", "等待毫秒数"],
	markdown: ["Markdown", "文档内容"],
	document: ["Document", "文档"],
	type: ["Type", "类型"],
	state: ["State", "状态"],
	images: ["Images", "图片"],
	questions: ["Questions", "问题"],
	input: ["Input", "输入"],
	aspectRatio: ["Aspect ratio", "宽高比"],
	port: ["Port", "端口"],
	public: ["Public", "公开访问"],
	switches: ["Switches", "开关"],
	agentsFiles: ["AGENTS.md settings", "AGENTS.md 配置"],
	instructions: ["Instructions", "指令"],
	skills: ["Skills", "Skills"],
	templates: ["Templates", "模板"],
	change: ["Change", "变更"],
	patch: ["Patch", "修改内容"],
	provider: ["Provider", "提供商"],
	value: ["Value", "值"],
	definition: ["Definition", "定义"],
	address: ["Address", "访问地址"],
	add: ["Add", "添加"],
	remove: ["Remove", "移除"],
	location: ["Location", "工作位置"],
	shared: ["Shared", "共享"],
	opensWith: ["Opens with", "初始视图"],
	defaults: ["Defaults", "默认配置"],
	task: ["Task", "任务"],
	context: ["Context", "上下文"],
	tools: ["Tools", "可用工具"],
	wait: ["Wait", "等待"],
	once: ["Once", "单次任务"],
	schema: ["Schema", "结果格式"],
	archive: ["Archive", "归档"],
	archived: ["Archived", "含已归档"],
	cwd: ["Working directory", "工作目录"],
	command: ["Command", "命令"],
	match: ["Match", "匹配内容"],
	ignoreCase: ["Ignore case", "忽略大小写"],
	timeout: ["Timeout", "超时"],
	window: ["Window", "终端窗口"],
	keys: ["Keys", "输入与按键"],
	scrollback: ["Scrollback", "历史行数"],
	under: ["Under", "上级工作区"],
	shown: ["Shown", "显示"],
	party: ["Principal", "授权对象"],
	person: ["Person", "用户"],
	group: ["Group", "群组"],
	role: ["Role", "角色"],
	extra: ["Extra permissions", "附加权限"],
	uses: ["Uses", "可用次数"],
	expires: ["Expires", "有效期"],
	note: ["Note", "备注"],
	invite: ["Invite", "邀请"],
	removePeople: ["Remove existing members", "移除已加入的用户"],
	for: ["Target", "对象"],
	question: ["Question", "问题"],
	choices: ["Choices", "选项"],
	why: ["Why", "原因"],
	prefill: ["Prefill", "预填内容"],
	request: ["Request", "请求"],
	closed: ["Closed", "已关闭"],
	maxLines: ["Max lines", "行数上限"],
	maxBytes: ["Max bytes", "字节上限"],
	all: ["All", "全部"],
	path: ["Path", "路径"],
	line: ["Line", "起始行"],
	endLine: ["End line", "结束行"],
	body: ["Comment text", "评论内容"],
	comment: ["Comment", "评论"],
	resolved: ["Resolved", "已解决"],
	files: ["Files", "配置文件"],
	server: ["Server", "服务"],
	transport: ["Transport", "连接方式"],
	alias: ["Alias", "别名"],
};
const hints: Record<string, [string, string]> = {
	handoff: ["Start a fresh context with this handoff. Earlier messages stay in the transcript.", "当前对话将以交接文本开始新的上下文，之前的记录仍保留在对话中。"],
	reply: ["Return this result to the parent agent and stop after this turn.", "将以下结果返回给发起任务的 Agent，并在本轮结束后停止工作。"],
	pi__control__plugins__check_updates: ["Check for new versions without installing updates.", "查询插件来源是否有新版本，不安装更新。"],
	pi__control__plugins__install: ["Plugin code runs on the server with access to all data on this Pi.", "插件代码会在服务器上运行，可访问此 Pi 的全部数据。"],
	pi__control__plugins__apply: ["Apply pending plugin changes to the server, sessions and pages.", "将待应用的插件改动加载到服务器、会话和页面。"],
	pi__control__plugins__restart: ["Restarting Pi may briefly interrupt connections.", "将重启 Pi 服务，连接可能暂时中断。"],
	pi__control__plugins__switch: ["Plugin switches affect all sessions on this Pi.", "插件开关会影响整个 Pi，包括其他会话。"],
	pi__control__plugins__update: ["Install and run updated plugin code.", "将安装并运行更新后的插件代码。"],
	pi__control__plugins__remove: ["Plugins from this source will stop running.", "该来源提供的插件将停止运行。"],
	pi__control__plugins__retry: ["Reinstall or reconnect the source and load its plugins.", "将重新安装或连接来源，并加载插件代码。"],
	pi__things__workspace__remove: ["Permanent deletion cannot be undone.", "永久删除，无法恢复。"],
	pi__agent_to_agent__messages__send: ["Send this message to the main agent of another session.", "消息将发给另一个会话的主 Agent。"],
	pi__subagents__tools__spawn: ["The subagent will work independently in this session.", "子 Agent 将在当前会话中独立执行任务。"],
	pi__html_widgets__widget__run: ["Run code in an open widget page.", "代码将在已打开的组件页面中执行。"],
	pi__sessions__session__archive: ["Archive this session after the current reply.", "本轮答复结束后，当前会话将归档。"],
	pi__terminals__tools__send: ["Keystrokes go to the foreground program and may execute immediately.", "按键会送到前台程序，可能立即执行。"],
};
function Preview({ input }: { input: Input }) {
	const t = useCopy();
	const { tool } = input;
	const args = JSON.parse(input.args);
	const native = nativeTools.has(tool);
	const command = tool === "bash" || tool === "pi__terminals__tools__open";
	const file = ["read", "edit", "write"].includes(tool);
	const hint =
		tool === "pi__ports__forwards__open" && args.public
			? t("Anyone with the link can access this port.", "任何拿到链接的人都可以访问此端口。")
			: native
				? hints[tool] && t(...hints[tool])
				: undefined;
	return (
		<div style={compact}>
			{hint && <div>{hint}</div>}
			{command && typeof args.command === "string" && <Command command={args.command} input={input} />}
			{file && <code style={{ ...previewCode, display: "block" }}>{displayPath(t, args.path, input.cwd)}</code>}
			{tool === "write" && <pre style={previewCode}>{args.content}</pre>}
			{tool === "edit" &&
				args.edits?.map((edit: { oldText: string; newText: string }, i: number) => (
					<pre style={previewCode} key={i}>
						<span style={{ background: "#dc393925" }}>{edit.oldText.split("\n").map((s) => `− ${s}\n`)}</span>
						<span style={{ background: "#20ae7626" }}>{edit.newText.split("\n").map((s) => `+ ${s}\n`)}</span>
					</pre>
				))}
			{!file &&
				tool !== "bash" &&
				Object.entries(args).map(([key, value]) => {
					if (command && key === "command") return null;
					const label =
						tool === "handoff" && key === "text"
							? t("Handoff text", "交接文本")
							: native && tool !== "reply" && Object.hasOwn(fieldLabels, key)
								? t(...fieldLabels[key])
								: key;
					const nested = value !== null && typeof value === "object";
					const text = nested
						? JSON.stringify(value, null, 2)
						: typeof value === "boolean"
							? value
								? t("Yes", "是")
								: t("No", "否")
							: value === ""
								? '""'
								: String(value);
					if (nested && text.length > 300)
						return (
							<details key={key}>
								<summary>
									{label}
									{Array.isArray(value) && t(` · ${value.length}`, ` · ${value.length} 项`)}
								</summary>
								<pre style={previewCode}>{text}</pre>
							</details>
						);
					return (
						<div key={key} style={{ display: "flex", gap: 10, alignItems: "baseline", flexWrap: "wrap" }}>
							<span style={{ ...quiet, minWidth: "4em" }} title={key}>
								{label}
							</span>
							<span
								style={{
									whiteSpace: "pre-wrap",
									flex: "1 1 140px",
									minWidth: 0,
									maxHeight: "var(--guard-preview-limit, 30vh)",
									overflow: "auto",
								}}
							>
								{text}
							</span>
						</div>
					);
				})}
		</div>
	);
}
function subject(input: Input) {
	const args = JSON.parse(input.args);
	if (["read", "edit", "write"].includes(input.tool)) return args.path.split("/").at(-1);
	if (input.tool === "bash" || input.tool === "pi__terminals__tools__open") {
		const command: string | undefined = args.command;
		return command?.split("\n").map((line) => line.trim()).find((line) => line && !line.startsWith("#"));
	}
}
function Receipt({ allowed, open, target }: { allowed?: boolean; open: () => void; target?: string }) {
	const t = useCopy();
	const label = allowed === undefined ? t("View details", "查看详情") : allowed ? t("Allowed", "已允许") : t("Denied", "已拒绝");
	return (
		<button type="button" className={styles.receipt} onClick={open} title={t("View approval details", "查看审批详情")}>
			{target && <code>{target}</code>}
			{allowed !== undefined && (
				<span
					aria-hidden="true"
					style={{ width: 6, height: 6, borderRadius: "50%", background: allowed ? "#269b78" : "#d66359" }}
				/>
			)}
			<span>{label}</span>
		</button>
	);
}
function ApprovalDescription({ input }: { input: Input }) {
	const t = useCopy();
	return approvalTitle(input, t("en", "zh") === "en");
}
function ChangeDescription() {
	const t = useCopy();
	return t("Change persistent rules", "修改长期规则");
}
function Review(form: Form) {
	const t = useCopy();
	const { input, pending, canAnswer, answer } = form;
	const open = form.status === "open";
	const [expanded, setExpanded] = useState(false);
	if (!open && form.compact) return <Receipt allowed={form.mine?.allow} open={form.openSheet} target={subject(input)} />;
	const directory = ["bash", "read", "write", "edit", "pi__terminals__tools__open"].includes(input.tool)
		? input.cwd
		: undefined;
	const showDirectory =
		directory &&
		(!open ||
			!["bash", "pi__terminals__tools__open"].includes(input.tool) ||
			shortDirectory(t, directory) !== displayPath(t, directory, directory));
	const rawOnly = open && !showDirectory && !input.earlier.length;
	const onceOnly = !input.candidates.length && input.partial;
	const inlineInput = input.reasons.some((reason) => reason.endsWith(" · Inline input"));
	const raw = (
		<pre style={previewCode}>
			{input.tool}
			{"\n"}
			{input.args}
		</pre>
	);
	const effects = input.earlier.filter((call) => call.sent || call.writes.length || call.tool === "write" || call.tool === "edit");
	return (
		<section className={styles.form} style={{ ...compact, gap: 8 }}>
			<div key={expanded ? "details" : "preview"} data-preview="" style={compact}>
				{form.failed && <span role="alert">{t("Could not submit. Try again.", "提交失败，请重试。")}</span>}
				{open && <span style={quiet}>
					{t("Pending approval · Not yet run", "待审批 · 尚未执行")}
					{onceOnly && (inlineInput
						? t(" · Inline input needs approval each time", " · 内联输入需逐次审批")
						: t(" · This decision cannot be saved", " · 本次决定无法保存为规则"))}
				</span>}
				{open && !expanded && <Preview input={input} />}
				{open && effects.length > 0 && (
					<div style={{ fontSize: 12, background: "#d99a1917", borderRadius: 6, padding: "6px 9px" }}>
						{t(`Denying this request will not undo earlier writes or sends (${effects.length}).`, `此前已有 ${effects.length} 次写入或发送操作，拒绝本次请求不会撤销这些操作。`)}
					</div>
				)}
				{(!open || expanded) && (
					<div style={{ ...compact, fontSize: 12, gap: 8 }}>
						{!open && <Preview input={input} />}
						{showDirectory && <div>{t("Working directory", "工作目录")} · {displayPath(t, directory, directory)}</div>}
						{input.earlier.length > 0 && (
							<details>
								<summary>{t("Earlier calls", "此前已执行")} · {input.earlier.length}</summary>
								{input.earlier.map((call, i) => {
									const title = call.title ? t(call.title.en, call.title.zh) : toolTitle(call.tool, t("en", "zh") === "en");
									const writes = call.writes.map((path) => displayPath(t, path, input.cwd));
									return <div key={i}>
										{title}{call.path && ` ${displayPath(t, call.path, input.cwd)}`}
										{!!writes.length && t(` · Writes ${writes.join(", ")}`, ` · 写入 ${writes.join("、")}`)}
										{call.completed ? t(" · Completed", " · 完成") : t(" · Failed", " · 失败")}
									</div>;
								})}
							</details>
						)}
						{open ? (
							raw
						) : (
							<details>
								<summary style={{ cursor: "pointer" }}>{t("Raw call", "原始调用")}</summary>
								{raw}
							</details>
						)}
					</div>
				)}
			</div>
			{open && (
				<div className={styles.reviewActions} style={actionRow}>
					<button
						type="button"
						style={{ ...linkButton, paddingInline: 0 }}
						onClick={(event) => {
							event.currentTarget.closest("[data-sheet]")?.scrollTo(0, 0);
							setExpanded(!expanded);
						}}
					>
						{expanded ? t("← Preview", "← 返回预览") : rawOnly ? t("Raw call", "原始调用") : t("Details", "详情")}
					</button>
					{canAnswer && (
						<div style={pair}>
							<button disabled={pending} style={choice} onClick={() => answer({ allow: false })}>
								{t("Deny", "拒绝")}
							</button>
							<button disabled={pending} style={accept} onClick={() => answer({ allow: true })}>
								{t("Allow once", "允许一次")}
							</button>
						</div>
					)}
				</div>
			)}
			<div className={styles.saveOptions}>
				{!!input.candidates.length &&
					input.scopes.map((scope) => <Save key={scope.thing} scope={scope} form={form} />)}
			</div>
		</section>
	);
}
function Change({
	status,
	compact: inline,
	mine,
	openSheet,
	input,
	answer,
	canAnswer,
	pending,
}: RequestFormProps<Proposal, { confirm: boolean; update?: Proposal }>) {
	const t = useCopy();
	const policy = usePolicy(input.scope);
	if (status !== "open" && inline) return <Receipt allowed={mine?.confirm} open={openSheet} />;
	return (
		<section className={styles.form} style={{ ...compact, gap: 8 }}>
			{status === "open" && <span style={quiet}>{t("Waiting for admin approval", "等待管理员确认权限变更")}</span>}
			<Place scope={input.scope} />
			{status === "open" && <div>{t("Changes take effect immediately. Matching allow and deny rules skip approval.", "确认后立即生效，匹配的允许或拒绝规则会跳过询问。")}</div>}
			<pre style={previewCode}>
				{input.before.map((r, i) =>
					input.after[i] && JSON.stringify(input.after[i]) === JSON.stringify(r)
						? ""
						: `− ${i + 1} ${describe(t, r)}\n`,
				)}
				{input.after.map(
					(r, i) =>
						`${JSON.stringify(input.before[i]) === JSON.stringify(r) ? " " : "+"} ${i + 1} ${describe(t, r)}\n`,
				)}
			</pre>
			{canAnswer && (
				<div style={{ ...row, justifyContent: "flex-end" }}>
					<button style={choice} disabled={pending} onClick={() => answer({ confirm: false })}>
						{t("Reject changes", "拒绝变更")}
					</button>
					{policy.kind === "ready" && policy.held.can.edit && (
						<button
							style={{ ...accept, background: "#89500e" }}
							disabled={pending}
							onClick={() => answer({ confirm: true, update: input })}
						>
							{t("Confirm changes", "确认修改权限")}
						</button>
					)}
				</div>
			)}
		</section>
	);
}
function AutoAllow({ held }: Pick<Settings, "held">) {
	const t = useCopy();
	const action = useAction(held);
	const edit = held.can.edit;
	const enabled = held.data.autoAllow;
	const label = t("Auto-allow for this session", "本会话自动允许");
	const description = enabled
		? t("Future calls skip prompts. Deny rules and permission change confirmations still apply.", "后续工具调用将跳过询问。拒绝规则和权限变更确认仍生效。")
		: t("Automatically approve future prompts in this session only.", "开启后，后续工具询问将自动通过，仅在本会话生效。");
	return (
		<>
			<button
				type="button"
				role="switch"
				aria-label={label}
				aria-description={description}
				aria-checked={enabled}
				disabled={!edit || action.pending}
				className={styles.autoAllow}
				onClick={() => edit && action.run((ctx) => edit.setAutoAllow({ enabled: !enabled }, ctx))}
			>
				<span style={actionRow}>
					<strong style={{ fontSize: 13 }}>{label}</strong>
					<span aria-hidden="true" style={{ width: 34, boxSizing: "border-box", padding: 3, borderRadius: 20, background: enabled ? "#187961" : "#8889" }}>
						<span style={{ display: "block", height: 14, width: 14, borderRadius: 14, background: "white", marginLeft: enabled ? "auto" : 0 }} />
					</span>
				</span>
				<span style={muted}>{description}</span>
			</button>
			{action.error && <div role="alert">{action.error}</div>}
		</>
	);
}
function Group({ scope, local }: { scope: Scope; local: boolean }) {
	const t = useCopy();
	const policy = usePolicy(scope);
	if (policy.kind !== "ready") return <span style={muted}>{t("No readable rules", "暂无可读规则")}</span>;
	const { held } = policy;
	return local ? (
		<>
			<AutoAllow held={held} />
			<section style={{ ...stack, gap: 5 }}>
				<strong>{t("Session rules", "会话规则")} <span style={muted}>{held.data.rules.length}</span></strong>
				<Rules held={held} readOnly={false} />
			</section>
		</>
	) : (
		<details>
			<summary><Place scope={scope} /> · {held.data.rules.length}</summary>
			<Rules held={held} readOnly={false} />
		</details>
	);
}
function FloatingReview({ request }: { request: RequestId }) {
	const t = useCopy();
	const state = useRequest(request);
	const anchor = useRef<HTMLSpanElement>(null);
	const dialog = useRef<HTMLDialogElement>(null);
	const [collapsed, setCollapsed] = useState(false);
	const [small, setSmall] = useState(true);
	const [height, setHeight] = useState(0);
	const [modal, setModal] = useState(false);
	const visible = !!state.shown && !state.settled;
	useEffect(() => {
		const marker = anchor.current;
		if (!marker) return;
		const viewport = window.visualViewport;
		function measure() {
			const room = marker!.getBoundingClientRect().top - (viewport?.offsetTop ?? 0);
			// 给宿主顶部导航和卡片上下间距留出空间。
			setHeight(Math.floor(room) - 80);
			setSmall(room < 370 || window.innerWidth < 355 || (viewport?.height ?? window.innerHeight) < 490);
		}
		const observer = new ResizeObserver(measure);
		if (marker.offsetParent) observer.observe(marker.offsetParent);
		window.addEventListener("resize", measure);
		viewport?.addEventListener("resize", measure);
		measure();
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", measure);
			viewport?.removeEventListener("resize", measure);
		};
	}, [visible]);
	if (state.failed) return <button type="button" className={styles.menu} onClick={state.retry}>
			{t("Retry approval", "重试加载审批")}
		</button>;
	if (!visible || !state.shown) return null;
	const marker = <span ref={anchor} style={{ position: "absolute", bottom: "100%", height: 0, width: 0 }} />;
	const title = state.renderDescription(state.shown);
	const pending = t("Review", "待审批");
	if (small || modal) return <>
		{marker}
		<button type="button" className={styles.menu} aria-haspopup="dialog" style={{ background: "#269b781c" }}
			onClick={() => { dialog.current?.showModal(); setModal(true); }}><span>{pending}</span></button>
		<dialog className={`${styles.panel} ${styles.reviewDialog}`} ref={dialog} aria-label={pending} onClose={() => setModal(false)}>
			<div style={actionRow}>
				<strong>{title}</strong>
				<button type="button" style={linkButton} onClick={() => dialog.current?.close()}>{t("Close", "关闭")}</button>
			</div>
			<div data-sheet="">{state.renderForm()}</div>
		</dialog>
	</>;
	return <>
		{marker}
		<aside className={styles.floating} style={{ maxHeight: `min(${height}px, 480px, 55dvh)` }} aria-label={t("Guard approval", "Guard 审批")}
			onMouseDown={(event) => {
				if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
			}}>
			<button type="button" aria-expanded={!collapsed} onClick={() => setCollapsed(!collapsed)} style={actionRow}>
				<span style={{ ...row, flex: 1 }}><strong>Guard</strong><strong>{title}</strong>{collapsed && pending}</span>
				<span style={muted}>{collapsed ? t("Expand ▴", "展开 ▴") : t("Collapse ▾", "收起 ▾")}</span>
			</button>
			<div hidden={collapsed}>{state.renderForm()}</div>
		</aside>
	</>;
}
function Footer({ where }: ComposerButtonProps) {
	const { session, conversation } = where;
	if (!session || !conversation) return null;
	return <GuardMenu key={session} session={session} conversation={conversation} />;
}
function GuardMenu({ session, conversation }: Required<Pick<ComposerButtonProps["where"], "session" | "conversation">>) {
	const t = useCopy();
	const listed = useThings(session, { kind: Permissions, from: "here" });
	const current = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	const policy = useThing(Permissions, session, current && idOf(Permissions, current), ["autoAllow"]);
	const enabled = policy.kind === "ready" && policy.held.data.autoAllow;
	const hint = enabled ? t("Auto-allow is on for this session", "本会话自动允许已开启") : t("Follow Guard rules", "按 Guard 规则审批");
	const status = useHeld(Status, { session }, ["pending"]);
	const request = status.kind === "ready" && status.held.data.pending.find((item) => item.conversation === conversation)?.request;
	const [snapshot, setSnapshot] = useState<{ active: boolean; scopes: Scope[]; files: FileLayer[] }>();
	const dialog = useRef<HTMLDialogElement>(null);
	const action = useAction(status.kind === "ready" ? status.held : undefined);
	const readStatus = status.kind === "ready" && status.held.can.read;
	const { overlap } = action;
	useEffect(() => {
		if (listed.kind === "ready" && !current && readStatus)
			void overlap((ctx) => readStatus.inspect({ conversation }, ctx));
	}, [listed.kind, current, readStatus, conversation, overlap]);
	async function inspect() {
		setSnapshot(undefined);
		dialog.current?.showModal();
		if (readStatus) {
			const result = await overlap((ctx) => readStatus.inspect({ conversation }, ctx));
			if (result.kind === "done") setSnapshot(result.value);
		}
	}
	return (
		<>
			{request && <FloatingReview key={request} request={request} />}
			<button
				type="button"
				className={styles.menu}
				aria-haspopup="dialog"
				aria-label={`Guard · ${hint}`}
				title={`Guard · ${hint}`}
				onClick={inspect}
			>
				<span>{enabled ? t("Auto", "自动") : "Guard"}</span>
				<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
					{enabled ? (
						<path d="m2.5 4 4 4-4 4m6-8 4 4-4 4" stroke="var(--semantic-color-border-warning)" strokeWidth="2" />
					) : (
						<path d="M2 5h3m3 0h6M2 11h6m3 0h3M5 5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0m3 6a1.5 1.5 0 1 0 3 0 1.5 1.5 0 1 0-3 0" />
					)}
				</svg>
			</button>
			<dialog ref={dialog} className={styles.panel} aria-label={t("Guard session permissions", "Guard 会话权限")} style={{
				border: divider, borderRadius: 16, width: "min(440px,92vw)", maxHeight: "76vh",
				padding: 18, boxSizing: "border-box", boxShadow: "0 12px 48px #0002",
			}}>
				<div style={surface}>
					<div style={actionRow}>
						<strong style={{ fontSize: 15 }}>{t("Guard · Session permissions", "Guard · 会话权限")}</strong>
						<button style={linkButton} onClick={() => dialog.current?.close()}>{t("Close", "关闭")}</button>
					</div>
					{!snapshot?.active && !action.error && <span style={muted}>{action.pending ? t("Loading permissions…", "正在读取权限…") : t("Guard activation unconfirmed", "尚未确认 Guard 已启用")}</span>}
					{action.error && <div role="alert">{action.error}</div>}
					{snapshot?.scopes.map((scope) => scope.workspace === session && <Group key={scope.thing} scope={scope} local />)}
					{snapshot && <section style={{ borderTop: divider, paddingTop: 10 }}>
						<strong>{t("Inherited rules", "继承的规则")}</strong>
						{snapshot.scopes.map((scope) => scope.workspace !== session && <Group key={scope.thing} scope={scope} local={false} />)}
						{snapshot.files.map((file) => {
							const project = file.thing.endsWith("/.pi/guard.json");
							return (
								<details key={file.workspace}>
									<summary>{project ? t("Project", "项目") : t("Global", "全局")} · {presetNames(t)[presetOf(file, !project)]} · {file.rules.length}</summary>
									<code style={muted}>{file.thing}</code>
									{file.rules.map((rule) => (
										<div key={rule.id} style={{ ...row, marginTop: 8 }}><RuleLabel rule={rule} /></div>
									))}
								</details>
							);
						})}
					</section>}
				</div>
			</dialog>
		</>
	);
}
export default defineFacet((_host, self) => {
	composerPart(self, { slot: "footer", part: "roam.guard", component: Footer });
	self.contribute(Translations, labels.translations);
	self.contribute(PluginTexts, [{
		locale: "zh-Hans",
		plugins: { "roam.guard": { description: "在 Agent 执行工具前请求授权。" } },
	}]);
	thingPage(self, Files, {
		title: labels.message("files"),
		icon: LockIcon,
		configuration: true,
		views: [],
		settings: { component: FileSettings },
	});
	thingPage(self, Permissions, {
		title: labels.message("title"),
		icon: LockIcon,
		views: [],
		configuration: true,
		settings: { component: SettingsPage, read },
	});
	requestForm(self, approval, Review, { description: ApprovalDescription });
	requestForm(self, change, Change, { description: ChangeDescription });
});
