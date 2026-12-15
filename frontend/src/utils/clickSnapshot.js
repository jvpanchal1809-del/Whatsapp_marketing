/**
 * Captures a lightweight native <canvas> .webp visual snapshot of the interactive UI window
 * with an annotated target pin at the exact button/click coordinates (zero external libraries).
 */
export function captureElementClickSnapshot(containerEl, clickEvent, clickedLabel = '') {
  try {
    if (typeof document === 'undefined' || !containerEl) return '';
    const containerRect = containerEl.getBoundingClientRect();
    if (!containerRect.width || !containerRect.height) return '';

    const targetEl = clickEvent?.currentTarget || clickEvent?.target || null;
    const targetRect = targetEl && targetEl.getBoundingClientRect ? targetEl.getBoundingClientRect() : null;

    // Batch all DOM reads before creating/drawing on canvas
    const bubbleEls = Array.from(containerEl.querySelectorAll('.gita-msg-bubble, .gita-option-chip'));
    const items = bubbleEls.slice(-10).map((el) => ({
      rect: el.getBoundingClientRect(),
      isOption: el.classList.contains('gita-option-chip'),
      isUser: Boolean(el.closest('.gita-msg-row.user')),
      text: (el.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 56),
    }));

    const outW = 420;
    const scale = outW / containerRect.width;
    const outH = Math.min(620, Math.max(260, Math.round(containerRect.height * scale)));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // Background & card frame
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, outW, outH);

    // Header bar
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, outW, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 13px sans-serif';
    ctx.fillText('Gyanvi • Interactive Chat Snapshot', 14, 27);

    // Draw visible bubbles & chips
    for (const item of items) {
      const x = Math.max(8, Math.round((item.rect.left - containerRect.left) * scale));
      const y = Math.round((item.rect.top - containerRect.top) * scale);
      const w = Math.max(40, Math.min(outW - x - 8, Math.round(item.rect.width * scale)));
      const h = Math.max(22, Math.round(item.rect.height * scale));
      if (y + h < 46 || y > outH) continue;

      ctx.fillStyle = item.isOption ? '#eff6ff' : item.isUser ? '#0f172a' : '#ffffff';
      ctx.strokeStyle = item.isOption ? '#93c5fd' : '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 8);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = item.isUser ? '#ffffff' : '#1e293b';
      ctx.font = '11px sans-serif';
      ctx.fillText(item.text, x + 8, y + Math.min(h - 7, 15));
    }

    // Highlight clicked button rect + exact crosshair pin
    if (targetRect && targetRect.width && targetRect.height) {
      const tx = Math.round((targetRect.left - containerRect.left) * scale);
      const ty = Math.round((targetRect.top - containerRect.top) * scale);
      const tw = Math.round(targetRect.width * scale);
      const th = Math.round(targetRect.height * scale);

      ctx.strokeStyle = '#ef4444';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(tx - 2, ty - 2, tw + 4, th + 4, 8);
      ctx.stroke();
    }

    const rawClickX = clickEvent?.clientX ? clickEvent.clientX - containerRect.left : containerRect.width / 2;
    const rawClickY = clickEvent?.clientY ? clickEvent.clientY - containerRect.top : containerRect.height / 2;
    const px = Math.min(outW - 14, Math.max(14, Math.round(rawClickX * scale)));
    const py = Math.min(outH - 14, Math.max(50, Math.round(rawClickY * scale)));

    ctx.fillStyle = 'rgba(239, 68, 68, 0.22)';
    ctx.beginPath();
    ctx.arc(px, py, 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.arc(px, py, 6, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#dc2626';
    ctx.font = 'bold 10px sans-serif';
    const badge = clickedLabel ? `CLICKED: ${clickedLabel.slice(0, 26)}` : 'CLICKED';
    ctx.fillText(badge, Math.min(outW - 165, Math.max(8, px - 28)), Math.max(58, py - 18));

    return canvas.toDataURL('image/webp', 0.65);
  } catch {
    return '';
  }
}
