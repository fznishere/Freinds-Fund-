import { useEffect, useState, type FormEvent } from 'react';
import { CreditCard, LogOut, QrCode, Save, SlidersHorizontal } from 'lucide-react';
import { APP_CONFIG, type FundSettings, type SettingKey } from '../constants/config';
import { useAuth, useFundSettings } from '../context';
import type { PaymentSettings } from '../types';
import { saveSettings } from '../services/settings';
import { DEFAULT_PAYMENT_SETTINGS, loadPaymentSettings, paymentUpiUri, savePaymentSettings } from '../services/paymentClaims';
import { validateUpiId } from '../lib/upi';
import { AlertMessage, ConfirmDialog, EmptyState, PageHeading, useInlineConfirm } from '../components';
import { UpiQr } from '../components/UpiQr';
import { logout } from '../services/auth';
import { ThemeSelector } from '../components/ThemeSelector';
import type { WithdrawalSettings } from '../types';
import { DEFAULT_WITHDRAWAL_SETTINGS, loadWithdrawalSettings, saveWithdrawalSettings } from '../services/withdrawals';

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
  const [withdrawalValues, setWithdrawalValues] = useState<WithdrawalSettings>({ ...DEFAULT_WITHDRAWAL_SETTINGS });
  const [withdrawalLoading, setWithdrawalLoading] = useState(true);
  const [withdrawalBusy, setWithdrawalBusy] = useState(false);
  const [withdrawalError, setWithdrawalError] = useState('');
  const [withdrawalMessage, setWithdrawalMessage] = useState('');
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
  useEffect(() => {
    if (profile?.role !== 'admin') return;
    let live = true;
    void loadWithdrawalSettings().then((loaded) => { if (live) setWithdrawalValues(loaded); })
      .catch((e) => { if (live) setWithdrawalError(e instanceof Error ? e.message : 'Withdrawal settings could not be loaded.'); })
      .finally(() => { if (live) setWithdrawalLoading(false); });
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
  const saveWithdrawals = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile) return;
    setWithdrawalBusy(true); setWithdrawalError(''); setWithdrawalMessage('');
    try { await saveWithdrawalSettings(withdrawalValues, profile.email); setWithdrawalValues(await loadWithdrawalSettings()); setWithdrawalMessage('Withdrawal settings saved.'); }
    catch (e) { setWithdrawalError(e instanceof Error ? e.message : 'Withdrawal settings could not be saved.'); }
    finally { setWithdrawalBusy(false); }
  };

  const upiIdError = paymentValues.upiId ? validateUpiId(paymentValues.upiId) : '';
  let previewUri = '';
  if (paymentValues.payeeName.trim() && paymentValues.upiId && !upiIdError) {
    try { previewUri = paymentUpiUri(paymentValues); } catch { previewUri = ''; }
  }

  return <>
    <PageHeading title="Fund settings" subtitle="Fund limits and optional direct UPI details." />
    <ThemeSelector />
    {error && <AlertMessage>{error}</AlertMessage>}{message && <AlertMessage kind="success">{message}</AlertMessage>}
    <div className="cash-disclosure cash-disclosure--panel">Changing a setting never rewrites old entries. New weekly records, loan requests, handovers and penalties use the settings active at that time.</div>
    <form className="panel settings-form" onSubmit={(event) => { event.preventDefault(); setConfirming(true); }}>
      <div className="panel-heading"><div><h2>Current settings</h2><p>{settings.activeMemberCount} active members · currency ₹ INR</p></div><SlidersHorizontal size={19} color="#5ce1ff" /></div>
      <div className="settings-grid">{fields.map((field) => <label className="setting-card" key={field.key}><span className="setting-card__name">{field.label}</span><small>{field.hint}</small><div className="setting-card__input">{field.money && <span>₹</span>}<input type="number" step="1" min="0" value={values[field.key]} onChange={(event) => updateValue(field.key, event.target.value)} /></div></label>)}</div>
      <div className="settings-note"><b>Defaults from the original setup:</b> {Object.entries(APP_CONFIG.defaultSettings).map(([key, value]) => `${key} = ${value}`).join(' · ')}. Member count is stored as operational metadata in the same config document.</div>
      <div className="dialog-actions"><button className="button button--gold" disabled={busy}><Save size={15} />Save settings</button></div>
    </form>

    <form className="panel withdrawal-settings-card" onSubmit={(event) => void saveWithdrawals(event)}>
      <div className="panel-heading"><div><h2>Withdrawal Settings</h2><p>Admin-controlled balances only. No automatic balance from contributions, UTR payments, deposits, loans or penalties.</p></div><SlidersHorizontal size={19} color="#5ce1ff" /></div>
      {withdrawalError && <AlertMessage>{withdrawalError}</AlertMessage>}{withdrawalMessage && <AlertMessage kind="success">{withdrawalMessage}</AlertMessage>}
      {withdrawalLoading ? <div className="busy-state">Loading withdrawal settings…</div> : <>
        <label className="checkbox-row upi-toggle"><input type="checkbox" checked={withdrawalValues.enabled} onChange={(event) => setWithdrawalValues((current) => ({ ...current, enabled: event.target.checked }))} /><span><strong>Enable Withdrawals</strong><small>Members can submit new requests only when enabled.</small></span></label>
        <div className="settings-grid"><label className="setting-card"><span className="setting-card__name">Bank Account method</span><small>Allow bank-account payout requests.</small><input type="checkbox" checked={withdrawalValues.bankEnabled} onChange={(event) => setWithdrawalValues((current) => ({ ...current, bankEnabled: event.target.checked }))} /></label><label className="setting-card"><span className="setting-card__name">UPI method</span><small>Allow UPI payout requests.</small><input type="checkbox" checked={withdrawalValues.upiEnabled} onChange={(event) => setWithdrawalValues((current) => ({ ...current, upiEnabled: event.target.checked }))} /></label></div>
        <div className="settings-note"><b>Rules:</b> no minimum amount; positive amounts only; Admin approval is compulsory; PENDING and APPROVED retain reservations; REJECTED and CANCELLED release them; PAID permanently deducts after actual payout.</div>
        <div className="dialog-actions"><button className="button button--gold" disabled={withdrawalBusy}><Save size={15} />{withdrawalBusy ? 'Saving…' : 'Save Withdrawal Settings'}</button></div>
      </>}
    </form>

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
