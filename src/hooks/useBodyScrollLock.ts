import { useEffect } from 'react';

let openModalCount = 0;

function lockBodyScroll() {
  if (typeof document === 'undefined') return;
  openModalCount += 1;
  document.documentElement.dataset.modalOpen = 'true';
}

function unlockBodyScroll() {
  if (typeof document === 'undefined') return;
  openModalCount = Math.max(0, openModalCount - 1);
  if (openModalCount === 0) {
    delete document.documentElement.dataset.modalOpen;
  }
}

/**
 * Locks background document scrolling while a modal dialog is open and
 * optionally binds the Escape key to close the dialog.
 */
export function useBodyScrollLock(active: boolean, onEscape?: () => void) {
  useEffect(() => {
    if (!active) return;
    lockBodyScroll();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && onEscape) {
        event.stopPropagation();
        onEscape();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      unlockBodyScroll();
    };
  }, [active, onEscape]);
}
