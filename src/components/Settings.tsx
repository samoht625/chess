import { useEffect, useRef, useState } from 'react';
import { feel } from '../lib/haptics.ts';
import { play, setSoundEnabled } from '../lib/sound.ts';
import { platform } from '../platform.ts';
import { Icon } from './Icon.tsx';

export interface Preferences {
  sound: boolean;
  haptics: boolean;
}

interface Props extends Preferences {
  onChange: (patch: Partial<Preferences>) => void;
  onClose: () => void;
}

function Switch({ label, hint, on, onChange }: { label: string; hint: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="setting" onClick={() => onChange(!on)}>
      <span>
        <strong>{label}</strong>
        <small>{hint}</small>
      </span>
      <i aria-hidden="true" />
    </button>
  );
}

/** The app's settings, in a sheet over whichever screen opened it. */
export function Settings({ sound, haptics, onChange, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [licences, setLicences] = useState<string | null>(null);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    // Focus the sheet itself, so no button opens with a ring around it.
    (element.firstElementChild as HTMLElement).focus();
    // Keys belong to the sheet while it is open.
    const guard = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' && event.key !== 'Escape' && event.key !== ' ' && event.key !== 'Enter') event.stopPropagation();
    };
    window.addEventListener('keydown', guard, true);
    return () => {
      window.removeEventListener('keydown', guard, true);
      element.close();
    };
  }, []);

  const showLicences = () => {
    setLicences('');
    fetch('/licenses/licenses.txt')
      .then((response) => response.text())
      .then(setLicences)
      .catch(() => setLicences('The licence texts could not be read.'));
  };

  return (
    <dialog
      ref={dialog}
      className="settings"
      aria-labelledby="settings-heading"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === dialog.current) onClose();
      }}
    >
      <div className="settings-body" tabIndex={-1}>
        <header>
          {licences !== null && (
            <button type="button" className="round" aria-label="Back to settings" onClick={() => setLicences(null)}>
              <Icon name="prev" />
            </button>
          )}
          <h2 id="settings-heading">{licences === null ? 'Settings' : 'Open-source licences'}</h2>
          <button type="button" className="round" aria-label="Close settings" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        {licences === null ? (
          <>
            <div className="settings-group">
              <Switch
                label="Sound"
                hint="Follows your device's silent mode"
                on={sound}
                onChange={(on) => {
                  onChange({ sound: on });
                  setSoundEnabled(on);
                  play('move');
                }}
              />
              {platform.haptics && (
                <Switch
                  label="Haptics"
                  hint="Feel moves, captures and results"
                  on={haptics}
                  onChange={(on) => {
                    onChange({ haptics: on });
                    platform.hapticsOn(on);
                    feel.found();
                  }}
                />
              )}
            </div>
            <div className="settings-group">
              <button type="button" className="setting" onClick={() => platform.openPage('support')}>
                <strong>Support</strong>
                <Icon name="next" />
              </button>
              <button type="button" className="setting" onClick={() => platform.openPage('privacy')}>
                <strong>Privacy Policy</strong>
                <Icon name="next" />
              </button>
              <button type="button" className="setting" onClick={showLicences}>
                <strong>Open-source licences</strong>
                <Icon name="next" />
              </button>
            </div>
            <p className="settings-note">Your games and rating stay on this device.</p>
          </>
        ) : (
          <>
            <p className="settings-note">
              Tiny Chess is free software under the GNU General Public License, version 3 or later, and comes with no warranty. It
              includes the Stockfish chess engine.
            </p>
            <div className="settings-group">
              <button type="button" className="setting" onClick={() => platform.openPage('source')}>
                <strong>Source code</strong>
                <Icon name="next" />
              </button>
            </div>
            <pre className="licences">{licences}</pre>
          </>
        )}
      </div>
    </dialog>
  );
}
