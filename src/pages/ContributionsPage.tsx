import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, CalendarDays } from 'lucide-react';
import { Link } from 'react-router-dom';
import { APP_CONFIG, formatINR } from '../constants/config';
import { useAuth, useFundSettings } from '../context';
import type { ContributionRecord, UserProfile } from '../types';
import { indianWeekKey, localDateKey } from '../lib/finance';
import { listContributions, recordCashEntry, reverseWeeklyContribution } from '../services/ledger';
import { listMembers } from '../services/members';
import { AlertMessage, ConfirmDialog, EmptyState, PageHeading, StatusBadge } from '../components';
import { listPaymentClaims, loadPaymentSettings } from '../services/paymentClaims';

const today = () => localDateKey();
function recentWeeks(): string[] {
  const result: string[] = [];
  const date = new Date();
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  for (let index = 0; index < 10; index += 1) {
    result.push(indianWeekKey(date));
    date.setDate(date.getDate() - 7);
  }
  return result;
}

export function ContributionsPage() {
  const { profile } = useAuth();
  const { settings } = useFundSettings();
  const isAdmin = profile?.role === 'admin';
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [contributions, setContributions] = useState<ContributionRecord[]>([]);
  const [week, setWeek] = useState(indianWeekKey(new Date()));
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [confirmMember, setConfirmMember] = useState<UserProfile | null>(null);
  const [reversalTarget, setReversalTarget] = useState<{ member: UserProfile; record: ContributionRecord } | null>(null);
  const [reversalReason, setReversalReason] = useState('');
  const [reversalError, setReversalError] = useState('');
  const [reversalSaving, setReversalSaving] = useState(false);
  const [upiEnabled, setUpiEnabled] = useState(false);
  const [pendingUpiClaims, setPendingUpiClaims] = useState(0);
  const weeks = useMemo(recentWeeks, []);

  const reload = async () => {
    if (!profile) return;
    setBusy(true); setError('');
    void loadPaymentSettings().then((upi) => setUpiEnabled(upi.enabled)).catch(() => setUpiEnabled(false));
    try {
      const [contributionRows, memberRows, paymentClaims] = await Promise.all([
        listContributions(profile.email, isAdmin), isAdmin ? listMembers() : Promise.resolve([profile]),
        isAdmin ? listPaymentClaims('', true) : Promise.resolve([]),
      ]);
      setContributions(contributionRows); setMembers(memberRows);
      setPendingUpiClaims(paymentClaims.filter((claim) => claim.status === 'pending').length);
    } catch (e) { setError(e instanceof Error ? e.message : 'Weekly records could not be loaded.'); }
    finally { setBusy(false); }
  };
  useEffect(() => { void reload(); }, [profile?.email, isAdmin]);

  const activeMembers = members.filter((member) => member.status === 'active' && member.role === 'member');
  const weekRecords = contributions.filter((item) => item.weekKey === week);
  const paid = new Set(weekRecords.map((item) => item.memberEmail));
  const contributionByEmail = new Map(weekRecords.map((item) => [item.memberEmail, item]));
  const paidMembers = activeMembers.filter((member) => paid.has(member.email));
  const unpaidMembers = activeMembers.filter((member) => !paid.has(member.email));
  const amount = settings?.WEEKLY_CONTRIBUTION ?? APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION;
  const collected = weekRecords.reduce((total, item) => total + item.amount, 0);
  const expected = activeMembers.length * amount;
  const progress = expected ? Math.min(100, collected / expected * 100) : 0;
  if (!isAdmin) {
    const ownContribution = weekRecords.find((item) => item.memberEmail === profile?.email);
    const ownWeeks = weeks.map((weekKey) => ({
      weekKey,
      record: contributions.find((item) => item.weekKey === weekKey && item.memberEmail === profile?.email),
    }));
    return <>
      <PageHeading title="My weekly contributions" subtitle="Only your own contribution status and history." action={<label className="week-picker"><CalendarDays size={15} aria-hidden="true" /><select aria-label="Choose contribution week" value={week} onChange={(event) => setWeek(event.target.value)}>{weeks.map((item) => <option key={item} value={item}>Week of {item}</option>)}</select></label>} />
      {error && <AlertMessage>{error}</AlertMessage>}
      <section className="panel weekly-self-card">
        <div className="panel-heading"><div><p className="eyebrow">SELECTED WEEK</p><h2>Week of {week}</h2></div><StatusBadge tone={ownContribution ? 'ok' : 'pending'}>{ownContribution ? 'PAID' : 'UNPAID'}</StatusBadge></div>
        <p className="weekly-self-card__amount">{formatINR(ownContribution?.amount ?? amount)}</p>
        <p className="muted">{ownContribution ? 'Your contribution was recorded.' : 'No contribution is recorded for your account for this week.'}</p>
        {ownContribution && <p className="weekly-self-card__date">Paid on <strong>{ownContribution.date}</strong></p>}
      </section>
      <section className="panel weekly-own-history">
        <div className="panel-heading"><div><h2>My recent weeks</h2><p>Your own status for recent contribution weeks.</p></div></div>
        {busy ? <div className="busy-state">Loading your weekly records…</div> : <div className="card-list">{ownWeeks.map(({ weekKey, record }) => <div className="weekly-own-row" key={weekKey}>
          <div className="list-row__main"><strong>Week of {weekKey}</strong>{record && <span>Paid on {record.date}</span>}</div>
          <span className="money">{record ? formatINR(record.amount) : formatINR(amount)}</span>
          <StatusBadge tone={record ? 'ok' : 'pending'}>{record ? 'PAID' : 'UNPAID'}</StatusBadge>
        </div>)}</div>}
      </section>
      {upiEnabled && <section className="panel upi-home-card"><div className="panel-heading"><div><h2>Pay by UPI</h2><p>Pay the Admin directly, then submit the UTR for review.</p></div></div><Link to="/pay" className="button button--gold">Pay by UPI</Link></section>}
      </>;
  }

  const markPaid = async () => {
    if (!confirmMember || !profile || !settings) return;
    setSaving(true); setError('');
    try {
      await recordCashEntry({ member: confirmMember, type: 'weekly', amount, date: today(), weekKey: week, note: `Weekly contribution for week of ${week}` }, profile.email, settings);
      setConfirmMember(null); await reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'Contribution could not be recorded.'); }
    finally { setSaving(false); }
  };

  const markUnpaid = async (event: FormEvent) => {
    event.preventDefault();
    if (!reversalTarget || !profile) return;
    setReversalSaving(true); setReversalError('');
    try {
      await reverseWeeklyContribution(reversalTarget.record, reversalReason, profile.email);
      setReversalTarget(null); setReversalReason(''); await reload();
    } catch (e) { setReversalError(e instanceof Error ? e.message : 'The weekly entry could not be reversed.'); }
    finally { setReversalSaving(false); }
  };

  return <>
    <PageHeading title="Weekly contributions" subtitle={`${formatINR(amount)} per active member each week`} action={<label className="week-picker"><CalendarDays size={15} /><select aria-label="Choose contribution week" value={week} onChange={(event) => setWeek(event.target.value)}>{weeks.map((item) => <option key={item} value={item}>Week of {item}</option>)}</select></label>} />
    {error && <AlertMessage>{error}</AlertMessage>}
    <section className="panel">
      <div className="panel-heading"><div><h2>Collection progress</h2><p>Week starting {week}</p></div><StatusBadge tone={unpaidMembers.length ? 'pending' : 'ok'}>{paidMembers.length} / {activeMembers.length} PAID</StatusBadge></div>
      <div className="progress-meta"><span>{formatINR(collected)} collected</span><span>{formatINR(Math.max(0, expected - collected))} pending</span></div>
      <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
      <div className="progress-meta"><span>Expected {formatINR(expected)}</span><span>{Math.round(progress)}%</span></div>
    </section>
    <section className="panel upi-home-card"><div className="panel-heading"><div><h2>UPI payment review</h2><p>Verify UTR and amount in your bank app/SMS before approval.</p></div><span className="upi-count-badge" aria-label={`${pendingUpiClaims} pending UPI claims`}>{pendingUpiClaims}</span></div><Link to="/upi-review" className="button button--quiet">Review UPI claims</Link></section>
    <div className="two-column" style={{ marginTop: 14 }}>
      <section className="panel"><div className="panel-heading"><div><h2>Paid</h2><p>Cash or Admin-approved UPI recorded after receipt.</p></div></div>
        {busy ? <div className="busy-state">Loading…</div> : paidMembers.length ? <div className="card-list">{paidMembers.map((member) => {
          const record = contributionByEmail.get(member.email)!;
          const row = <><div className="list-row__main"><strong>{member.fullName}</strong><span>{member.memberId}</span></div><div className="list-row__actions"><span className="money">{formatINR(record.amount)}</span><StatusBadge tone="ok"><Check size={11} />PAID</StatusBadge>{isAdmin && <span className="contribution-row__action">Mark Unpaid</span>}</div></>;
          return isAdmin
            ? <button type="button" className="list-row contribution-row" key={member.email} onClick={() => { setReversalTarget({ member, record }); setReversalReason(''); setReversalError(''); }}>{row}</button>
            : <div className="list-row" key={member.email}>{row}</div>;
        })}</div> : <EmptyState title="No contributions recorded" note="The Admin records a payment after collecting cash." />}
      </section>
      <section className="panel"><div className="panel-heading"><div><h2>Pending</h2><p>These members have no entry for this week.</p></div></div>
        {busy ? <div className="busy-state">Loading…</div> : unpaidMembers.length ? <div className="card-list">{unpaidMembers.map((member) => {
          const row = <><div className="list-row__main"><strong>{member.fullName}</strong><span>{member.memberId}</span></div><div className="list-row__actions"><span className="money">{formatINR(amount)}</span>{isAdmin ? <><StatusBadge tone="pending">UNPAID</StatusBadge><span className="contribution-row__action">Mark Paid</span></> : <StatusBadge tone="pending">PENDING</StatusBadge>}</div></>;
          return isAdmin
            ? <button type="button" className="list-row contribution-row" key={member.email} onClick={() => setConfirmMember(member)}>{row}</button>
            : <div className="list-row" key={member.email}>{row}</div>;
        })}</div> : <EmptyState title="All caught up" note="Every active member has a contribution recorded for this week." />}
      </section>
    </div>
    {confirmMember && <ConfirmDialog title="Record weekly cash?" description={`Confirm that you received ${formatINR(amount)} in person from ${confirmMember.fullName} for the week of ${week}. This creates a permanent ledger entry.`} confirmLabel={saving ? 'Saving…' : 'Record contribution'} onCancel={() => setConfirmMember(null)} onConfirm={() => void markPaid()} />}
    {reversalTarget && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !reversalSaving && setReversalTarget(null)}><section className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="weekly-reversal-title"><p className="eyebrow">WEEKLY PAYMENT CORRECTION</p><h2 id="weekly-reversal-title">Are you sure?</h2><p className="muted">Mark <strong>{reversalTarget.member.fullName}</strong> unpaid for the week of <strong>{week}</strong>? This will reverse {formatINR(reversalTarget.record.amount)} in the ledger and preserve the original entry with a Reversed badge.</p>{reversalError && <AlertMessage>{reversalError}</AlertMessage>}<form className="form-stack" onSubmit={(event) => void markUnpaid(event)}><label>Reason for reversal<textarea required maxLength={240} value={reversalReason} onChange={(event) => setReversalReason(event.target.value)} placeholder="Briefly explain the correction" /></label><div className="dialog-actions"><button type="button" className="button button--quiet" disabled={reversalSaving} onClick={() => setReversalTarget(null)}>Cancel</button><button className="button button--danger" disabled={reversalSaving || !reversalReason.trim()}>{reversalSaving ? 'Saving…' : 'Mark Unpaid'}</button></div></form></section></div>}
  </>;
}
