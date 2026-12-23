# agy-html-exporter

<p align="center">
  <img src="assets/logo.svg" width="96" height="96" alt="agy-html-exporter logo" />
</p>

<p align="center">
  <b>零依赖的 Antigravity 对话导出插件</b><br/>
  把完整对话、任意勾选的轮次或单次回复导出成可离线双击打开的美观单文件 HTML
</p>

<p align="center">
  <a href="./README_EN.md">English</a> · <a href="./CHANGELOG.md">更新日志</a> · <a href="./LICENSE">MIT License</a> · <a href="https://github.com/kkaner123/agy-html-exporter/actions">CI</a>
</p>

---

## 效果预览

### 操作演示（动图）

<p align="center">
  <img src="assets/demo.gif" width="900" alt="agy-html-exporter workflow demo" />
</p>

### 右侧栏 UI 面板（浅色 / 深色）

| 浅色主题 | 深色主题 |
| :---: | :---: |
| <img src="assets/panel-light.png" width="320" alt="HTML Export side panel light theme" /> | <img src="assets/panel-dark.png" width="320" alt="HTML Export side panel dark theme" /> |

### 导出后的离线单文件 HTML（交互阅读增强）

| 默认仅回复 · 浅色主题（进度条 / 排版 / 复制 MD） | 完整对话 · 深色主题（全文搜索高亮 + 书签） |
| :---: | :---: |
| <img src="assets/export-reply-light.png" width="430" alt="Exported reply-only HTML light theme" /> | <img src="assets/export-full-dark.png" width="430" alt="Exported full conversation HTML dark theme" /> |

### 批量归档导航总览（`index.html`）

<p align="center">
  <img src="assets/archive-index.png" width="880" alt="Searchable offline archive index.html" />
</p>

---

## 核心特性

- **原生右侧栏 UI 面板（无需对话、零 Token 消耗）**
  - **双模式标签页**：「单对话导出」与「批量归档」
  - 自动识别当前对话，支持搜索、切换最近 100 条历史对话
  - 可视化勾选任意轮次、一键「全选 / 清空」、一键「导最新回复」，或每轮右侧「仅导回复」
  - 支持**自定义标题与副标题**、系统原生文件夹选择弹窗（**「浏览…」**）并记住上次路径
- **多格式一键导出（HTML / Markdown / JSON）**
  - 同一个面板内可多选格式一次输出 `.html`、`.md`（含 YAML Frontmatter）、`.json`（`schemaVersion: "1.3"`）
- **多对话批量归档 + 可搜索导航页 `index.html`**
  - 勾选多条历史对话一键导出到同一目录，自动生成便携、离线、可按关键词搜索 / 按格式筛选 / 排序的 `index.html`
- **默认只导出回复内容**（更清爽、方便阅读与分享）
  - 取消勾选「仅回复内容」后，即可自由开启「思考（折叠）」「工具调用（折叠）」
- **交互式离线阅读增强**
  - 顶部**阅读进度条**、**全文搜索高亮**（`Ctrl+K` 或 `/`）、`A-`/`A+` 字号与 `窄`/`标准`/`宽` 行宽调节
  - **离线书签收藏**（`☆ 书签`，按会话存入 `localStorage` 并汇总在目录抽屉中）
  - 顶部一键 **「复制 MD」**、每轮一键复制 **「MD」/「文本」**
  - 零 npm 依赖，自动内嵌本地图片为 Base64，可选按需按钮加载 KaTeX / Mermaid

---

## 安装

### 前置要求
- **Antigravity** 桌面端
- **Node.js** `>= 18.0.0`

### Windows（PowerShell）
```powershell
git clone https://github.com/kkaner123/agy-html-exporter.git
cd agy-html-exporter
.\install.ps1
```

### macOS / Linux
```bash
git clone https://github.com/kkaner123/agy-html-exporter.git
cd agy-html-exporter
chmod +x install.sh uninstall.sh
./install.sh
```

安装完成后，在 Antigravity 中打开 **Customizations / Plugins**，找到 **HTML Conversation Exporter** 启用（若右侧栏暂未出现面板，重启一次 Antigravity 即可）。

### 卸载
- Windows：`.\uninstall.ps1`
- macOS / Linux：`./uninstall.sh`

---

## 使用方式

### 方式一：原生右侧栏面板（推荐，零 Token）
1. 在 Antigravity 右侧栏打开 **HTML Export** 面板。
2. 默认已选中当前对话；也可通过上方搜索框或下拉菜单切换最近 100 条历史对话。
3. 选择导出范围：
   - 勾选需要导出的任意轮次（如 Turn 1、Turn 2）
   - 或直接点顶部 **「导最新回复」** / 某轮右侧的 **「仅导回复」**
4. 按需调整选项：
   - 默认勾选 **「仅回复内容」**，如需包含提问、思考或工具调用，取消勾选后再开启对应选项
   - 可选「内嵌本地图片」「自动公式/流程图」「页面主题（跟随系统 / 浅色 / 深色）」
5. 点击保存目录旁的 **「浏览…」** 弹出系统窗口选择文件夹（会自动记住上次目录；未选择时有工作区默认 `<workspace>/exports`，无工作区默认 `~/Downloads/agy-exports`）。
6. 点击 **「导出并打开」** 或 **「导出 HTML」**；导出后支持一键 **打开文件 / 打开目录 / 复制路径 / 下载**。

### 方式二：对话内斜杠命令
在对话中输入 `/export-html`，或直接用自然语言说明：
- “把上一次回复导出成 HTML”
- “把第 2 到 5 轮导出成 HTML 并打开”
- “把这段完整对话（含思考过程和工具调用）导出成 HTML”

### 方式三：独立网页版 / 命令行
无需打开 Antigravity 也可以直接使用：

