import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ListToolsRequestSchema,
  ReadResourceRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const APP_URI = 'ui://doc-preview/app.html';
const DEFAULT_CHUNK_SIZE = 2 * 1024 * 1024;
const CACHE_DIR = path.join(os.tmpdir(), 'doc-preview-cache');

function parseDataDir() {
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--data-dir=')) {
      const val = arg.slice('--data-dir='.length).trim();
      if (val) return val;
    }
  }
  return path.join(os.tmpdir(), 'doc-preview-data');
}

const DATA_DIR = parseDataDir();
const STATE_FILE = path.join(DATA_DIR, 'state.json');

const CATEGORY_MAP = new Map([
  ['.docx', 'word'],
  ['.doc', 'word'],
  ['.rtf', 'word'],
  ['.xlsx', 'excel'],
  ['.xls', 'excel'],
  ['.xlsm', 'excel'],
  ['.csv', 'excel'],
  ['.tsv', 'excel'],
  ['.ods', 'excel'],
  ['.pptx', 'ppt'],
  ['.ppt', 'ppt'],
  ['.pdf', 'pdf'],
  ['.png', 'image'],
  ['.jpg', 'image'],
  ['.jpeg', 'image'],
  ['.gif', 'image'],
  ['.webp', 'image'],
  ['.svg', 'image'],
  ['.bmp', 'image'],
  ['.ico', 'image'],
  ['.avif', 'image'],
  ['.heic', 'image'],
  ['.heif', 'image'],
  ['.tif', 'image'],
  ['.tiff', 'image'],
  ['.md', 'markdown'],
  ['.markdown', 'markdown'],
  ['.txt', 'text'],
  ['.json', 'text'],
  ['.xml', 'text'],
  ['.yaml', 'text'],
  ['.yml', 'text'],
  ['.log', 'text'],
]);

const IMAGE_MIME_MAP = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.gif', 'image/gif'],
  ['.webp', 'image/webp'],
  ['.svg', 'image/svg+xml'],
  ['.bmp', 'image/bmp'],
  ['.ico', 'image/x-icon'],
  ['.avif', 'image/avif'],
]);

function getCategory(ext) {
  return CATEGORY_MAP.get(ext.toLowerCase()) || 'other';
}

