import { formatBytes } from '../utils.js';

export async function renderImage({ uint8Array, mimeType, size, convertedFrom }, container, toolbar) {
  container.innerHTML = '';
  toolbar.innerHTML = '';

  const blob = new Blob([uint8Array], { type: mimeType || 'image/png' });
  const url = URL.createObjectURL(blob);

  const stage = document.createElement('div');
  stage.className = 'image-stage';
  container.appendChild(stage);

  const img = document.createElement('img');
  img.src = url;
  img.alt = 'Preview Image';
  stage.appendChild(img);

  let scale = 1;
  let fitScale = 1;
  let rotation = 0;
  let translateX = 0;
  let translateY = 0;
  let fitMode = true;

  const group = document.createElement('div');
  group.className = 'toolbar-group';

  const btnOut = document.createElement('button');
  btnOut.className = 'icon-btn compact';
  btnOut.textContent = '−';

  const zoomLabel = document.createElement('span');
  zoomLabel.className = 'toolbar-label';
  zoomLabel.textContent = '100%';

  const btnIn = document.createElement('button');
  btnIn.className = 'icon-btn compact';
  btnIn.textContent = '+';

  const btnFit = document.createElement('button');
  btnFit.className = 'icon-btn compact active';
  btnFit.textContent = '适应';

  const btnActual = document.createElement('button');
  btnActual.className = 'icon-btn compact';
  btnActual.textContent = '1:1';

  const btnRotate = document.createElement('button');
  btnRotate.className = 'icon-btn compact';
  btnRotate.textContent = '↻ 90°';

  const btnChecker = document.createElement('button');
  btnChecker.className = 'icon-btn compact';
  btnChecker.textContent = '棋盘格';

  const metaLabel = document.createElement('span');
  metaLabel.className = 'toolbar-label';
  metaLabel.textContent = formatBytes(size ?? uint8Array.byteLength);

  group.append(btnOut, zoomLabel, btnIn, btnFit, btnActual, btnRotate, btnChecker, metaLabel);
  toolbar.appendChild(group);

  function computeFitScale() {
    if (!img.naturalWidth || !img.naturalHeight) return 1;
    const rotated = rotation % 180 !== 0;
    const w = rotated ? img.naturalHeight : img.naturalWidth;
    const h = rotated ? img.naturalWidth : img.naturalHeight;
    const availW = Math.max(120, stage.clientWidth - 24);
    const availH = Math.max(120, stage.clientHeight - 24);
    return Math.min(1, availW / w, availH / h);
  }

  function applyTransform() {
    if (fitMode) {
      fitScale = computeFitScale();
      scale = fitScale;
    }
    btnFit.classList.toggle('active', fitMode);
    btnActual.classList.toggle('active', !fitMode && Math.abs(scale - 1) < 0.01);
    zoomLabel.textContent = `${Math.round(scale * 100)}%`;
    img.style.transform = `translate(${translateX}px, ${translateY}px) rotate(${rotation}deg) scale(${scale})`;
  }

  img.addEventListener('load', () => {
    const convText = convertedFrom ? ` (${convertedFrom}→PNG)` : '';
    metaLabel.textContent = `${img.naturalWidth}×${img.naturalHeight} · ${formatBytes(size ?? uint8Array.byteLength)}${convText}`;
    applyTransform();
  });

  btnOut.addEventListener('click', () => {
    fitMode = false;
    scale = Math.max(0.25, Math.round((scale / 1.25) * 100) / 100);
    applyTransform();
  });

  btnIn.addEventListener('click', () => {
    fitMode = false;
    scale = Math.min(5.0, Math.round((scale * 1.25) * 100) / 100);
    applyTransform();
  });

  btnFit.addEventListener('click', () => {
    fitMode = true;
    translateX = 0;
    translateY = 0;
    applyTransform();
  });

  btnActual.addEventListener('click', () => {
    fitMode = false;
    scale = 1;
    translateX = 0;
    translateY = 0;
    applyTransform();
  });

  btnRotate.addEventListener('click', () => {
    rotation = (rotation + 90) % 360;
    applyTransform();
  });

  btnChecker.addEventListener('click', () => {
    const active = stage.classList.toggle('checkerboard');
    btnChecker.classList.toggle('active', active);
  });

  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      fitMode = false;
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      scale = Math.max(0.25, Math.min(5.0, scale * factor));
      applyTransform();
    },
    { passive: false }
  );

  let dragging = false;
  let startX = 0;
  let startY = 0;

  stage.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    startX = e.clientX - translateX;
    startY = e.clientY - translateY;
    stage.classList.add('dragging');
  });

  function onMouseMove(e) {
    if (!dragging) return;
    translateX = e.clientX - startX;
    translateY = e.clientY - startY;
    applyTransform();
  }

  function onMouseUp() {
    if (!dragging) return;
    dragging = false;
    stage.classList.remove('dragging');
  }

  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);

  const ro = new ResizeObserver(() => {
    if (fitMode) applyTransform();
  });
  ro.observe(stage);

  return () => {
    ro.disconnect();
    window.removeEventListener('mousemove', onMouseMove);
    window.removeEventListener('mouseup', onMouseUp);
    URL.revokeObjectURL(url);
  };
}
