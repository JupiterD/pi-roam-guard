import type { Input, Rule } from "./plugin.ts";

export type Layer = Input["scopes"][number] & { rules: Rule[] };
export type Operation = {
	kind: Rule["kind"] | "tool";
	target: string;
	uncertain?: string;
	note?: string;
	words?: (string | undefined)[];
	command?: string;
	exact?: boolean;
	start?: number;
	end?: number;
};

// 宿主提供的层级从远到近；每层按保存顺序排列。
export function decide(layers: Layer[], operations: Operation[]) {
	const highlights: { start: number; end: number }[] = [];
	const reasons: string[] = [];
	const candidates: Input["candidates"] = [];
	let partial = false;
	let decision: Rule["decision"] = "allow";
	for (const { kind, target, uncertain, start, end, words, command, exact, note } of operations) {
		let match: { rule: Rule; source: string; thing: string } | undefined;
		for (const layer of layers) {
			if (match?.rule.locked && match.source !== layer.workspace) break;
			const hits = layer.rules.filter((r) => {
				if (r.kind !== kind) return false;
				if (kind !== "shell" || !words) return r.target === target;
				if (r.exact) return r.target === command;
				return r.target.split(/\s+/).every((word, i) => word === words[i]);
			});
			const rule = hits.findLast((r) => r.locked) ?? hits.at(-1);
			if (rule && (rule.locked || !match?.rule.locked))
				match = { rule, source: layer.workspace, thing: layer.thing };
		}
		const rule = match?.rule;
		const result = rule?.decision === "deny" ? "deny" : uncertain ? "ask" : (rule?.decision ?? "ask");
		if (result === "deny" || (result === "ask" && decision === "allow")) decision = result;
		if (result !== "allow" && start !== undefined && end !== undefined) highlights.push({ start, end });
		if (result === "ask" && (uncertain || rule?.locked || kind === "tool")) partial = true;
		const why = rule ? `${match?.source} · ${match?.thing} · ${rule.id}${rule.locked ? " · Locked / 锁定" : ""}` : "No match / 未匹配";
		reasons.push(`${kind} ${target} · ${result} · ${why}${uncertain || note ? " · " + (uncertain ?? note) : ""}`);
		if (
			result === "ask" &&
			kind !== "tool" &&
			!uncertain &&
			!rule?.locked &&
			!candidates.some((c) => c.kind === kind && c.target === target && !!c.exact === !!exact)
		) {
			candidates.push({ kind, target, ...(exact && { exact: true }) });
		}
	}
	return { decision, reasons, candidates, highlights, partial };
}

// 仅列表顺序决定优先级。模型提交的对象字段顺序不影响授权。
export function sameRules(a: Rule[], b: Rule[]) {
	return (
		a.length === b.length &&
		a.every(
			(r, i) =>
				r.id === b[i].id &&
				r.kind === b[i].kind &&
				r.target === b[i].target &&
				!!r.exact === !!b[i].exact &&
				r.locked === b[i].locked &&
				r.decision === b[i].decision,
		)
	);
}
