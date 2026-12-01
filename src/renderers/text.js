import { marked } from 'marked';
import { escapeHtml, sanitizeHtmlFragment } from '../utils.js';

export async function renderText({ uint8Array, renderFormat, ext }, container, toolbar) {
  container.innerHTML = '';
  toolbar.innerHTML = '';

  const rawText = new TextDecoder('utf-8').decode(uint8Array);
  let displayText = rawText;

  if (ext === '.json') {
    try {
      displayText = JSON.stringify(JSON.parse(rawText), null, 2);
    } catch {
      // Keep raw text if invalid JSON
    }
  }

  let showSource = renderFormat !== 'markdown';

  const group = document.createElement('div');
  group.className = 'toolbar-group';

  let btnToggle = null;
  if (renderFormat === 'markdown') {
    btnToggle = document.createElement('button');
    btnToggle.className = 'icon-btn compact';
    btnToggle.textContent = '查看源码';
    group.appendChild(btnToggle);
  }

  const btnCopy = document.createElement('button');
  btnCopy.className = 'icon-btn compact';
  btnCopy.textContent = '复制内容';
  group.appendChild(btnCopy);
  toolbar.appendChild(group);

  function draw() {
    container.innerHTML = '';
    if (!showSource && renderFormat === 'markdown') {
      const stage = document.createElement('div');
      stage.className = 'markdown-stage';
      const body = document.createElement('article');
      body.className = 'markdown-body';
      const rendered = marked.parse(rawText, { gfm: true, breaks: true });
      body.innerHTML = sanitizeHtmlFragment(typeof rendered === 'string' ? rendered : '');
      stage.appendChild(body);
      container.appendChild(stage);
      if (btnToggle) btnToggle.textContent = '查看源码';
      return;
    }

    const stage = document.createElement('div');
    stage.className = 'text-stage';
    const table = document.createElement('table');
    table.className = 'code-table';
    const tbody = document.createElement('tbody');
    const lines = displayText.split(/\r?\n/);
    const maxLines = Math.min(lines.length, 10000);
    for (let i = 0; i < maxLines; i++) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td class="code-line-num">${i + 1}</td><td class="code-line-text">${escapeHtml(lines[i])}</td>`;
      tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    stage.appendChild(table);
    if (lines.length > maxLines) {
      const note = document.createElement('div');
      note.className = 'info-banner';
      note.textContent = `仅展示前 ${maxLines} 行（共 ${lines.length} 行）。`;
      stage.appendChild(note);
    }
    container.appendChild(stage);
    if (btnToggle) btnToggle.textContent = '渲染预览';
  }

  if (btnToggle) {
    btnToggle.addEventListener('click', () => {
      showSource = !showSource;
      draw();
    });
  }

  btnCopy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(displayText);
      btnCopy.textContent = '已复制 ✓';
      setTimeout(() => {
        btnCopy.textContent = '复制内容';
      }, 1500);
    } catch {
      btnCopy.textContent = '复制失败';
      setTimeout(() => {
        btnCopy.textContent = '复制内容';
      }, 1500);
    }
  });

  draw();
  return () => {};
}
