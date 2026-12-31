# 使用与集成说明 / Usage and integration

## 数据去向

浏览、读取：本机 DSH Host 使用你的登录 Token 请求 `chat.deepseek.com`。前端通过本机同源接口读取结果，不直接把 Token 交给文件 CDN。

网页聊天：提示词、附件、重答和会话管理操作作用于 DeepSeek 网页账号。工作区导入：读取网页历史及附件，创建独立的本地 DSH 会话，后续使用 DSH 默认模型。

向已有本地会话加入上下文只传文字（最多 200,000 字符）。要迁移附件，请导入为新的工作区会话。

## 分支、导入与导出

- 在提问旁点编辑，或在回答旁点重新回答，再用左右箭头切换版本。后续发言沿当前分支继续。只有网页明确标为未完成且允许续写的末尾回答才提供续写；网络中断不会自动重发。
- 在会话预览展开「导入范围」，选择分支、第一条和最后一条消息。要在工作区保留两种版本，分别导入一次即可。拖拽遵循当前预览的选择；没有预览时，优先使用本页选过的分支。导入保留可用的原始消息时间。
- 聊天标题栏导出当前分支，预览标题栏导出选定范围。Markdown 包含可用的思考过程、来源链接和附件名，不含附件本体。分享前请检查内容。
- 切到其他会话后，回复仍在本页后台生成。关闭窗口、刷新或退出 DSH 后不会保持本地连接，重新打开时请以网页历史为准。

## 网页聊天与预览偏好

在 **设置 → DeepSeek 会话桥 → 网页会话 → 侧栏入口** 选择：

- **左上角 · 独立页面**（默认）：点击「DeepSeek 网页」打开会话库，单击会话先预览，再选择「打开网页对话」。不支持顶部入口的旧客户端会回退到左下角。
- **左下角 · 展开列表**：在工作区下方展开，单击会话直接聊天。切换位置不会清空列表原先的展开状态。升级前在当前浏览器中保持展开的列表，首次使用时仍在左下角。
- **隐藏**：侧栏不显示入口，仍能从设置里的「浏览与导入会话」进入，也不影响下方列出的五个工具。

独立页面和展开列表都可以把会话直接拖到侧栏工作区。入口位置由用户选择后保存在 `$DSH_HOME/dsh-web-bridge/sidebar-position`，不含账号或聊天内容。同源标签页即时同步；共用同一数据目录的其他端口或浏览器在打开、切回窗口时重新读取。旧后台没有此接口时只在当前浏览器来源保存。

- 思考模式和联网搜索初始关闭。你主动切换后，选择会保存在 `$DSH_HOME/dsh-web-bridge/composer-modes/`（默认 `~/.dsh/dsh-web-bridge/composer-modes/`），同一 DSH 数据目录下的网页聊天共用，重启换端口后仍适用。不保存消息或账号信息。旧后台没有此接口时，只在同一个浏览器来源记住选择。
- 在「浏览与导入」页选中会话后，可用标题栏箭头收起会话列表，预览和导入按钮仍然可用；再次打开该页时默认展开。侧栏会话列表与拖拽导入不受影响。
- 文字和待发送附件默认只在当前页面内存中保留。开启「在本浏览器保留文字草稿」后，文字会按登录凭据和会话分开，以明文保存在当前来源的本地存储；关闭时清除该来源保存的文字草稿。附件不会写入草稿存储，选取文件时就会开始上传。
- 「自动压缩超大图片」默认关闭。开启后可将不超过 64 MiB 的 PNG、JPEG、WebP 缩至最长边不超过 4096 像素，尝试满足 20 MiB 上传限制。只处理上传副本，动画、元数据和画质可能变化。

## 附件保存在哪里

- 工作区原文件：`<workspace>/deepseek-web-attachments/<web-session-id>-<random-suffix>/`。每次导入新建子目录，同名文件避让，不覆盖已有文件；消息记录相对路径。
- DSH 原生附件：`$DSH_HOME/attachments/v1`（默认 `~/.dsh/attachments/v1`），由 DSH 服务管理，消息和模型通过本地引用使用它们。图片可能受原生格式、尺寸及规范化策略影响。
- 两侧单独报告结果。过期、只读目录、网络或存储失败不会悄悄被视为成功；可保留成功的部分并查看失败原因。
- 卸载插件、删除网页会话不会清理上述副本。需要删除本地文件时请先确认没有本地会话仍在引用。

## 模型可见工具

| Tool | Purpose |
| --- | --- |
| `deepseek_web_sessions` | List web conversations. |
| `deepseek_web_read` | Read a conversation as Markdown. |
| `deepseek_web_import` | Import into a new DSH session/workspace, or inject text into the current session. |
| `deepseek_web_continue` | Send to a web conversation; omitting `sessionId` creates one. |
| `deepseek_web_workspaces` | List DSH workspaces for an import destination. |

Tool registration and UI use the same Host implementation. No background timer generates web messages. File-metadata reads use bounded retries and a shared per-account pacing queue; writes are not automatically replayed.

## 环境变量

| Variable | Default / meaning |
| --- | --- |
| `DEEPSEEK_WEB_TOKEN` | Optional credential source instead of the DSH credential reference. Treat it as a secret. |
| `DSH_DEEPSEEK_WEB_BASE_URL` | `https://chat.deepseek.com`; development override. Do not point it at an untrusted service: authenticated requests go there. |
| `DSH_DEEPSEEK_WEB_ALLOW_REMOTE` | Off. Set to `1` only when intentionally allowing remote access to the plugin endpoints. |

Remote opt-in is **not authentication**. DSH's web surface must be protected separately; never expose it on the public internet without appropriate access controls. Local access checks do not sandbox other plugins or the local user.

## 插件结构

- `cordis.patch.yml`: a top-level YAML patch array inserting row `deepseek-web`. The relative Host path is anchored to the bundle patch, allowing old local aliases to resolve after the npm rename.
- `lib/index.js`: Node Host with injected DSH services; no imports of DSH singleton packages.
- `lib/client.js`: browser factory registered as `@xueray/dsh-web-bridge`, matching the package name. Uses React and native DSH primitives supplied by the client runtime.
- `locale/`: public metadata. UI registers Chinese/English strings with DSH's locale service.
- Existing `dsh-deepseek-web.*` browser storage keys and `/deepseek-web` routes deliberately remain stable for migration. These are internal compatibility identifiers, not the public npm package name.

The UI uses `settings.section`, `sidebar.panellist`, `sidebar.footer.action`, `conversation.input.left` and main-panel slots. It does not patch the official DOM or rewrite user profile configuration. The sidebar slot is not an extension point inside the native workspace list itself.

## 协议依据与排错

This package implements an unofficial client, not a stable API contract. DSH integration follows its [packaging guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md) and [client module architecture](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/client-modules.md). Protocol research references and upstream attribution are listed in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

遇到接口 404、功能缺失或版本不一致，先完全退出 DSH（含托盘）再启动，检查设置里的插件版本。断流后刷新网页历史，不要依赖本地停止按钮判断上游是否已完成。报错时提供 DSH/插件版本、已脱敏错误和最小复现步骤即可，不要提交 Token、凭据文件、真实会话导出或临时签名地址。
