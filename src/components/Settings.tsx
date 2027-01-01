import { Fragment, useEffect, useRef, useState } from 'react';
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

const SHORTCUTS: [string, [string[], string][]][] = [
  [
    'Playing',
    [
      [['Return'], 'Start a game, or review it afterwards'],
      [['M'], 'Move with the keyboard'],
      [['←', '↑', '↓', '→'], 'Choose a square'],
      [['Return'], 'Pick up or put down a piece'],
      [['Esc'], 'Leave the board'],
      [['F'], 'Flip the board'],
      [['←', '→'], 'Look back through the moves'],
      [['⌘', ','], 'Open Settings'],
    ],
  ],
  [
    'Reviewing',
    [
      [['Return'], 'Continue'],
      [['←', '→'], 'Step through the line'],
      [['H'], 'Hint'],
      [['S'], 'Show me'],
      [['Delete'], 'Try again'],
      [['Esc'], 'Back to the lesson'],
      [['1', '2', '3'], 'Open a mistake'],
      [['G'], 'Whole game'],
      [['R'], 'Recap'],
    ],
  ],
];

/** The app's settings, in a sheet over whichever screen opened it. */
export function Settings({ sound, haptics, onChange, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [licences, setLicences] = useState<string | null>(null);
  const [shortcuts, setShortcuts] = useState(false);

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
          {(licences !== null || shortcuts) && (
            <button
              type="button"
              className="round"
              aria-label="Back to settings"
              onClick={() => {
                setLicences(null);
                setShortcuts(false);
              }}
            >
              <Icon name="prev" />
            </button>
          )}
          <h2 id="settings-heading">{shortcuts ? 'Keyboard shortcuts' : licences === null ? 'Settings' : 'Open-source licences'}</h2>
          <button type="button" className="round" aria-label="Close settings" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        {shortcuts ? (
          <dl className="shortcuts">
            {SHORTCUTS.map(([group, rows]) => (
              <Fragment key={group}>
                <dt className="group">{group}</dt>
                <dd hidden />
                {rows.map(([caps, what]) => (
                  <Fragment key={what}>
                    <dt>
                      {caps.map((cap) => (
                        <kbd key={cap}>{cap}</kbd>
                      ))}
                    </dt>
                    <dd>{what}</dd>
                  </Fragment>
                ))}
              </Fragment>
            ))}
          </dl>
        ) : licences === null ? (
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
              {platform.tablet && (
                <button type="button" className="setting" onClick={() => setShortcuts(true)}>
                  <strong>Keyboard shortcuts</strong>
                  <Icon name="next" />
                </button>
              )}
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
