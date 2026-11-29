import { useEffect, useRef, useState, type ButtonHTMLAttributes, type FormEvent, type PropsWithChildren, type ReactNode } from 'react';

export function Brand() {
  return <span className="brand"><img src="/mark.svg" alt="" width="36" height="36" />Levelmaxing</span>;
}
export function Button({ secondary, type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { secondary?: boolean }) {
  return <button type={type} {...props} className={['button', secondary ? 'secondary' : '', props.className].filter(Boolean).join(' ')} />;
}
export function Notice({ error, children }: PropsWithChildren<{ error?: boolean }>) {
  return <p className={error ? 'notice error' : 'notice'} role={error ? 'alert' : 'status'}>{children}</p>;
}
export function Panel({ title, children, className = '', focusTitle }: PropsWithChildren<{ title?: string; className?: string; focusTitle?: boolean }>) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focusTitle) heading.current?.focus(); }, [focusTitle]);
  return <section className={'panel ' + className}>{title && <h2 ref={heading} tabIndex={focusTitle ? -1 : undefined}>{title}</h2>}{children}</section>;
}
export function Page({ title, description, actions, children }: PropsWithChildren<{ title: string; description?: string; actions?: ReactNode }>) {
  return <><header className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{actions}</header>{children}</>;
}
export function SubmitForm({ children, onSave, label = 'Save', success = 'Saved on this browser.', disabled, id, className = 'stack' }: PropsWithChildren<{
  onSave(data: FormData): Promise<unknown> | unknown; label?: string; success?: string; disabled?: boolean; id?: string; className?: string;
}>) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean }>();
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled || busy) return;
    const data = new FormData(event.currentTarget);
    setBusy(true);
    setFeedback(undefined);
    try { await onSave(data); if (success) setFeedback({ text: success }); }
    catch (error) { setFeedback({ text: error instanceof Error ? error.message : 'Could not save. Try again.', error: true }); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit} id={id}><fieldset disabled={disabled || busy} className={className}>
    {children}<Button type="submit">{busy ? 'Saving…' : label}</Button>
    {feedback && <Notice error={feedback.error}>{feedback.text}</Notice>}
  </fieldset></form>;
}
export function text(data: FormData, field: string): string { return String(data.get(field) ?? '').trim(); }
export function list(data: FormData, field: string): string[] { return data.getAll(field).map(String); }
export function downloadFile(data: string, name: string, mime = 'application/json') {
  const url = URL.createObjectURL(new Blob([data], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
