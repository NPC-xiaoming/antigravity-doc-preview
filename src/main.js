import './styles.css';
import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';
import { ReadResourceResultSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  base64ToUint8Array,
  categoryBadgeClass,
  categoryIcon,
  escapeHtml,
  formatBytes,
  inferFormatFromFileName,
} from './utils.js';
import { renderWord } from './renderers/word.js';
import { renderExcel } from './renderers/excel.js';
import { renderPpt } from './renderers/ppt.js';
import { renderPdf } from './renderers/pdf.js';
import { renderImage } from './renderers/image.js';
import { renderText } from './renderers/text.js';

const el = {
  btnToggleBrowser: document.getElementById('btn-toggle-browser'),
  currentFileMeta: document.getElementById('current-file-meta'),
  formatBadge: document.getElementById('format-badge'),
  currentFileName: document.getElementById('current-file-name'),
  browserTitle: document.getElementById('browser-title'),
  formatToolbar: document.getElementById('format-toolbar'),
  localFilePickerLabel: document.getElementById('local-file-picker-label'),
  localFileInput: document.getElementById('local-file-input'),
  browserPanel: document.getElementById('browser-panel'),
  viewerPanel: document.getElementById('viewer-panel'),
  loadingOverlay: document.getElementById('loading-overlay'),
  loadingText: document.getElementById('loading-text'),
  loadingProgressWrap: document.getElementById('loading-progress-wrap'),
  loadingProgressBar: document.getElementById('loading-progress-bar'),
  viewerContent: document.getElementById('viewer-content'),
  btnParentDir: document.getElementById('btn-parent-dir'),
  dirPathInput: document.getElementById('dir-path-input'),
  btnGoDir: document.getElementById('btn-go-dir'),
  quickRoots: document.getElementById('quick-roots'),
  categoryPills: document.getElementById('category-pills'),
  fileSearchInput: document.getElementById('file-search-input'),
  chkShowAll: document.getElementById('chk-show-all'),
  recentSection: document.getElementById('recent-section'),
  recentList: document.getElementById('recent-list'),
  entriesStatus: document.getElementById('entries-status'),
  entriesList: document.getElementById('entries-list'),
  dropOverlay: document.getElementById('drop-overlay'),
};

const CONVERT_EXTENSIONS = new Set(['.doc', '.rtf', '.ppt', '.heic', '.heif', '.tif', '.tiff']);

let mcpConnected = false;
let hasActiveFile = false;
let browserOpen = true;
let isFileViewerMode = false;
let activeResourceUri = null;
let pendingAntigravityFile = null;
let activeCleanup = () => {};
let currentDir = '';
let parentDir = null;
let allEntries = [];
let recentFiles = [];
let activeCategory = 'all';
let searchQuery = '';
let gotInitialToolResult = false;
let loadToken = 0;

const app = new App({ name: 'Doc Preview', version: '1.1.0' }, {});

function applyHostContext(ctx) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

function setLoading(visible, message = '正在加载文档...', progress = null) {
  el.loadingOverlay.classList.toggle('hidden', !visible);
  el.loadingText.textContent = message;
  if (typeof progress === 'number') {
    el.loadingProgressWrap.classList.remove('hidden');
    el.loadingProgressBar.style.width = `${Math.max(0, Math.min(100, Math.round(progress * 100)))}%`;
  } else {
    el.loadingProgressWrap.classList.add('hidden');
    el.loadingProgressBar.style.width = '0%';
  }
}

function syncLayout() {
  el.btnToggleBrowser.classList.toggle('hidden', isFileViewerMode);
  if (el.localFilePickerLabel) {
    el.localFilePickerLabel.classList.toggle('hidden', isFileViewerMode);
  }

  if (!hasActiveFile) {
    el.browserPanel.classList.remove('drawer', 'hidden');
    el.viewerPanel.classList.add('hidden');
    el.currentFileMeta.classList.add('hidden');
    el.browserTitle.classList.remove('hidden');
    el.btnToggleBrowser.classList.add('active');
    return;
  }

  el.viewerPanel.classList.remove('hidden');
  el.currentFileMeta.classList.remove('hidden');
  el.browserTitle.classList.add('hidden');
  el.browserPanel.classList.add('drawer');
  el.browserPanel.classList.toggle('hidden', isFileViewerMode || !browserOpen);
  el.btnToggleBrowser.classList.toggle('active', browserOpen);
}

