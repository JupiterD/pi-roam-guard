// Pi Roam 1.10.0。仅完整名称匹配，避免未来新增的工具自动获得同组授权。
type Card = { group: string; title: string; en: string };
export const nativeTools = new Map<string, Card>();
// 两个不带 pi__ 前缀的独立工具，分别见 context/handoff.ts 和 harness/reply.ts。
nativeTools.set("handoff", { group: "对话上下文", title: "交接当前对话上下文", en: "Hand off conversation context" });
nativeTools.set("reply", { group: "子 Agent", title: "向上级 Agent 提交结果", en: "Return results to the parent agent" });
function group(namespace: string, group: string, titles: Record<string, [string, string]>) {
	for (const [verb, [title, en]] of Object.entries(titles))
		nativeTools.set(`pi__${namespace}__${verb}`, { group, title, en });
}
group("agent_to_agent__messages", "会话通信", {
	send: ["发送消息给其他会话", "Send a message to another session"],
	answer: ["查看其他会话的答复", "Read replies from other sessions"],
	stop: ["停止其他会话的 Agent", "Stop another session’s agent"],
	list: ["查看可通信的会话", "List reachable sessions"],
	make: ["创建会话通信工具", "Create session messaging tools"],
	config: ["查看会话通信配置", "View session messaging settings"],
	switch: ["切换会话通信工具", "Toggle session messaging tools"],
	inbox: ["管理会话收件箱", "Manage session inbox"],
});
group("canvas__board", "画板", {
	make: ["新建画板", "Create a board"],
	view: ["预览画板", "Preview a board"],
	read: ["读取画板元素", "Read board elements"],
	draw: ["绘制画板元素", "Draw board elements"],
	change: ["修改画板元素", "Change board elements"],
	erase: ["擦除画板元素", "Erase board elements"],
});
group("coding__project", "项目", {
	make: ["创建项目", "Create a project"],
});
group("context__tools", "对话历史", {
	search: ["搜索当前对话", "Search this conversation"],
	read: ["读取对话记录", "Read conversation history"],
	make: ["创建历史查询工具", "Create history tools"],
	config: ["查看历史查询配置", "View history settings"],
	switch: ["切换历史查询工具", "Toggle history tools"],
	configure: ["修改历史查询配置", "Change history settings"],
});
group("control__plugins", "插件", {
	apply: ["应用插件更改", "Apply plugin changes"],
	restart: ["重启 Pi 服务", "Restart Pi"],
	config: ["读取 Pi 配置文件", "Read Pi configuration"],
	errors: ["查看插件页面错误", "View plugin page errors"],
	list: ["查看插件列表", "List plugins"],
	switch: ["切换插件", "Toggle plugins"],
	sources: ["查看插件来源", "View plugin sources"],
	check_updates: ["检查插件更新", "Check for plugin updates"],
	install: ["安装插件", "Install plugins"],
	remove: ["移除插件来源", "Remove a plugin source"],
	update: ["更新插件", "Update plugins"],
	retry: ["重试加载插件来源", "Retry loading a plugin source"],
	new: ["创建插件项目", "Create a plugin project"],
});
group("control__tools", "插件管理", {
	make: ["创建插件管理工具", "Create plugin management tools"],
	config: ["查看插件管理工具配置", "View plugin management settings"],
	switch: ["切换插件管理工具", "Toggle plugin management tools"],
});
group("docs__tools", "帮助文档", {
	list: ["查看文档目录", "List documentation"],
	read: ["阅读 Pi 文档", "Read Pi documentation"],
	make: ["创建文档查询工具", "Create documentation tools"],
	config: ["查看文档查询配置", "View documentation settings"],
	switch: ["切换文档查询工具", "Toggle documentation tools"],
});
group("harness__codemode", "Code Mode", {
	make: ["创建 Code Mode 配置", "Create Code Mode settings"],
	config: ["查看 Code Mode 配置", "View Code Mode settings"],
	switch: ["切换 Code Mode 工具", "Toggle Code Mode tools"],
	configure: ["修改 Code Mode 配置", "Change Code Mode settings"],
});
group("harness__places", "工作区工具", {
	make: ["创建工作区工具", "Create workspace tools"],
	config: ["查看工作区工具配置", "View workspace tool settings"],
	switch: ["切换工作区工具", "Toggle workspace tools"],
});
group("html_widgets__widget", "HTML 组件", {
	make: ["新建 HTML 组件", "Create an HTML widget"],
	write: ["重写组件代码", "Rewrite widget code"],
	edit: ["编辑组件代码", "Edit widget code"],
	read: ["读取组件代码", "Read widget code"],
	state: ["读取组件状态", "Read widget state"],
	change_state: ["修改组件状态", "Change widget state"],
	errors: ["查看组件错误", "View widget errors"],
	frames: ["查看已打开的组件页面", "List open widget pages"],
	run: ["在组件页面执行代码", "Run code on a widget page"],
});
group("markdown_documents__document", "Markdown 文档", {
	make: ["新建 Markdown 文档", "Create a Markdown document"],
	write: ["重写 Markdown 文档", "Rewrite a Markdown document"],
	edit: ["编辑 Markdown 文档", "Edit a Markdown document"],
	read: ["读取 Markdown 文档", "Read a Markdown document"],
});
group("model_tools__tools", "模型工具", {
	models: ["查看可调用的模型", "List available models"],
	classify: ["调用模型分类", "Run a classifier"],
	generate_images: ["生成图片", "Generate images"],
	make: ["创建模型工具", "Create model tools"],
	config: ["查看模型工具配置", "View model tool settings"],
	switch: ["切换模型工具", "Toggle model tools"],
});
group("ports__forwards", "端口转发", {
	list: ["查看端口转发列表", "List forwarded ports"],
	open: ["开启端口转发", "Forward a port"],
	close: ["关闭端口转发", "Stop forwarding a port"],
	make: ["创建端口转发工具", "Create port forwarding tools"],
	config: ["查看端口转发配置", "View port forwarding settings"],
	switch: ["切换端口转发工具", "Toggle port forwarding tools"],
});
group("prompt__agents_files", "AGENTS.md", {
	make: ["创建 AGENTS.md 加载配置", "Create AGENTS.md settings"],
	config: ["查看 AGENTS.md 加载配置", "View AGENTS.md settings"],
	configure: ["修改 AGENTS.md 加载配置", "Change AGENTS.md settings"],
});
group("prompt__instructions", "提示词", {
	make: ["新建指令", "Create instructions"],
	read: ["读取指令", "Read instructions"],
	write: ["重写指令", "Rewrite instructions"],
});
group("prompt__skills", "Skills", {
	make: ["创建 Skill 加载配置", "Create Skill loading settings"],
	config: ["查看 Skill 加载配置", "View Skill loading settings"],
	configure: ["修改 Skill 加载配置", "Change Skill loading settings"],
});
group("prompt__templates", "提示词模板", {
	make: ["创建模板加载配置", "Create template settings"],
	config: ["查看模板加载配置", "View template settings"],
	configure: ["修改模板加载配置", "Change template settings"],
});
group("providers__model_provider", "模型提供商", {
	models: ["查看可用模型", "List available models"],
	config: ["查看模型提供商配置", "View model provider settings"],
	configure: ["修改模型提供商配置", "Change model provider settings"],
});
group("public_address__address", "访问地址", {
	config: ["查看 Pi 对外访问地址", "View Pi public addresses"],
	configure: ["修改 Pi 对外访问地址", "Change Pi public addresses"],
});
group("sessions__defaults", "会话默认值", {
	make: ["创建会话默认配置", "Create session defaults"],
	config: ["查看会话默认配置", "View session defaults"],
	configure: ["修改会话默认配置", "Change session defaults"],
});
group("sessions__session", "会话", {
	make: ["创建会话", "Create a session"],
	config: ["查看会话设置", "View session settings"],
	configure: ["修改会话设置", "Change session settings"],
	archive: ["归档当前会话", "Archive this session"],
});
group("subagents__tools", "子 Agent", {
	spawn: ["创建子 Agent", "Start a subagent"],
	send: ["发送 Agent 消息", "Send an agent a message"],
	answer: ["查看子 Agent 答复", "Read subagent replies"],
	update: ["修改子 Agent 设置", "Change subagent settings"],
	stop: ["停止子 Agent", "Stop a subagent"],
	list: ["查看子 Agent 列表", "List subagents"],
	make: ["创建子 Agent 管理工具", "Create subagent tools"],
	config: ["查看子 Agent 工具配置", "View subagent tool settings"],
	switch: ["切换子 Agent 工具", "Toggle subagent tools"],
});
group("terminals__tools", "终端", {
	open: ["打开终端", "Open a terminal"],
	send: ["向终端输入", "Send terminal input"],
	read: ["读取终端新输出", "Read new terminal output"],
	capture: ["抓取终端画面", "Capture terminal screen"],
	list: ["查看终端列表", "List terminals"],
	close: ["关闭终端", "Close a terminal"],
	make: ["创建终端工具", "Create terminal tools"],
	config: ["查看终端工具配置", "View terminal settings"],
	switch: ["切换终端工具", "Toggle terminal tools"],
});
group("things__workspace", "工作区", {
	things: ["查看工作区内容", "List workspace contents"],
	workspaces: ["查看工作区列表", "List workspaces"],
	open: ["在会话中打开对象", "Open an item in a session"],
	rename: ["重命名工作区或对象", "Rename a workspace or item"],
	remove: ["永久删除工作区或对象", "Permanently delete a workspace or item"],
	archive: ["归档工作区", "Archive a workspace"],
	restore: ["恢复工作区", "Restore a workspace"],
	archived: ["查看已归档工作区", "List archived workspaces"],
	move: ["移动工作区或对象", "Move a workspace or item"],
	preview_move: ["预览移动影响", "Preview a move"],
	hide: ["切换继承对象的可见性", "Toggle inherited item visibility"],
	show_things: ["设置继承对象的默认可见性", "Set default inherited item visibility"],
	roles: ["查看角色与权限", "View roles and permissions"],
	candidates: ["查找角色候选人", "Find role candidates"],
	set_role: ["设置角色", "Set a role"],
	set_role_extra: ["调整额外权限", "Change extra permissions"],
	unset_role: ["移除角色", "Remove a role"],
	set_private: ["设置工作区私密性", "Change workspace privacy"],
	preview_private: ["预览私密性变更", "Preview privacy changes"],
	invite: ["创建邀请", "Create an invitation"],
	preview_invite: ["预览邀请范围", "Preview an invitation"],
	invites: ["查看邀请列表", "List invitations"],
	invite_link: ["获取邀请链接", "Get invitation link"],
	revoke_invite: ["撤销邀请", "Revoke an invitation"],
	groups: ["查看群组列表", "List groups"],
	group: ["查看群组详情", "View group details"],
	make_group: ["创建群组", "Create a group"],
	rename_group: ["重命名群组", "Rename a group"],
	remove_group: ["删除群组", "Delete a group"],
	add_member: ["添加群组成员", "Add a group member"],
	remove_member: ["移除群组成员", "Remove a group member"],
	ask: ["向用户提问", "Ask the user a question"],
	ask_elevation: ["申请临时管理员权限", "Request temporary admin access"],
	drop_elevation: ["放弃临时管理员权限", "Give up temporary admin access"],
	request: ["申请创建对象", "Request item creation"],
	request_schema: ["查看创建申请的参数格式", "View creation request schema"],
	requests: ["查看请求状态", "View request status"],
	withdraw: ["撤回请求", "Withdraw a request"],
});
group("tools__coding", "编程工具", {
	make: ["创建编程工具", "Create coding tools"],
	config: ["查看编程工具配置", "View coding tool settings"],
	switch: ["切换编程工具", "Toggle coding tools"],
	configure: ["修改编程工具配置", "Change coding tool settings"],
});
group("vcs__tools", "代码审查", {
	comments: ["查看审查评论", "View review comments"],
	comment: ["添加审查评论", "Add a review comment"],
	reply: ["回复审查评论", "Reply to a review comment"],
	resolve: ["更改评论解决状态", "Change review resolution"],
	make: ["创建代码审查工具", "Create review tools"],
	config: ["查看代码审查配置", "View review tool settings"],
	switch: ["切换代码审查工具", "Toggle review tools"],
});
group("mcp__server", "MCP 服务", {
	make: ["添加 MCP 服务", "Add an MCP server"],
	config: ["查看 MCP 服务配置", "View MCP server settings"],
	configure: ["修改 MCP 服务配置", "Change MCP server settings"],
	reconnect: ["重新连接 MCP 服务", "Reconnect an MCP server"],
	ask_sign_in: ["请求登录 MCP 服务", "Request MCP sign-in"],
});
group("mcp__files", "MCP 文件", {
	make: ["创建 mcp.json 加载配置", "Create mcp.json settings"],
	config: ["查看 mcp.json 加载配置", "View mcp.json settings"],
	configure: ["修改 mcp.json 加载配置", "Change mcp.json settings"],
});