```powershell
# 1) 启动独立网页版（浏览器打开即可点选导出）
npm run standalone

# 2) 列出最近本地对话（自动过滤子代理内部日志）
node scripts/export-html.mjs --list

# 3) 默认仅导出回复内容
node scripts/export-html.mjs --conv <conversation-id> --open

# 4) 仅导出最新一条已完成回复
node scripts/export-html.mjs --conv <conversation-id> --last-reply --open

# 5) 导出第 2~4 轮，包含用户提问
node scripts/export-html.mjs --conv <conversation-id> --from 2 --to 4 --with-prompt

# 6) 导出完整对话（用户提问 + 折叠思考 + 折叠工具调用）
node scripts/export-html.mjs --conv <conversation-id> --full-content --open
```

#### 常用 CLI 参数
| 参数 | 说明 |
| :--- | :--- |
| `--conv, -c <id>` | 指定会话 ID（默认读取 `ANTIGRAVITY_CONVERSATION_ID`） |
| `--latest` | 自动选择最近更新的本地对话 |
| `--search, -s <query>` | 按标题或关键词搜索对话 |
| `--list, -l` | 列出最近对话 |
| `--mode full\|reply\|range` | 导出模式（未指定时自动推断） |
| `--last-reply` | 仅导出最新一条已完成回复 |
| `--turn, -t <n>` | 指定第 N 轮（从 1 开始） |
| `--from <n> --to <n>` | 指定起止轮次范围（含端点） |
| `--reply-only` | 仅导出回复内容（默认） |
| `--with-prompt` | 同时包含用户提问 |
| `--with-thinking` | 包含折叠的思考过程（隐含 `--with-prompt`） |
| `--with-tools` | 包含折叠的工具调用与输出（隐含 `--with-prompt`） |
| `--full-content` | 完整包含提问、思考与工具调用 |
| `--expand-thinking` / `--expand-tools` | 默认展开思考 / 工具卡片 |
| `--no-embed-images` | 不将本地图片转为 Base64 内嵌 |
| `--cdn` | 打开 HTML 时自动从 CDN 渲染 LaTeX 公式和 Mermaid 图表 |
| `--theme auto\|light\|dark` | 初始页面主题（默认跟随系统） |
| `--format, -f html\|md\|json` | 导出格式（默认 `html`，支持 Markdown 与结构化 JSON） |
| `--title <text>` | 自定义导出文档标题 |
| `--subtitle <text>` | 自定义副标题（显示在标题下方） |
| `--batch <id1,id2,...>` | 批量导出多条对话并生成可搜索的 `index.html` 归档页 |
| `--no-index` | 批量导出时不生成 `index.html` |
| `--out, -o <file>` | 指定输出文件完整路径 |
| `--out-dir <dir>` | 指定输出目录（默认 `~/Downloads/agy-exports`） |
| `--open` | 导出后自动用默认浏览器打开 |

---

## 常见问题

- **轮次有上限吗？** 没有硬性上限，会读取并解析 `transcript_full.jsonl` 中的全部轮次。
- **单文件体积限制？** 开启工具调用时单条工具输出截断为 `20,000` 字符；内嵌图片单张 ≤ `8 MB`、总计 ≤ `24 MB`；单块代码高亮 > `60,000` 字符时回退为纯文本显示。
- **更新插件后右侧栏仍是旧界面？** 在 **Customizations / Plugins** 中将 `agy-html-exporter` 关闭再重新开启（或重启 Antigravity）即可重启后台 sidecar 进程。

---

## 目录结构

```text
agy-html-exporter/
├── plugin.json                  # Antigravity 插件清单
├── package.json                 # Node 脚本与元信息（零依赖）
├── assets/
│   ├── logo.svg                 # 插件图标
│   ├── demo.gif                 # 操作演示动图
│   ├── panel-light.png          # 右侧栏浅色截图
│   ├── panel-dark.png           # 右侧栏深色截图
│   ├── export-reply-light.png   # 导出结果（仅回复·浅色）
│   ├── export-full-dark.png     # 导出结果（完整·深色·搜索高亮）
│   └── archive-index.png        # 批量归档索引页 index.html
├── skills/export-html/SKILL.md  # /export-html 斜杠命令技能
├── scripts/export-html.mjs      # 核心解析器、Markdown/HTML 渲染器与 CLI
├── sidecars/exporter/
│   ├── sidecar.json             # AUX_PANE 侧栏面板配置
│   └── main.mjs                 # 侧栏本地 HTTP 服务、系统目录弹窗与 UI
├── test/smoke.mjs               # 零依赖冒烟测试（使用合成数据，无隐私）
├── install.ps1 / install.sh     # 一键安装脚本
├── uninstall.ps1 / uninstall.sh # 一键卸载脚本
└── .github/workflows/ci.yml     # GitHub Actions CI
```

## 安全设计

- 侧栏服务仅监听 `127.0.0.1` 回环地址。
- 当由 Antigravity 宿主启动时，所有 `/api/*` 请求均使用 `crypto.timingSafeEqual` 校验 `X-Sidecar-Token`。
- 会话 ID 严格校验为 `[A-Za-z0-9_-]+`，防止路径穿越。
- `/api/open`、`/api/open-folder` 与 `/api/download` 仅允许操作当前会话实际导出的文件，拒绝任意路径访问。
- 导出 HTML 与侧栏 UI 对所有用户/模型文本进行严格转义与 URL 协议过滤，防止 XSS。
- 目录选择弹窗通过环境变量传递初始路径，避免命令注入。

## 本地测试

```bash
npm run check   # 语法检查
npm test        # 合成数据单元测试 + Sidecar 鉴权与接口冒烟测试
```

## 开源协议

[MIT License](./LICENSE)