function setFileHeader({ fileName, category, ext, filePath }) {
  hasActiveFile = true;
  browserOpen = false;
  el.currentFileName.textContent = fileName;
  el.currentFileName.title = filePath || fileName;
  const label = (ext ? ext.replace(/^\./, '') : category || 'FILE').toUpperCase();
  el.formatBadge.textContent = label;
  el.formatBadge.className = `badge ${categoryBadgeClass(category)}`;
  syncLayout();
}

async function dispatchRender(payload) {
  try {
    activeCleanup();
  } catch {
    // Ignore cleanup errors
  }
  activeCleanup = () => {};

  const { renderFormat, category } = payload;
  if (renderFormat === 'unsupported-local-legacy') {
    el.formatToolbar.innerHTML = '';
    el.viewerContent.innerHTML = `
      <div class="error-box">
        <strong>暂不支持直接拖拽预览旧版二进制格式 (${escapeHtml(payload.ext)})</strong>
        <p style="margin:8px 0 0;color:var(--text-secondary);">请通过左侧「文件」目录浏览器打开该文件，插件会自动调用转换工具；或将其另存为 .docx / .pptx。</p>
      </div>`;
    return;
  }

  if (renderFormat === 'docx' || renderFormat === 'html' || category === 'word') {
    activeCleanup = await renderWord(payload, el.viewerContent, el.formatToolbar);
  } else if (renderFormat === 'excel' || category === 'excel') {
    activeCleanup = await renderExcel(payload, el.viewerContent, el.formatToolbar);
  } else if (renderFormat === 'pptx' || renderFormat === 'ppt-legacy-thumb' || category === 'ppt') {
    activeCleanup = await renderPpt(payload, el.viewerContent, el.formatToolbar);
  } else if (renderFormat === 'pdf' || category === 'pdf') {
    activeCleanup = await renderPdf(payload, el.viewerContent, el.formatToolbar);
  } else if (renderFormat === 'image' || category === 'image') {
    activeCleanup = await renderImage(payload, el.viewerContent, el.formatToolbar);
  } else {
    activeCleanup = await renderText(payload, el.viewerContent, el.formatToolbar);
  }
}

async function fetchFileBytes(filePath) {
  const chunkSize = 2 * 1024 * 1024;
  let offset = 0;
  const chunks = [];
  let totalBytes = 0;
  let meta = null;

  while (true) {
    const res = await app.callServerTool({
      name: 'load_file',
      arguments: { path: filePath, offset, chunkSize },
    });
    if (res?.isError) {
      const msg = res?.content?.[0]?.text || '读取文件失败';
      throw new Error(msg);
    }
    const sc = res?.structuredContent;
    if (!sc) {
      throw new Error('服务器未返回文件数据');
    }
    meta = sc;
    const chunk = sc.dataBase64 ? base64ToUint8Array(sc.dataBase64) : new Uint8Array(0);
    chunks.push(chunk);
    totalBytes += chunk.byteLength;
    if (sc.totalSize > 0) {
      setLoading(true, `正在加载 ${sc.fileName} (${formatBytes(totalBytes)} / ${formatBytes(sc.totalSize)})`, totalBytes / sc.totalSize);
    }
    if (sc.done || chunk.byteLength === 0) {
      break;
    }
    offset = sc.nextOffset;
  }

  const merged = new Uint8Array(totalBytes);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.byteLength;
  }
  return { uint8Array: merged, meta };
}

async function openServerFile(filePath, hintMeta = {}) {
  isFileViewerMode = false;
  activeResourceUri = null;
  const token = ++loadToken;
  const fallbackName = filePath.split(/[/\\]/).pop() || '文档';
  setFileHeader({
    fileName: hintMeta.fileName || fallbackName,
    category: hintMeta.category || inferFormatFromFileName(filePath).category,
    ext: hintMeta.ext || inferFormatFromFileName(filePath).ext,
    filePath,
  });
  setLoading(true, `正在加载 ${hintMeta.fileName || fallbackName}...`, 0);

  try {
    const { uint8Array, meta } = await fetchFileBytes(filePath);
    if (token !== loadToken) return;
    const inferred = inferFormatFromFileName(meta.fileName || filePath);
    await dispatchRender({
      uint8Array,
      fileName: meta.fileName,
      ext: meta.ext || inferred.ext,
      category: hintMeta.category || inferred.category,
      renderFormat: meta.renderFormat || inferred.renderFormat,
      mimeType: meta.mimeType || inferred.mimeType,
      convertedFrom: meta.convertedFrom || null,
      size: meta.totalSize ?? uint8Array.byteLength,
    });
  } catch (err) {
    if (token !== loadToken) return;
    el.formatToolbar.innerHTML = '';
    el.viewerContent.innerHTML = `<div class="error-box">加载文件失败：${escapeHtml(err?.message || '未知错误')}</div>`;
  } finally {
    if (token === loadToken) setLoading(false);
  }
}

