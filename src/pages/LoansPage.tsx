import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, CircleAlert, HandCoins, ShieldCheck, X } from 'lucide-react';
import { formatINR } from '../constants/config';
import { useAuth, useFundSettings } from '../context';
import type { LoanRecord, MemberDirectoryEntry, PenaltyRecord, UserProfile } from '../types';
import { deadlineStatus, localDateKey } from '../lib/finance';
import { applyLatePenalty, listPenalties } from '../services/ledger';
import { createLoanRequest, decideAsWitness, effectiveLoanStatus, listLoans, recordLoanHandover } from '../services/loans';
import { listMembers, listMemberDirectory, synchronizeMemberDirectory } from '../services/members';
import { AlertMessage, ConfirmDialog, EmptyState, PageHeading, StatusBadge } from '../components';

const today = () => localDateKey();
const ordinal = (number: number) => `${number}${number % 100 >= 11 && number % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[number % 10] ?? 'th')}`;

export function LoansPage() {
  const { profile } = useAuth();
  const { settings } = useFundSettings();
  const isAdmin = profile?.role === 'admin';
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [directory, setDirectory] = useState<MemberDirectoryEntry[]>([]);
  const [penalties, setPenalties] = useState<PenaltyRecord[]>([]);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [showRequest, setShowRequest] = useState(false);
  const [requestAmount, setRequestAmount] = useState('');
  const [requestReason, setRequestReason] = useState('');
  const [selectedWitnesses, setSelectedWitnesses] = useState<string[]>([]);
  const [handover, setHandover] = useState<{ loan: LoanRecord; date: string } | null>(null);
  const [penaltyTarget, setPenaltyTarget] = useState<LoanRecord | null>(null);

  const reload = async () => {
    if (!profile) return;
    setBusy(true); setError('');
    try {
      if (isAdmin) await synchronizeMemberDirectory(profile.email);
      const [loanRows, people, directoryRows, penaltyRows] = await Promise.all([
        listLoans(profile.email, isAdmin, profile.uid ?? undefined), isAdmin ? listMembers() : Promise.resolve([]), listMemberDirectory(), listPenalties(profile.email, isAdmin),
      ]);
      setLoans(loanRows); setMembers(people); setDirectory(directoryRows); setPenalties(penaltyRows);
    } catch (e) { setError(e instanceof Error ? e.message : 'Loan records could not be loaded.'); }
    finally { setBusy(false); }
  };
  useEffect(() => { void reload(); }, [profile?.email, isAdmin]);

  const eligibleWitnesses = useMemo(() => directory.filter((member) => member.status === 'active' && member.uid !== profile?.uid), [directory, profile?.uid]);
  const ownsLoan = (loan: LoanRecord) => loan.borrowerUid === profile?.uid || loan.borrowerEmail === profile?.email;
  const mine = loans.filter(ownsLoan);
  const witnessRequests = loans.filter((loan) => !ownsLoan(loan) && (loan.witnessUids?.includes(profile?.uid ?? '') || loan.witnessEmails?.includes(profile?.email ?? '')));
  const activeOrPending = mine.some((loan) => ['active', 'pending_witnesses'].includes(effectiveLoanStatus(loan)));

  const submitRequest = async (event: FormEvent) => {
    event.preventDefault(); if (!profile || !settings) return;
    setSaving(true); setError(''); setMessage('');
    try {
      const witnessProfiles = eligibleWitnesses.filter((member) => selectedWitnesses.includes(member.uid));
      await createLoanRequest(profile, Number(requestAmount), requestReason, witnessProfiles, settings);
      setShowRequest(false); setRequestAmount(''); setRequestReason(''); setSelectedWitnesses([]); setMessage('Loan request sent to your witnesses. They must approve it before Admin can record cash handover.'); await reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'Loan request could not be submitted.'); }
    finally { setSaving(false); }
  };

  const witnessDecision = async (loan: LoanRecord, decision: 'approved' | 'rejected') => {
    if (!profile) return;
    setSaving(true); setError('');
    try { await decideAsWitness(loan, profile.uid ?? '', profile.email, decision); setMessage(decision === 'approved' ? 'Your approval was recorded.' : 'Your rejection was recorded.'); await reload(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Your decision could not be saved.'); }
    finally { setSaving(false); }
  };

  const confirmHandover = async () => {
    if (!handover || !profile || !settings) return;
    setSaving(true); setError('');
    try { await recordLoanHandover(handover.loan, handover.date, profile.email, settings); setMessage('Cash handover recorded. The repayment deadline starts on that date.'); setHandover(null); await reload(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Cash handover could not be recorded.'); }
    finally { setSaving(false); }
  };

  const confirmPenalty = async () => {
    if (!penaltyTarget || !settings || !profile) return;
    setSaving(true); setError('');
    try { const record = await applyLatePenalty(penaltyTarget, settings, profile.email); setMessage(`${record.reason}; assessed penalty ${formatINR(record.amount)}. Record a separate cash entry when collected.`); setPenaltyTarget(null); await reload(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Penalty could not be applied.'); }
    finally { setSaving(false); }
  };

  const loanStatusLabel = (loan: LoanRecord) => {
    const status = effectiveLoanStatus(loan);
    if (status === 'approved') return 'APPROVED · CASH NOT HANDED OVER';
    return status.replace('_', ' ').toUpperCase();
  };
  const loanTone = (loan: LoanRecord): 'ok' | 'pending' | 'late' | 'neutral' => {
    const status = effectiveLoanStatus(loan);
    return status === 'active' || status === 'approved' ? 'ok' : status === 'rejected' ? 'late' : 'pending';
  };

  return <>
    <PageHeading title="Loans & witnesses" subtitle="Requests need witness decisions. Admin records cash only after an in-person handover." action={!isAdmin ? <button className="button button--gold" disabled={!settings || activeOrPending} onClick={() => setShowRequest(true)}><HandCoins size={15} />Request loan</button> : undefined} />
    <div className="cash-disclosure cash-disclosure--panel">No money moves through FRIENDS FUND. Loan status becomes active only after the Admin records cash handed over in person.</div>
    {error && <AlertMessage>{error}</AlertMessage>}{message && <AlertMessage kind="success">{message}</AlertMessage>}
    {!isAdmin && activeOrPending && <AlertMessage kind="info">You already have a pending request or active loan. Only one active loan per member is allowed.</AlertMessage>}
    {busy ? <div className="busy-state">Loading loan records…</div> : <div className="card-list">
      {mine.map((loan) => {
        const status = effectiveLoanStatus(loan);
        const due = loan.dueAt ? deadlineStatus(loan.dueAt.toDate()) : null;
        const penalty = penalties.find((item) => item.loanId === loan.id);
        return <article className="panel loan-card" key={loan.id}><div className="panel-heading"><div><p className="eyebrow">MY REQUEST · {loan.id.slice(0, 8)}</p><h2>{formatINR(loan.remainingAmount ?? loan.amount)}{loan.remainingAmount !== undefined && loan.remainingAmount !== loan.amount ? ' outstanding' : ''}</h2><p>{loan.reason}</p></div><StatusBadge tone={due?.overdue ? 'late' : loanTone(loan)}>{due?.overdue ? 'OVERDUE' : loanStatusLabel(loan)}</StatusBadge></div>
          {loan.dueAt && <div className="loan-deadline"><span>Due {loan.dueAt.toDate().toLocaleDateString('en-IN')}</span><strong>{due?.overdue ? `${Math.abs(due.daysLeft)} days overdue` : `${due?.daysLeft} days left`}</strong></div>}
          <div className="witness-list"><strong>Witnesses</strong>{loan.witnesses.map((witness) => { const key = witness.uid ?? witness.email ?? ''; const decision = loan.witnessDecisions?.[key] ?? 'pending'; const name = isAdmin ? members.find((person) => person.uid === witness.uid)?.fullName ?? witness.fullName ?? witness.displayName : witness.displayName ?? witness.fullName?.split(/\s+/)[0] ?? 'Member'; return <div className="witness-row" key={key}><span>{name}</span><StatusBadge tone={decision === 'approved' ? 'ok' : decision === 'rejected' ? 'late' : 'pending'}>{decision.toUpperCase()}</StatusBadge></div>; })}</div>
          {penalty && <AlertMessage kind="info">This is your {ordinal(penalty.delayNumber)} delay, penalty {formatINR(penalty.amount)} · {(penalty as PenaltyRecord & { status?: string }).status === 'paid' ? 'paid' : 'due'}.</AlertMessage>}
          {status === 'rejected' && <p className="muted small">At least one witness rejected this request.</p>}
        </article>;
      })}
      {witnessRequests.map((loan) => { const key = loan.witnessUids?.length ? profile?.uid ?? '' : profile?.email ?? ''; const decision = loan.witnessDecisions?.[key] ?? 'pending'; const borrowerName = loan.borrowerDisplayName ?? loan.borrowerName?.split(/\s+/)[0] ?? 'Member'; return <article className="panel" key={`w-${loan.id}`}><div className="panel-heading"><div><p className="eyebrow">WITNESS REQUEST</p><h2>{borrowerName} · {formatINR(loan.amount)}</h2><p>{loan.reason}</p></div><StatusBadge tone="pending">{decision.toUpperCase()}</StatusBadge></div>{decision === 'pending' && <div className="dialog-actions"><button className="button button--danger" disabled={saving} onClick={() => void witnessDecision(loan, 'rejected')}><X size={14} />Reject</button><button className="button button--gold" disabled={saving} onClick={() => void witnessDecision(loan, 'approved')}><Check size={14} />Approve</button></div>}</article>; })}
      {isAdmin && loans.filter((loan) => !mine.some((own) => own.id === loan.id)).map((loan) => {
        const status = effectiveLoanStatus(loan);
        const borrower = members.find((person) => person.uid === loan.borrowerUid || person.email === loan.borrowerEmail);
        const borrowerName = borrower?.fullName ?? loan.borrowerName ?? loan.borrowerDisplayName ?? 'Member';
        const borrowerEmail = borrower?.email ?? loan.borrowerEmail ?? '';
        const due = loan.dueAt ? deadlineStatus(loan.dueAt.toDate()) : null;
        const deadlineKey = loan.dueAt ? `${loan.id}__${loan.dueAt.toMillis()}` : '';
        const existingPenalty = penalties.find((item) => item.id === deadlineKey);
        return <article className="panel loan-card" key={loan.id}><div className="panel-heading"><div><p className="eyebrow">{loan.status === 'active' ? 'ACTIVE LOAN' : 'LOAN REQUEST'}</p><h2>{borrowerName} · {formatINR(loan.remainingAmount ?? loan.amount)}</h2><p>{borrowerEmail} · {loan.reason}</p></div><StatusBadge tone={due?.overdue ? 'late' : loanTone(loan)}>{due?.overdue ? 'OVERDUE' : loanStatusLabel(loan)}</StatusBadge></div>
          {loan.dueAt && <div className="loan-deadline"><span>Due {loan.dueAt.toDate().toLocaleDateString('en-IN')}</span><strong>{due?.overdue ? `${Math.abs(due.daysLeft)} days overdue` : `${due?.daysLeft} days left`}</strong></div>}
          <div className="witness-list"><strong>Witness approvals</strong>{loan.witnesses.map((witness) => { const key = witness.uid ?? witness.email ?? ''; const value = loan.witnessDecisions?.[key] ?? 'pending'; const name = members.find((person) => person.uid === witness.uid)?.fullName ?? witness.fullName ?? witness.displayName; return <div className="witness-row" key={key}><span>{name}</span><StatusBadge tone={value === 'approved' ? 'ok' : value === 'rejected' ? 'late' : 'pending'}>{value.toUpperCase()}</StatusBadge></div>; })}</div>
          <div className="list-row__actions">{status === 'approved' && <button className="button button--gold button--small" onClick={() => setHandover({ loan, date: today() })}><HandCoins size={13} />Record cash handover</button>}{due?.overdue && !existingPenalty && status === 'active' && <button className="button button--danger button--small" onClick={() => setPenaltyTarget(loan)}><CircleAlert size={13} />Apply late penalty</button>}{existingPenalty && <StatusBadge tone={(existingPenalty as PenaltyRecord & { status?: string }).status === 'paid' ? 'ok' : 'pending'}>{(existingPenalty as PenaltyRecord & { status?: string }).status === 'paid' ? 'PENALTY PAID' : `PENALTY DUE ${formatINR(existingPenalty.amount)}`}</StatusBadge>}</div>
        </article>;
      })}
      {!loans.length && <EmptyState title="No loan requests yet" note="A member request will appear here after it has been submitted." icon={<ShieldCheck size={20} />} />}
    </div>}

    {showRequest && <div className="dialog-backdrop"><section className="dialog-card" role="dialog" aria-modal="true"><p className="eyebrow">MEMBER LOAN REQUEST</p><h2>Request a loan</h2><p className="muted small">Maximum {formatINR(settings?.MAX_LOAN ?? 0)}. The Admin records cash only after all witnesses approve.</p>{error && <AlertMessage>{error}</AlertMessage>}<form className="form-stack" onSubmit={(event) => void submitRequest(event)}>
      <label>Amount (₹)<input type="number" min="1" max={settings?.MAX_LOAN} step="1" required value={requestAmount} onChange={(event) => setRequestAmount(event.target.value)} /></label>
      <label>Reason<textarea required value={requestReason} onChange={(event) => setRequestReason(event.target.value)} /></label>
      <div className="field"><span>Choose {settings?.WITNESSES_REQUIRED ?? 0} active members as witnesses ({selectedWitnesses.length} selected)</span><div className="witness-picker">{eligibleWitnesses.map((member) => <label className="checkbox-row" key={member.uid}><input type="checkbox" checked={selectedWitnesses.includes(member.uid)} onChange={(event) => setSelectedWitnesses((prev) => event.target.checked ? [...prev, member.uid] : prev.filter((uid) => uid !== member.uid))} /><span>{member.displayName}</span></label>)}{eligibleWitnesses.length < (settings?.WITNESSES_REQUIRED ?? 0) && <p className="muted small">Not enough active members are available to meet the witness requirement.</p>}</div></div>
      <div className="dialog-actions"><button type="button" className="button button--quiet" onClick={() => setShowRequest(false)}>Cancel</button><button className="button button--gold" disabled={saving || selectedWitnesses.length !== settings?.WITNESSES_REQUIRED}>{saving ? 'Sending…' : 'Send witness request'}</button></div>
    </form></section></div>}
    {handover && <div className="dialog-backdrop"><section className="dialog-card"><p className="eyebrow">IN-PERSON CASH</p><h2>Record loan handover</h2><p className="muted">Confirm {formatINR(handover.loan.amount)} was handed to {handover.loan.borrowerName}. The {settings?.REPAYMENT_DAYS}-day deadline starts on this date.</p><label className="field">Date handed over<input type="date" max={today()} value={handover.date} onChange={(event) => setHandover({ ...handover, date: event.target.value })} /></label><div className="dialog-actions"><button className="button button--quiet" onClick={() => setHandover(null)}>Cancel</button><button className="button button--gold" disabled={saving} onClick={() => void confirmHandover()}>{saving ? 'Saving…' : 'Confirm handover'}</button></div></section></div>}
    {penaltyTarget && <ConfirmDialog title="Apply late penalty?" description={`This deadline has passed. The system will calculate the next delay amount using the current settings (first ${formatINR(settings?.PENALTY_FIRST ?? 0)}, then +${formatINR(settings?.PENALTY_STEP ?? 0)} per missed deadline). The same deadline can only be assessed once. This records an amount due; it does not claim cash was collected.`} confirmLabel={saving ? 'Applying…' : 'Apply penalty'} onCancel={() => setPenaltyTarget(null)} onConfirm={() => void confirmPenalty()} />}
  </>;
}