function expandHome(inputPath) {
  if (!inputPath || typeof inputPath !== 'string') return '';
  const trimmed = inputPath.trim();
  if (trimmed === '~') return os.homedir();
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

async function readState() {
  try {
    const raw = await fsp.readFile(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      lastDir: typeof parsed.lastDir === 'string' ? parsed.lastDir : '',
      recentFiles: Array.isArray(parsed.recentFiles) ? parsed.recentFiles : [],
    };
  } catch {
    return { lastDir: '', recentFiles: [] };
  }
}

async function writeState(state) {
  try {
    await fsp.mkdir(DATA_DIR, { recursive: true });
    await fsp.writeFile(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // Ignore state persistence failures
  }
}

async function recordRecentFile(filePath, category, size) {
  const state = await readState();
  const entry = {
    path: filePath,
    name: path.basename(filePath),
    ext: path.extname(filePath).toLowerCase(),
    category,
    size,
    openedAt: Date.now(),
  };
  const filtered = state.recentFiles.filter((item) => item && item.path !== filePath);
  state.recentFiles = [entry, ...filtered].slice(0, 15);
  state.lastDir = path.dirname(filePath);
  await writeState(state);
  return state.recentFiles;
}

async function recordLastDir(dirPath) {
  const state = await readState();
  state.lastDir = dirPath;
  await writeState(state);
  return state.recentFiles;
}

function isInsideGemini(dirPath) {
  const geminiRoot = path.join(os.homedir(), '.gemini');
  return dirPath === geminiRoot || dirPath.startsWith(geminiRoot + path.sep);
}

async function dirExists(p) {
  try {
    const st = await fsp.stat(p);
    return st.isDirectory();
  } catch {
    return false;
  }
}

function isFilesystemRoot(dirPath) {
  return path.dirname(dirPath) === dirPath;
}

async function resolveDefaultDir() {
  const state = await readState();
  if (state.lastDir && (await dirExists(state.lastDir))) {
    return state.lastDir;
  }
  const cwd = process.cwd();
  if (cwd && !isFilesystemRoot(cwd) && !isInsideGemini(cwd) && (await dirExists(cwd))) {
    return cwd;
  }
  const desktop = path.join(os.homedir(), 'Desktop');
  if (await dirExists(desktop)) {
    return desktop;
  }
  return os.homedir();
}

async function getQuickRoots() {
  const home = os.homedir();
  const candidates = [
    { label: '桌面', path: path.join(home, 'Desktop') },
    { label: '文档', path: path.join(home, 'Documents') },
    { label: '下载', path: path.join(home, 'Downloads') },
    { label: '主目录', path: home },
  ];
  const cwd = process.cwd();
  if (cwd && !isFilesystemRoot(cwd) && !isInsideGemini(cwd)) {
    candidates.unshift({ label: '工作区', path: cwd });
  }
  const seen = new Set();
  const roots = [];
  for (const item of candidates) {
    const normalized = path.resolve(item.path);
    if (seen.has(normalized)) continue;
    if (await dirExists(normalized)) {
      seen.add(normalized);
      roots.push({ label: item.label, path: normalized });
    }
  }
  return roots;
}

function getCacheKey(filePath, st) {
  return crypto
    .createHash('sha256')
    .update(`${filePath}|${st.mtimeMs}|${st.size}`)
    .digest('hex')
    .slice(0, 24);
}

let cachedSofficePath;
function findLibreOffice() {
  if (cachedSofficePath !== undefined) return cachedSofficePath;
  const candidates = ['soffice', 'libreoffice'];
  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
      'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe'
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/LibreOffice.app/Contents/MacOS/soffice');
  }
  for (const bin of candidates) {
    try {
      execFileSync(bin, ['--version'], { stdio: 'pipe', timeout: 5000 });
      cachedSofficePath = bin;
      return bin;
    } catch {
      // Try next candidate
    }
  }
  cachedSofficePath = null;
  return null;
}

async function convertWithLibreOffice(srcPath, targetExt, outPath, key) {
  const soffice = findLibreOffice();
  if (!soffice) return false;
  const tmpSubDir = path.join(CACHE_DIR, `lo-${key}-${targetExt}`);
  await fsp.mkdir(tmpSubDir, { recursive: true });
  try {
    execFileSync(soffice, ['--headless', '--convert-to', targetExt, '--outdir', tmpSubDir, srcPath], {
      stdio: 'pipe',
      timeout: 45000,
    });
    const files = await fsp.readdir(tmpSubDir);
    const match = files.find((f) => f.toLowerCase().endsWith(`.${targetExt}`));
    if (!match) return false;
    await fsp.copyFile(path.join(tmpSubDir, match), outPath);
    return fs.existsSync(outPath);
  } catch {
    return false;
  } finally {
    await fsp.rm(tmpSubDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function prepareRenderTarget(filePath, st) {
  const ext = path.extname(filePath).toLowerCase();
  const category = getCategory(ext);

  if (ext === '.doc' || ext === '.rtf') {
    await fsp.mkdir(CACHE_DIR, { recursive: true });
    const key = getCacheKey(filePath, st);
    const docxOut = path.join(CACHE_DIR, `${key}.docx`);
    const htmlOut = path.join(CACHE_DIR, `${key}.html`);
    if (fs.existsSync(docxOut)) {
      return {
        targetPath: docxOut,
        renderFormat: 'docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        convertedFrom: ext,
      };
    }
    if (fs.existsSync(htmlOut)) {
      return {
        targetPath: htmlOut,
        renderFormat: 'html',
        mimeType: 'text/html',
        convertedFrom: ext,
      };
    }

    if (process.platform === 'darwin') {
      try {
        execFileSync('/usr/bin/textutil', ['-convert', 'docx', filePath, '-output', docxOut], {
          stdio: 'pipe',
          timeout: 30000,
        });
        if (fs.existsSync(docxOut)) {
          return {
            targetPath: docxOut,
            renderFormat: 'docx',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            convertedFrom: ext,
          };
        }
      } catch {
        // Fallback to HTML below
      }
      try {
        execFileSync('/usr/bin/textutil', ['-convert', 'html', filePath, '-output', htmlOut], {
          stdio: 'pipe',
          timeout: 30000,
        });
        if (fs.existsSync(htmlOut)) {
          return {
            targetPath: htmlOut,
            renderFormat: 'html',
            mimeType: 'text/html',
            convertedFrom: ext,
          };
        }
      } catch {
        // Fall through to LibreOffice
      }
    }

    if (await convertWithLibreOffice(filePath, 'docx', docxOut, key)) {
      return {
        targetPath: docxOut,
        renderFormat: 'docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        convertedFrom: ext,
      };
    }

    throw new Error(
      `现代 .docx 文档支持全平台直接预览；旧版 ${ext} 格式在当前系统上需要安装 LibreOffice (soffice) 或使用 macOS 原生转换工具，建议另存为 .docx。`
    );
  }

  if (ext === '.heic' || ext === '.heif' || ext === '.tif' || ext === '.tiff') {
    await fsp.mkdir(CACHE_DIR, { recursive: true });
    const key = getCacheKey(filePath, st);
    const pngOut = path.join(CACHE_DIR, `${key}.png`);
    if (!fs.existsSync(pngOut)) {
      if (process.platform === 'darwin') {
        execFileSync('/usr/bin/sips', ['-s', 'format', 'png', filePath, '--out', pngOut], {
          stdio: 'pipe',
          timeout: 30000,
        });
      } else {
        throw new Error(`常规图片 (.png/.jpg/.webp/.svg) 支持全平台直接预览；${ext} 格式转换目前仅支持 macOS。`);
      }
    }
    return {
      targetPath: pngOut,
      renderFormat: 'image',
      mimeType: 'image/png',
      convertedFrom: ext,
    };
  }

  if (ext === '.ppt') {
    await fsp.mkdir(CACHE_DIR, { recursive: true });
    const key = getCacheKey(filePath, st);
    const pptxOut = path.join(CACHE_DIR, `${key}.pptx`);
    if (fs.existsSync(pptxOut)) {
      return {
        targetPath: pptxOut,
        renderFormat: 'pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        convertedFrom: ext,
      };
    }
    if (await convertWithLibreOffice(filePath, 'pptx', pptxOut, key)) {
      return {
        targetPath: pptxOut,
        renderFormat: 'pptx',
        mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        convertedFrom: ext,
      };
    }

    const thumbOut = path.join(CACHE_DIR, `${key}-ppt.png`);
    if (!fs.existsSync(thumbOut)) {
      if (process.platform !== 'darwin') {
        throw new Error('现代 .pptx 支持全平台直接预览；旧版 .ppt 在当前系统上需要安装 LibreOffice (soffice)，建议另存为 .pptx。');
      }
      const tmpSubDir = path.join(CACHE_DIR, `ql-${key}`);
      await fsp.mkdir(tmpSubDir, { recursive: true });
      try {
        execFileSync('/usr/bin/qlmanage', ['-t', '-s', '1600', '-o', tmpSubDir, filePath], {
          stdio: 'pipe',
          timeout: 30000,
        });
        const files = await fsp.readdir(tmpSubDir);
        const pngFile = files.find((f) => f.toLowerCase().endsWith('.png'));
        if (!pngFile) {
          throw new Error('Quick Look did not generate a PNG thumbnail');
        }
        await fsp.copyFile(path.join(tmpSubDir, pngFile), thumbOut);
      } finally {
        await fsp.rm(tmpSubDir, { recursive: true, force: true }).catch(() => {});
      }
    }
    return {
      targetPath: thumbOut,
      renderFormat: 'ppt-legacy-thumb',
      mimeType: 'image/png',
      convertedFrom: ext,
    };
  }

  if (ext === '.docx') {
    return {
      targetPath: filePath,
      renderFormat: 'docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      convertedFrom: null,
    };
  }
  if (category === 'excel') {
    return {
      targetPath: filePath,
      renderFormat: 'excel',
      mimeType: 'application/octet-stream',
      convertedFrom: null,
    };
  }
  if (ext === '.pptx') {
    return {
      targetPath: filePath,
      renderFormat: 'pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      convertedFrom: null,
    };
  }
  if (ext === '.pdf') {
    return {
      targetPath: filePath,
      renderFormat: 'pdf',
      mimeType: 'application/pdf',
      convertedFrom: null,
    };
  }
  if (category === 'image') {
    return {
      targetPath: filePath,
      renderFormat: 'image',
      mimeType: IMAGE_MIME_MAP.get(ext) || 'application/octet-stream',
      convertedFrom: null,
    };
  }
  if (category === 'markdown') {
    return {
      targetPath: filePath,
      renderFormat: 'markdown',
      mimeType: 'text/markdown',
      convertedFrom: null,
    };
  }
  return {
    targetPath: filePath,
    renderFormat: 'text',
    mimeType: 'text/plain',
    convertedFrom: null,
  };
}

function resolveAppHtmlPath() {
  if (process.env.DOC_PREVIEW_APP_HTML) return process.env.DOC_PREVIEW_APP_HTML;
  const sibling = path.join(__dirname, 'app.html');
  if (fs.existsSync(sibling)) return sibling;
  return path.join(__dirname, '..', 'dist', 'app.html');
}

const TOOLS = [
  {
    name: 'preview_document',
    title: '文档预览',
    description:
      'Open the Document Preview side pane to view Word (.docx/.doc/.rtf), Excel (.xlsx/.xls/.csv), PowerPoint (.pptx/.ppt), PDF, images, or Markdown/text files, or browse a directory.',
    inputSchema: {
      type: 'object',
      properties: {
        path: {
          type: 'string',
          description:
            'Optional absolute or ~ path to a file to preview, or a directory to browse. Omit to open the browser.',
        },
      },
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '文档预览' },
          { type: 'global', title: '文档预览' },
        ],
      },
    },
  },
  {
    name: 'list_directory',
    title: 'List Directory',
    description: 'List files and subdirectories for the document preview browser.',
    inputSchema: {
      type: 'object',
      properties: {
        dirPath: {
          type: 'string',
          description: 'Directory path to list. Omit to use default directory.',
        },
        showAll: {
          type: 'boolean',
          description: 'Whether to include hidden dotfiles and unsupported files.',
        },
      },
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'load_file',
    title: 'Load File Bytes',
    description: 'Load file contents in base64 chunks (with on-demand format conversion if needed).',
    inputSchema: {
      type: 'object',
      required: ['path'],
      properties: {
        path: {
          type: 'string',
          description: 'Absolute path to the file.',
        },
        offset: {
          type: 'number',
          description: 'Byte offset to read from (default 0).',
        },
        chunkSize: {
          type: 'number',
          description: 'Chunk byte size (default 2097152).',
        },
      },
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  {
    name: 'view_file',
    title: '文档预览',
    description: 'Custom file viewer entrypoint for Office documents and images.',
    inputSchema: {
      type: 'object',
      properties: {
        file: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            resourceUri: { type: 'string' },
          },
        },
      },
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          {
            type: 'file',
            title: '文档预览',
            extensions: [
              '.docx',
              '.doc',
              '.rtf',
              '.xlsx',
              '.xls',
              '.xlsm',
              '.csv',
              '.tsv',
              '.ods',
              '.pptx',
              '.ppt',
              '.heic',
              '.heif',
              '.tif',
              '.tiff',
            ],
          },
        ],
      },
    },
  },
  {
    name: 'convert_bytes',
    title: 'Convert Document Bytes',
    description: 'Convert legacy Office or image bytes to a browser-renderable format.',
    inputSchema: {
      type: 'object',
      required: ['dataBase64', 'ext'],
      properties: {
        dataBase64: { type: 'string' },
        fileName: { type: 'string' },
        ext: { type: 'string' },
      },
    },
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
];

const server = new Server(
  { name: 'doc-preview', version: '1.1.0' },
  {
    capabilities: {
      tools: {},
      resources: {},
    },
  }
);

server.setRequestHandler(ListResourcesRequestSchema, async () => {
  return {
    resources: [
      {
        uri: APP_URI,
        name: 'Doc Preview App',
        description: 'Multi-format document, spreadsheet, slide, PDF, and image previewer UI.',
        mimeType: 'text/html;profile=mcp-app',
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  };
});

server.setRequestHandler(ReadResourceRequestSchema, async (request) => {
  if (request.params.uri !== APP_URI) {
    throw new Error(`Unknown resource URI: ${request.params.uri}`);
  }
  const htmlPath = resolveAppHtmlPath();
  const html = await fsp.readFile(htmlPath, 'utf8');
  return {
    contents: [
      {
        uri: APP_URI,
        mimeType: 'text/html;profile=mcp-app',
        text: html,
        _meta: {
          ui: {
            prefersBorder: false,
          },
        },
      },
    ],
  };
});

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return { tools: TOOLS };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: rawArgs } = request.params;
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};

  if (name === 'preview_document') {
    const requested = typeof args.path === 'string' && args.path.trim() ? expandHome(args.path) : '';
    const state = await readState();

    if (!requested) {
      const currentDir = await resolveDefaultDir();
      const recentFiles = await recordLastDir(currentDir);
      return {
        content: [
          {
            type: 'text',
            text: `已在文档预览面板打开目录浏览：${currentDir}`,
          },
        ],
        structuredContent: {
          mode: 'browse',
          currentDir,
          recentFiles,
        },
      };
    }

    try {
      const st = await fsp.stat(requested);
      if (st.isDirectory()) {
        const recentFiles = await recordLastDir(requested);
        return {
          content: [
            {
              type: 'text',
              text: `已在文档预览面板打开目录：${requested}`,
            },
          ],
          structuredContent: {
            mode: 'browse',
            currentDir: requested,
            recentFiles,
          },
        };
      }
      if (st.isFile()) {
        const ext = path.extname(requested).toLowerCase();
        const category = getCategory(ext);
        const recentFiles = await recordRecentFile(requested, category, st.size);
        return {
          content: [
            {
              type: 'text',
              text: `已在文档预览面板打开文件：${path.basename(requested)} (${requested})`,
            },
          ],
          structuredContent: {
            mode: 'file',
            filePath: requested,
            fileName: path.basename(requested),
            ext,
            category,
            size: st.size,
            parentDir: path.dirname(requested),
            recentFiles,
          },
        };
      }
    } catch {
      // Fall through to error payload below
    }

    const fallbackDir = await resolveDefaultDir();
    return {
      isError: true,
      content: [
        {
          type: 'text',
          text: `未找到文件或目录：${requested}`,
        },
      ],
      structuredContent: {
        mode: 'error',
        error: `未找到文件或目录：${requested}`,
        currentDir: fallbackDir,
        recentFiles: state.recentFiles,
      },
    };
  }

  if (name === 'list_directory') {
    const showAll = Boolean(args.showAll);
    const requested =
      typeof args.dirPath === 'string' && args.dirPath.trim()
        ? expandHome(args.dirPath)
        : await resolveDefaultDir();

    if (!(await dirExists(requested))) {
      const fallback = await resolveDefaultDir();
      const state = await readState();
      return {
        isError: true,
        content: [{ type: 'text', text: `目录不存在：${requested}` }],
        structuredContent: {
          error: `目录不存在：${requested}`,
          currentDir: fallback,
          parentDir: isFilesystemRoot(fallback) ? null : path.dirname(fallback),
          quickRoots: await getQuickRoots(),
          recentFiles: state.recentFiles,
          entries: [],
        },
      };
    }

    const recentFiles = await recordLastDir(requested);
    const dirents = await fsp.readdir(requested, { withFileTypes: true });
    const entries = [];

    for (const dirent of dirents) {
      if (!showAll && dirent.name.startsWith('.')) continue;
      const fullPath = path.join(requested, dirent.name);
      let isDir = dirent.isDirectory();
      let size = 0;
      let mtimeMs = 0;
      try {
        const st = await fsp.stat(fullPath);
        isDir = st.isDirectory();
        size = st.size;
        mtimeMs = st.mtimeMs;
      } catch {
        continue;
      }
      const ext = isDir ? '' : path.extname(dirent.name).toLowerCase();
      const category = isDir ? 'dir' : getCategory(ext);
      if (!showAll && !isDir && category === 'other') continue;
      entries.push({
        name: dirent.name,
        path: fullPath,
        isDir,
        ext,
        category,
        size,
        mtimeMs,
      });
    }

    entries.sort((a, b) => {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return a.name.localeCompare(b.name, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' });
    });

    const parent = path.dirname(requested);
    return {
      content: [{ type: 'text', text: `Listed ${entries.length} entries in ${requested}` }],
      structuredContent: {
        currentDir: requested,
        parentDir: parent !== requested ? parent : null,
        quickRoots: await getQuickRoots(),
        recentFiles,
        entries,
      },
    };
  }

  if (name === 'load_file') {
    const filePath = typeof args.path === 'string' ? expandHome(args.path) : '';
    if (!filePath) {
      return {
        isError: true,
        content: [{ type: 'text', text: '缺少 path 参数' }],
      };
    }

    let st;
    try {
      st = await fsp.stat(filePath);
      if (!st.isFile()) {
        return {
          isError: true,
          content: [{ type: 'text', text: `目标不是文件：${filePath}` }],
        };
      }
    } catch {
      return {
        isError: true,
        content: [{ type: 'text', text: `文件不存在：${filePath}` }],
      };
    }

    const offset = Math.max(0, Number(args.offset) || 0);
    const chunkSize = Math.min(4 * 1024 * 1024, Math.max(64 * 1024, Number(args.chunkSize) || DEFAULT_CHUNK_SIZE));

    let target;
    try {
      target = await prepareRenderTarget(filePath, st);
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: err?.message || '转换失败' }],
      };
    }

    const targetStat = await fsp.stat(target.targetPath);
    const totalSize = targetStat.size;
    const toRead = Math.max(0, Math.min(chunkSize, totalSize - offset));

    let dataBase64 = '';
    if (toRead > 0) {
      const buf = Buffer.allocUnsafe(toRead);
      const handle = await fsp.open(target.targetPath, 'r');
      try {
        const { bytesRead } = await handle.read(buf, 0, toRead, offset);
        dataBase64 = buf.subarray(0, bytesRead).toString('base64');
      } finally {
        await handle.close();
      }
    }

    const nextOffset = offset + toRead;
    const done = nextOffset >= totalSize;

    if (offset === 0) {
      const ext = path.extname(filePath).toLowerCase();
      await recordRecentFile(filePath, getCategory(ext), st.size);
    }

    return {
      content: [
        {
          type: 'text',
          text: `Loaded ${toRead} bytes (${offset}..${nextOffset}/${totalSize}) for ${path.basename(filePath)}`,
        },
      ],
      structuredContent: {
        dataBase64,
        offset,
        totalSize,
        nextOffset,
        done,
        fileName: path.basename(filePath),
        ext: path.extname(filePath).toLowerCase(),
        renderFormat: target.renderFormat,
        mimeType: target.mimeType,
        convertedFrom: target.convertedFrom,
      },
    };
  }

  if (name === 'view_file') {
    const fileObj = args.file && typeof args.file === 'object' ? args.file : {};
    const fileName =
      typeof fileObj.name === 'string' && fileObj.name.trim()
        ? fileObj.name.trim()
        : typeof fileObj.resourceUri === 'string'
          ? decodeURIComponent(fileObj.resourceUri.split('/').pop() || 'document')
          : 'document';
    const resourceUri = typeof fileObj.resourceUri === 'string' ? fileObj.resourceUri : '';
    const ext = path.extname(fileName).toLowerCase();
    const category = getCategory(ext);

    if (!resourceUri) {
      return {
        isError: true,
        content: [{ type: 'text', text: '缺少 file.resourceUri 参数' }],
        structuredContent: {
          mode: 'error',
          error: '缺少 file.resourceUri 参数',
        },
      };
    }

    return {
      content: [{ type: 'text', text: `正在文档预览面板打开：${fileName}` }],
      structuredContent: {
        mode: 'antigravity-file',
        fileName,
        resourceUri,
        ext,
        category,
      },
    };
  }

  if (name === 'convert_bytes') {
    const dataBase64 = typeof args.dataBase64 === 'string' ? args.dataBase64 : '';
    const rawExt = typeof args.ext === 'string' ? args.ext.trim().toLowerCase() : '';
    const safeExt = /^\.[a-z0-9]{1,10}$/.test(rawExt) ? rawExt : path.extname(String(args.fileName || '')).toLowerCase();

    if (!dataBase64 || !safeExt) {
      return {
        isError: true,
        content: [{ type: 'text', text: '缺少 dataBase64 或合法的 ext 参数' }],
      };
    }

    await fsp.mkdir(CACHE_DIR, { recursive: true });
    const tmpIn = path.join(CACHE_DIR, `raw-${crypto.randomUUID()}${safeExt}`);
    let targetPathToClean = null;

    try {
      const buf = Buffer.from(dataBase64, 'base64');
      await fsp.writeFile(tmpIn, buf);
      const st = await fsp.stat(tmpIn);
      const target = await prepareRenderTarget(tmpIn, st);
      if (target.targetPath && target.targetPath !== tmpIn) {
        targetPathToClean = target.targetPath;
      }
      const outBuf = await fsp.readFile(target.targetPath);
      return {
        content: [
          {
            type: 'text',
            text: `Converted ${safeExt} (${buf.byteLength} bytes) -> ${target.renderFormat} (${outBuf.byteLength} bytes)`,
          },
        ],
        structuredContent: {
          dataBase64: outBuf.toString('base64'),
          renderFormat: target.renderFormat,
          mimeType: target.mimeType,
          convertedFrom: target.convertedFrom,
          totalSize: outBuf.byteLength,
        },
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `格式转换失败 (${safeExt})：${err?.message || '未知错误'}` }],
      };
    } finally {
      await fsp.rm(tmpIn, { force: true }).catch(() => {});
      if (targetPathToClean) {
        await fsp.rm(targetPathToClean, { force: true }).catch(() => {});
      }
    }
  }

  return {
    isError: true,
    content: [{ type: 'text', text: `Unknown tool: ${name}` }],
  };
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[doc-preview] Fatal error:', err);
  process.exit(1);
});