async function openAntigravityFile(fileName, resourceUri) {
  if (!resourceUri) return;
  if (activeResourceUri === resourceUri) return;
  activeResourceUri = resourceUri;

  isFileViewerMode = true;
  const displayName = fileName || decodeURIComponent(resourceUri.split('/').pop() || '文档');
  const inferred = inferFormatFromFileName(displayName);

  if (!mcpConnected) {
    pendingAntigravityFile = { fileName: displayName, resourceUri };
    activeResourceUri = null;
    setFileHeader({
      fileName: displayName,
      category: inferred.category,
      ext: inferred.ext,
      filePath: displayName,
    });
    setLoading(true, `正在建立预览连接 ${displayName}...`);
    return;
  }

  const token = ++loadToken;
  setFileHeader({
    fileName: displayName,
    category: inferred.category,
    ext: inferred.ext,
    filePath: displayName,
  });
  setLoading(true, `正在读取 ${displayName}...`);

  try {
    const res = await app.readServerResource({ uri: resourceUri }, ReadResourceResultSchema);
    if (token !== loadToken) return;

    const item = res?.contents?.[0];
    if (!item) {
      throw new Error('宿主未返回文件内容');
    }

    let uint8Array;
    let rawBase64 = typeof item.blob === 'string' ? item.blob : '';
    if (rawBase64) {
      uint8Array = base64ToUint8Array(rawBase64);
    } else if (typeof item.text === 'string') {
      uint8Array = new TextEncoder().encode(item.text);
    } else {
      throw new Error('文件内容为空');
    }

    let renderFormat = inferred.renderFormat;
    let mimeType = item.mimeType || inferred.mimeType;
    let convertedFrom = null;

    if (CONVERT_EXTENSIONS.has(inferred.ext)) {
      if (!rawBase64) {
        let bin = '';
        for (let i = 0; i < uint8Array.length; i++) {
          bin += String.fromCharCode(uint8Array[i]);
        }
        rawBase64 = btoa(bin);
      }
      setLoading(true, `正在转换 ${displayName}...`);
      const conv = await app.callServerTool({
        name: 'convert_bytes',
        arguments: {
          dataBase64: rawBase64,
          fileName: displayName,
          ext: inferred.ext,
        },
      });
      if (token !== loadToken) return;
      if (conv?.isError || !conv?.structuredContent?.dataBase64) {
        throw new Error(conv?.content?.[0]?.text || `无法转换 ${inferred.ext} 文件`);
      }
      const sc = conv.structuredContent;
      uint8Array = base64ToUint8Array(sc.dataBase64);
      renderFormat = sc.renderFormat;
      mimeType = sc.mimeType || mimeType;
      convertedFrom = sc.convertedFrom || inferred.ext;
    }

    await dispatchRender({
      uint8Array,
      fileName: displayName,
      ext: inferred.ext,
      category: inferred.category,
      renderFormat,
      mimeType,
      convertedFrom,
      size: uint8Array.byteLength,
    });
  } catch (err) {
    if (token !== loadToken) return;
    const msg = err?.message || '未知错误';
    el.formatToolbar.innerHTML = '';
    el.viewerContent.innerHTML = `
      <div class="error-box">
        <strong>无法通过文件链接直接预览 ${escapeHtml(displayName)}</strong>
        <p style="margin:8px 0 0;color:var(--text-secondary);">错误详情：${escapeHtml(msg)}</p>
        <p style="margin:6px 0 0;color:var(--text-secondary);">提示：Antigravity 自定义文件查看器单文件上限为 10 MiB；若文件较大，可通过右上角「+」→「文档预览」直接打开浏览。</p>
      </div>`;
  } finally {
    if (token === loadToken) setLoading(false);
  }
}

async function openLocalFile(file) {
  isFileViewerMode = false;
  activeResourceUri = null;
  const token = ++loadToken;
  const info = inferFormatFromFileName(file.name);
  setFileHeader({
    fileName: file.name,
    category: info.category,
    ext: info.ext,
    filePath: file.name,
  });
  setLoading(true, `正在读取 ${file.name}...`);
  try {
    const ab = await file.arrayBuffer();
    if (token !== loadToken) return;
    await dispatchRender({
      uint8Array: new Uint8Array(ab),
      fileName: file.name,
      ext: info.ext,
      category: info.category,
      renderFormat: info.renderFormat,
      mimeType: file.type || info.mimeType,
      convertedFrom: null,
      size: file.size,
    });
  } catch (err) {
    if (token !== loadToken) return;
    el.viewerContent.innerHTML = `<div class="error-box">无法读取本地文件：${escapeHtml(err?.message || '未知错误')}</div>`;
  } finally {
    if (token === loadToken) setLoading(false);
  }
}

