import { posix } from "node:path";
import type { BaseNode, File, Node, Stmt, WordPart } from "sh-syntax";
import {
	parse,
	createSourceIndex,
	walk,
	BinCmdOperator as Chain,
	RedirOperator as Redirect,
} from "./generated/processor.js";
import type { Operation } from "./rules.ts";

// 只决定「始终」建议保存多少个完整命令词，不授予执行权。
const simple = new Set(["cat", "grep", "tee", "cp", "pwd", "printf", "echo"]);
const subcommands = new Map<string, string[]>([
	["git", ["status", "log", "diff", "show", "blame", "ls-files", "rev-parse", "describe", "shortlog"]],
	["npm", ["install", "ci", "list", "ls", "test", "outdated"]],
	["pnpm", ["install", "add", "list", "why", "test", "build", "lint", "outdated"]],
	["yarn", ["install", "add", "why", "test", "build", "lint"]],
	["bun", ["install", "add", "test"]],
	["cargo", ["check", "build", "test", "clippy", "fmt"]],
	["go", ["build", "test", "list", "vet"]],
	["docker", ["ps", "images", "logs", "inspect"]],
]);
const grouped = new Map<string, string[]>([
	["docker compose", ["ps", "logs", "config", "build"]],
	["gh pr", ["list", "view", "diff", "checks"]],
	["gh issue", ["list", "view"]],
]);
function prefix(words: (string | undefined)[]) {
	const [program, action, detail] = words;
	if (!program) return;
	if (simple.has(program)) return program;
	if (!action) return;
	const pair = `${program} ${action}`;
	if (subcommands.get(program)?.includes(action)) return pair;
	if (!detail || !/^[A-Za-z0-9_][A-Za-z0-9_.:-]*$/.test(detail)) return;
	if (action === "run" && ["npm", "pnpm", "yarn", "bun"].includes(program)) return `${pair} ${detail}`;
	if (grouped.get(pair)?.includes(detail)) return `${pair} ${detail}`;
}

