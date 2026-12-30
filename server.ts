import { join, dirname } from "node:path";
import { mkdir, readFile, writeFile, lstat } from "node:fs/promises";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { parseConfig, globalPreset, projectPreset } from "./config.ts";
import { sameRules } from "./rules.ts";
import {
	allow,
	until,
	invalid,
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
	raiseAsServer,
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
	labels,
	guardError,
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
	if (!sameRules(current, before)) throw guardError(labels.message("staleRules"));
	if (new Set(after.map((r) => r.id)).size !== after.length) throw guardError(labels.message("duplicateRule"));
	return after;
}

async function readConfig({ path, preset }: { path: string; preset: string }) {
	try {
		if ((await lstat(dirname(path))).isSymbolicLink() || (await lstat(path)).isSymbolicLink())
			throw guardError(labels.message("symlink", path));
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
					throw guardError(labels.message("ownerOnly"));
				const config = await runtime.value.host.root((c) => pathFor(runtime.value.home, workspace, c), ctx);
				if (!config) throw guardError(labels.message("wrongLocation"));
				return readConfig(config);
			}
			return {
				load: (_, ctx) => load(ctx),
				async save({ before, text }, ctx) {
					parseConfig(text);
					const current = await load(ctx);
					if (current.path !== before.path || current.text !== before.text)
						throw guardError(labels.message("staleFile"));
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
				// 服务端发起的请求保留在 Inbox，不向对话插入独立的审批记录。
				async ask({ input, key }, ctx) {
					const receipt = await raiseAsServer(things, approval, {
						workspace: session, by: { kind: "agent", session }, input, key, why: "",
					}, ctx);
					return receipt.request;
				},
				async wait({ request }, ctx) {
					const ref = await ctx.get(RequestOutcomeOf, { request });
					const outcome = await until(ref.outcome, (value) => value.kind !== "open", ctx);
					if (outcome.kind === "resolved") return { status: outcome.kind, result: outcome.result as Answer };
					if (outcome.kind === "gone" || outcome.kind === "open") return { status: "closed" as const };
					return { status: outcome.kind };
				},
				async files({ places }, ctx) {
					const layers = [];
					for (const workspace of places) {
						const config = await runtime.value.host.root((c) => pathFor(runtime.value.home, workspace, c), ctx);
						if (!config) continue;
						const { path, text } = await readConfig(config);
						try {
							layers.push({ workspace, thing: path, ...parseConfig(text) });
						} catch (error) {
							throw invalid("args", `Guard configuration error in ${path} · ${String(error)}`, { message: labels.message("configError", path) });
						}
					}
					return layers;
				},
				ensure: ({ autoAllow }, ctx) =>
					makeThing(
						things,
						Permissions,
						{
							workspace: session,
							key: session,
							name: "Guard",
							input: { autoAllow },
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
						: deny(labels("workerOnly"), labels.message("workerOnly")),
				),
		},
	);
	thingServer(host, Permissions, {
		values: [storage],
		making: async ({ thing, input }, ctx) => {
			await storage.start(thing, { rules: [], applied: [], autoAllow: input.autoAllow ?? false }, ctx);
		},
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
					if (outcome.kind !== "resolved" || outcome.answers.length !== 1) throw guardError(labels.message("humanRequired"));
					const person = outcome.answers[0].person;
					const result = outcome.result as Answer & { confirm?: boolean; update?: Proposal };
					const callerKey = callerKeyOf({ kind: "person", person });
					const workspace = (result?.save?.scope ?? result?.update?.scope)?.workspace;
					if (result?.save && (caller.kind !== "agent" || caller.session !== workspace))
						throw guardError(labels.message("sessionOnly"));
					if (workspace === undefined) throw guardError(labels.message("missingScope"));
					const grants = await ctx.get(Gives, { workspace, callerKey });
					if (grants.answers.value[thing]?.depth !== 0 || !grants.answers.value[thing]?.ticks.includes("edit"))
						throw guardError(labels.message("notAllowed"));
					return policy.update((data) => {
						if (data.applied.includes(request)) return data;
						if (result?.save && typeof result.allow === "boolean") {
							const { allow, save } = result;
							const { scope, candidates } = save;
							if (scope.thing !== thing || scope.workspace !== workspace) throw guardError(labels.message("scopeMismatch"));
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
							if (scope.thing !== thing || scope.workspace !== workspace) throw guardError(labels.message("notConfirmed"));
							data.rules = replace(data.rules, before, after);
						} else throw guardError(labels.message("wrongType"));
						data.applied.push(request);
						return data;
					}, ctx);
				},
			};
		},
	});
});
