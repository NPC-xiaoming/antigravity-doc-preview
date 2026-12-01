export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let val = bytes / 1024;
  let i = 0;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val.toFixed(val >= 10 ? 1 : 2)} ${units[i]}`;
}

export function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHtmlFragment(html) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');
  const blocked = doc.querySelectorAll('script, iframe, object, embed, base, meta, link[rel="import"]');
  blocked.forEach((el) => el.remove());

  const all = doc.body.querySelectorAll('*');
  for (const el of all) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = attr.value.trim().toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if ((name === 'href' || name === 'src' || name === 'xlink:href') && val.startsWith('javascript:')) {
        el.removeAttribute(attr.name);
      }
    }
  }
  return doc.body.innerHTML;
}

export function base64ToUint8Array(base64) {
  const bin = atob(base64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

export function categoryBadgeClass(category) {
  switch (category) {
    case 'word':
      return 'badge-word';
    case 'excel':
      return 'badge-excel';
    case 'ppt':
      return 'badge-ppt';
    case 'pdf':
      return 'badge-pdf';
    case 'image':
      return 'badge-image';
    case 'markdown':
      return 'badge-markdown';
    default:
      return 'badge-text';
  }
}

export function categoryIcon(category, isDir = false) {
  if (isDir) return '📁';
  switch (category) {
    case 'word':
      return '📘';
    case 'excel':
      return '📗';
    case 'ppt':
      return '📙';
    case 'pdf':
      return '📕';
    case 'image':
      return '🖼️';
    case 'markdown':
      return '📝';
    default:
      return '📄';
  }
}

export function inferFormatFromFileName(fileName) {
  const idx = fileName.lastIndexOf('.');
  const ext = idx >= 0 ? fileName.slice(idx).toLowerCase() : '';
  if (ext === '.docx') return { category: 'word', renderFormat: 'docx', ext, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  if (ext === '.doc' || ext === '.rtf') return { category: 'word', renderFormat: 'unsupported-local-legacy', ext, mimeType: 'application/msword' };
  if (['.xlsx', '.xls', '.xlsm', '.csv', '.tsv', '.ods'].includes(ext)) return { category: 'excel', renderFormat: 'excel', ext, mimeType: 'application/octet-stream' };
  if (ext === '.pptx') return { category: 'ppt', renderFormat: 'pptx', ext, mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' };
  if (ext === '.ppt') return { category: 'ppt', renderFormat: 'unsupported-local-legacy', ext, mimeType: 'application/vnd.ms-powerpoint' };
  if (ext === '.pdf') return { category: 'pdf', renderFormat: 'pdf', ext, mimeType: 'application/pdf' };
  const imgMimes = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
    '.bmp': 'image/bmp',
    '.ico': 'image/x-icon',
    '.avif': 'image/avif',
  };
  if (imgMimes[ext]) return { category: 'image', renderFormat: 'image', ext, mimeType: imgMimes[ext] };
  if (ext === '.md' || ext === '.markdown') return { category: 'markdown', renderFormat: 'markdown', ext, mimeType: 'text/markdown' };
  return { category: 'text', renderFormat: 'text', ext, mimeType: 'text/plain' };
}