type Directory = string | undefined;
function literal(parts: WordPart[], quoted = false): string | undefined {
	let result = "";
	for (const part of parts) {
		if (part.type === "Lit" && !part.value.includes("\\") && (quoted || !/[~*?\[{}]/.test(part.value)))
			result += part.value;
		else if (part.type === "SglQuoted" && !part.dollar) result += part.value;
		else if (part.type === "DblQuoted" && !part.dollar) {
			const inner = literal(part.parts, true);
			if (inner === undefined) return;
			result += inner;
		} else return;
	}
	return result;
}

function pathAt(cwd: Directory, path: string | undefined) {
	if (!path || (!cwd && !posix.isAbsolute(path))) return;
	return posix.resolve(cwd ?? "/", path);
}

// 只处理直接提交的文字。每次递归解析的内联 Shell 都使用自己的偏移坐标。
export async function shell(source: string, cwd?: string, breaks: number[] = []): Promise<Operation[]> {
	const result: Operation[] = [];
	const index = createSourceIndex(source);
	const raw = (n: BaseNode) => source.slice(index(n.start), index(n.end));
	function add(node: BaseNode, kind: Operation["kind"], target: string, uncertain?: string) {
		result.push({ kind, target, uncertain, start: index(node.start), end: index(node.end) });
	}
	function file(node: BaseNode, kind: "read" | "write", path: string | undefined, dir: Directory) {
		const target = pathAt(dir, path);
		add(node, kind, target ?? raw(node), target ? undefined : "Unknown path or working directory / 路径或工作目录不确定");
	}
	async function nested(node: Node, dir: Directory) {
		const children: Stmt[] = [];
		walk(node, (child: Node) => {
			if (child.type === "Stmt") {
				children.push(child);
				return false;
			}
		});
		for (const child of children) await visit(child, dir);
	}
	async function sequence(stmts: Stmt[], dir: Directory) {
		for (const stmt of stmts) {
			const next = await visit(stmt, dir);
			// 分号不保证上一次 cd 成功。
			if (next !== dir) dir = undefined;
		}
		return dir;
	}
	async function visit(s: Stmt, dir: Directory): Promise<Directory> {
		const cmd = s.cmd;
		for (const r of s.redirs) {
			await nested(r, dir);
			const path = r.word && literal(r.word.parts);
			if (r.op === Redirect.DplIn || r.op === Redirect.DplOut) {
				if (!path || !/^(\d+|-)$/.test(path)) add(r, "shell", raw(r), "Unknown file descriptor target / 文件描述符目标不确定");
			} else if ([Redirect.Hdoc, Redirect.DashHdoc, Redirect.WordHdoc].includes(r.op)) {
				result.push({
					kind: "shell",
					target: raw(r),
					uncertain: "Inline input / 内联输入",
					start: index(r.start),
					end: index(r.opPos.offset) + (r.op === Redirect.Hdoc ? 2 : 3),
				});
			} else {
				if (r.op === Redirect.RdrIn || r.op === Redirect.RdrInOut) file(r, "read", path ?? undefined, dir);
				if (r.op !== Redirect.RdrIn) file(r, "write", path ?? undefined, dir);
			}
		}
		if (!cmd) return dir;
		if (cmd.type === "BinaryCmd" && cmd.x && cmd.y) {
			const left = await visit(cmd.x, dir);
			const split = index(cmd.y.start);
			if (!source.slice(index(cmd.opPos.offset), split).includes("\n")) breaks.push(split);
			const pipe = cmd.op === Chain.Pipe || cmd.op === Chain.PipeAll;
			const right = await visit(
				cmd.y,
				pipe ? dir : cmd.op === Chain.AndStmt ? left : left === dir ? dir : undefined,
			);
			if (pipe || s.background) return dir;
			return cmd.op === Chain.AndStmt ? right : undefined;
		}
		if (cmd.type === "Subshell" || cmd.type === "Block") {
			const next = await sequence(cmd.stmts, dir);
			return cmd.type === "Subshell" || s.background ? dir : next;
		}
		if (cmd.type !== "CallExpr") {
			result.push({ kind: "shell", target: raw(cmd), uncertain: "Review control flow manually / 控制流需人工判断" });
			await nested(cmd, dir);
			return undefined;
		}
		await nested(cmd, dir);
		const words = cmd.args.map((arg) => literal(arg.parts));
		const [name, sub, text] = words;
		const dynamic = words.includes(undefined) || !!cmd.assigns.length;
		let uncertain = dynamic ? "Dynamic arguments or environment assignments / 包含动态参数或环境赋值" : undefined;
		const short = prefix(words);
		const target = short ?? raw(cmd);
		// 底色覆盖当前命令及其参数，授权前缀只用于规则匹配。
		const mark = { start: index(cmd.start), end: index(cmd.end) };
		let note: string | undefined;
		if (name && ["bash", "sh", "/bin/bash", "/bin/sh"].includes(name)) {
			if ((sub === "-c" || sub === "-lc") && text !== undefined) {
				const inside = await shell(text, dir);
				// 只有能逐字对应原文时才把内层位置换算到外层。
				const arg = cmd.args[2];
				const token = raw(arg);
				const offset =
					token === text
						? index(arg.start)
						: token === `'${text}'` || token === `"${text}"`
							? index(arg.start) + 1
							: undefined;
				for (const { start, end, ...op } of inside) {
					const span =
						offset !== undefined && start !== undefined && end !== undefined
							? { start: offset + start, end: offset + end }
							: {};
					result.push({ ...op, ...span });
				}
				if (!dynamic && words.length === 3 && sub === "-c" && inside.length) return dir;
				uncertain = "Extra shell options / 额外的 Shell 启动参数";
			} else note = "Script contents not analyzed / 脚本内容未分析";
		} else if (name === "git") {
			for (let i = 2; i < words.length; i++) {
				const arg = words[i];
				if (arg === "--") break;
				if (arg?.startsWith("--output=")) file(cmd.args[i], "write", arg.slice(9), dir);
				else if (arg === "--output" && cmd.args[i + 1]) {
					i++;
					file(cmd.args[i], "write", words[i], dir);
				}
			}
		} else if (name === "cd") {
			const next = words.length === 2 && !sub?.startsWith("-") ? pathAt(dir, sub) : undefined;
			result.push({
				kind: "shell",
				target,
				words,
				command: raw(cmd),
				exact: true,
				uncertain: next ? uncertain : "Unknown destination directory / 无法确定切换后的目录",
				...mark,
			});
			return s.background ? dir : s.negated ? undefined : next;
		} else if (name === "cat" || name === "grep" || name === "cp" || name === "tee") {
			let first = 1;
			while (words[first]?.startsWith("-") && words[first] !== "-") {
				const option = words[first++];
				if (option === "--") break;
				if (
					!option ||
					!(
						(name === "grep" && /^-[invEFw]+$/.test(option)) ||
						(name === "cat" && /^-[nbs]+$/.test(option)) ||
						(name === "tee" && option === "-a")
					)
				)
					uncertain = "Options affect file targets / 选项会影响文件目标";
			}
			if (name === "grep") first++;
			for (let i = first; i < words.length; i++) {
				if (words[i] === "-" && name !== "cp") continue;
				file(
					cmd.args[i],
					name === "tee" || (name === "cp" && i === words.length - 1) ? "write" : "read",
					words[i],
					dir,
				);
			}
			if (name === "cp" && words.length !== 3) uncertain = "Verify copy destination / 需确认复制目标";
		} else if (!short) {
			note = "Program internals not analyzed / 程序内部行为未分析";
		}
		result.push({
			kind: "shell",
			target,
			words,
			command: raw(cmd),
			exact: !short,
			note,
			uncertain,
			...mark,
		});
		return dir;
	}
	try {
		const ast: File = await parse(source);
		await sequence(ast.stmts, cwd);
	} catch (error) {
		result.push({ kind: "shell", target: "Bash", uncertain: `Incomplete parse / 无法完整解析 · ${String(error)}` });
	}
	return result.length ? result : [{ kind: "shell", target: "Bash", uncertain: "Unrecognized command / 未识别命令" }];
}
