import { init as initPptx } from 'pptx-preview';
import JSZip from 'jszip';
import { escapeHtml } from '../utils.js';

async function extractSpeakerNotes(arrayBuffer) {
  const notesBySlide = new Map();
  try {
    const zip = await JSZip.loadAsync(arrayBuffer);
    const noteFiles = Object.keys(zip.files)
      .filter((p) => /^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(p))
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

    const parser = new DOMParser();
    for (const fileName of noteFiles) {
      const m = fileName.match(/notesSlide(\d+)\.xml/i);
      const slideIdx = m ? Number(m[1]) - 1 : -1;
      if (slideIdx < 0) continue;
      const xmlText = await zip.files[fileName].async('text');
      const doc = parser.parseFromString(xmlText, 'application/xml');
      const texts = Array.from(doc.getElementsByTagName('a:t'))
        .map((n) => n.textContent || '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (texts && !/^\d+$/.test(texts)) {
        notesBySlide.set(slideIdx, texts);
      }
    }
  } catch {
    // Ignore speaker note parsing errors
  }
  return notesBySlide;
}

export async function renderPpt({ uint8Array, renderFormat, fileName }, container, toolbar) {
  container.innerHTML = '';
  toolbar.innerHTML = '';

  const stage = document.createElement('div');
  stage.className = 'ppt-stage';
  container.appendChild(stage);

  if (renderFormat === 'ppt-legacy-thumb') {
    const banner = document.createElement('div');
    banner.className = 'info-banner';
    banner.textContent = `旧版二进制 .ppt 格式仅支持首页缩略图预览 (${fileName})。如需完整逐页翻页与演讲者备注，建议在 PowerPoint / WPS 中另存为 .pptx。`;
    stage.appendChild(banner);

    const blob = new Blob([uint8Array], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    const img = document.createElement('img');
    img.src = url;
    img.style.maxWidth = '100%';
    img.style.borderRadius = '6px';
    img.style.boxShadow = '0 4px 20px rgba(0,0,0,0.18)';
    stage.appendChild(img);
    return () => URL.revokeObjectURL(url);
  }

  const arrayBuffer = uint8Array.buffer.slice(
    uint8Array.byteOffset,
    uint8Array.byteOffset + uint8Array.byteLength
  );

  const notesBySlide = await extractSpeakerNotes(arrayBuffer);

  let mode = 'slide';
  let currentIndex = 0;
  let previewer = null;

  const navGroup = document.createElement('div');
  navGroup.className = 'toolbar-group';

  const btnPrev = document.createElement('button');
  btnPrev.className = 'icon-btn compact';
  btnPrev.textContent = '‹ 上一页';

  const slideLabel = document.createElement('span');
  slideLabel.className = 'toolbar-label';
  slideLabel.textContent = '1 / 1';

  const btnNext = document.createElement('button');
  btnNext.className = 'icon-btn compact';
  btnNext.textContent = '下一页 ›';

  const btnMode = document.createElement('button');
  btnMode.className = 'icon-btn compact';
  btnMode.textContent = '连续视图';

  navGroup.append(btnPrev, slideLabel, btnNext, btnMode);
  toolbar.appendChild(navGroup);

  const slideHost = document.createElement('div');
  slideHost.className = 'ppt-slide-host';
  stage.appendChild(slideHost);

  const notesBox = document.createElement('div');
  notesBox.className = 'ppt-notes-box hidden';
  stage.appendChild(notesBox);

  function calcSlideDimensions() {
    const availW = Math.max(280, Math.min(960, stage.clientWidth - 28));
    const availH = Math.round((availW * 9) / 16);
    return { width: availW, height: availH };
  }

  function updateNotesAndLabel() {
    const total = previewer ? previewer.slideCount || 1 : 1;
    if (mode === 'slide') {
      slideLabel.textContent = `${currentIndex + 1} / ${total}`;
      btnPrev.disabled = currentIndex <= 0;
      btnNext.disabled = currentIndex >= total - 1;
      const note = notesBySlide.get(currentIndex);
      if (note) {
        notesBox.innerHTML = `<strong>演讲者备注：</strong>${escapeHtml(note)}`;
        notesBox.classList.remove('hidden');
      } else {
        notesBox.classList.add('hidden');
      }
    } else {
      slideLabel.textContent = `共 ${total} 页`;
      btnPrev.disabled = true;
      btnNext.disabled = true;
      notesBox.classList.add('hidden');
    }
  }

  async function mountPreviewer() {
    if (previewer && typeof previewer.destroy === 'function') {
      try {
        previewer.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
    slideHost.innerHTML = '';
    const dims = calcSlideDimensions();
    previewer = initPptx(slideHost, {
      width: dims.width,
      height: dims.height,
      mode,
    });
    if (mode === 'slide') {
      await previewer.load(arrayBuffer);
      const total = previewer.slideCount || 1;
      currentIndex = Math.max(0, Math.min(currentIndex, total - 1));
      previewer.renderSingleSlide(currentIndex);
    } else {
      await previewer.preview(arrayBuffer);
    }
    updateNotesAndLabel();
  }

  try {
    await mountPreviewer();
  } catch (err) {
    stage.innerHTML = `<div class="error-box">无法解析 PPTX 文件：${escapeHtml(err?.message || '未知错误')}</div>`;
    return () => {};
  }

  btnPrev.addEventListener('click', () => {
    if (!previewer || mode !== 'slide' || currentIndex <= 0) return;
    currentIndex--;
    previewer.renderSingleSlide(currentIndex);
    updateNotesAndLabel();
  });

  btnNext.addEventListener('click', () => {
    if (!previewer || mode !== 'slide' || currentIndex >= (previewer.slideCount || 1) - 1) return;
    currentIndex++;
    previewer.renderSingleSlide(currentIndex);
    updateNotesAndLabel();
  });

  btnMode.addEventListener('click', async () => {
    mode = mode === 'slide' ? 'list' : 'slide';
    btnMode.textContent = mode === 'slide' ? '连续视图' : '单页视图';
    btnMode.classList.toggle('active', mode === 'list');
    await mountPreviewer();
  });

  function onKeyDown(e) {
    if (mode !== 'slide') return;
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (e.key === 'ArrowLeft') {
      btnPrev.click();
    } else if (e.key === 'ArrowRight') {
      btnNext.click();
    }
  }
  window.addEventListener('keydown', onKeyDown);

  let resizeTimer = null;
  const ro = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      mountPreviewer().catch(() => {});
    }, 180);
  });
  ro.observe(stage);

  return () => {
    clearTimeout(resizeTimer);
    ro.disconnect();
    window.removeEventListener('keydown', onKeyDown);
    if (previewer && typeof previewer.destroy === 'function') {
      try {
        previewer.destroy();
      } catch {
        // Ignore
      }
    }
  };
}
