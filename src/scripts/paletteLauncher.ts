/**
 * Opens the ⌘K palette. The list of commands and pages is the heavy part and few visitors open it,
 * so it is downloaded the first time someone does. The box opens at once and takes typing; the
 * results follow for whatever has been typed by then.
 */
const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

const parts = () => ({
  dialog: document.getElementById('command-palette-dialog') as HTMLDialogElement | null,
  input: document.getElementById('command-palette-input') as HTMLInputElement | null,
});

async function open(): Promise<void> {
  const { dialog, input } = parts();
  if (!dialog || !input || dialog.open) return;
  input.value = '';
  dialog.showModal();
  input.setAttribute('aria-expanded', 'true');
  document.body.style.overflow = 'hidden';
  input.focus();
  // However it closes: Escape, the button, the backdrop or a chosen result.
  dialog.addEventListener(
    'close',
    () => {
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
      document.body.style.overflow = '';
    },
    { once: true }
  );
  try {
    const { fillCommandPalette } = await import('./commandPalette');
    fillCommandPalette();
  } catch {
    // The list could not be downloaded. An empty box that answers nothing is worse than none.
    dialog.close();
  }
}

function onKeyDown(event: KeyboardEvent): void {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    const { dialog } = parts();
    if (dialog?.open) dialog.close();
    else void open();
  } else if (event.key === '/' && !isTyping(event.target)) {
    event.preventDefault();
    void open();
  }
}

/** Installed once: the header outlives a navigation, so its button must not collect listeners. */
export function installPaletteLauncher(): void {
  window.addEventListener('keydown', onKeyDown);
  // Capture phase: the search control is a link to /search/, and the view-transition router also
  // listens for clicks on the document. Preventing the default afterwards is too late — it has
  // already started swapping the page out from under the open dialog.
  document.addEventListener(
    'click',
    (event) => {
      if (!(event.target as Element | null)?.closest('[data-open-command-palette]')) return;
      event.preventDefault();
      void open();
    },
    { capture: true }
  );
}
