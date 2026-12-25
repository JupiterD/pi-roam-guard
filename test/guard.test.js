import assert from "node:assert/strict";
import test from "node:test";
import { record } from "../history.ts";
import { decide } from "../rules.ts";
import { shell } from "../shell.ts";

function layer(workspace, decision, locked = false) {
	return { workspace, thing: "Guard", rules: [{ id: "status", kind: "shell", target: "git status", exact: true, decision, locked }] };
}

test("项目可以覆盖普通规则，但不能覆盖全局锁定规则", async () => {
	const operations = await shell("git status");
	const project = layer("project", "allow");
	assert.equal(decide([layer("global", "ask"), project], operations).decision, "allow");
	assert.equal(decide([layer("global", "deny", true), project], operations).decision, "deny");
});

test("精确授权不涵盖额外参数或后续命令", async () => {
	const layers = [layer("global", "allow")];
	assert.equal(decide(layers, await shell("git status -s")).decision, "ask");
	const source = "git status && git push";
	const review = decide(layers, await shell(source));
	assert.equal(review.decision, "ask");
	assert.deepEqual(review.highlights.map(({ start, end }) => source.slice(start, end)), ["git push"]);
});

test("人工拒绝只标记所属 Code Mode 脚本", async () => {
	const doc = { calls: {} };
	const tx = {
		task: async () => ({ conversationId: 1, input: { kind: "model", assistant: 1 } }),
		doc: async () => doc,
	};
	const harness = { commit: (run) => run(tx) };
	const note = (taskId, parent, decision) => record(harness, { conversationId: 1, taskId },
		{ name: parent ? "read" : "codemode", arguments: {}, parent: parent && { taskId: parent } }, { decision });
	await note(1, null, "沙箱容器");
	await note(2, 1, "用户拒绝");
	assert.equal((await note(3, 1, "检查父任务")).stopped, true);
	await note(4, null, "沙箱容器");
	assert.equal((await note(5, 4, "检查父任务")).stopped, false);
});
