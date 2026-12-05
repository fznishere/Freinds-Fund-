import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CreditCard, LogOut, QrCode, Save, SlidersHorizontal } from 'lucide-react';
import { APP_CONFIG, type FundSettings, type SettingKey } from '../constants/config';
import { useAuth, useFundSettings } from '../context';
import type { PaymentSettings } from '../types';
import { saveSettings } from '../services/settings';
import { DEFAULT_PAYMENT_SETTINGS, loadPaymentSettings, paymentUpiUri, savePaymentSettings } from '../services/paymentClaims';
import { validateUpiId } from '../lib/upi';
import { AlertMessage, ConfirmDialog, EmptyState, PageHeading, useInlineConfirm } from '../components';
import { UpiQr } from '../components/UpiQr';
import { logout } from '../services/auth';
import { DEFAULT_ADMIN_REMINDERS, loadAdminReminders, reminderTimes, saveAdminReminders, type AdminReminderSettings } from '../services/adminReminders';

function WeeklyReminderCard() {
  const [value, setValue] = useState<AdminReminderSettings>(DEFAULT_ADMIN_REMINDERS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  useEffect(() => { void loadAdminReminders().then(setValue).catch((e) => setError(e instanceof Error ? e.message : 'Reminder settings could not be loaded.')); }, []);
  const save = async () => {
    setBusy(true); setError(''); setSaved('');
    try { await saveAdminReminders(value); setSaved('Reminder settings saved. Member phones update the schedule when they open the app.'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Reminder settings could not be saved.'); }
    finally { setBusy(false); }
  };
  return <section className="panel weekly-reminders-card">
    <div className="panel-heading"><div><h2>Weekly reminder notifications</h2><p>Local reminders are scheduled on each active member's phone.</p></div><Bell size={19} color="#5ce1ff" /></div>
    {error && <AlertMessage>{error}</AlertMessage>}{saved && <AlertMessage kind="success">{saved}</AlertMessage>}
    <label className="checkbox-row"><input type="checkbox" checked={value.enabled} onChange={(event) => setValue((current) => ({ ...current, enabled: event.target.checked }))} /><span><strong>Enable weekly reminders</strong><small>ON / OFF</small></span></label>
    <div className="settings-grid"><div className="setting-card"><span className="setting-card__name">Day</span><small>Every Monday</small></div><div className="setting-card"><span className="setting-card__name">Time window</span><small>09:00 AM to 09:00 PM · device local time</small></div></div>
    <label className="field">Interval<select value={value.intervalHours} onChange={(event) => setValue((current) => ({ ...current, intervalHours: Number(event.target.value) as 1 | 3 | 5 }))}><option value={1}>Every 1 hour</option><option value={3}>Every 3 hours</option><option value={5}>Every 5 hours</option></select></label>
    <label className="checkbox-row"><input type="checkbox" checked={value.skipPaid} onChange={(event) => setValue((current) => ({ ...current, skipPaid: event.target.checked }))} /><span><strong>Skip members who already paid this week</strong><small>Default OFF</small></span></label>
    <p className="muted small">Notification title: FRIENDS FUND · Weekly contribution of the configured amount is due this week. Please pay the Admin.</p>
    <div className="settings-reminder-preview"><b>Preview:</b> {reminderTimes(value.intervalHours).join(' · ')}</div>
    <div className="dialog-actions"><button type="button" className="button button--gold" disabled={busy} onClick={() => void save()}><Save size={15} />{busy ? 'Saving…' : 'Save reminder settings'}</button></div>
    <small className="muted">Members' phones update the schedule when they open the app. If a member pays while the app is closed, any already-scheduled reminders may still fire until the phone reconnects.</small>
  </section>;
}

const fields: Array<{ key: SettingKey; label: string; hint: string; money?: boolean }> = [
  { key: 'MAX_MEMBERS', label: 'Maximum active members', hint: 'The app will stop new active profiles at this number.' },
  { key: 'WEEKLY_CONTRIBUTION', label: 'Weekly contribution', hint: 'Applied to new weekly records only.', money: true },
  { key: 'MAX_LOAN', label: 'Maximum loan request', hint: 'Requests above this amount are rejected.', money: true },
  { key: 'WITNESSES_REQUIRED', label: 'Witnesses required', hint: 'Different active members, excluding the borrower.' },
  { key: 'REPAYMENT_DAYS', label: 'Repayment days', hint: 'Snapshot when Admin records cash handover.' },
  { key: 'PENALTY_FIRST', label: 'First missed-deadline penalty', hint: 'Applied to the first missed deadline.', money: true },
  { key: 'PENALTY_STEP', label: 'Penalty increase per missed deadline', hint: 'Added once for each further missed deadline.', money: true },
];

export function SettingsPage() {
  const { profile } = useAuth();
  const { settings, refreshSettings } = useFundSettings();
  const [values, setValues] = useState<FundSettings | null>(settings);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [paymentValues, setPaymentValues] = useState<PaymentSettings>({ ...DEFAULT_PAYMENT_SETTINGS });
  const [paymentLoading, setPaymentLoading] = useState(true);
  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [paymentMessage, setPaymentMessage] = useState('');
  const { confirm, element } = useInlineConfirm();
  useEffect(() => { if (settings) setValues({ ...settings }); }, [settings]);
  useEffect(() => {
    if (profile?.role !== 'admin') return;
    let live = true;
    void loadPaymentSettings().then((loaded) => { if (live) setPaymentValues(loaded); })
      .catch((e) => { if (live) setPaymentError(e instanceof Error ? e.message : 'UPI settings could not be loaded.'); })
      .finally(() => { if (live) setPaymentLoading(false); });
    return () => { live = false; };
  }, [profile?.uid, profile?.role]);

  if (profile?.role !== 'admin') return <><PageHeading title="Fund settings" /><EmptyState title="Admin access only" note="Only the Admin can change fund settings." icon={<SlidersHorizontal size={20} />} /></>;
  if (!settings || !values) return <><PageHeading title="Fund settings" /><AlertMessage>Settings have not loaded. Return to the dashboard and try again.</AlertMessage></>;

  const updateValue = (key: SettingKey, raw: string) => setValues((current) => current ? { ...current, [key]: raw === '' ? 0 : Number(raw) } : current);
  const save = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!profile) return;
    setBusy(true); setError(''); setMessage('');
    try { await saveSettings(settings, values, profile.email); await refreshSettings(); setMessage('Settings saved. They apply only to future records; old entries were not changed.'); setConfirming(false); }
    catch (e) { setError(e instanceof Error ? e.message : 'Settings could not be saved.'); setConfirming(false); }
    finally { setBusy(false); }
  };
  const savePayments = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile) return;
    setPaymentBusy(true); setPaymentError(''); setPaymentMessage('');
    try {
      await savePaymentSettings(paymentValues, profile.email);
      setPaymentValues(await loadPaymentSettings());
      setPaymentMessage(paymentValues.enabled ? 'UPI details saved. Members can now submit claims for Admin review.' : 'UPI payments are off. Members will not see a UPI pay option.');
    } catch (e) { setPaymentError(e instanceof Error ? e.message : 'UPI settings could not be saved.'); }
    finally { setPaymentBusy(false); }
  };

  const upiIdError = paymentValues.upiId ? validateUpiId(paymentValues.upiId) : '';
  let previewUri = '';
  if (paymentValues.payeeName.trim() && paymentValues.upiId && !upiIdError) {
    try { previewUri = paymentUpiUri(paymentValues); } catch { previewUri = ''; }
  }

  return <>
    <PageHeading title="Fund settings" subtitle="Fund limits and optional direct UPI details." />
    {error && <AlertMessage>{error}</AlertMessage>}{message && <AlertMessage kind="success">{message}</AlertMessage>}
    <div className="cash-disclosure cash-disclosure--panel">Changing a setting never rewrites old entries. New weekly records, loan requests, handovers and penalties use the settings active at that time.</div>
    <form className="panel settings-form" onSubmit={(event) => { event.preventDefault(); setConfirming(true); }}>
      <div className="panel-heading"><div><h2>Current settings</h2><p>{settings.activeMemberCount} active members · currency ₹ INR</p></div><SlidersHorizontal size={19} color="#5ce1ff" /></div>
      <div className="settings-grid">{fields.map((field) => <label className="setting-card" key={field.key}><span className="setting-card__name">{field.label}</span><small>{field.hint}</small><div className="setting-card__input">{field.money && <span>₹</span>}<input type="number" step="1" min="0" value={values[field.key]} onChange={(event) => updateValue(field.key, event.target.value)} /></div></label>)}</div>
      <div className="settings-note"><b>Defaults from the original setup:</b> {Object.entries(APP_CONFIG.defaultSettings).map(([key, value]) => `${key} = ${value}`).join(' · ')}. Member count is stored as operational metadata in the same config document.</div>
      <div className="dialog-actions"><button className="button button--gold" disabled={busy}><Save size={15} />Save settings</button></div>
    </form>

    <WeeklyReminderCard />
    <Link to="/diagnostics" className="button button--quiet diagnostics-link"><Bell size={16} />Diagnostics</Link>

    <form className="panel upi-settings-card" onSubmit={(event) => void savePayments(event)}>
      <div className="panel-heading"><div><h2>Direct UPI details</h2><p>Optional, off until you save the switch on.</p></div><CreditCard size={19} color="#5ce1ff" /></div>
      {paymentError && <AlertMessage>{paymentError}</AlertMessage>}{paymentMessage && <AlertMessage kind="success">{paymentMessage}</AlertMessage>}
      {paymentLoading ? <div className="busy-state">Loading UPI settings…</div> : <>
        <label className="checkbox-row upi-toggle"><input type="checkbox" checked={paymentValues.enabled} onChange={(event) => setPaymentValues((current) => ({ ...current, enabled: event.target.checked }))} /><span><strong>Enable UPI payments</strong><small>Members can see a direct-to-Admin payment option and submit UTR claims.</small></span></label>
        <div className="form-grid upi-settings-grid">
          <label>Payee name<input type="text" maxLength={80} value={paymentValues.payeeName} onChange={(event) => setPaymentValues((current) => ({ ...current, payeeName: event.target.value }))} placeholder="Account holder name" autoComplete="off" /></label>
          <label>UPI ID<input type="text" maxLength={120} value={paymentValues.upiId} onChange={(event) => setPaymentValues((current) => ({ ...current, upiId: event.target.value.toLowerCase() }))} placeholder="name@bank" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off" />{upiIdError && <small className="field-error">{upiIdError}</small>}</label>
        </div>
        <p className="muted small">Use a lowercase UPI ID with no spaces. FRIENDS FUND does not send or verify money; members pay you directly, and you must check your bank app/SMS before approving.</p>
        {previewUri ? <div className="upi-settings-preview"><div><QrCode size={16} /><strong>Live QR preview</strong><span>Generic FRIENDS FUND note · no member name</span></div><UpiQr value={previewUri} label="Generic FRIENDS FUND UPI QR preview" /></div> : <div className="empty-state"><QrCode size={20} /><strong>QR preview waiting</strong><span>Enter a valid payee name and lowercase UPI ID.</span></div>}
        <div className="dialog-actions"><button className="button button--gold" disabled={paymentBusy || paymentLoading || Boolean(upiIdError) || (paymentValues.enabled && (!paymentValues.payeeName.trim() || !paymentValues.upiId))}><Save size={15} />{paymentBusy ? 'Saving…' : 'Save UPI details'}</button></div>
      </>}
    </form>
    <button className="button logout-action" onClick={() => confirm('Are you sure?', 'Are you sure you want to sign out of FRIENDS FUND?', () => { void logout(); }, true)}><LogOut size={16} />Log Out</button>
    {confirming && <ConfirmDialog title="Save new fund settings?" description="Are you sure? New limits and amounts will apply only to future entries. Existing contributions, loan deadlines and penalties keep their stored values." confirmLabel={busy ? 'Saving…' : 'Save settings'} onCancel={() => setConfirming(false)} onConfirm={() => void save()} />}
    {element}
  </>;
}
