import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Plus, Search, CircleDollarSign, ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { APP_CONFIG, formatINR } from '../constants/config';
import { useAuth, useFundSettings } from '../context';
import { indianWeekKey, localDateKey, signedLedgerAmount } from '../lib/finance';
import type { LedgerTransaction, LoanRecord, PenaltyRecord, PaymentClaim, UserProfile } from '../types';
import { listTransactions, listPenalties, recordCashEntry } from '../services/ledger';
import { effectiveLoanStatus, listLoans, recordLoanHandover } from '../services/loans';
import { listMembers } from '../services/members';
import { AlertMessage, ConfirmDialog, EmptyState, PageHeading, StatusBadge } from '../components';
import { LedgerPdfExport } from '../components/LedgerPdfExport';
import { listPaymentClaims, loadPaymentSettings } from '../services/paymentClaims';
import { formatUpiRupees } from '../lib/upi';

const today = () => localDateKey();
type EntryType = 'weekly' | 'repayment' | 'penalty' | 'loan_given';

function CashEntryDialog({
  members, loans, penalties, onClose, onDone,
}: { members: UserProfile[]; loans: LoanRecord[]; penalties: PenaltyRecord[]; onClose: () => void; onDone: () => Promise<void> }) {
  const { profile } = useAuth();
  const { settings } = useFundSettings();
  const [memberEmail, setMemberEmail] = useState('');
  const [type, setType] = useState<EntryType>('weekly');
  const [amount, setAmount] = useState(String(settings?.WEEKLY_CONTRIBUTION ?? APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION));
  const [date, setDate] = useState(today());
  const [note, setNote] = useState('');
  const [weekKey, setWeekKey] = useState(indianWeekKey(new Date()));
  const [loanId, setLoanId] = useState('');
  const [penaltyId, setPenaltyId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  const selectedMember = members.find((item) => item.email === memberEmail);
  const memberLoans = loans.filter((loan) => (loan.borrowerUid === selectedMember?.uid || loan.borrowerEmail === memberEmail) && loan.status === 'active');
  const approvalLoans = loans.filter((loan) => (loan.borrowerUid === selectedMember?.uid || loan.borrowerEmail === memberEmail) && effectiveLoanStatus(loan) === 'approved');
  const memberPenalties = penalties.filter((item) => item.memberEmail === memberEmail && (item as PenaltyRecord & { status?: string }).status !== 'paid');

  useEffect(() => {
    if (type === 'weekly' && settings) setAmount(String(settings.WEEKLY_CONTRIBUTION));
    if (selectedMember && type === 'repayment' && memberLoans.length === 1) setLoanId(memberLoans[0].id);
    if (selectedMember && type === 'loan_given' && approvalLoans.length === 1) setLoanId(approvalLoans[0].id);
    if (selectedMember && type === 'penalty' && memberPenalties.length === 1) { setPenaltyId(memberPenalties[0].id); setAmount(String(memberPenalties[0].amount)); }
  }, [type, memberEmail, settings?.WEEKLY_CONTRIBUTION, loans.length, penalties.length]);

  const commit = async () => {
    if (!profile || !settings || !selectedMember) { setError('Choose a member first.'); setConfirmation(false); return; }
    setBusy(true); setError('');
    try {
      if (type === 'loan_given') {
        const loan = approvalLoans.find((item) => item.id === loanId);
        if (!loan) throw new Error('Choose an approved request after all witnesses have approved.');
        await recordLoanHandover(loan, date, profile.email, settings);
      } else {
        await recordCashEntry({
          member: selectedMember, type, amount: Number(amount), date, note,
          weekKey: type === 'weekly' ? weekKey : undefined,
          loanId: type === 'repayment' ? loanId : undefined,
          penaltyId: type === 'penalty' ? penaltyId : undefined,
        }, profile.email, settings);
      }
      setConfirmation(false); onClose(); await onDone();
    } catch (e) { setError(e instanceof Error ? e.message : 'Cash entry could not be saved.'); setConfirmation(false); }
    finally { setBusy(false); }
  };

  const askConfirm = (event: FormEvent) => { event.preventDefault(); setError(''); setConfirmation(true); };
  const amountValue = Number(amount);
  return <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className="dialog-card" role="dialog" aria-modal="true"><p className="eyebrow">IN-PERSON CASH ONLY</p><h2>Record a cash entry</h2><p className="muted small">This entry is permanent. Confirm cash was actually received or handed over.</p>{error && <AlertMessage>{error}</AlertMessage>}
    <form className="form-stack" onSubmit={askConfirm}>
      <label>Member<select required value={memberEmail} onChange={(event) => { setMemberEmail(event.target.value); setLoanId(''); setPenaltyId(''); }}><option value="">Choose member…</option>{members.filter((item) => item.role === 'member').map((item) => <option key={item.email} value={item.email}>{item.fullName} · {item.memberId}</option>)}</select></label>
      <label>Entry type<select value={type} onChange={(event) => { const value = event.target.value as EntryType; setType(value); setLoanId(''); setPenaltyId(''); }}>{[['weekly','Weekly'],['repayment','Loan repayment'],['penalty','Penalty collected'],['loan_given','Loan given']].map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      {type === 'weekly' && <label>Choose any date in the contribution week<input type="date" value={weekKey} required onChange={(event) => { const value = event.target.value; setWeekKey(value ? indianWeekKey(new Date(`${value}T12:00:00`)) : ''); }} /></label>}
      {type === 'repayment' && <label>Active loan<select required value={loanId} onChange={(event) => setLoanId(event.target.value)}><option value="">Choose loan…</option>{memberLoans.map((loan) => <option key={loan.id} value={loan.id}>{formatINR(loan.remainingAmount ?? loan.amount)} outstanding · {loan.id.slice(0, 7)}</option>)}</select></label>}
      {type === 'loan_given' && <label>Approved request<select required value={loanId} onChange={(event) => setLoanId(event.target.value)}><option value="">Choose approved request…</option>{approvalLoans.map((loan) => <option key={loan.id} value={loan.id}>{formatINR(loan.amount)} · {selectedMember?.fullName}</option>)}</select></label>}
      {type === 'penalty' && <label>Assessed penalty<select required value={penaltyId} onChange={(event) => { setPenaltyId(event.target.value); const item = memberPenalties.find((row) => row.id === event.target.value); if (item) setAmount(String(item.amount)); }}><option value="">Choose penalty…</option>{memberPenalties.map((penalty) => <option key={penalty.id} value={penalty.id}>{formatINR(penalty.amount)} · {penalty.reason}</option>)}</select></label>}
      {type !== 'loan_given' && <label>Amount (₹)<input type="number" min="1" step="1" required value={amount} disabled={type === 'weekly' || type === 'penalty'} onChange={(event) => setAmount(event.target.value)} /></label>}
      <label>Date cash was {type === 'loan_given' ? 'handed over' : 'received'}<input type="date" max={today()} required value={date} onChange={(event) => setDate(event.target.value)} /></label>
      <label>Note (optional)<input value={note} onChange={(event) => setNote(event.target.value)} placeholder="Short note" /></label>
      <div className="dialog-actions"><button type="button" className="button button--quiet" onClick={onClose}>Cancel</button><button className="button button--gold" disabled={busy}><CircleDollarSign size={15} />Continue</button></div>
    </form>
    {confirmation && <ConfirmDialog title="Are you sure?" description={`Record ${type.replace('_', ' ')}${type !== 'loan_given' ? ` for ₹${amountValue.toLocaleString('en-IN')}` : ''} for ${selectedMember?.fullName ?? 'this member'} on ${date}. This records an in-person cash event and cannot be edited or deleted.`} confirmLabel={busy ? 'Saving…' : 'Confirm cash entry'} onCancel={() => setConfirmation(false)} onConfirm={() => void commit()} />}
  </section></div>;
}

export function TransactionsPage() {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [penalties, setPenalties] = useState<PenaltyRecord[]>([]);
  const [paymentClaims, setPaymentClaims] = useState<PaymentClaim[]>([]);
  const [upiEnabled, setUpiEnabled] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [showEntry, setShowEntry] = useState(false);
  const [typeFilter, setTypeFilter] = useState('all');
  const [memberFilter, setMemberFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const reload = async () => {
    if (!profile) return;
    setBusy(true); setError('');
    if (!isAdmin) void loadPaymentSettings().then((settings) => setUpiEnabled(settings.enabled)).catch(() => setUpiEnabled(false));
    else setUpiEnabled(false);
    try {
      const [rows, people, loanRows, penaltyRows, claimRows] = await Promise.all([
        listTransactions(profile.email, isAdmin), isAdmin ? listMembers() : Promise.resolve([]),
        listLoans(profile.email, isAdmin), listPenalties(profile.email, isAdmin),
        isAdmin ? Promise.resolve([]) : listPaymentClaims(profile.uid ?? '', false),
      ]);
      setTransactions(rows); setMembers(people); setLoans(loanRows); setPenalties(penaltyRows);
      setPaymentClaims(claimRows);
    } catch (e) { setError(e instanceof Error ? e.message : 'Cash history could not be loaded.'); }
    finally { setBusy(false); }
  };
  useEffect(() => { void reload(); }, [profile?.email, isAdmin]);

  const rowsWithBalance = useMemo(() => {
    const reversedIds = new Set(transactions.flatMap((item) => item.type === 'reversal' && item.reversalOf ? [item.reversalOf] : []));
    const ascending = [...transactions].sort((a, b) => a.date.localeCompare(b.date)
      || (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0) || a.id.localeCompare(b.id));
    let balance = 0;
    const byId = new Map<string, number>();
    ascending.forEach((item) => { balance += signedLedgerAmount(item.type, item.amount); byId.set(item.id, balance); });
    return [...transactions].sort((a, b) => b.date.localeCompare(a.date)
      || (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0) || b.id.localeCompare(a.id))
      .map((item) => ({ ...item, runningBalance: byId.get(item.id) ?? 0, reversed: reversedIds.has(item.id) }));
  }, [transactions]);
  const filtered = rowsWithBalance.filter((row) => (typeFilter === 'all' || row.type === typeFilter)
    && (memberFilter === 'all' || row.memberEmail === memberFilter)
    && (!fromDate || row.date >= fromDate) && (!toDate || row.date <= toDate));
  const balance = transactions.reduce((sum, row) => sum + signedLedgerAmount(row.type, row.amount), 0);

  return <>
    <PageHeading title="History" subtitle="Append-only ledger of payments confirmed by the Admin and completed withdrawal payouts." action={isAdmin ? <button className="button button--gold" onClick={() => setShowEntry(true)}><Plus size={15} />Record cash</button> : upiEnabled ? <Link to="/pay" className="button button--gold">Pay by UPI</Link> : undefined} />
    {error && <AlertMessage>{error}</AlertMessage>}
    <div className="stat-grid stat-grid--compact"><div className="stat-card stat-card--success"><span className="stat-card__label">{isAdmin ? 'Fund balance' : 'Your ledger balance'}</span><strong className="stat-card__value">{formatINR(balance)}</strong><span className="stat-card__note">{isAdmin ? 'Current recorded ledger balance' : 'From your own recorded cash entries'}</span></div><div className="stat-card stat-card--info"><span className="stat-card__label">{isAdmin ? 'Entries' : 'My entries'}</span><strong className="stat-card__value">{transactions.length}</strong><span className="stat-card__note">No edit or delete</span></div></div>
    <div className="cash-disclosure cash-disclosure--panel">This app does not process payments. It records only cash or direct UPI payments confirmed by the Admin. Corrections to ledger entries must be added as a reversal with a reason.</div>
    {!isAdmin && paymentClaims.length > 0 && <section className="panel my-payments-panel"><div className="panel-heading"><div><h2>My payments</h2><p>UPI claims for your account only.</p></div></div><div className="card-list">{paymentClaims.map((claim) => <article key={claim.id} className="list-row my-payment-row"><div className="list-row__main"><strong>{claim.purpose === 'weekly' ? `Weekly · week of ${claim.weekKey}` : claim.purpose === 'loan' ? 'Loan repayment' : 'Penalty payment'}</strong><span>{claim.utr} · Submitted {claim.createdAt?.toDate().toLocaleString('en-IN') ?? 'recently'}</span>{claim.status === 'pending' && <span>Pending Approval — awaiting Admin verification; this is not yet recorded as paid.</span>}{claim.status === 'approved' && <span>Approved by Admin; recorded in your ledger.</span>}{claim.status === 'rejected' && <span>Admin reason: {claim.rejectReason || 'Not provided'}</span>}</div><div className="my-payment-row__status"><strong>{formatUpiRupees(claim.amount)}</strong><StatusBadge tone={claim.status === 'approved' ? 'ok' : claim.status === 'rejected' ? 'late' : 'pending'}>{claim.status === 'pending' ? 'Pending Approval' : claim.status.toUpperCase()}</StatusBadge></div></article>)}</div></section>}
    {profile && <LedgerPdfExport transactions={transactions} profile={profile} members={members} isAdmin={isAdmin} />}
    <section className="panel">
      <div className="toolbar"><label className="search-field"><Search size={14} /><select aria-label="Filter transaction type" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="all">All types</option><option value="weekly">Weekly</option><option value="repayment">Loan repayment</option><option value="penalty">Penalty</option><option value="loan_given">Loan given</option><option value="reversal">Reversal</option><option value="withdrawal">Withdrawal paid</option></select></label>{isAdmin && <select aria-label="Filter member" value={memberFilter} onChange={(event) => setMemberFilter(event.target.value)}><option value="all">All members</option>{members.map((member) => <option key={member.email} value={member.email}>{member.fullName}</option>)}</select>}<input type="date" aria-label="From date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /><input type="date" aria-label="To date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></div>
      {busy ? <div className="busy-state">Loading transactions…</div> : filtered.length ? <div className="table-wrap"><table><thead><tr><th>Date</th>{isAdmin && <th>Member</th>}<th>Type</th><th>Amount</th><th>Running balance</th><th>Note</th></tr></thead><tbody>{filtered.map((row) => <tr key={row.id}><td>{row.date}</td>{isAdmin && <td>{row.memberName}</td>}<td>{row.reversed ? <StatusBadge tone="neutral">REVERSED</StatusBadge> : <StatusBadge tone={row.type === 'loan_given' || row.type === 'reversal' ? 'late' : 'neutral'}>{row.type.replace('_', ' ').toUpperCase()}</StatusBadge>}</td><td className="money">{row.type === 'loan_given' || row.type === 'reversal' || row.type === 'withdrawal' ? <ArrowDownLeft size={13} /> : <ArrowUpRight size={13} />}{formatINR(row.amount)}</td><td>{formatINR(row.runningBalance)}</td><td>{row.note || row.reason || '—'}</td></tr>)}</tbody></table></div> : <EmptyState title="No ledger entries found" note="Change filters or wait for a payment or withdrawal payout confirmed by the Admin." />}
    </section>
    {showEntry && <CashEntryDialog members={members} loans={loans} penalties={penalties} onClose={() => setShowEntry(false)} onDone={reload} />}
  </>;
}
