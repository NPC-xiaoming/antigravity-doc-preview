import * as XLSX from 'xlsx';
import { escapeHtml } from '../utils.js';

const PAGE_SIZE = 300;

function colIndexToLetter(index) {
  let n = index;
  let str = '';
  while (n >= 0) {
    str = String.fromCharCode((n % 26) + 65) + str;
    n = Math.floor(n / 26) - 1;
  }
  return str;
}

export async function renderExcel({ uint8Array, ext }, container, toolbar) {
  container.innerHTML = '';
  toolbar.innerHTML = '';

  let workbook;
  try {
    if (ext === '.csv' || ext === '.tsv') {
      const text = new TextDecoder('utf-8').decode(uint8Array);
      workbook = XLSX.read(text, { type: 'string', FS: ext === '.tsv' ? '\t' : ',' });
    } else {
      workbook = XLSX.read(uint8Array, { type: 'array', cellDates: true });
    }
  } catch (err) {
    container.innerHTML = `<div class="error-box">无法解析表格文件：${escapeHtml(err?.message || '未知错误')}</div>`;
    return () => {};
  }

  const sheetNames = workbook.SheetNames || [];
  if (sheetNames.length === 0) {
    container.innerHTML = '<div class="error-box">工作簿中没有工作表。</div>';
    return () => {};
  }

  let activeSheetIdx = 0;
  let visibleRowLimit = PAGE_SIZE;
  let searchQuery = '';

  const shell = document.createElement('div');
  shell.className = 'excel-shell';
  container.appendChild(shell);

  const searchBar = document.createElement('div');
  searchBar.className = 'excel-searchbar';

  const searchInput = document.createElement('input');
  searchInput.className = 'search-input';
  searchInput.type = 'search';
  searchInput.placeholder = '在当前工作表搜索内容...';

  const dimLabel = document.createElement('span');
  dimLabel.className = 'toolbar-label';

  searchBar.append(searchInput, dimLabel);

  const gridWrap = document.createElement('div');
  gridWrap.className = 'excel-grid-wrap';

  const footer = document.createElement('div');
  footer.className = 'excel-footer';

  const tabsWrap = document.createElement('div');
  tabsWrap.className = 'sheet-tabs';

  const loadMoreBtn = document.createElement('button');
  loadMoreBtn.className = 'icon-btn compact hidden';
  loadMoreBtn.textContent = '加载更多行';

  footer.append(tabsWrap, loadMoreBtn);
  shell.append(searchBar, gridWrap, footer);

  function renderCurrentSheet() {
    const sheetName = sheetNames[activeSheetIdx];
    const sheet = workbook.Sheets[sheetName];
    if (!sheet || !sheet['!ref']) {
      gridWrap.innerHTML = '<div style="padding:20px;color:var(--text-secondary);">此工作表为空</div>';
      dimLabel.textContent = '0 行 × 0 列';
      loadMoreBtn.classList.add('hidden');
      return;
    }

    const range = XLSX.utils.decode_range(sheet['!ref']);
    const totalRows = range.e.r - range.s.r + 1;
    const totalCols = Math.min(range.e.c - range.s.c + 1, 100);
    dimLabel.textContent = `${totalRows} 行 × ${range.e.c - range.s.c + 1} 列`;

    const merges = Array.isArray(sheet['!merges']) ? sheet['!merges'] : [];
    const mergeStart = new Map();
    const mergeCovered = new Set();

    for (const m of merges) {
      mergeStart.set(`${m.s.r},${m.s.c}`, {
        rowspan: m.e.r - m.s.r + 1,
        colspan: m.e.c - m.s.c + 1,
      });
      for (let r = m.s.r; r <= m.e.r; r++) {
        for (let c = m.s.c; c <= m.e.c; c++) {
          if (r !== m.s.r || c !== m.s.c) {
            mergeCovered.add(`${r},${c}`);
          }
        }
      }
    }

    const queryLower = searchQuery.trim().toLowerCase();
    const maxRow = queryLower ? range.e.r : Math.min(range.e.r, range.s.r + visibleRowLimit - 1);

    const table = document.createElement('table');
    table.className = 'excel-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    const corner = document.createElement('th');
    corner.className = 'corner-cell';
    corner.textContent = '#';
    headRow.appendChild(corner);

    for (let c = range.s.c; c < range.s.c + totalCols; c++) {
      const th = document.createElement('th');
      th.textContent = colIndexToLetter(c);
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);
    table.appendChild(thead);

    const tbody = document.createElement('tbody');
    let renderedRows = 0;

    for (let r = range.s.r; r <= maxRow; r++) {
      const rowCells = [];
      let rowHasMatch = !queryLower;

      for (let c = range.s.c; c < range.s.c + totalCols; c++) {
        const key = `${r},${c}`;
        if (mergeCovered.has(key)) continue;
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = sheet[addr];
        let text = '';
        let isNum = false;
        if (cell) {
          text = cell.w != null ? String(cell.w) : XLSX.utils.format_cell(cell);
          isNum = cell.t === 'n';
        }
        const matched = queryLower && text.toLowerCase().includes(queryLower);
        if (matched) rowHasMatch = true;
        rowCells.push({ key, text, isNum, matched, merge: mergeStart.get(key) });
      }

      if (!rowHasMatch) continue;
      if (queryLower && renderedRows >= PAGE_SIZE) break;

      const tr = document.createElement('tr');
      const rNum = document.createElement('td');
      rNum.className = 'row-num';
      rNum.textContent = String(r + 1);
      tr.appendChild(rNum);

      for (const item of rowCells) {
        const td = document.createElement('td');
        if (item.isNum) td.classList.add('num-cell');
        if (item.matched) td.classList.add('match-cell');
        if (item.merge) {
          if (item.merge.rowspan > 1) td.rowSpan = item.merge.rowspan;
          if (item.merge.colspan > 1) td.colSpan = item.merge.colspan;
        }
        td.textContent = item.text;
        td.title = item.text;
        tr.appendChild(td);
      }

      tbody.appendChild(tr);
      renderedRows++;
    }

    table.appendChild(tbody);
    gridWrap.innerHTML = '';
    gridWrap.appendChild(table);

    if (!queryLower && maxRow < range.e.r) {
      const remaining = range.e.r - maxRow;
      loadMoreBtn.textContent = `加载更多行 (剩余 ${remaining} 行)`;
      loadMoreBtn.classList.remove('hidden');
    } else {
      loadMoreBtn.classList.add('hidden');
    }
  }

  function renderTabs() {
    tabsWrap.innerHTML = '';
    sheetNames.forEach((name, idx) => {
      const btn = document.createElement('button');
      btn.className = `sheet-tab${idx === activeSheetIdx ? ' active' : ''}`;
      btn.textContent = name;
      btn.addEventListener('click', () => {
        activeSheetIdx = idx;
        visibleRowLimit = PAGE_SIZE;
        renderTabs();
        renderCurrentSheet();
      });
      tabsWrap.appendChild(btn);
    });
  }

  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderCurrentSheet();
  });

  loadMoreBtn.addEventListener('click', () => {
    visibleRowLimit += PAGE_SIZE;
    renderCurrentSheet();
  });

  renderTabs();
  renderCurrentSheet();

  return () => {};
}
