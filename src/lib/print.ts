/**
 * Triggers a clean A4 print / Save PDF of the active modal's `.printable-document`
 * element without blank pages caused by Radix Dialog portals or `h-screen` wrappers.
 */
export function printCurrentModalDocument(): void {
  document.body.classList.add('printing-document');

  const cleanup = () => {
    document.body.classList.remove('printing-document');
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup);

  // Allow CSS layout recalculation before opening native print dialog
  requestAnimationFrame(() => {
    setTimeout(() => {
      try {
        window.print();
      } finally {
        // Fallback cleanup in case WebView2 skips `afterprint`
        setTimeout(cleanup, 1200);
      }
    }, 80);
  });
}