export function reusableNative(tool: string) {
	return nativeTools.has(tool) && tool !== "pi__terminals__tools__open" && tool !== "pi__terminals__tools__send";
}
export function cardTitle(tool: string, args: Record<string, unknown>, english = false) {
	const card = nativeTools.get(tool);
	if (!card) return tool;
	const title = english ? card.en : card.title;
	if (english && tool.endsWith("__switch") && typeof args.on === "boolean")
		return card.en.replace(/^Toggle /, args.on ? "Enable " : "Disable ");
	if (tool.endsWith("__switch") && typeof args.on === "boolean")
		return (args.on ? "启用" : "停用") + card.title.slice(2);
	switch (tool) {
		case "pi__agent_to_agent__messages__inbox":
			return args.inbox === undefined ? (english ? "View session inbox settings" : "查看会话收件箱设置") : (english ? "Change session inbox settings" : "修改会话收件箱设置");
		case "pi__things__workspace__hide":
			return args.shown ? (english ? "Show inherited items" : "显示继承的对象") : (english ? "Hide inherited items" : "隐藏继承的对象");
		case "pi__things__workspace__set_private":
			return args.private ? (english ? "Make workspace private" : "设为私密工作区") : (english ? "Make workspace non-private" : "取消工作区私密设置");
		case "pi__things__workspace__set_role_extra":
			return args.on ? (english ? "Grant extra permissions" : "授予额外权限") : (english ? "Revoke extra permissions" : "收回额外权限");
		case "pi__control__plugins__update":
			return args.source === undefined ? (english ? "Update all available plugin sources" : "更新所有可更新的插件来源") : title;
		case "pi__ports__forwards__open":
			return args.public ? (english ? "Make a forwarded port public" : "公开转发端口") : title;
		case "pi__vcs__tools__resolve":
			return args.resolved === false ? (english ? "Reopen a review comment" : "重新打开审查评论") : (english ? "Resolve a review comment" : "解决审查评论");
		default:
			return title;
	}
}
