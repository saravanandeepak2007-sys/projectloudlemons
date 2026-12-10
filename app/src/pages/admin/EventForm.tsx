import { useState } from 'react';
import { type EventAdmin } from '../../lib/api';
import { Notice, Icon } from '../../components/ui';
import { EMAIL_RE, Field, addDays, validDate } from './shared';

export interface FormValues { title: string; coupleNames: string; eventDate: string; expiresAt: string; uploadLimit: string; coupleEmail: string; confirmed: boolean }
export const blank: FormValues = { title: '', coupleNames: '', eventDate: '', expiresAt: '', uploadLimit: '150', coupleEmail: '', confirmed: false };
export const fromEvent = (e: EventAdmin): FormValues => ({ title: e.title, coupleNames: e.coupleNames, eventDate: e.eventDate, expiresAt: e.expiresAt, uploadLimit: String(e.uploadLimit), coupleEmail: e.coupleEmail || '', confirmed: false });

export function validate(v: FormValues, existingEmail = ''): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.title.trim()) e.title = 'Give the wedding a title, for example "Wedding celebration".';
  if (!v.coupleNames.trim()) e.coupleNames = 'Enter the couple\'s names, for example "Asha & Ravi".';
  if (!validDate(v.eventDate)) e.eventDate = 'Enter a real date like 2026-12-31 (year-month-day). Impossible dates such as 30 February are not accepted.';
  if (v.expiresAt && !validDate(v.expiresAt)) e.expiresAt = 'Enter a real date like 2027-01-30, or leave it empty for 30 days after the wedding.';
  else if (v.expiresAt && validDate(v.eventDate) && v.expiresAt < v.eventDate) e.expiresAt = 'The last upload day cannot be before the wedding date.';
  const lim = Number(v.uploadLimit);
  if (!Number.isInteger(lim) || lim < 1 || lim > 5000) e.uploadLimit = 'Choose a whole number from 1 to 5000.';
  const em = v.coupleEmail.trim();
  if (em && !EMAIL_RE.test(em)) e.coupleEmail = 'That does not look like an email address.';
  else if (em && em.toLowerCase() !== existingEmail.toLowerCase() && !v.confirmed) e.confirmed = 'Please tick the box to confirm this is the couple\'s Google account.';
  return e;
}

export function EventForm({ initial, submitLabel, busy, serverError, onSubmit, existingEmail = '' }: { initial: FormValues; submitLabel: string; busy: boolean; serverError: string; existingEmail?: string; onSubmit: (v: FormValues) => void }) {
  const [v, setV] = useState(initial); const [tried, setTried] = useState(false);
  const errs = validate(v, existingEmail); const show = (k: string) => (tried ? errs[k] : undefined);
  const set = (k: keyof FormValues) => (e: React.ChangeEvent<HTMLInputElement>) => setV((p) => ({ ...p, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const emailChanged = v.coupleEmail.trim() !== '' && v.coupleEmail.trim().toLowerCase() !== existingEmail.toLowerCase();
  return (
    <form noValidate className="space-y-5" onSubmit={(e) => { e.preventDefault(); setTried(true); if (!Object.keys(errs).length) onSubmit(v); }}>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="f-title" label="Wedding title" error={show('title')}><input id="f-title" className="field" value={v.title} onChange={set('title')} maxLength={80} placeholder="Wedding celebration" autoComplete="off" /></Field>
        <Field id="f-couple" label="Couple names" error={show('coupleNames')}><input id="f-couple" className="field" value={v.coupleNames} onChange={set('coupleNames')} maxLength={80} placeholder="Asha & Ravi" autoComplete="off" /></Field>
        <Field id="f-date" label="Wedding date" error={show('eventDate')} hint="Year-month-day, for example 2026-12-20"><input id="f-date" className="field mono" inputMode="numeric" value={v.eventDate} onChange={set('eventDate')} placeholder="2026-12-20" maxLength={10} autoComplete="off" /></Field>
        <Field id="f-exp" label="Last day for uploads (optional)" error={show('expiresAt')} hint={validDate(v.eventDate) ? `Empty = ${addDays(v.eventDate, 30)} (30 days after the wedding)` : 'Empty = 30 days after the wedding'}><input id="f-exp" className="field mono" inputMode="numeric" value={v.expiresAt} onChange={set('expiresAt')} placeholder="2027-01-19" maxLength={10} autoComplete="off" /></Field>
        <Field id="f-limit" label="Photo limit" error={show('uploadLimit')} hint="Protects your Drive space. 1 to 5000 photos."><input id="f-limit" className="field mono" inputMode="numeric" value={v.uploadLimit} onChange={set('uploadLimit')} maxLength={4} /></Field>
        <Field id="f-email" label="Couple's Google email (optional)" error={show('coupleEmail')} hint="The couple signs in with this Google account to see the gallery. Their Drive folder is shared view-only."><input id="f-email" type="email" className="field" value={v.coupleEmail} onChange={set('coupleEmail')} placeholder="asha@gmail.com" autoComplete="off" /></Field>
      </div>
      {emailChanged && <div><label className="flex cursor-pointer items-start gap-3 text-sm"><input id="f-confirm" type="checkbox" className="mt-1 h-5 w-5 accent-pink" checked={v.confirmed} onChange={set('confirmed')} /><span>This is the couple&rsquo;s <b>Google account</b>. Google may email them a notice that a folder was shared with them.</span></label>{show('confirmed') && <p className="mt-1.5 text-[13px] font-semibold text-err" role="alert">{errs.confirmed}</p>}</div>}
      {tried && Object.keys(errs).length > 0 && <Notice kind="err">Please fix the {Object.keys(errs).length === 1 ? 'highlighted problem' : 'problems above'} and try again.</Notice>}
      {serverError && <Notice kind="err">{serverError}</Notice>}
      <button className="btn btn-pink min-h-[50px]" disabled={busy} type="submit">{busy ? 'Saving...' : submitLabel}<Icon name="arrow_forward" size={18} /></button>
    </form>
  );
}
export function formPayload(v: FormValues, existingEmail = '') {
  const p: any = { title: v.title.trim(), coupleNames: v.coupleNames.trim(), eventDate: v.eventDate, uploadLimit: Number(v.uploadLimit) };
  if (v.expiresAt) p.expiresAt = v.expiresAt;
  const em = v.coupleEmail.trim();
  if (em && em.toLowerCase() !== existingEmail.toLowerCase()) { p.coupleEmail = em; p.coupleEmailConfirmed = true; }
  return p;
}
