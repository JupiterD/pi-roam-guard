import { guardError, labels, type Rule } from "./plugin.ts";
import { reusableNative } from "./native.ts";

const kinds = ["read", "write", "edit", "shell", "native", "mcp"] as const;
// 只放行明确列出的命令原文，不把带其他参数的调用一并授权。
const commands = [
	"pwd",
	"ls",
	"ls -a",
	"ls -l",
	"ls -la",
	"ls -al",
	"ls -lah",
	"uname",
	"uname -s",
	"uname -m",
	"arch",
	"git --version",
	"git status",
	"git status -s",
	"git status -sb",
	"git status --short",
	"git status --short --branch",
	"git status --porcelain",
	"git branch --show-current",
	"git rev-parse --show-toplevel",
	"git rev-parse --is-inside-work-tree",
	"git rev-parse HEAD",
	"git rev-parse --short HEAD",
	"git ls-files",
];
const empty = Object.fromEntries(kinds.map((k) => [k, {}]));
// 项目不重复放行全局预设，否则会覆盖用户在全局明确设置的拒绝。
export const projectPreset = JSON.stringify(empty, null, 2) + "\n";
export const globalPreset =
	JSON.stringify(
		{
			...empty,
			shell: Object.fromEntries(commands.map((command) => [command, { decision: "allow", exact: true }])),
			native: {
				pi__control__plugins__list: "allow",
				pi__docs__tools__list: "allow",
				pi__docs__tools__read: "allow",
			},
		},
		null,
		2,
	) + "\n";

export function parseConfig(text: string): Rule[] {
	let config: unknown;
	try {
		config = JSON.parse(text);
	} catch {
		throw guardError(labels.message("invalidJson"));
	}
	if (!object(config)) throw guardError(labels.message("expectedObject"));
	const rules: Rule[] = [];
	for (const [key, targets] of Object.entries(config)) {
		const kind = kinds.find((k) => k === key);
		if (!kind || !object(targets)) throw guardError(labels.message("unknownCategory", key));
		for (const [target, entry] of Object.entries(targets)) {
			const value = typeof entry === "string" ? { decision: entry } : entry;
			const id = `${kind} ${target}`;
			if (
				!target.trim() ||
				!object(value) ||
				Object.keys(value).some((k) => !["decision", "locked", "exact"].includes(k))
			)
				throw guardError(labels.message("invalidRule", id));
			const { decision, locked = false, exact = false } = value;
			if (decision !== "allow" && decision !== "ask" && decision !== "deny")
				throw guardError(labels.message("invalidDecision", id));
			if (typeof locked !== "boolean" || typeof exact !== "boolean" || ("exact" in value && kind !== "shell"))
				throw guardError(labels.message("invalidFlags", id));
			if (kind === "native" && !reusableNative(target)) throw guardError(labels.message("invalidNative", target));
			rules.push({ id, kind, target, decision, locked, ...(exact && { exact }) });
		}
	}
	return rules;
}
function object(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}
