// The print stylesheet targets the open document, so repeated prints and
// asynchronous WebView2 print dialogs never depend on a cleanup timer.
export function printCurrentModalDocument(): void {
  if (document.querySelector('[role="dialog"][data-state="open"] .printable-document')) {
    window.print();
  }
}
