# Guard

English · [简体中文](README.zh-CN.md)

Guard lets you review tool calls in Pi Roam before they run. When an agent wants to run a command, change a file, or use another tool, choose **Allow once** or **Deny** in the session or Inbox.

By default, `git status` runs without a prompt. If the agent submits `git status && git push`, Guard highlights `git push` and waits for your approval before running either command.

Tool approvals appear above the composer. Click the heading to collapse or expand the card. When space is limited, select **Review** in the footer to see the full operation. Activity stays grouped in the chat. Permission changes still require separate confirmation.

Concurrent calls that need approval in one model message are queued. Denying one blocks the remaining requests in that batch. If you stop a task, the open request may remain in Inbox. Answering it will not restart the task.

![Guard highlights git push for approval](approval.svg)

## Installation

Guard is experimental and has been tested with Pi Roam 1.10.0. Enabling it affects all sessions on this Pi.

1. Open **Plugins** in Pi Roam, add a source, and paste the following URL.

   ```text
   https://github.com/JupiterD/pi-roam-guard.git
   ```

2. Click **Apply** when prompted and check that Guard is enabled.
3. Start a session and click **Guard** in the composer to see the current rules.

Guard uses Simplified Chinese when Pi Roam selects `zh-Hans` and English otherwise. This applies to approval cards, Inbox summaries, settings and Guard errors. Tool diagnostics for agents use English.

## Managing permissions

Open **Guard** in global or local project settings. Selecting a preset replaces the rules in the editor. Click **Save changes** to write the file. **Restore defaults** immediately writes the template named beside the button. Both actions keep the auto-allow setting. Projects can also select **Inherit global**.

- **Default allowlist** (factory preset). `"default": "ask"` with [specific queries](config.ts) such as `ls` and `git status` allowed.
- **Default blocklist**. `"default": "allow"` with `"*": "ask"` in `write` and `edit` for all detected file writes and edits, including `>`, `>>`, `cp` and `tee`. The file also lists approval rules for `rm`, `git push`, workspace deletion and other risks.
- **Custom**. Guard recognizes changes to the default decision or rules automatically. Setting `"default": "allow"` alone adds no blocklist rules. Uncertain operations still prompt.
- **Auto-allow for new sessions** (default `"autoAllow": false`). Guard reads this once when it first creates permissions for a session. Sessions that already have permissions keep their current switch setting.

- **Remember a decision.** **Always allow** and **Always deny** apply only to the current session. Click **Guard** in the composer to review or revoke a rule. Rules for native Pi tools cover all arguments, even if they change.
- **Auto-allow for this session.** Future calls skip approval prompts, including locked `ask` rules. `deny` rules still apply and permission changes still require confirmation. Click **Auto** to turn this off. Pending requests still need a decision.

**Review `.pi/guard.json` before using an unfamiliar repository.** Guard reads it automatically. Projects can enable auto-allow, switch modes or override unlocked global rules.

<details>
<summary>Custom rule example</summary>

Global settings live in `~/.config/pi/guard.json`. Project settings live in `.pi/guard.json` at the project root. Add the following entry under `shell` in the global settings to require approval for `git push` with or without arguments. Locking the rule prevents project and session overrides. Session auto-allow still skips the prompt.

```json
{
  "shell": {
    "git push": { "decision": "ask", "locked": true }
  }
}
```

Use `allow`, `ask`, or `deny`. In file rules, `*` matches all paths. Specific paths take precedence among unlocked rules at the same level. Shell rules match a prefix of whole command words by default. Set `"exact": true` to match the entire command. Guard does not merge defaults into existing settings, so keep any default rules you want to use.

</details>

## Limitations

Guard reviews tool calls that pass through Pi Roam. It cannot inspect what external scripts do or provide system-level isolation. File rules match paths. Isolation across machines has not been verified.

Guard checks each tool call in a Code Mode script. Manually denying a call blocks subsequent calls in the same script. Completed operations remain in effect.

Approval records include tool arguments. Check for sensitive data before sharing them.

© 2026 [JupiterD](https://github.com/JupiterD) · [MIT License](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.txt)
