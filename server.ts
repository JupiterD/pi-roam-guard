import { join, dirname } from "node:path";
import { mkdir, readFile, writeFile, lstat } from "node:fs/promises";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { parseConfig, globalPreset, projectPreset } from "./config.ts";
import { sameRules } from "./rules.ts";
import {
	allow,
	bool,
	opt,
	constant,
	deny,
	arr,
	callerKeyOf,
	defineFacet,
	obj,
	str,
	type RequestId,
	type WorkspaceId,
	type Ctx,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
	makeThing,
	OneThing,
	WorkspaceKindOf,
	ServerRuntime,
	OwnerAccess,
	Things,
	Gives,
	RequestOutcomeOf,
	serveRequestTypes,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import {
	approval,
	Files,
	change,
	guard,
	List,
	Permissions,
	SessionPolicy,
	type Answer,
	type Proposal,
	type Rule,
} from "./plugin.ts";

const storage = guard.thingValue(Permissions, "policy", {
	version: 1,
	schema: obj({ autoAllow: opt(bool()), rules: List, applied: arr(str<RequestId>()) }),
	empty: { rules: [], applied: [] },
});

function replace(current: Rule[], before: Rule[], after: Rule[]) {
	if (!sameRules(current, before)) throw Error("Rules changed. Review them again. / 规则已变化，请重新查看。");
	if (new Set(after.map((r) => r.id)).size !== after.length) throw Error("Duplicate rule ID. / 规则 ID 重复。");
	return after;
}

async function readConfig({ path, preset }: { path: string; preset: string }) {
	try {
		if ((await lstat(dirname(path))).isSymbolicLink() || (await lstat(path)).isSymbolicLink())
			throw Error(`Guard does not support symlinks / Guard 配置不支持符号链接：${path}`);
		return { path, text: await readFile(path, "utf8") };
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return { path, text: preset };
		throw error;
	}
}

export default defineFacet((host, self) => {
	async function pathFor(home: string, workspace: WorkspaceId, ctx: Ctx<PiRoamPrincipal>) {
		const root = await (await ctx.get(Things, {})).pi({}, ctx);
		if (workspace === root) return { path: join(home, ".config", "pi", "guard.json"), preset: globalPreset };
		if ((await ctx.get(WorkspaceKindOf, { workspace })).kind.value !== Project.name) return;
		const { location } = await nearestDefaults(workspace, ctx);
		if (
			location?.kind !== "folder" ||
			location.location.machine !== (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value
		)
			return;
		return { path: join(location.location.folder, ".pi", "guard.json"), preset: projectPreset };
	}
	thingServer(host, Files, {
		implement: ({ workspace, caller, self }) => {
			const runtime = self.registry(ServerRuntime);
			async function load(ctx: Ctx<PiRoamPrincipal>) {
				if (
					caller.kind !== "person" ||
					!(await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) })).owner.value
				)
					throw Error("Only the Pi owner can edit local configuration files. / 只有 Pi 所有者可以编辑本机配置文件。");
				const config = await runtime.value.host.root((c) => pathFor(runtime.value.home, workspace, c), ctx);
				if (!config) throw Error("Edit files in global or local project settings. Manage session permissions in the Guard menu. / 请在全局或本机项目设置中编辑文件。当前会话的授权可从底栏 Guard 管理。");
				return readConfig(config);
			}
			return {
				load: (_, ctx) => load(ctx),
				async save({ before, text }, ctx) {
					parseConfig(text);
					const current = await load(ctx);
					if (current.path !== before.path || current.text !== before.text)
						throw Error("File changed. Reopen it before editing. / 文件已变化，请重新打开后再编辑。");
					await mkdir(dirname(current.path), { recursive: true });
					await writeFile(current.path, text, { mode: 0o600 });
					return { path: current.path, text };
				},
			};
		},
	});
	serveRequestTypes(self, [approval, change]);
	host.serve(
		SessionPolicy,
		(_params, _principal, { session }, self) => {
			const things = self.get(Things, {});
			const runtime = self.registry(ServerRuntime);
			return {
				async files({ places }, ctx) {
					const layers = [];
					for (const workspace of places) {
						const config = await runtime.value.host.root((c) => pathFor(runtime.value.home, workspace, c), ctx);
						if (!config) continue;
						const { path, text } = await readConfig(config);
						try {
							layers.push({ workspace, thing: path, rules: parseConfig(text) });
						} catch (error) {
							throw Error(`Guard configuration error / Guard 配置错误 ${path} · ${String(error)}`);
						}
					}
					return layers;
				},
				ensure: (_args, ctx) =>
					makeThing(
						things,
						Permissions,
						{
							workspace: session,
							key: session,
							name: "Guard · Session permissions / Guard · 会话授权",
							input: {},
							by: { kind: "plugin", plugin: guard.name },
						},
						ctx,
					),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("Only a session worker can create permission settings. / 仅允许会话 Worker 创建权限配置。"),
				),
		},
	);
	thingServer(host, Permissions, {
		values: [storage],
		implement: ({ thing, self, caller }) => {
			const policy = storage.at(self, thing);
			return {
				autoAllow: () => self.derive([policy.value], ([data]) => data.autoAllow ?? false),
				setAutoAllow: ({ enabled }, ctx) => policy.update((data) => ({ ...data, autoAllow: enabled }), ctx),
				rules: () => self.derive([policy.value], ([data]) => data.rules),
				replace: ({ before, after }, ctx) =>
					policy.update((data) => ({ ...data, rules: replace(data.rules, before, after) }), ctx),
				revoke: ({ id }, ctx) =>
					policy.update((data) => ({ ...data, rules: data.rules.filter((r) => r.id !== id) }), ctx),
				async apply({ request }, ctx) {
					const outcome = (await ctx.get(RequestOutcomeOf, { request })).outcome.value;
					if (outcome.kind !== "resolved" || outcome.answers.length !== 1) throw Error("Human confirmation required. / 需要真人确认。");
					const person = outcome.answers[0].person;
					const result = outcome.result as Answer & { confirm?: boolean; update?: Proposal };
					const callerKey = callerKeyOf({ kind: "person", person });
					const workspace = (result?.save?.scope ?? result?.update?.scope)?.workspace;
					if (result?.save && (caller.kind !== "agent" || caller.session !== workspace))
						throw Error("Can only save to this session. / 仅可保存到当前会话。");
					if (workspace === undefined) throw Error("Missing permission scope. / 缺少授权位置。");
					const grants = await ctx.get(Gives, { workspace, callerKey });
					if (grants.answers.value[thing]?.depth !== 0 || !grants.answers.value[thing]?.ticks.includes("edit"))
						throw Error("The responder cannot manage permissions here. / 答复人无权管理此处的权限。");
					return policy.update((data) => {
						if (data.applied.includes(request)) return data;
						if (result?.save && typeof result.allow === "boolean") {
							const { allow, save } = result;
							const { scope, candidates } = save;
							if (scope.thing !== thing || scope.workspace !== workspace) throw Error("Permission scope mismatch. / 授权范围不符。");
							candidates.forEach((target, i) =>
								data.rules.push({
									...target,
									id: `${request}/${i}`,
									locked: false,
									decision: allow ? "allow" : "deny",
								}),
							);
						} else if (result?.confirm === true && result.update) {
							const { scope, before, after } = result.update;
							if (scope.thing !== thing || scope.workspace !== workspace) throw Error("Changes not confirmed. / 变更未确认。");
							data.rules = replace(data.rules, before, after);
						} else throw Error("Request type mismatch. / 请求类型不符。");
						data.applied.push(request);
						return data;
					}, ctx);
				},
			};
		},
	});
});