function renderRecentList() {
  if (!recentFiles.length) {
    el.recentSection.classList.add('hidden');
    el.recentList.innerHTML = '';
    return;
  }
  el.recentSection.classList.remove('hidden');
  el.recentList.innerHTML = '';
  for (const item of recentFiles) {
    const chip = document.createElement('button');
    chip.className = 'recent-chip';
    chip.title = item.path;
    chip.innerHTML = `<span>${categoryIcon(item.category, false)}</span><span>${escapeHtml(item.name)}</span>`;
    chip.addEventListener('click', () => {
      openServerFile(item.path, {
        fileName: item.name,
        category: item.category,
        ext: item.ext,
      });
    });
    el.recentList.appendChild(chip);
  }
}

function renderEntries() {
  const q = searchQuery.trim().toLowerCase();
  const filtered = allEntries.filter((entry) => {
    if (!entry.isDir && activeCategory !== 'all') {
      if (activeCategory === 'word' && entry.category !== 'word') return false;
      if (activeCategory === 'excel' && entry.category !== 'excel') return false;
      if (activeCategory === 'ppt' && entry.category !== 'ppt') return false;
      if (activeCategory === 'pdf' && entry.category !== 'pdf') return false;
      if (activeCategory === 'image' && entry.category !== 'image') return false;
    }
    if (q && !entry.name.toLowerCase().includes(q)) return false;
    return true;
  });

  el.entriesStatus.textContent = `${currentDir || '本地模式'} · 共 ${filtered.length} 项`;
  el.entriesList.innerHTML = '';

  if (!filtered.length) {
    el.entriesList.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-secondary);">当前筛选条件下没有可预览的文件</div>';
    return;
  }

  for (const entry of filtered) {
    const row = document.createElement('div');
    row.className = 'entry-row';
    row.title = entry.path;

    const left = document.createElement('div');
    left.className = 'entry-left';
    left.innerHTML = `<span class="entry-icon">${categoryIcon(entry.category, entry.isDir)}</span><span class="entry-name">${escapeHtml(entry.name)}</span>`;

    const right = document.createElement('div');
    right.className = 'entry-right';
    if (entry.isDir) {
      right.textContent = '文件夹';
    } else {
      const extText = entry.ext ? entry.ext.replace(/^\./, '').toUpperCase() : '';
      right.innerHTML = `<span class="badge ${categoryBadgeClass(entry.category)}">${escapeHtml(extText || 'FILE')}</span><span>${formatBytes(entry.size)}</span>`;
    }

    row.append(left, right);
    row.addEventListener('click', () => {
      if (entry.isDir) {
        loadDirectory(entry.path);
      } else {
        openServerFile(entry.path, {
          fileName: entry.name,
          category: entry.category,
          ext: entry.ext,
        });
      }
    });
    el.entriesList.appendChild(row);
  }
}

async function loadDirectory(dirPath = '') {
  if (!mcpConnected) {
    el.entriesStatus.textContent = '未连接到 MCP 服务器，可使用右上角「打开本地文件」或直接拖入文件预览。';
    return;
  }
  el.entriesStatus.textContent = '正在读取目录...';
  try {
    const res = await app.callServerTool({
      name: 'list_directory',
      arguments: {
        dirPath: dirPath || undefined,
        showAll: el.chkShowAll.checked,
      },
    });
    const sc = res?.structuredContent;
    if (!sc) return;
    currentDir = sc.currentDir || '';
    parentDir = sc.parentDir || null;
    allEntries = Array.isArray(sc.entries) ? sc.entries : [];
    recentFiles = Array.isArray(sc.recentFiles) ? sc.recentFiles : recentFiles;
    el.dirPathInput.value = currentDir;
    el.btnParentDir.disabled = !parentDir;

    el.quickRoots.innerHTML = '';
    for (const root of sc.quickRoots || []) {
      const chip = document.createElement('button');
      chip.className = `root-chip${root.path === currentDir ? ' active' : ''}`;
      chip.textContent = root.label;
      chip.title = root.path;
      chip.addEventListener('click', () => loadDirectory(root.path));
      el.quickRoots.appendChild(chip);
    }

    renderRecentList();
    renderEntries();
  } catch (err) {
    el.entriesStatus.textContent = `读取目录失败：${err?.message || '未知错误'}`;
  }
}

