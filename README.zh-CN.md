# Guard

[English](README.md) · 简体中文

Guard 是 Pi Roam 的工具审批插件。Agent 准备执行命令、修改文件或调用其他工具时，你可以在会话或 Inbox 里查看操作，选择「允许一次」或「拒绝」。

默认情况下，`git status` 可以直接执行。如果 Agent 提交 `git status && git push`，Guard 会标出 `git push`，整条命令等你确认后才会执行。

![审批示意图：git push 需要确认](approval.zh-CN.svg)

## 安装

实验版，已在 Pi Roam 1.10.0 上验证。启用后会影响该 Pi 的所有会话。

1. 打开 Pi Roam 的 **Plugins**，添加来源，粘贴以下地址：

   ```text
   https://github.com/JupiterD/pi-roam-guard.git
   ```

2. 按提示点击 **Apply**，确认 Guard 已启用。
3. 新建会话，点击输入框底栏的 **Guard** 查看当前规则。

Guard 的审批卡片、收件箱摘要、设置和错误提示跟随 Pi Roam 的语言设置。选择简体中文（`zh-Hans`）时显示中文，其他语言使用英文。发给 Agent 的工具诊断使用英文。

## 管理授权

默认放行 `ls`、`git status` 等[指定查询](config.ts)，未匹配规则的操作会询问你。

- **记住决定**　「始终允许」和「始终拒绝」只对当前会话生效。点击底栏的 **Guard** 可查看和撤销。对 Pi 原生工具，授权后即使参数改变也会生效。
- **本会话自动允许**　开启后，后续工具调用会跳过所有询问，包括锁定的 `ask`。`deny` 仍然生效，权限变更仍需确认。点击底栏的 **自动** 可关闭。已弹出的请求仍需手动处理。
- **跨会话使用**　在全局设置或本机项目设置里打开 **Guard**，编辑并保存规则。点击「恢复预设」会立即覆盖这一层的配置。

**首次使用陌生仓库前，请检查 `.pi/guard.json`。** Guard 会自动读取它，项目规则可以覆盖未锁定的全局规则。

<details>
<summary>自定义规则示例</summary>

全局配置保存在 `~/.config/pi/guard.json`，项目配置保存在项目根目录的 `.pi/guard.json`。例如，在全局配置的 `shell` 中加入以下规则，可以让 `git push` 及带参数的调用都需要确认，并禁止项目和会话规则覆盖它。开启「本会话自动允许」时仍会跳过确认。

```json
{
  "shell": {
    "git push": { "decision": "ask", "locked": true }
  }
}
```

规则可选 `allow`、`ask`、`deny`。Shell 默认按命令词前缀匹配，加上 `"exact": true` 可限定为整条命令。已有配置不会自动合并预设，请保留想继续使用的规则。

</details>

## 使用限制

Guard 只审批经过 Pi Roam 的工具调用，无法检查外部脚本内部的行为，也不提供系统级隔离。文件规则按路径匹配，跨机器隔离尚未验证。

Code Mode 脚本里的工具调用会逐次检查。手动拒绝后，同一脚本后续的工具调用会被阻止，已完成的操作不会回滚。

审批记录包含工具参数，分享前请检查敏感信息。

© 2026 [JupiterD](https://github.com/JupiterD) · [MIT 许可](LICENSE) · [第三方许可声明](THIRD_PARTY_NOTICES.txt)
