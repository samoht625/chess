/**
 * Keyboard shortcuts the iOS app adds to those the game and the review already have,
 * and the keys the shell catches itself, since WebKit may ignore a keyboard until the page is touched.
 */

const visible = (selector: string) =>
  [...document.querySelectorAll<HTMLButtonElement>(selector)].find((button) => !button.disabled && !button.closest('[inert]')) ?? null;

export const isInput = (target: EventTarget | null): target is HTMLInputElement => target instanceof HTMLInputElement;

/** The main action of the home screen or the result card. The review handles its own. */
function mainAction(): HTMLButtonElement | null {
  if (document.querySelector('dialog[open]')) return null;
  return visible('.setup .start') ?? visible('.game-over .review-button');
}

function toggleSettings() {
  (visible('.settings [aria-label="Close settings"]') ?? visible('[aria-label="Settings"]'))?.click();
}

export function listenForKeys(onTyping: (on: boolean) => void) {
  let tabbing = false;
  window.addEventListener('pointerdown', () => (tabbing = false), true);
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Tab') tabbing = true;
      if (event.metaKey && event.key === ',') {
        event.preventDefault();
        toggleSettings();
        return;
      }
      if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.altKey || isInput(event.target)) return;
      if (tabbing && event.target instanceof HTMLButtonElement) return;
      const main = mainAction();
      if (!main) return;
      event.preventDefault();
      if (!event.repeat) main.click();
    },
    true,
  );

  let typing = false;
  const check = () => {
    const now = isInput(document.activeElement);
    if (now === typing) return;
    typing = now;
    onTyping(now);
  };
  document.addEventListener('focusin', check);
  document.addEventListener('focusout', () => setTimeout(check));
  // A field removed while focused sends no event in every browser.
  new MutationObserver(() => typing && check()).observe(document.body, { childList: true, subtree: true });

  /** Replays a key from the shell as if the page had received it. */
  return (key: string, command: boolean) => {
    const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
    const init = { key, metaKey: command, bubbles: true, cancelable: true };
    const handled = !target.dispatchEvent(new KeyboardEvent('keydown', init));
    target.dispatchEvent(new KeyboardEvent('keyup', init));
    if (handled || command) return;
    // What the browser would have done with the key.
    if (key === 'Enter' && target instanceof HTMLButtonElement) target.click();
    else if (key === 'Escape') document.querySelector('dialog[open]')?.dispatchEvent(new Event('cancel', { cancelable: true }));
  };
}
