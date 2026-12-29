import { createContext, useCallback, useContext, useEffect, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { errText } from './api';
import { Icon, type IconName } from './icons';
import { back } from './router';

type Ask = {
  title: string;
  body?: string;
  ok?: string;
  /** Left out: a popup with one button. */
  cancel?: string;
  danger?: boolean;
  icon?: IconName;
  input?: { label: string; value?: string; placeholder?: string; type?: string; maxLength?: number };
  choices?: Array<{ id: string; label: string }>;
};
type Dialogs = {
  /** Resolves to the typed text, the picked choice or '' for OK, and null when dismissed. */
  ask: (a: Ask) => Promise<string | null>;
  toast: (text: string, bad?: boolean) => void;
  /** Runs work, and shows a failure in plain words. */
  attempt: <T>(work: () => Promise<T>) => Promise<T | undefined>;
  autoPopup: () => void;
};
const Ctx = createContext<Dialogs>(null!);
export const useDialogs = () => useContext(Ctx);

export function DialogProvider({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const [asks, setAsks] = useState<Array<{ id: number; ask: Ask; done: (v: string | null) => void }>>([]);
  const [note, setNote] = useState<{ id: number; text: string; bad: boolean } | null>(null);
  const next = useRef(0);

  const ask = useCallback(
    (a: Ask) =>
      new Promise<string | null>((resolve) => {
        const id = ++next.current;
        const done = (v: string | null) => {
          setAsks((list) => list.filter((x) => x.id !== id));
          resolve(v);
        };
        setAsks((list) => [...list, { id, ask: a, done }]);
      }),
    [],
  );
  const toast = useCallback((text: string, bad = false) => setNote({ id: ++next.current, text, bad }), []);
  const attempt = useCallback(
    async <T,>(work: () => Promise<T>) => {
      try {
        return await work();
      } catch (e) {
        toast(errText(e), true);
        return undefined;
      }
    },
    [toast],
  );
  const autoPopup = useCallback(
    () => void ask({ title: t('web.autoTitle'), body: t('web.autoBody'), ok: t('common.gotIt'), icon: 'lock' }),
    [ask, t],
  );

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), note.bad ? 6000 : 3000);
    return () => clearTimeout(timer);
  }, [note]);

  const top = asks[0];
  return (
    <Ctx.Provider value={{ ask, toast, attempt, autoPopup }}>
      {children}
      {top && <Popup key={top.id} ask={top.ask} done={top.done} />}
      <div className="toasts" role="status" aria-live="polite">
        {note && <div key={note.id} className={note.bad ? 'toast bad' : 'toast'}>{note.text}</div>}
      </div>
    </Ctx.Provider>
  );
}

function Popup({ ask, done }: { ask: Ask; done: (v: string | null) => void }) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(ask.input?.value ?? '');
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
  }, []);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ask.input && !value.trim()) return;
    done(ask.input ? value.trim() : '');
  };
  return (
    <dialog
      ref={ref}
      className="popup"
      aria-labelledby="popup-title"
      onCancel={(e) => { e.preventDefault(); done(null); }}
      onClick={(e) => { if (e.target === ref.current) done(null); }}
    >
      <form onSubmit={submit}>
        {ask.icon && <span className="popup-icon"><Icon name={ask.icon} size={24} /></span>}
        <h2 id="popup-title">{ask.title}</h2>
        {ask.body && <p>{ask.body}</p>}
        {ask.input && (
          <label className="field">
            <span>{ask.input.label}</span>
            <input
              autoFocus
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={ask.input.placeholder}
              type={ask.input.type ?? 'text'}
              maxLength={ask.input.maxLength}
              dir="auto"
            />
          </label>
        )}
        {ask.choices && (
          <div className="choices">
            {ask.choices.map((c) => (
              <button type="button" key={c.id} className="choice" onClick={() => done(c.id)}>{c.label}</button>
            ))}
          </div>
        )}
        <div className="popup-actions">
          {ask.cancel !== undefined && <Button type="button" kind="quiet" onClick={() => done(null)}>{ask.cancel}</Button>}
          {!ask.choices && <Button type="submit" kind={ask.danger ? 'danger' : 'main'}>{ask.ok ?? t('common.ok')}</Button>}
        </div>
      </form>
    </dialog>
  );
}

export function Button({
  kind = 'main', icon, busy, children, ...rest
}: { kind?: 'main' | 'quiet' | 'danger' | 'pill'; icon?: IconName; busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} className={`btn ${kind} ${rest.className ?? ''}`} disabled={rest.disabled || busy} aria-busy={busy || undefined}>
      {busy ? <span className="spin" /> : icon && <Icon name={icon} size={18} />}
      {children}
    </button>
  );
}

export function Screen({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  const { t } = useTranslation();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  return (
    <section className="screen">
      <header className="screen-head">
        <button type="button" className="round" aria-label={t('common.back')} onClick={back}><span className="flip"><Icon name="back" /></span></button>
        <h1 ref={heading} tabIndex={-1}>{title}</h1>
        {action}
      </header>
      {children}
    </section>
  );
}

/** A tappable settings row. */
export function Row({
  icon, title, detail, onClick, end, danger, disabled,
}: { icon?: IconName; title: string; detail?: string; onClick?: () => void; end?: ReactNode; danger?: boolean; disabled?: boolean }) {
  const inside = (
    <>
      {icon && <span className="row-icon"><Icon name={icon} /></span>}
      <span className="row-text"><span className="row-title"><bdi>{title}</bdi></span>{detail && <span className="row-detail">{detail}</span>}</span>
      {end ?? (onClick && <span className="flip muted"><Icon name="next" size={18} /></span>)}
    </>
  );
  const cls = danger ? 'row danger-text' : 'row';
  return onClick ? <button type="button" className={cls} onClick={onClick} disabled={disabled}>{inside}</button> : <div className={cls}>{inside}</div>;
}

/** Shows the phone's setting. It can't be switched here: a tap explains why. */
export function LockedSwitch({ on, label }: { on: boolean; label: string }) {
  const { autoPopup } = useDialogs();
  return (
    <button type="button" role="switch" aria-checked={on} aria-disabled="true" aria-label={label} className="switch" onClick={autoPopup}>
      <span className="switch-knob"><Icon name="lock" size={12} /></span>
    </button>
  );
}

export function Segments<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button type="button" key={id} aria-pressed={id === value} onClick={() => onChange(id)}>{text}</button>
      ))}
    </div>
  );
}
