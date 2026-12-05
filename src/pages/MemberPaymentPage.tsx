import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AppLauncher } from '@capacitor/app-launcher';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import QRCode from 'qrcode';
import { ArrowUpRight, CheckCircle2, Copy, QrCode, Smartphone, Share2, Download, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatINR } from '../constants/config';
import { useAuth, useFundSettings } from '../context';
import { indianWeekKey, localDateKey } from '../lib/finance';
import { formatUpiRupees, validateUtr } from '../lib/upi';
import type { ContributionRecord, LedgerTransaction, LoanRecord, PaymentClaim, PaymentPurpose, PaymentSettings, PenaltyRecord } from '../types';
import { AlertMessage, BusyState, EmptyState, PageHeading } from '../components';
import { UpiQr } from '../components/UpiQr';
import { UpiLauncher, type InstalledUpiApp } from '../services/upiLauncher';
import { listContributions, listPenalties, listTransactions } from '../services/ledger';
import { listLoans } from '../services/loans';
import { WithdrawalPanel } from '../components/WithdrawalPanel';
import {
  createPaymentClaim, DEFAULT_PAYMENT_SETTINGS, listPaymentClaims, loadPaymentSettings, paymentUpiUri, subscribePaymentClaims,
} from '../services/paymentClaims';

export function MemberPaymentPage() {
  const { profile } = useAuth();
  const { settings: fundSettings } = useFundSettings();
  const [paymentSettings, setPaymentSettings] = useState<PaymentSettings>({ ...DEFAULT_PAYMENT_SETTINGS });
  const [contributions, setContributions] = useState<ContributionRecord[]>([]);
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [penalties, setPenalties] = useState<PenaltyRecord[]>([]);
  const [claims, setClaims] = useState<PaymentClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [paymentSettingsReadable, setPaymentSettingsReadable] = useState(true);
  const [purpose, setPurpose] = useState<PaymentPurpose>('weekly');
  const [loanId, setLoanId] = useState('');
  const [penaltyId, setPenaltyId] = useState('');
  const [loanAmount, setLoanAmount] = useState('');
  const [utr, setUtr] = useState('');
  const [paidDate, setPaidDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const [upiApps, setUpiApps] = useState<InstalledUpiApp[]>([]);
  const [showUpiChooser, setShowUpiChooser] = useState(false);
  const [openingUpi, setOpeningUpi] = useState(false);
  const [paymentTab, setPaymentTab] = useState<'deposit' | 'withdraw'>('deposit');

  const reload = async () => {
    if (!profile?.uid) return;
    setLoading(true); setLoadError('');
    const results = await Promise.allSettled([
      loadPaymentSettings(), listContributions(profile.email, false), listTransactions(profile.email, false),
      listLoans(profile.email, false, profile.uid), listPenalties(profile.email, false), listPaymentClaims(profile.uid, false),
    ]);
    const [upi, weekly, history, allLoans, duePenalties, ownClaims] = results;
    if (upi.status === 'fulfilled') { setPaymentSettings(upi.value); setPaymentSettingsReadable(true); }
    else { setPaymentSettings({ ...DEFAULT_PAYMENT_SETTINGS }); setPaymentSettingsReadable(false); }
    if (weekly.status === 'fulfilled') setContributions(weekly.value);
    if (history.status === 'fulfilled') setTransactions(history.value);
    if (allLoans.status === 'fulfilled') setLoans(allLoans.value);
    if (duePenalties.status === 'fulfilled') setPenalties(duePenalties.value);
    if (ownClaims.status === 'fulfilled') setClaims(ownClaims.value);
    setLoadError(results.map((result, index) => result.status === 'rejected' ? `${['Loading payment settings','Loading contributions','Loading transactions','Loading loans','Loading penalties','Loading your claims'][index]} failed: ${'reason' in result && result.reason && typeof result.reason === 'object' && 'code' in result.reason ? String(result.reason.code) : 'unknown-error'}` : '').filter(Boolean).join(' · '));
    setLoading(false);
  };
  useEffect(() => {
    if (profile?.role !== 'member' || !profile.uid) return;
    return subscribePaymentClaims(profile.uid, false, setClaims, () => undefined, (issue) => {
      setLoadError(`Refreshing your claims failed: ${'code' in issue ? String(issue.code) : issue.message || 'unknown-error'}`);
    });
  }, [profile?.uid, profile?.role]);

  useEffect(() => {
    if (profile?.role !== 'member') { setLoading(false); return; }
    let live = true;
    void (async () => {
      const results = await Promise.allSettled([
        loadPaymentSettings(), listContributions(profile.email, false), listTransactions(profile.email, false),
        listLoans(profile.email, false, profile.uid ?? undefined), listPenalties(profile.email, false), listPaymentClaims(profile.uid ?? '', false),
      ]);
      if (!live) return;
      const [upi, weekly, history, allLoans, duePenalties, ownClaims] = results;
      if (upi.status === 'fulfilled') { setPaymentSettings(upi.value); setPaymentSettingsReadable(true); }
      else { setPaymentSettings({ ...DEFAULT_PAYMENT_SETTINGS }); setPaymentSettingsReadable(false); }
      if (weekly.status === 'fulfilled') setContributions(weekly.value);
      if (history.status === 'fulfilled') setTransactions(history.value);
      if (allLoans.status === 'fulfilled') setLoans(allLoans.value);
      if (duePenalties.status === 'fulfilled') setPenalties(duePenalties.value);
      if (ownClaims.status === 'fulfilled') setClaims(ownClaims.value);
      setLoadError(results.map((result, index) => result.status === 'rejected' ? `${['Loading payment settings','Loading contributions','Loading transactions','Loading loans','Loading penalties','Loading your claims'][index]} failed: ${'reason' in result && result.reason && typeof result.reason === 'object' && 'code' in result.reason ? String(result.reason.code) : 'unknown-error'}` : '').filter(Boolean).join(' · '));
      setLoading(false);
    })();
    return () => { live = false; };
  }, [profile?.uid, profile?.email, profile?.role]);

  const currentWeek = indianWeekKey(new Date());
  const activeLoans = useMemo(() => loans.filter((loan) => loan.status === 'active'
    && (loan.borrowerUid === profile?.uid || loan.borrowerEmail === profile?.email)), [loans, profile?.uid, profile?.email]);
  const duePenalties = useMemo(() => penalties.filter((penalty) => penalty.memberEmail === profile?.email && penalty.status !== 'paid'), [penalties, profile?.email]);
  const weekHistory = transactions.some((row) => row.weekKey === currentWeek && ['weekly', 'reversal'].includes(row.type));
  const weeklyOpen = !contributions.some((row) => row.weekKey === currentWeek && row.memberEmail === profile?.email) && !weekHistory;
  const selectedLoan = activeLoans.find((loan) => loan.id === loanId) ?? activeLoans[0];
  const selectedPenalty = duePenalties.find((penalty) => penalty.id === penaltyId) ?? duePenalties[0];

  useEffect(() => { if (!loanId && activeLoans[0]) setLoanId(activeLoans[0].id); }, [activeLoans, loanId]);
  useEffect(() => { if (!penaltyId && duePenalties[0]) setPenaltyId(duePenalties[0].id); }, [duePenalties, penaltyId]);
  useEffect(() => {
    if (selectedLoan) setLoanAmount(String(Number(selectedLoan.remainingAmount ?? selectedLoan.amount)));
  }, [selectedLoan?.id, selectedLoan?.remainingAmount, selectedLoan?.amount]);

  const availablePurposes: PaymentPurpose[] = [
    ...(weeklyOpen ? ['weekly' as const] : []),
    ...(activeLoans.length ? ['loan' as const] : []),
    ...(duePenalties.length ? ['penalty' as const] : []),
  ];
  useEffect(() => {
    if (availablePurposes.length && !availablePurposes.includes(purpose)) setPurpose(availablePurposes[0]);
  }, [availablePurposes.join('|'), purpose]);

  const amount = purpose === 'weekly'
    ? Number(fundSettings?.WEEKLY_CONTRIBUTION ?? 0)
    : purpose === 'loan' ? Number(loanAmount) : Number(selectedPenalty?.amount ?? 0);
  const targetKey = purpose === 'weekly' ? currentWeek : purpose === 'loan' ? selectedLoan?.id ?? '' : selectedPenalty?.id ?? '';
  const hasPendingTarget = claims.some((claim) => claim.status === 'pending' && claim.purpose === purpose
    && (purpose === 'weekly' ? claim.weekKey === currentWeek
      : purpose === 'loan' ? claim.loanId === targetKey : claim.penaltyId === targetKey));
  const targetAvailable = purpose === 'weekly' ? weeklyOpen : purpose === 'loan' ? Boolean(selectedLoan) : Boolean(selectedPenalty);
  let paymentUri = '';
  let paymentUriError = '';
  if (paymentSettings.enabled && paymentSettings.upiId && paymentSettings.payeeName && amount > 0) {
    try { paymentUri = paymentUpiUri(paymentSettings, amount, purpose); }
    catch (cause) { paymentUriError = cause instanceof Error ? cause.message : 'UPI payment details are incomplete.'; }
  }

  const copyUpi = async () => {
    try {
      await navigator.clipboard.writeText(paymentSettings.upiId);
      setCopyMessage('UPI ID copied. Confirm the payee name before paying.');
    } catch { setCopyMessage('Clipboard unavailable. Select and copy the UPI ID shown above.'); }
  };
  const openUpi = async () => {
    if (!paymentUri) return;
    setError(''); setMessage('');
    if (!Capacitor.isNativePlatform()) {
      window.location.href = paymentUri;
      setMessage('If no UPI app opens, use the QR code or copy the UPI ID. FRIENDS FUND does not verify payment.');
      return;
    }
    setOpeningUpi(true);
    try {
      const result = await UpiLauncher.getInstalledUpiApps();
      if (result.apps.length) {
        setUpiApps(result.apps);
        setShowUpiChooser(true);
        return;
      }
      const fallback = await AppLauncher.openUrl({ url: paymentUri });
      setMessage(fallback.completed
        ? 'UPI handoff completed. Return here and enter the UTR after checking your payment receipt.'
        : 'No compatible UPI app was found. Scan the QR code or copy the UPI ID instead.');
    } catch {
      try {
        const fallback = await AppLauncher.openUrl({ url: paymentUri });
        setMessage(fallback.completed
          ? 'UPI handoff completed. Return here and enter the UTR after checking your payment receipt.'
          : 'The UPI app could not be opened. Scan the QR code or copy the UPI ID instead.');
      } catch {
        setMessage('The UPI app could not be opened. Scan the QR code or copy the UPI ID instead.');
      }
    } finally { setOpeningUpi(false); }
  };

  const chooseUpiApp = async (app: InstalledUpiApp) => {
    if (!paymentUri) return;
    setOpeningUpi(true); setShowUpiChooser(false); setError('');
    try {
      const result = await UpiLauncher.launch({ uri: paymentUri, packageName: app.packageName });
      const reference = result.txnRef || result.ApprovalRefNo || result.txnId || '';
      if (/^[0-9]{12}$/.test(reference)) setUtr(reference);
      setMessage('UPI app returned to FRIENDS FUND. Check the actual payment receipt, then enter or confirm its 12-digit UTR. Opening an app or a SUCCESS response never marks a payment as paid.');
    } catch {
      setMessage('The selected UPI app could not complete the handoff. You can still scan the QR code or copy the UPI ID.');
    } finally { setOpeningUpi(false); }
  };

  const createQrDataUrl = async () => {
    if (!paymentUri) throw new Error('UPI QR is not available for this payment.');
    return QRCode.toDataURL(paymentUri, { errorCorrectionLevel: 'H', margin: 4, width: 640, color: { dark: '#06101B', light: '#FFFFFF' } });
  };

  const saveQr = async () => {
    if (!paymentUri) return;
    setError(''); setMessage('');
    try {
      const dataUrl = await createQrDataUrl();
      const base64 = dataUrl.split(',')[1] ?? '';
      if (Capacitor.isNativePlatform()) {
        const saved = await Filesystem.writeFile({ path: `FRIENDS-FUND-UPI-${Date.now()}.png`, directory: Directory.Documents, data: base64, recursive: true });
        setMessage(`QR image saved to Documents (${saved.uri.split('/').pop() ?? 'PNG'}).`);
      } else {
        const link = document.createElement('a'); link.href = dataUrl; link.download = 'FRIENDS-FUND-UPI-QR.png'; link.click();
        setMessage('QR image downloaded to your device.');
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The QR image could not be saved.'); }
  };

  const shareQr = async () => {
    if (!paymentUri) return;
    setError(''); setMessage('');
    try {
      const dataUrl = await createQrDataUrl();
      const base64 = dataUrl.split(',')[1] ?? '';
      if (Capacitor.isNativePlatform()) {
        const saved = await Filesystem.writeFile({ path: `friends-fund-share-${Date.now()}.png`, directory: Directory.Cache, data: base64 });
        await Share.share({ title: 'FRIENDS FUND UPI QR', text: `Pay ${paymentSettings.payeeName} ${formatUpiRupees(amount)}`, files: [saved.uri], dialogTitle: 'Share UPI QR image' });
        setMessage('Choose an app from the Android share sheet to share the QR image.');
      } else {
        const response = await fetch(dataUrl);
        const blob = await response.blob();
        const imageFile = new File([blob], 'friends-fund-upi-qr.png', { type: 'image/png' });
        if (navigator.canShare?.({ files: [imageFile] }) && navigator.share) {
          await navigator.share({ title: 'FRIENDS FUND UPI QR', files: [imageFile] });
        } else {
          const link = document.createElement('a'); link.href = dataUrl; link.download = 'friends-fund-upi-qr.png'; link.click();
          setMessage('Image sharing is unavailable in this browser, so the QR image was downloaded instead.');
          return;
        }
        setMessage('QR image shared.');
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The QR image could not be shared.'); }
  };

  const submitClaim = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile || !fundSettings) return;
    setError(''); setMessage(''); setBusy(true);
    try {
      const validation = validateUtr(utr);
      if (validation) throw new Error(validation);
      if (!paymentSettings.enabled) throw new Error('UPI payments are not currently enabled.');
      if (!targetAvailable) throw new Error('This payment target is no longer unpaid. Refresh and try again.');
      if (hasPendingTarget) throw new Error('You already have a pending claim for this target. Wait for the Admin to review it.');
      if (purpose === 'loan' && (!selectedLoan || amount > Number(selectedLoan.remainingAmount ?? selectedLoan.amount))) throw new Error('Repayment cannot exceed the loan balance.');
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a valid amount.');
      await createPaymentClaim({
        member: profile, purpose, amount, utr, paidDate,
        weekKey: purpose === 'weekly' ? currentWeek : undefined,
        loanId: purpose === 'loan' ? selectedLoan?.id : undefined,
        penaltyId: purpose === 'penalty' ? selectedPenalty?.id : undefined,
      });
      setUtr(''); setPaidDate('');
      await reload();
      setMessage('Sent to Admin for verification. Your payment is recorded only after the Admin approves.');
    } catch (e) { setError(e instanceof Error ? e.message : 'The payment claim could not be submitted.'); }
    finally { setBusy(false); }
  };

  if (profile?.role !== 'member') return <><PageHeading title="Pay by UPI" /><EmptyState title="Member access only" note="This payment page is only for an active member account." /></>;
  if (loading) return <BusyState label="Loading your own payment options…" />;
  if (paymentTab === 'withdraw') return <><PageHeading title="Pay by UPI" subtitle="Members pay the Admin directly; withdrawal requests are reviewed manually." /><div className="payment-segmented" role="tablist"><button type="button" className="is-active" onClick={() => setPaymentTab('deposit')}>Deposit</button><button type="button" onClick={() => setPaymentTab('withdraw')} aria-selected="true">Withdraw</button></div><WithdrawalPanel profile={profile} transactions={transactions} loans={activeLoans} /></>;
  if (!paymentSettingsReadable || !paymentSettings.enabled) return <><PageHeading title="Pay by UPI" /><AlertMessage kind="info">UPI payments are not available right now. Please pay the Admin in cash or ask for help.</AlertMessage>{!paymentSettingsReadable && <button className="button button--quiet" onClick={() => void reload()}>Try again</button>}<Link className="button button--quiet" to="/dashboard">Back to Home</Link></>;

  const purposeLabel = purpose === 'weekly' ? 'Weekly contribution' : purpose === 'loan' ? 'Loan repayment' : 'Penalty';
  return <>
    <PageHeading title="Pay by UPI" subtitle="Pay the Admin directly in your own UPI app, then submit the UTR for review." />
    <div className="payment-segmented" role="tablist"><button type="button" className="is-active" aria-selected="true" onClick={() => setPaymentTab('deposit')}>Deposit</button><button type="button" onClick={() => setPaymentTab('withdraw')}>Withdraw</button></div>
    {loadError && <AlertMessage>{loadError}</AlertMessage>}
    {error && <AlertMessage>{error}</AlertMessage>}{message && <AlertMessage kind="info">{message}</AlertMessage>}
    <div className="cash-disclosure cash-disclosure--panel">This app does not process payments. Pay the Admin directly (cash or UPI); the app only records a UPI claim after Admin verification.</div>
    <section className="panel upi-payee-card">
      <div className="panel-heading"><div><p className="eyebrow">PAY THE ADMIN DIRECTLY</p><h2>{paymentSettings.payeeName}</h2><p>UPI ID</p></div><Smartphone size={20} color="#5ce1ff" /></div>
      <div className="upi-id-row"><strong>{paymentSettings.upiId}</strong><button type="button" className="button button--quiet" onClick={() => void copyUpi()}><Copy size={15} />Copy</button></div>
      {copyMessage && <p className="upi-copy-note" role="status">{copyMessage}</p>}
    </section>

    {!availablePurposes.length ? <EmptyState title="No eligible payment target" note={weekHistory ? 'This week has already been recorded or reversed. Ask the Admin if the record needs correction.' : 'There is no current unpaid week, active loan, or due penalty on your account.'} /> : <>
      <section className="panel upi-target-card">
        <div className="panel-heading"><div><h2>Choose what you are paying</h2><p>Only your own unpaid records are shown.</p></div></div>
        <label className="form-field">Payment type<select value={purpose} onChange={(event) => setPurpose(event.target.value as PaymentPurpose)}>{availablePurposes.map((item) => <option key={item} value={item}>{item === 'weekly' ? 'Current weekly contribution' : item === 'loan' ? 'Active loan repayment' : 'Due penalty'}</option>)}</select></label>
        {purpose === 'weekly' && <div className="upi-target-detail"><span>Current week</span><strong>Week of {currentWeek}</strong><p>Configured amount: {formatUpiRupees(fundSettings?.WEEKLY_CONTRIBUTION ?? 0)}</p></div>}
        {purpose === 'loan' && <>
          {activeLoans.length > 1 && <label className="form-field">Active loan<select value={selectedLoan?.id ?? ''} onChange={(event) => setLoanId(event.target.value)}>{activeLoans.map((loan) => <option key={loan.id} value={loan.id}>{formatINR(loan.remainingAmount ?? loan.amount)} outstanding · {loan.id.slice(0, 7)}</option>)}</select></label>}
          {selectedLoan && <div className="upi-target-detail"><span>Outstanding balance</span><strong>{formatUpiRupees(Number(selectedLoan.remainingAmount ?? selectedLoan.amount))}</strong></div>}
          <label className="form-field">Amount to pay<input type="number" min="0.01" step="0.01" max={Number(selectedLoan?.remainingAmount ?? selectedLoan?.amount ?? 0)} value={loanAmount} onChange={(event) => setLoanAmount(event.target.value)} /></label>
        </>}
        {purpose === 'penalty' && <>
          {duePenalties.length > 1 && <label className="form-field">Due penalty<select value={selectedPenalty?.id ?? ''} onChange={(event) => setPenaltyId(event.target.value)}>{duePenalties.map((penalty) => <option key={penalty.id} value={penalty.id}>{formatINR(penalty.amount)} · {penalty.reason}</option>)}</select></label>}
          {selectedPenalty && <div className="upi-target-detail"><span>Penalty amount</span><strong>{formatUpiRupees(selectedPenalty.amount)}</strong><p>{selectedPenalty.reason}</p></div>}
        </>}
        <div className="upi-amount-total"><span>Amount in your UPI app</span><strong>{formatUpiRupees(amount)}</strong></div>
        {hasPendingTarget && <AlertMessage kind="info">You already have a Pending claim for this target. Wait for the Admin to review it.</AlertMessage>}
        {paymentUri ? <>
          <div className="upi-qr-panel"><div className="upi-qr-panel__title"><QrCode size={16} /><strong>Scan with a UPI app</strong></div><UpiQr value={paymentUri} label={`UPI QR code for ${formatUpiRupees(amount)} to ${paymentSettings.payeeName}`} /><p className="muted small">The note is generic and contains no member name or account details.</p></div>
          <div className="upi-qr-actions"><button type="button" className="button button--gold" disabled={hasPendingTarget || !targetAvailable || openingUpi} onClick={() => void openUpi()}><ArrowUpRight size={17} />{openingUpi ? 'Opening…' : 'Open UPI app'}</button></div><div className="upi-qr-file-actions"><button type="button" className="button button--quiet" onClick={() => void saveQr()}><Download size={16} />Save</button><button type="button" className="button button--quiet" onClick={() => void shareQr()}><Share2 size={16} />Share</button></div>
        </> : <AlertMessage>{paymentUriError || 'Check the amount and contact the Admin if their UPI details are incomplete.'}</AlertMessage>}
      </section>
      {showUpiChooser && <div className="upi-sheet-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowUpiChooser(false); }}><section className="upi-app-sheet" role="dialog" aria-modal="true" aria-labelledby="upi-app-sheet-title"><div className="upi-app-sheet__head"><div><p className="eyebrow">CHOOSE AN APP</p><h2 id="upi-app-sheet-title">Pay with</h2></div><button type="button" className="icon-button" aria-label="Close UPI app chooser" onClick={() => setShowUpiChooser(false)}><X size={18} /></button></div>{upiApps.map((app) => <button type="button" className="upi-app-choice" key={app.packageName} disabled={openingUpi} onClick={() => void chooseUpiApp(app)}>{app.icon ? <img src={app.icon} alt="" /> : <span className="upi-app-choice__fallback"><Smartphone size={18} /></span>}<strong>{app.label}</strong><ArrowUpRight size={16} /></button>)}<p className="muted small">Some UPI apps may refuse or limit intent payments to a personal UPI ID. You can always use the QR code or copy the UPI ID.</p></section></div>}
      {claims.length > 0 && <section className="panel upi-member-claims"><div className="panel-heading"><div><h2>Your payment requests</h2><p>Payments are credited only after Admin verification.</p></div></div><div className="card-list">{[...claims].sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)).slice(0, 5).map((claim) => <article className="upi-member-claim" key={claim.id}><div><strong>{claim.purpose === 'weekly' ? 'Weekly contribution' : claim.purpose === 'loan' ? 'Loan repayment' : 'Penalty'} · {formatUpiRupees(claim.amount)}</strong><small>UTR {claim.utr} · {claim.createdAt?.toDate().toLocaleString('en-IN') ?? 'Recently submitted'}</small>{claim.status === 'rejected' && claim.rejectReason && <small className="upi-reject-reason">Admin reason: {claim.rejectReason}</small>}</div><span className={`upi-claim-status upi-claim-status--${claim.status}`}>{claim.status === 'pending' ? 'Pending Approval' : claim.status.toUpperCase()}</span></article>)}</div></section>}
    </>}

      <section className="panel upi-claim-card">
        <div className="panel-heading"><div><h2>Submit payment reference</h2><p>Only submit this after completing payment in your UPI app.</p></div><CheckCircle2 size={19} color="#5ce1ff" /></div>
        <form className="form-stack" onSubmit={(event) => void submitClaim(event)}>
          <label>12-digit UTR / UPI reference<input inputMode="numeric" autoComplete="off" pattern="[0-9]{12}" minLength={12} maxLength={12} required value={utr} onChange={(event) => setUtr(event.target.value.replace(/\D/g, '').slice(0, 12))} placeholder="Example: 123456789012" aria-describedby="utr-hint" /></label>
          <small id="utr-hint" className={utr && validateUtr(utr) ? 'help-validation-error small' : 'muted small'}>{utr && validateUtr(utr) ? validateUtr(utr) : 'Enter exactly 12 digits from your successful payment receipt.'}</small>
          <label>Payment date (optional)<input type="date" max={localDateKey()} value={paidDate} onChange={(event) => setPaidDate(event.target.value)} /></label>
          <div className="upi-claim-summary"><span>{purposeLabel}{purpose === 'weekly' ? ` · week of ${currentWeek}` : ''}</span><strong>{formatUpiRupees(amount)}</strong></div>
          <button className="button button--gold button--full" disabled={busy || hasPendingTarget || !targetAvailable || !validateUtr(utr) || amount <= 0}>{busy ? 'Sending claim…' : 'I have paid — submit UTR'}</button>
        </form>
        <p className="muted small upi-honesty-note">Submitting a UTR does not mark this as paid. The Admin must match the UTR and amount in their bank app/SMS and approve it.</p>
      </section>
    
    <div className="upi-page-links"><Link to="/transactions" className="link-button">View My payments in History →</Link><Link to="/dashboard" className="link-button">Back to Home</Link></div>
  </>;
}
