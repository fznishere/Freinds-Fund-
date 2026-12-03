import { useEffect, useState } from 'react';
import { Check, CircleX, Clock3, CreditCard, IndianRupee, RotateCcw } from 'lucide-react';
import { formatINR } from '../constants/config';
import { useAuth } from '../context';
import type { MemberWithdrawalBalance, UserProfile, Withdrawal } from '../types';
import { adjustMemberWithdrawalBalance, listMemberWithdrawalBalances, listWithdrawals, reviewWithdrawal, setMemberWithdrawalEligibility } from '../services/withdrawals';
import { listMembers } from '../services/members';
import { AlertMessage, ConfirmDialog, EmptyState, PageHeading, StatusBadge } from '../components';

export function WithdrawalsPage() {
  const { profile } = useAuth();
  const [rows, setRows] = useState<Withdrawal[]>([]);
  const [balances, setBalances] = useState<MemberWithdrawalBalance[]>([]);
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [selectedMemberUid, setSelectedMemberUid] = useState('');
  const [adjustment, setAdjustment] = useState('');
  const [adjustmentReason, setAdjustmentReason] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<Withdrawal | null>(null);
  const [action, setAction] = useState<'APPROVE' | 'REJECT' | 'CANCEL' | 'PAID' | null>(null);
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');

  const refresh = async () => {
    if (!profile) return;
    setBusy(true); setError('');
    try { setRows(await listWithdrawals('', true)); setBalances(await listMemberWithdrawalBalances()); setMembers((await listMembers()).filter((member) => member.role === 'member')); }
    catch (e) { setError(e instanceof Error ? e.message : 'Withdrawal requests could not be loaded.'); }
    finally { setBusy(false); }
  };
  useEffect(() => { void refresh(); }, [profile?.uid]);
  if (profile?.role !== 'admin') return <EmptyState title="Admin access only" note="Only the Admin can manage withdrawals." />;

  const execute = async () => {
    if (!selected || !action || !profile) return;
    try { if (action === 'REJECT' && !reason.trim()) throw new Error('Enter a rejection reason.'); await reviewWithdrawal(selected.id, action, profile, reason, reference); setSelected(null); setAction(null); setReason(''); setReference(''); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Withdrawal action failed.'); setSelected(null); setAction(null); }
  };
  const balanceFor = (uid: string) => balances.find((item) => item.uid === uid);
  const selectedMember = members.find((member) => member.uid === selectedMemberUid);
  const adjustBalance = async () => {
    if (!selectedMember || !profile) return;
    try { await adjustMemberWithdrawalBalance(selectedMember.uid!, Number(adjustment), adjustmentReason, profile); setAdjustment(''); setAdjustmentReason(''); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Balance adjustment failed.'); }
  };
  const toggleEligibility = async () => {
    if (!selectedMember || !profile) return;
    try { await setMemberWithdrawalEligibility(selectedMember.uid!, balanceFor(selectedMember.uid!)?.eligible === false, profile.email); await refresh(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Eligibility update failed.'); }
  };
  return <>
    <PageHeading title="Withdrawal management" subtitle="Approve first, then mark PAID only after the actual payout is complete." />
    {error && <AlertMessage>{error}</AlertMessage>}
    <section className="panel withdrawal-admin-card"><div className="panel-heading"><div><h2>Member Withdrawal Management</h2><p>Assign fixed balances and keep an immutable audit trail for every adjustment.</p></div></div><div className="form-grid"><label>Member<select value={selectedMemberUid} onChange={(event) => setSelectedMemberUid(event.target.value)}><option value="">Select a member…</option>{members.map((member) => <option key={member.uid ?? member.email} value={member.uid ?? ''}>{member.fullName} · {member.memberId}</option>)}</select></label>{selectedMember && <div className="withdrawal-details"><span><b>Assigned</b>{formatINR(balanceFor(selectedMember.uid!)?.assignedBalance ?? 0)}</span><span><b>Reserved</b>{formatINR(balanceFor(selectedMember.uid!)?.reservedBalance ?? 0)}</span><span><b>Available</b>{formatINR(Math.max(0, (balanceFor(selectedMember.uid!)?.assignedBalance ?? 0) - (balanceFor(selectedMember.uid!)?.reservedBalance ?? 0)))}</span></div>}</div>{selectedMember && <><div className="form-grid"><label>Increase / decrease (₹)<input type="number" step="0.01" value={adjustment} onChange={(event) => setAdjustment(event.target.value)} placeholder="e.g. 500 or -100" /></label><label>Reason<input maxLength={240} value={adjustmentReason} onChange={(event) => setAdjustmentReason(event.target.value)} placeholder="Required audit reason" /></label></div><div className="withdrawal-actions"><button className="button button--gold button--small" disabled={!adjustment || !adjustmentReason.trim()} onClick={() => void adjustBalance()}>Adjust balance</button><button className="button button--quiet button--small" onClick={() => void toggleEligibility()}>{balanceFor(selectedMember.uid!)?.eligible === false ? 'Enable member withdrawal' : 'Disable member withdrawal'}</button></div></>}</section>
    <div className="stat-grid"><div className="stat-card stat-card--warning"><span className="stat-card__label"><Clock3 size={15} /> Pending</span><strong className="stat-card__value">{rows.filter((row) => row.status === 'PENDING').length}</strong></div><div className="stat-card stat-card--info"><span className="stat-card__label"><IndianRupee size={15} /> Reserved</span><strong className="stat-card__value">{formatINR(rows.filter((row) => ['PENDING', 'APPROVED'].includes(row.status)).reduce((sum, row) => sum + row.amount, 0))}</strong></div></div>
    {busy ? <div className="busy-state">Loading withdrawal requests…</div> : rows.length ? <div className="card-list admin-withdrawal-list">{rows.map((row) => <article className="panel withdrawal-admin-card" key={row.id}><div className="panel-heading"><div><h2>{row.memberName} · {formatINR(row.amount)}</h2><p>{row.memberId} · {row.method === 'bank' ? 'Bank account' : 'UPI'} · {row.createdAt?.toDate().toLocaleString('en-IN') ?? 'Submitted'}</p></div><StatusBadge tone={row.status === 'PAID' ? 'ok' : row.status === 'REJECTED' || row.status === 'CANCELLED' ? 'late' : row.status === 'PENDING' ? 'pending' : 'neutral'}>{row.status}</StatusBadge></div><div className="withdrawal-details"><span><b>Holder</b>{row.holderName}</span>{row.method === 'bank' ? <><span><b>Account</b>{row.accountNumber}</span><span><b>IFSC</b>{row.ifscCode}</span></> : <span><b>UPI ID</b>{row.upiId}</span>}<span><b>Reserved</b>{formatINR(balanceFor(row.memberUid)?.reservedBalance ?? row.reservedAmount)}</span></div><div className="withdrawal-actions">{row.status === 'PENDING' && <><button className="button button--gold button--small" onClick={() => { setSelected(row); setAction('APPROVE'); }}><Check size={15} />Approve</button><button className="button button--danger button--small" onClick={() => { setSelected(row); setAction('REJECT'); }}><CircleX size={15} />Reject</button></>}{row.status === 'APPROVED' && <><button className="button button--gold button--small" onClick={() => { setSelected(row); setAction('PAID'); }}><CreditCard size={15} />Mark as paid</button><button className="button button--quiet button--small" onClick={() => { setSelected(row); setAction('CANCEL'); }}><RotateCcw size={15} />Cancel</button></>}</div></article>)}</div> : <EmptyState title="No withdrawal requests" note="New member requests will appear here." />}
    {selected && action && <ConfirmDialog title={`${action === 'PAID' ? 'Mark withdrawal as PAID?' : `${action} withdrawal request?`}`} description={action === 'PAID' ? 'Confirm the payout has actually been completed. This permanently deducts the reserved amount.' : action === 'APPROVE' ? 'Approval keeps the reservation. It does not mean money has been transferred.' : 'This action is final for the current request and will release its reservation where applicable.'} confirmLabel="Confirm" onCancel={() => { setSelected(null); setAction(null); }} onConfirm={() => void execute()}>{(action === 'REJECT') && <label>Rejection reason<input autoFocus value={reason} onChange={(event) => setReason(event.target.value)} maxLength={240} /></label>}{action === 'PAID' && <label>Payout reference (optional)<input autoFocus value={reference} onChange={(event) => setReference(event.target.value)} maxLength={120} /></label>}</ConfirmDialog>}
  </>;
}
