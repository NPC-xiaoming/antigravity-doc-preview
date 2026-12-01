# Antigravity Doc Preview (`doc-preview`)

在 **Antigravity** 侧栏直接预览 **Word / Excel / PowerPoint / PDF / 图片 / Markdown**，支持点击对话中的 Office 文件链接直接渲染，**零外部运行时依赖（无需 `npm install`）**，跨平台支持 **macOS / Windows / Linux**。

Preview **Word, Excel, PowerPoint, PDF, images, and Markdown** directly inside Antigravity's side pane — including native click-to-preview for Office links in chat. Zero runtime dependencies (`node_modules` not required), works out of the box on **macOS, Windows, and Linux**.

---

## ✨ 功能特性 / Features

- **点击即预览（Native File Viewer）**：注册了 Antigravity 原生 `file` 查看器入口（`view_file`），直接接管 `.docx` / `.doc` / `.rtf` / `.xlsx` / `.xls` / `.xlsm` / `.csv` / `.tsv` / `.ods` / `.pptx` / `.ppt` / `.heic` / `.tiff` 文件点击，告别 *"Preview is not available for this file type."*
- **全能侧栏面板（`+` → 文档预览）**：内置目录浏览器、格式筛选、最近打开记录、支持拖拽本地文件预览以及超过 10 MiB 的大文件分块加载。
- **格式支持 / Supported Formats**：
  - **Word**：`.docx`（`docx-preview` 高保真分页渲染 + `mammoth` 兜底兼容）、`.doc` / `.rtf`（macOS 使用原生 `textutil`，Windows/Linux 自动检测 LibreOffice `soffice` 转换）
  - **Excel / 表格**：`.xlsx`、`.xls`、`.xlsm`、`.csv`、`.tsv`、`.ods`（Sheet 标签切换、冻结行列头、合并单元格、表内搜索、分页加载）
  - **PowerPoint**：`.pptx`（单页/连续视图、键盘 `←`/`→` 翻页、演讲者备注）；`.ppt`（macOS 通过 Quick Look 预览封面或使用 LibreOffice 转换）
  - **PDF**：`.pdf`（内置进程内 `pdfjs-dist` 渲染，严格符合 CSP 隔离要求，支持懒加载、页码跳转与缩放）
  - **图片**：`.png`、`.jpg`、`.jpeg`、`.gif`、`.webp`、`.svg`、`.bmp`、`.ico`、`.avif`，以及 `.heic` / `.tiff`（支持缩放、拖拽平移、旋转 90°、棋盘格透明背景）
  - **Markdown / 文本**：`.md`（渲染/源码切换）、`.json`（自动格式化）、`.txt` / `.xml` / `.yaml` / `.log`
- **零依赖开箱即用**：前端已打包为单文件 HTML（`dist/app.html`），服务端已打包为单文件 ESM（`dist/server.mjs`），由 Antigravity 内置 Node.js 运行时直接拉起。

---

## 🚀 一键安装 / Quick Install

### macOS / Linux

```bash
git clone --depth 1 https://github.com/NPC-xiaoming/antigravity-doc-preview.git ~/.gemini/config/plugins/doc-preview
```

或下载 Prebuilt Release Zip 解压安装（无需 Git）：

```bash
curl -fsSL https://github.com/NPC-xiaoming/antigravity-doc-preview/releases/download/v1.1.0/doc-preview-v1.1.0.zip -o /tmp/doc-preview.zip && \
mkdir -p ~/.gemini/config/plugins/doc-preview && \
unzip -oq /tmp/doc-preview.zip -d ~/.gemini/config/plugins/doc-preview && \
rm -f /tmp/doc-preview.zip
```

### Windows (PowerShell)

```powershell
git clone --depth 1 https://github.com/NPC-xiaoming/antigravity-doc-preview.git "$env:USERPROFILE\.gemini\config\plugins\doc-preview"
```

或使用 Release 压缩包安装：

```powershell
$dest = "$env:USERPROFILE\.gemini\config\plugins\doc-preview"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
Invoke-WebRequest -Uri "https://github.com/NPC-xiaoming/antigravity-doc-preview/releases/download/v1.1.0/doc-preview-v1.1.0.zip" -OutFile "$env:TEMP\doc-preview.zip"
Expand-Archive -Path "$env:TEMP\doc-preview.zip" -DestinationPath $dest -Force
Remove-Item "$env:TEMP\doc-preview.zip"
```

> 安装完成后，在 Antigravity 客户端的 **Customizations → Installed** 中确认 **Doc Preview** 已启用（首次安装若未立即生效，重启一下客户端或刷新 MCP 服务即可）。

---

## 📖 使用方式 / Usage

1. **直接点击对话中的文件链接**：点击 `.docx`、`.xlsx`、`.pptx` 等链接即可在右侧栏渲染预览。
2. **从侧栏打开目录浏览器**：点击右侧栏 **`+` → `文档预览`**（或左侧主导航 **`Doc Preview`**），浏览目录、拖拽本地文件或打开超过 10 MiB 的大文档。
3. **让 Agent 帮你打开**：直接在对话中说 *"帮我在侧栏预览这个 Word/Excel/PDF 文件"*。

---

## 🛠️ 从源码构建 / Build from Source

如果你希望修改前端 UI 或服务端逻辑并重新构建：

```bash
git clone https://github.com/NPC-xiaoming/antigravity-doc-preview.git
cd antigravity-doc-preview
npm install
npm run build
```

构建产物将输出到 `dist/app.html` 和 `dist/server.mjs`。

---

## 📄 License

[MIT](./LICENSE)
