import { guardError, labels, type FileLayer, type Rule } from "./plugin.ts";
import { sameRules } from "./rules.ts";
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
const riskCommands = [
	"sed -i", "sed --in-place", "touch", "mv", "mkdir", "ln", "install", "truncate", "patch", "rsync", "git apply",
	"rm", "rmdir", "unlink", "shred", "dd", "mkfs", "diskutil eraseDisk", "diskutil eraseVolume",
	"sudo", "su", "chmod", "chown", "shutdown", "reboot", "eval", "exec", "xargs",
	"git push", "git reset", "git clean", "git restore", "git checkout --", "git branch -D",
	"docker system prune", "docker volume prune", "kubectl delete", "terraform destroy", "npm publish",
];
const riskTools = [
	"pi__things__workspace__remove", "pi__things__workspace__set_role", "pi__things__workspace__set_role_extra",
	"pi__things__workspace__unset_role", "pi__things__workspace__set_private", "pi__things__workspace__invite",
	"pi__control__plugins__install", "pi__control__plugins__remove", "pi__control__plugins__apply",
	"pi__control__plugins__restart", "pi__ports__forwards__open", "pi__agent_to_agent__messages__send",
];
const empty = Object.fromEntries(kinds.map((k) => [k, {}]));
const templates = {
	inherit: empty,
	ask: {
		default: "ask",
		...empty,
		shell: Object.fromEntries(commands.map((command) => [command, { decision: "allow", exact: true }])),
		native: {
			pi__control__plugins__list: "allow",
			pi__docs__tools__list: "allow",
			pi__docs__tools__read: "allow",
		},
	},
	allow: {
		default: "allow",
		...empty,
		write: { "*": "ask" },
		edit: { "*": "ask" },
		shell: Object.fromEntries(riskCommands.map((command) => [command, "ask"])),
		native: Object.fromEntries(riskTools.map((tool) => [tool, "ask"])),
	},
};
export type Preset = keyof typeof templates;
export function presetText(preset: Preset, autoAllow?: boolean) {
	return JSON.stringify({ ...templates[preset], autoAllow }, null, 2) + "\n";
}
export const globalPreset = presetText("ask", false);
export const projectPreset = presetText("inherit");

export function parseConfig(text: string): Pick<FileLayer, "rules" | "default" | "autoAllow"> {
	let config: unknown;
	try {
		config = JSON.parse(text);
	} catch {
		throw guardError(labels.message("invalidJson"));
	}
	if (!object(config)) throw guardError(labels.message("expectedObject"));
	const { default: fallback, autoAllow, ...categories } = config;
	if ((fallback !== undefined && fallback !== "ask" && fallback !== "allow") ||
		(autoAllow !== undefined && typeof autoAllow !== "boolean"))
		throw guardError(labels.message("invalidDefaults"));
	const rules: Rule[] = [];
	for (const [key, targets] of Object.entries(categories)) {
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
	return { rules, ...(fallback && { default: fallback }), ...(autoAllow !== undefined && { autoAllow }) };
}
function object(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

const presetRules = {
	ask: parseConfig(globalPreset).rules,
	allow: parseConfig(presetText("allow")).rules,
	inherit: [],
};
export function presetOf(config: Pick<FileLayer, "rules" | "default">, global: boolean) {
	const key = config.default ?? (global ? "ask" : "inherit");
	return sameRules(config.rules, presetRules[key]) ? key : "custom";
}
