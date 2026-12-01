import { renderAsync } from 'docx-preview';
import mammoth from 'mammoth';
import { sanitizeHtmlFragment, escapeHtml } from '../utils.js';

export async function renderWord({ uint8Array, renderFormat, convertedFrom, fileName }, container, toolbar) {
  container.innerHTML = '';
  toolbar.innerHTML = '';

  const stage = document.createElement('div');
  stage.className = 'word-stage';
  container.appendChild(stage);

  if (convertedFrom) {
    const banner = document.createElement('div');
    banner.className = 'info-banner';
    banner.textContent = `已将 ${convertedFrom} 实时转换为可预览格式。`;
    stage.appendChild(banner);
  }

  if (renderFormat === 'html') {
    const htmlStr = new TextDecoder('utf-8').decode(uint8Array);
    const paper = document.createElement('div');
    paper.className = 'paper-doc';
    paper.innerHTML = sanitizeHtmlFragment(htmlStr);
    stage.appendChild(paper);
    return () => {};
  }

  let zoomMode = 'fit';
  let scale = 1;

  const group = document.createElement('div');
  group.className = 'toolbar-group';

  const btnOut = document.createElement('button');
  btnOut.className = 'icon-btn compact';
  btnOut.textContent = '−';
  btnOut.title = '缩小';

  const zoomLabel = document.createElement('span');
  zoomLabel.className = 'toolbar-label';
  zoomLabel.textContent = '适应';

  const btnIn = document.createElement('button');
  btnIn.className = 'icon-btn compact';
  btnIn.textContent = '+';
  btnIn.title = '放大';

  const btnFit = document.createElement('button');
  btnFit.className = 'icon-btn compact active';
  btnFit.textContent = '适应宽度';

  group.append(btnOut, zoomLabel, btnIn, btnFit);
  toolbar.appendChild(group);

  const scaleHost = document.createElement('div');
  scaleHost.className = 'word-scale-host';
  stage.appendChild(scaleHost);

  const docHost = document.createElement('div');
  scaleHost.appendChild(docHost);

  const arrayBuffer = uint8Array.buffer.slice(
    uint8Array.byteOffset,
    uint8Array.byteOffset + uint8Array.byteLength
  );

  let usedFallback = false;
  try {
    await renderAsync(arrayBuffer, docHost, null, {
      inWrapper: true,
      ignoreWidth: false,
      ignoreHeight: false,
      breakPages: true,
      useBase64URL: true,
      renderHeaders: true,
      renderFooters: true,
      renderFootnotes: true,
      renderEndnotes: true,
    });
  } catch (err) {
    usedFallback = true;
    try {
      const res = await mammoth.convertToHtml({ arrayBuffer });
      docHost.innerHTML = '';
      const banner = document.createElement('div');
      banner.className = 'info-banner';
      banner.textContent = `复杂排版回退至兼容模式渲染 (${fileName})`;
      const paper = document.createElement('div');
      paper.className = 'paper-doc';
      paper.innerHTML = sanitizeHtmlFragment(res.value || '<p>(空文档)</p>');
      docHost.append(banner, paper);
    } catch (fallbackErr) {
      docHost.innerHTML = `<div class="error-box">无法渲染 Word 文档：${escapeHtml(fallbackErr?.message || err?.message || '未知错误')}</div>`;
      return () => {};
    }
  }

  function applyScale() {
    if (usedFallback) {
      zoomLabel.textContent = `${Math.round(scale * 100)}%`;
      scaleHost.style.transform = zoomMode === 'fit' ? '' : `scale(${scale})`;
      scaleHost.style.width = '';
      scaleHost.style.height = '';
      return;
    }

    const firstPage = docHost.querySelector('section.docx');
    const naturalWidth = firstPage ? firstPage.offsetWidth : docHost.scrollWidth;
    if (!naturalWidth) return;

    if (zoomMode === 'fit') {
      const avail = Math.max(240, stage.clientWidth - 28);
      scale = Math.min(1.25, avail / naturalWidth);
      btnFit.classList.add('active');
      zoomLabel.textContent = `${Math.round(scale * 100)}%`;
    } else {
      scale = zoomMode;
      btnFit.classList.remove('active');
      zoomLabel.textContent = `${Math.round(scale * 100)}%`;
    }

    scaleHost.style.transform = `scale(${scale})`;
    const unscaledHeight = docHost.scrollHeight;
    scaleHost.style.width = `${naturalWidth}px`;
    scaleHost.style.height = `${Math.ceil(unscaledHeight * scale)}px`;
  }

  btnOut.addEventListener('click', () => {
    const base = zoomMode === 'fit' ? scale : zoomMode;
    zoomMode = Math.max(0.4, Math.round((base - 0.15) * 100) / 100);
    applyScale();
  });

  btnIn.addEventListener('click', () => {
    const base = zoomMode === 'fit' ? scale : zoomMode;
    zoomMode = Math.min(2.0, Math.round((base + 0.15) * 100) / 100);
    applyScale();
  });

  btnFit.addEventListener('click', () => {
    zoomMode = 'fit';
    applyScale();
  });

  const ro = new ResizeObserver(() => {
    if (zoomMode === 'fit') applyScale();
  });
  ro.observe(stage);
  requestAnimationFrame(applyScale);

  return () => {
    ro.disconnect();
  };
}
