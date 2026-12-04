import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowDownLeft, ArrowUpRight, CalendarCheck, CheckCircle2, CircleDollarSign, Clock3, RotateCcw, ShieldAlert, Users, Wallet } from 'lucide-react';
import { APP_CONFIG, formatINR } from '../constants/config';
import { useAuth, useFundSettings } from '../context';
import type { LedgerTransaction, LoanRecord, PenaltyRecord, ContributionRecord, UserProfile } from '../types';
import { indianWeekKey, deadlineStatus } from '../lib/finance';
import { listTransactions, listContributions, listPenalties } from '../services/ledger';
import { listLoans } from '../services/loans';
import { listMembers } from '../services/members';
import { listPaymentClaims, loadPaymentSettings, subscribePaymentClaims } from '../services/paymentClaims';
import { listHelpRequests } from '../services/helpRequests';
import { loadWeeklyPledge } from '../services/weeklyPledges';
import { AlertMessage, BusyState, EmptyState, PageHeading, StatusBadge } from '../components';
import { WithdrawalPanel } from '../components/WithdrawalPanel';
import { loadWithdrawalSettings, subscribeWithdrawals } from '../services/withdrawals';
import type { WithdrawalSettings } from '../types';

export function DashboardPage() {
  const { profile, authUser } = useAuth();
  const { settings } = useFundSettings();
  const isAdmin = profile?.role === 'admin';
  const [transactions, setTransactions] = useState<LedgerTransaction[]>([]);
  const [contributions, setContributions] = useState<ContributionRecord[]>([]);
  const [loans, setLoans] = useState<LoanRecord[]>([]);
  const [penalties, setPenalties] = useState<PenaltyRecord[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [upiEnabled, setUpiEnabled] = useState(false);
  const [pendingUpiClaims, setPendingUpiClaims] = useState(0);
  const [weeklyReminderEnabled, setWeeklyReminderEnabled] = useState<boolean | null>(null);
  const [openHelpRequests, setOpenHelpRequests] = useState(0);
  const [withdrawalSettings, setWithdrawalSettings] = useState<WithdrawalSettings | null>(null);
  const [pendingWithdrawals, setPendingWithdrawals] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!profile) return;
    let live = true;
    void (async () => {
      setBusy(true); setError('');
      try {
        void loadPaymentSettings().then((paymentSettings) => { if (live) setUpiEnabled(paymentSettings.enabled); })
          .catch(() => { if (live) setUpiEnabled(false); });
        void loadWithdrawalSettings().then((value) => { if (live) setWithdrawalSettings(value); })
          .catch(() => { if (live) setWithdrawalSettings(null); });
        if (isAdmin) void listHelpRequests('', true).then((rows) => { if (live) setOpenHelpRequests(rows.filter((request) => request.status === 'open').length); })
          .catch(() => { if (live) setOpenHelpRequests(0); });
        const [transactionRows, contributionRows, loanRows, penaltyRows, memberRows, paymentClaims] = await Promise.all([
          listTransactions(profile.email, isAdmin), listContributions(profile.email, isAdmin),
          listLoans(profile.email, isAdmin, profile.uid ?? undefined), listPenalties(profile.email, isAdmin),
          isAdmin ? listMembers() : Promise.resolve([]),
          isAdmin ? listPaymentClaims('', true) : Promise.resolve([]),
        ]);
        if (!live) return;
        setTransactions(transactionRows); setContributions(contributionRows); setLoans(loanRows); setPenalties(penaltyRows); setMembers(memberRows);
        setPendingUpiClaims(paymentClaims.filter((claim) => claim.status === 'pending').length);
      } catch (e) { if (live) setError(e instanceof Error ? e.message : 'Fund summary could not be loaded.'); }
      finally { if (live) setBusy(false); }
    })();
    return () => { live = false; };
  }, [profile?.email, isAdmin]);


  useEffect(() => {
    if (isAdmin) return subscribePaymentClaims('', true, (rows) => {
      setPendingUpiClaims(rows.filter((claim) => claim.status === 'pending').length);
    }, () => undefined, () => undefined);
    if (profile?.role !== 'member' || !profile.uid) return;
    let active = true;
    void loadWeeklyPledge(profile.uid).then((pledge) => { if (active) setWeeklyReminderEnabled(Boolean(pledge?.enabled)); })
      .catch(() => { if (active) setWeeklyReminderEnabled(false); });
    return () => { active = false; };
  }, [isAdmin, profile?.uid, profile?.role]);

  useEffect(() => {
    if (!isAdmin) { setPendingWithdrawals(0); return; }
    return subscribeWithdrawals('', true, (rows) => setPendingWithdrawals(rows.filter((row) => row.status === 'PENDING').length), () => undefined);
  }, [isAdmin]);

  const currentWeek = indianWeekKey(new Date());
  const weekPaid = contributions.filter((item) => item.weekKey === currentWeek);
  const activeMembers = members.filter((member) => member.role === 'member' && member.status === 'active');
  const balance = useMemo(() => transactions.reduce((sum, item) => sum + (['loan_given', 'reversal', 'withdrawal'].includes(item.type) ? -item.amount : item.amount), 0), [transactions]);
  const activeLoans = loans.filter((loan) => loan.status === 'active');
  const overdueLoans = activeLoans.filter((loan) => loan.dueAt && deadlineStatus(loan.dueAt.toDate()).overdue);
  const currentUserLoan = activeLoans.find((loan) => loan.borrowerUid === profile?.uid || loan.borrowerEmail === profile?.email);
  const duePenalties = penalties.filter((penalty) => penalty.memberEmail === profile?.email && (penalty as PenaltyRecord & { status?: string }).status !== 'paid');
  const penaltyTotal = duePenalties.reduce((sum, item) => sum + item.amount, 0);
  const memberWeekPaid = weekPaid.some((item) => item.memberEmail === profile?.email);
  const loanOverdue = Boolean(currentUserLoan?.dueAt && deadlineStatus(currentUserLoan.dueAt.toDate()).overdue);
  const totalDeposits = transactions.filter((item) => item.memberEmail === profile?.email && item.type === 'weekly').reduce((sum, item) => sum + item.amount, 0);
  const collectedThisWeek = weekPaid.reduce((sum, item) => sum + item.amount, 0);
  const expectedThisWeek = activeMembers.length * (settings?.WEEKLY_CONTRIBUTION ?? APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION);
  const progress = expectedThisWeek ? Math.min(100, collectedThisWeek / expectedThisWeek * 100) : 0;

  if (busy) return <BusyState label="Gathering the latest fund records…" />;
  return <>
    <PageHeading title={isAdmin ? 'Fund overview' : `Hello, ${authUser?.displayName?.trim() || profile?.fullName?.trim() || profile?.username?.trim() || 'Member'}`} subtitle={isAdmin ? 'A clear view of payments confirmed by the Admin.' : 'Your contributions, loan status and recent activity.'} action={<Link to="/transactions" className="button button--quiet button--small">History</Link>} />
    <div className="cash-disclosure cash-disclosure--panel">This app does not process payments. Members pay the Admin directly (cash or UPI) and the app only records what the Admin confirms.</div>
    {error && <AlertMessage>{error}</AlertMessage>}
    {isAdmin ? <>
      <div className="stat-grid">
        <div className="stat-card stat-card--info"><span className="stat-card__label"><CircleDollarSign size={15} /> Fund balance</span><strong className="stat-card__value">{formatINR(balance)}</strong><span className="stat-card__note">From recorded cash transactions</span></div>
        <div className="stat-card stat-card--success"><span className="stat-card__label"><Users size={15} /> Active members</span><strong className="stat-card__value">{activeMembers.length}<small> / {settings?.MAX_MEMBERS}</small></strong><span className="stat-card__note">Configured group limit</span></div>
        <div className={`stat-card ${overdueLoans.length ? 'stat-card--danger' : 'stat-card--warning'}`}><span className="stat-card__label"><Wallet size={15} /> Active loans</span><strong className="stat-card__value">{activeLoans.length}</strong><span className="stat-card__note">{overdueLoans.length} overdue</span></div>
        <div className="stat-card stat-card--danger"><span className="stat-card__label"><ShieldAlert size={15} /> Penalties assessed</span><strong className="stat-card__value">{formatINR(penalties.reduce((sum, item) => sum + item.amount, 0))}</strong><span className="stat-card__note">Received and recorded: {formatINR(transactions.filter((item) => item.type === 'penalty').reduce((sum, item) => sum + item.amount, 0))}</span></div>
      </div>
      <section className="panel">
        <div className="panel-heading"><div><h2>This week’s contributions</h2><p>Week starting {currentWeek} · {formatINR(settings?.WEEKLY_CONTRIBUTION ?? 0)} per active member</p></div><Link to="/contributions" className="link-button">Open weekly list →</Link></div>
        <div className="progress-meta"><span>{formatINR(collectedThisWeek)} received</span><span>{formatINR(Math.max(0, expectedThisWeek - collectedThisWeek))} pending</span></div>
        <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
        <div className="progress-meta"><span>{weekPaid.length} of {activeMembers.length} members paid</span><span>{Math.round(progress)}%</span></div>
      </section>
      <section className="panel upi-home-card"><div className="panel-heading"><div><h2>UPI payment claims</h2><p>Verify each UTR against your bank app/SMS before approving.</p></div><span className="upi-count-badge" aria-label={`${pendingUpiClaims} pending UPI claims`}>{pendingUpiClaims}</span></div><Link to="/upi-review" className="button button--quiet">Review UPI payments</Link></section>
      <section className="panel upi-home-card"><div className="panel-heading"><div><h2>Withdrawal requests</h2><p>Approve requests first; mark paid only after sending the payout.</p></div><span className="upi-count-badge" aria-label={`${pendingWithdrawals} pending withdrawal requests`}>{pendingWithdrawals}</span></div><Link to="/withdrawals" className="button button--quiet">Manage withdrawals</Link></section>
      <section className="panel upi-home-card"><div className="panel-heading"><div><h2>Help requests</h2><p>Review member support messages and attachments.</p></div><span className="upi-count-badge" aria-label={`${openHelpRequests} open help requests`}>{openHelpRequests}</span></div><Link to="/help/inbox" className="button button--quiet">Open Help inbox</Link></section>
      <div className="two-column" style={{ marginTop: 14 }}>
        <section className="panel"><div className="panel-heading"><div><h2>Overdue loans</h2><p>Deadlines are calculated from cash handover.</p></div><Link to="/loans" className="link-button">View loans →</Link></div>
          {overdueLoans.length ? <div className="card-list">{overdueLoans.slice(0, 4).map((loan) => { const borrower = members.find((person) => person.uid === loan.borrowerUid || person.email === loan.borrowerEmail); return <div className="list-row" key={loan.id}><div className="list-row__main"><strong>{borrower?.fullName ?? loan.borrowerName ?? loan.borrowerDisplayName ?? 'Member'} · {formatINR(loan.remainingAmount ?? loan.amount)}</strong><span>Due {loan.dueAt?.toDate().toLocaleDateString('en-IN')}</span></div><StatusBadge tone="late">OVERDUE</StatusBadge></div>; })}</div> : <EmptyState title="No overdue loans" note="An overdue loan will appear here after its deadline." icon={<AlertTriangle size={20} />} />}
        </section>
        <section className="panel"><div className="panel-heading"><div><h2>Quick actions</h2><p>Keep the shared record up to date.</p></div></div><div className="quick-actions"><Link to="/members" className="button button--quiet"><Users size={16} />Members</Link><Link to="/transactions" className="button button--gold"><CircleDollarSign size={16} />Record cash</Link><Link to="/loans" className="button button--quiet"><Wallet size={16} />Loan requests</Link></div></section>
      </div>
    </> : <>
      <div className="stat-grid">
        <div className="stat-card stat-card--success"><span className="stat-card__label"><CalendarCheck size={15} /> My weekly total</span><strong className="stat-card__value">{formatINR(totalDeposits)}</strong><span className="stat-card__note">Contributions recorded so far</span></div>
        <div className={`stat-card ${memberWeekPaid ? 'stat-card--success' : 'stat-card--danger'}`}><span className="stat-card__label">{memberWeekPaid ? <CheckCircle2 size={15} /> : <Clock3 size={15} />} This week</span><strong className="stat-card__value">{memberWeekPaid ? 'PAID' : 'PENDING'}</strong><span className="stat-card__note">{formatINR(settings?.WEEKLY_CONTRIBUTION ?? 0)} due this week</span></div>
        <div className={`stat-card ${currentUserLoan ? (loanOverdue ? 'stat-card--danger' : 'stat-card--warning') : 'stat-card--info'}`}><span className="stat-card__label"><Wallet size={15} /> Loan due</span><strong className="stat-card__value">{currentUserLoan ? formatINR(currentUserLoan.remainingAmount ?? currentUserLoan.amount) : '—'}</strong><span className="stat-card__note">{currentUserLoan?.dueAt ? `Due ${currentUserLoan.dueAt.toDate().toLocaleDateString('en-IN')}` : 'No active loan'}</span></div>
        <div className={`stat-card ${penaltyTotal > 0 ? 'stat-card--danger' : 'stat-card--success'}`}><span className="stat-card__label"><ShieldAlert size={15} /> Penalty due</span><strong className="stat-card__value">{formatINR(penaltyTotal)}</strong><span className="stat-card__note">Assessed by Admin</span></div>
      </div>
      {weeklyReminderEnabled === false && <section className="panel semantic-card semantic-card--warning weekly-reminder-home-card"><div className="panel-heading"><div><h2>Set up your weekly reminder</h2><p>Choose a day and time to receive a reminder on this device.</p></div><Clock3 size={19} /></div><Link to="/profile" className="button button--quiet">Set reminder</Link></section>}
      {withdrawalSettings && <WithdrawalPanel profile={profile!} settings={withdrawalSettings} />}
      {upiEnabled && <section className="panel upi-home-card semantic-card semantic-card--info"><div className="panel-heading"><div><h2>Pay the Admin by UPI</h2><p>Pay directly, then submit your UTR. Admin approval is required.</p></div></div><Link to="/pay" className="button button--gold">Pay by UPI</Link></section>}
      <div className="two-column">
        <section className={`panel semantic-card ${memberWeekPaid ? 'semantic-card--success' : 'semantic-card--danger'}`}><div className="panel-heading"><div><h2>My weekly status</h2><p>Latest recorded contribution week.</p></div><Link to="/contributions" className="link-button">View weeks →</Link></div>
          {memberWeekPaid ? <StatusBadge tone="ok">PAID THIS WEEK</StatusBadge> : <StatusBadge tone="late">PENDING THIS WEEK</StatusBadge>}
          <p className="muted small">The Admin records a payment only after confirming receipt.</p>
        </section>
        <section className="panel semantic-card semantic-card--warning"><div className="panel-heading"><div><h2>My loan</h2><p>Loan decisions and deadlines.</p></div><Link to="/loans" className="link-button">Open loans →</Link></div>
          {currentUserLoan ? <div className="list-row"><div className="list-row__main"><strong>{formatINR(currentUserLoan.remainingAmount ?? currentUserLoan.amount)} remaining</strong><span>{currentUserLoan.dueAt ? `Due ${currentUserLoan.dueAt.toDate().toLocaleDateString('en-IN')}` : 'Waiting for cash handover'}</span></div><StatusBadge tone={currentUserLoan.dueAt && deadlineStatus(currentUserLoan.dueAt.toDate()).overdue ? 'late' : 'pending'}>{currentUserLoan.dueAt ? `${deadlineStatus(currentUserLoan.dueAt.toDate()).daysLeft} days` : 'PENDING'}</StatusBadge></div> : <EmptyState title="No active loan" note="Your requests and witness decisions appear on the loans page." />}
        </section>
      </div>
      <section className="panel" style={{ marginTop: 14 }}><div className="panel-heading"><div><h2>Recent activity</h2><p>Your recorded cash entries.</p></div><Link to="/transactions" className="link-button">Full history →</Link></div>
        {transactions.slice(0, 4).map((row) => { const activityType = row.type === 'weekly' ? 'weekly' : row.type === 'reversal' ? 'reversal' : row.type === 'penalty' ? 'penalty' : row.type === 'loan_given' || row.type === 'repayment' ? 'loan' : row.type === 'withdrawal' ? 'withdrawal' : 'weekly'; const debit = row.type === 'loan_given' || row.type === 'reversal' || row.type === 'withdrawal'; return <div className="list-row recent-activity-row" key={row.id}><div className="recent-activity-icon" data-type={activityType}>{activityType === 'reversal' ? <RotateCcw size={16} /> : activityType === 'penalty' ? <ShieldAlert size={16} /> : activityType === 'loan' || activityType === 'withdrawal' ? <Wallet size={16} /> : <CalendarCheck size={16} />}</div><div className="list-row__main"><strong>{row.type.replace('_', ' ').toUpperCase()}</strong><span>{row.date} · {row.note || 'Cash entry'}</span></div><span className={`money ${debit ? 'money--debit' : 'money--credit'}`}>{debit ? <ArrowDownLeft size={14} /> : <ArrowUpRight size={14} />}{formatINR(row.amount)}</span></div>; })}
        {!transactions.length && <EmptyState title="No activity yet" note="Nothing has been recorded for your account." />}
      </section>
    </>}
  </>;
}
