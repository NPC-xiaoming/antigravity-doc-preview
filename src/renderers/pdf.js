import * as pdfjsLib from 'pdfjs-dist';
import * as pdfjsWorker from 'pdfjs-dist/build/pdf.worker.mjs';
import { escapeHtml } from '../utils.js';

globalThis.pdfjsWorker = pdfjsWorker;

export async function renderPdf({ uint8Array }, container, toolbar) {
  container.innerHTML = '';
  toolbar.innerHTML = '';

  let pdfDoc;
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: uint8Array.slice(),
      useWorkerFetch: false,
      isEvalSupported: false,
    });
    pdfDoc = await loadingTask.promise;
  } catch (err) {
    container.innerHTML = `<div class="error-box">无法解析 PDF 文件：${escapeHtml(err?.message || '未知错误')}</div>`;
    return () => {};
  }

  const numPages = pdfDoc.numPages || 0;
  let zoomMode = 'fit';
  let currentScale = 1;
  let destroyed = false;

  const navGroup = document.createElement('div');
  navGroup.className = 'toolbar-group';

  const pageInput = document.createElement('input');
  pageInput.type = 'number';
  pageInput.min = '1';
  pageInput.max = String(numPages);
  pageInput.value = '1';
  pageInput.className = 'path-input';
  pageInput.style.width = '54px';
  pageInput.style.textAlign = 'center';

  const pageTotal = document.createElement('span');
  pageTotal.className = 'toolbar-label';
  pageTotal.textContent = `/ ${numPages} 页`;

  const btnOut = document.createElement('button');
  btnOut.className = 'icon-btn compact';
  btnOut.textContent = '−';

  const zoomLabel = document.createElement('span');
  zoomLabel.className = 'toolbar-label';
  zoomLabel.textContent = '适应';

  const btnIn = document.createElement('button');
  btnIn.className = 'icon-btn compact';
  btnIn.textContent = '+';

  const btnFit = document.createElement('button');
  btnFit.className = 'icon-btn compact active';
  btnFit.textContent = '适应宽度';

  navGroup.append(pageInput, pageTotal, btnOut, zoomLabel, btnIn, btnFit);
  toolbar.appendChild(navGroup);

  const stage = document.createElement('div');
  stage.className = 'pdf-stage';
  container.appendChild(stage);

  const pageBoxes = [];
  const pageStates = new Map();

  const firstPage = await pdfDoc.getPage(1);
  const firstViewport = firstPage.getViewport({ scale: 1 });

  function getTargetScale(pageViewportWidth) {
    if (zoomMode === 'fit') {
      const avail = Math.max(240, stage.clientWidth - 28);
      return Math.max(0.4, Math.min(2.2, avail / pageViewportWidth));
    }
    return zoomMode;
  }

  for (let p = 1; p <= numPages; p++) {
    const box = document.createElement('div');
    box.className = 'pdf-page-box';
    box.dataset.page = String(p);

    const tag = document.createElement('div');
    tag.className = 'pdf-page-tag';
    tag.textContent = `${p} / ${numPages}`;
    box.appendChild(tag);

    stage.appendChild(box);
    pageBoxes.push(box);
  }

  async function sizeAllBoxes() {
    currentScale = getTargetScale(firstViewport.width);
    zoomLabel.textContent = `${Math.round(currentScale * 100)}%`;
    btnFit.classList.toggle('active', zoomMode === 'fit');

    for (let i = 0; i < pageBoxes.length; i++) {
      const box = pageBoxes[i];
      box.style.width = `${Math.round(firstViewport.width * currentScale)}px`;
      box.style.height = `${Math.round(firstViewport.height * currentScale)}px`;
    }
  }

  async function renderPage(pageNum) {
    if (destroyed) return;
    const box = pageBoxes[pageNum - 1];
    if (!box) return;
    const state = pageStates.get(pageNum) || { renderedScale: 0, rendering: false };
    if (state.rendering || Math.abs(state.renderedScale - currentScale) < 0.01) return;

    state.rendering = true;
    pageStates.set(pageNum, state);

    try {
      const page = await pdfDoc.getPage(pageNum);
      if (destroyed) return;
      const scale = getTargetScale(page.getViewport({ scale: 1 }).width);
      const viewport = page.getViewport({ scale });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      box.style.width = `${Math.round(viewport.width)}px`;
      box.style.height = `${Math.round(viewport.height)}px`;

      let canvas = box.querySelector('canvas');
      if (!canvas) {
        canvas = document.createElement('canvas');
        box.prepend(canvas);
      }
      canvas.width = Math.floor(viewport.width * dpr);
      canvas.height = Math.floor(viewport.height * dpr);
      canvas.style.width = `${Math.round(viewport.width)}px`;
      canvas.style.height = `${Math.round(viewport.height)}px`;

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      await page.render({ canvasContext: ctx, viewport }).promise;
      state.renderedScale = scale;
    } finally {
      state.rendering = false;
      pageStates.set(pageNum, state);
    }
  }

  await sizeAllBoxes();

  const visiblePages = new Set();
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const p = Number(entry.target.dataset.page);
        if (entry.isIntersecting) {
          visiblePages.add(p);
          renderPage(p).catch(() => {});
        } else {
          visiblePages.delete(p);
        }
      }
      if (visiblePages.size > 0) {
        const minVisible = Math.min(...visiblePages);
        if (document.activeElement !== pageInput) {
          pageInput.value = String(minVisible);
        }
      }
    },
    { root: container, rootMargin: '200px 0px' }
  );

  pageBoxes.forEach((box) => io.observe(box));

  async function refreshZoom() {
    pageStates.clear();
    await sizeAllBoxes();
    for (const p of visiblePages) {
      renderPage(p).catch(() => {});
    }
  }

  btnOut.addEventListener('click', () => {
    const base = zoomMode === 'fit' ? currentScale : zoomMode;
    zoomMode = Math.max(0.5, Math.round((base - 0.2) * 100) / 100);
    refreshZoom();
  });

  btnIn.addEventListener('click', () => {
    const base = zoomMode === 'fit' ? currentScale : zoomMode;
    zoomMode = Math.min(2.5, Math.round((base + 0.2) * 100) / 100);
    refreshZoom();
  });

  btnFit.addEventListener('click', () => {
    zoomMode = 'fit';
    refreshZoom();
  });

  pageInput.addEventListener('change', () => {
    const target = Math.max(1, Math.min(numPages, Number(pageInput.value) || 1));
    pageInput.value = String(target);
    pageBoxes[target - 1]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  let resizeTimer = null;
  const ro = new ResizeObserver(() => {
    if (zoomMode !== 'fit') return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      refreshZoom();
    }, 180);
  });
  ro.observe(stage);

  return () => {
    destroyed = true;
    clearTimeout(resizeTimer);
    io.disconnect();
    ro.disconnect();
    pdfDoc.destroy().catch(() => {});
  };
}
