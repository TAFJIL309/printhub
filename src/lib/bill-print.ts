'use client';

export type CleanPrintFormat = 'a4' | 'a5' | 'thermal_80' | 'thermal_58';

function getPageRule(format: CleanPrintFormat): string {
  switch (format) {
    case 'thermal_58':
      return '@page { size: 58mm auto; margin: 2mm; }';
    case 'thermal_80':
      return '@page { size: 80mm auto; margin: 3mm; }';
    case 'a5':
      return '@page { size: A5 portrait; margin: 6mm; }';
    case 'a4':
    default:
      return '@page { size: A4 portrait; margin: 8mm; }';
  }
}

/**
 * Prints ONLY the passed bill/sheet DOM element inside a pure-white isolated iframe
 * (zero dark-mode background bleed, zero sidebars, zero buttons/chrome).
 */
export async function printElementCleanly(
  element: HTMLElement | null,
  options?: { title?: string; format?: CleanPrintFormat }
): Promise<void> {
  if (!element || typeof document === 'undefined') {
    if (typeof window !== 'undefined') window.print();
    return;
  }

  const format: CleanPrintFormat = options?.format || 'a4';
  const title = options?.title || 'PRINT HUB Bill';
  const clone = element.cloneNode(true) as HTMLElement;

  // Preserve rendered bitmap of any <canvas> elements
  const srcCanvases = element.querySelectorAll('canvas');
  const dstCanvases = clone.querySelectorAll('canvas');
  srcCanvases.forEach((srcCanvas, idx) => {
    const dst = dstCanvases[idx];
    if (!dst || !dst.parentNode) return;
    try {
      const img = document.createElement('img');
      img.src = srcCanvas.toDataURL('image/png');
      img.style.width = `${srcCanvas.clientWidth || srcCanvas.width}px`;
      img.style.height = `${srcCanvas.clientHeight || srcCanvas.height}px`;
      dst.parentNode.replaceChild(img, dst);
    } catch {
      // ignore tainted canvas
    }
  });

  // Remove any UI-only elements accidentally nested inside the printable area
  clone.querySelectorAll('.no-print').forEach((node) => node.remove());

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '1px';
  iframe.style.height = '1px';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const cleanup = () => {
    try {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    } catch {
      // ignore
    }
  };

  try {
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    const win = iframe.contentWindow;
    if (!doc || !win) {
      cleanup();
      window.print();
      return;
    }

    const headNodes: string[] = [];
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((node) => {
      headNodes.push(node.outerHTML);
    });

    const widthOverride =
      format === 'thermal_58'
        ? 'width: 54mm !important; max-width: 54mm !important;'
        : format === 'thermal_80'
        ? 'width: 74mm !important; max-width: 74mm !important;'
        : 'width: 100% !important; max-width: 100% !important;';

    doc.open();
    doc.write(`<!DOCTYPE html>
<html lang="en" class="light" style="color-scheme: light; background: #FFFFFF !important;">
<head>
  <meta charset="utf-8" />
  <title>${title.replace(/[<>&"]/g, '')}</title>
  ${headNodes.join('\n  ')}
  <style>
    ${getPageRule(format)}
    html, body {
      background: #FFFFFF !important;
      background-color: #FFFFFF !important;
      background-image: none !important;
      color: #0F172A !important;
      margin: 0 !important;
      padding: 0 !important;
      width: 100% !important;
      height: auto !important;
      min-height: 0 !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    .print-sheet-host {
      background: #FFFFFF !important;
      margin: 0 auto !important;
      padding: 0 !important;
      width: 100% !important;
      display: flex;
      justify-content: center;
      align-items: flex-start;
    }
    .print-only-area {
      box-shadow: none !important;
      border-radius: 0 !important;
      margin: 0 auto !important;
      ${widthOverride}
      background-color: #FFFFFF !important;
    }
    .no-print { display: none !important; }
  </style>
</head>
<body style="background:#FFFFFF !important; margin:0 !important; padding:0 !important;">
  <div class="print-sheet-host"></div>
</body>
</html>`);
    doc.close();

    const host = doc.querySelector('.print-sheet-host');
    if (host) {
      host.appendChild(doc.importNode(clone, true));
    }

    // Wait briefly for stylesheets + images (logo, signature, stamp, QR)
    await new Promise((resolve) => setTimeout(resolve, 180));
    const imgs = Array.from(doc.querySelectorAll('img'));
    await Promise.all(
      imgs.map(
        (img) =>
          img.complete
            ? Promise.resolve()
            : new Promise<void>((res) => {
                img.addEventListener('load', () => res(), { once: true });
                img.addEventListener('error', () => res(), { once: true });
                setTimeout(res, 1500);
              })
      )
    );

    const onAfterPrint = () => cleanup();
    win.addEventListener('afterprint', onAfterPrint, { once: true });
    win.focus();
    win.print();
    setTimeout(cleanup, 30000);
  } catch {
    cleanup();
    window.print();
  }
}