el.btnToggleBrowser.addEventListener('click', () => {
  if (!hasActiveFile || isFileViewerMode) return;
  browserOpen = !browserOpen;
  syncLayout();
  if (browserOpen && !allEntries.length && mcpConnected) {
    loadDirectory(currentDir);
  }
});

el.btnParentDir.addEventListener('click', () => {
  if (parentDir) loadDirectory(parentDir);
});

el.btnGoDir.addEventListener('click', () => {
  loadDirectory(el.dirPathInput.value.trim());
});

el.dirPathInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') loadDirectory(el.dirPathInput.value.trim());
});

el.categoryPills.addEventListener('click', (e) => {
  const btn = e.target.closest('.pill');
  if (!btn) return;
  activeCategory = btn.dataset.cat || 'all';
  el.categoryPills.querySelectorAll('.pill').forEach((p) => {
    p.classList.toggle('active', p === btn);
  });
  renderEntries();
});

el.fileSearchInput.addEventListener('input', () => {
  searchQuery = el.fileSearchInput.value;
  renderEntries();
});

el.chkShowAll.addEventListener('change', () => {
  loadDirectory(currentDir);
});

el.localFileInput.addEventListener('change', () => {
  const file = el.localFileInput.files?.[0];
  if (file) openLocalFile(file);
  el.localFileInput.value = '';
});

let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  if (isFileViewerMode) return;
  dragDepth++;
  el.dropOverlay.classList.remove('hidden');
});

window.addEventListener('dragover', (e) => {
  e.preventDefault();
});

window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) el.dropOverlay.classList.add('hidden');
});

window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  el.dropOverlay.classList.add('hidden');
  if (isFileViewerMode) return;
  const file = e.dataTransfer?.files?.[0];
  if (file) openLocalFile(file);
});

app.ontoolinput = ({ arguments: args }) => {
  if (args?.file?.resourceUri) {
    gotInitialToolResult = true;
    openAntigravityFile(args.file.name, args.file.resourceUri);
    return;
  }
  if (args && typeof args.path === 'string' && args.path.trim()) {
    setLoading(true, `准备打开 ${args.path.split(/[/\\]/).pop()}...`);
  }
};

app.ontoolresult = (result) => {
  gotInitialToolResult = true;
  const sc = result?.structuredContent;
  if (!sc) return;

  if (Array.isArray(sc.recentFiles)) {
    recentFiles = sc.recentFiles;
    renderRecentList();
  }

  if (sc.mode === 'antigravity-file' && sc.resourceUri) {
    openAntigravityFile(sc.fileName, sc.resourceUri);
    return;
  }

  if (sc.mode === 'file' && sc.filePath) {
    openServerFile(sc.filePath, sc);
    if (sc.parentDir) {
      currentDir = sc.parentDir;
      loadDirectory(sc.parentDir);
    }
  } else if (sc.mode === 'browse') {
    isFileViewerMode = false;
    activeResourceUri = null;
    hasActiveFile = false;
    browserOpen = true;
    syncLayout();
    setLoading(false);
    loadDirectory(sc.currentDir || '');
  } else if (sc.mode === 'error') {
    hasActiveFile = true;
    browserOpen = false;
    syncLayout();
    setLoading(false);
    el.formatToolbar.innerHTML = '';
    el.viewerContent.innerHTML = `<div class="error-box">${escapeHtml(sc.error || '打开文件失败')}</div>`;
    if (sc.currentDir) loadDirectory(sc.currentDir);
  }
};

app.onhostcontextchanged = (ctx) => {
  applyHostContext(ctx);
};

async function init() {
  syncLayout();
  try {
    await app.connect();
    mcpConnected = true;
    applyHostContext(app.getHostContext());

    if (pendingAntigravityFile) {
      const target = pendingAntigravityFile;
      pendingAntigravityFile = null;
      openAntigravityFile(target.fileName, target.resourceUri);
      return;
    }

    setTimeout(() => {
      if (!gotInitialToolResult && mcpConnected && !hasActiveFile) {
        loadDirectory('');
      }
    }, 350);
  } catch {
    mcpConnected = false;
    el.entriesStatus.textContent = '独立预览模式：拖拽文件或点击右上角「打开本地文件」即可预览。';
  }
}

init();
