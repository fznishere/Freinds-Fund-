import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Check, CircleAlert, Clock3, Copy, Search, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatINR } from '../constants/config';
import { useAuth } from '../context';
import { formatUpiRupees } from '../lib/upi';
import type { PaymentClaim, PaymentClaimStatus } from '../types';
import { AlertMessage, BusyState, ConfirmDialog, EmptyState, PageHeading, StatusBadge } from '../components';
import { approvePaymentClaim, listPaymentClaims, rejectPaymentClaim, subscribePaymentClaims } from '../services/paymentClaims';

const filters: Array<{ value: PaymentClaimStatus; label: string }> = [
  { value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' },
];

function claimPurpose(claim: PaymentClaim): string {
  if (claim.purpose === 'weekly') return `Weekly contribution · week of ${claim.weekKey}`;
  if (claim.purpose === 'loan') return `Loan repayment · ${claim.loanId.slice(0, 8)}`;
  return `Penalty · ${claim.penaltyId.slice(0, 8)}`;
}

export function AdminPaymentReviewPage() {
  const { profile } = useAuth();
  const [claims, setClaims] = useState<PaymentClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [filter, setFilter] = useState<PaymentClaimStatus>('pending');
  const [search, setSearch] = useState('');
  const [approveTarget, setApproveTarget] = useState<PaymentClaim | null>(null);
  const [rejectTarget, setRejectTarget] = useState<PaymentClaim | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [busyId, setBusyId] = useState('');
  const [copyMessage, setCopyMessage] = useState('');
  const [newRequestCount, setNewRequestCount] = useState(0);

  const reload = async () => {
    if (profile?.role !== 'admin') return;
    setLoading(true); setError('');
    try { setClaims(await listPaymentClaims('', true)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Payment claims could not be loaded.'); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    if (profile?.role !== 'admin') { setLoading(false); return; }
    let live = true;
    const unsubscribe = subscribePaymentClaims('', true, (rows) => {
      if (live) { setClaims(rows); setLoading(false); }
    }, (count) => { if (live) setNewRequestCount((current) => current + count); }, (issue) => {
      if (live) { setError(issue.message || 'Payment requests could not be updated in real time.'); setLoading(false); }
    });
    return () => { live = false; unsubscribe(); };
  }, [profile?.uid, profile?.role]);

  const counts = useMemo(() => ({
    pending: claims.filter((claim) => claim.status === 'pending').length,
    approved: claims.filter((claim) => claim.status === 'approved').length,
    rejected: claims.filter((claim) => claim.status === 'rejected').length,
  }), [claims]);
  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return claims.filter((claim) => claim.status === filter && (!term || [
      claim.memberName, claim.memberEmail, claim.memberId, claim.utr, claim.purpose, claim.weekKey, claim.loanId, claim.penaltyId,
    ].join(' ').toLowerCase().includes(term)));
  }, [claims, filter, search]);

  const copyUtr = async (value: string) => {
    try { await navigator.clipboard.writeText(value); setCopyMessage(`UTR ${value} copied.`); }
    catch { setCopyMessage('Clipboard unavailable. Select the UTR text to copy it.'); }
  };
  const approve = async () => {
    if (!approveTarget || !profile) return;
    setBusyId(approveTarget.id); setError(''); setMessage('');
    try {
      const transactionId = await approvePaymentClaim(approveTarget.utr, profile.email);
      setApproveTarget(null);
      setMessage(`Approved and recorded in the ledger (${transactionId.slice(0, 8)}).`);
      await reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'The claim could not be approved.'); }
    finally { setBusyId(''); }
  };
  const reject = async (event: FormEvent) => {
    event.preventDefault();
    if (!rejectTarget || !profile) return;
    setBusyId(rejectTarget.id); setError(''); setMessage('');
    try {
      await rejectPaymentClaim(rejectTarget.utr, rejectReason, profile.email);
      setRejectTarget(null); setRejectReason('');
      setMessage('Claim rejected, reason saved, and its active UTR/target locks released. The member can submit a corrected, different UTR.');
      await reload();
    } catch (e) { setError(e instanceof Error ? e.message : 'The claim could not be rejected.'); }
    finally { setBusyId(''); }
  };

  if (profile?.role !== 'admin') return <><PageHeading title="UPI claim review" /><EmptyState title="Admin access only" note="Only the Admin can inspect and review payment claims." /></>;
  const tone = (status: PaymentClaimStatus): 'ok' | 'pending' | 'late' => status === 'approved' ? 'ok' : status === 'rejected' ? 'late' : 'pending';

  return <>
    <PageHeading title="UPI claim review" subtitle="Verify each claim against your bank app or SMS before approving." action={<Link to="/contributions" className="button button--quiet">Weekly</Link>} />
    <div className="cash-disclosure cash-disclosure--panel upi-review-warning"><CircleAlert size={16} /><span><strong>Match the UTR and amount with your bank SMS before approving.</strong> Confirm that payment succeeded in your bank app/SMS and that the member and purpose match. Approval creates the ledger entry; it does not contact a bank or reverse a payment.</span></div>
    {error && <AlertMessage>{error}</AlertMessage>}{newRequestCount > 0 && <AlertMessage kind="success">{newRequestCount} new payment request{newRequestCount === 1 ? '' : 's'} received. The list is updating live.</AlertMessage>}{message && <AlertMessage kind="success">{message}</AlertMessage>}
    {copyMessage && <p className="upi-copy-note" role="status">{copyMessage}</p>}
    <section className="panel upi-review-panel">
      <div className="upi-review-filters" role="tablist" aria-label="Filter payment claims">{newRequestCount > 0 && <button type="button" className="upi-new-requests" onClick={() => setNewRequestCount(0)}>NEW +{newRequestCount}</button>}
        {filters.map((item) => <button key={item.value} type="button" role="tab" aria-selected={filter === item.value} className={filter === item.value ? 'is-active' : ''} onClick={() => setFilter(item.value)}>{item.label}<span>{counts[item.value]}</span></button>)}
      </div>
      <label className="chat-search upi-review-search"><Search size={16} aria-hidden="true" /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search member, UTR, purpose…" aria-label="Search payment claims" /></label>
      {loading ? <BusyState label="Loading UPI claims…" /> : visible.length ? <div className="card-list upi-claim-list">
        {visible.map((claim) => <article key={claim.id} className="upi-claim-row">
          <div className="upi-claim-row__head"><div><strong>{claim.memberName}</strong><span>{claim.memberId} · {claimPurpose(claim)}</span></div><StatusBadge tone={tone(claim.status)}>{claim.status.toUpperCase()}</StatusBadge></div>
          <div className="upi-claim-row__data"><span>Claimed amount</span><strong>{formatUpiRupees(claim.amount)}</strong></div>
          <div className="upi-claim-row__data"><span>UTR / UPI reference</span><div className="upi-utr-value"><strong>{claim.utr}</strong><button type="button" className="icon-button" aria-label={`Copy UTR ${claim.utr}`} onClick={() => void copyUtr(claim.utr)}><Copy size={15} /></button></div></div>
          <div className="upi-claim-row__meta"><span><Clock3 size={13} />Submitted {claim.createdAt?.toDate().toLocaleString('en-IN') ?? 'recently'}</span>{claim.paidDate && <span>Member-entered date: {claim.paidDate}</span>}</div>
          {claim.status === 'rejected' && claim.rejectReason && <AlertMessage kind="info">Reason: {claim.rejectReason}</AlertMessage>}
          {claim.status === 'approved' && <p className="upi-claim-row__review">Approved by {claim.reviewedBy || 'Admin'} · ledger entry recorded.</p>}
          {claim.status === 'pending' && <div className="upi-claim-actions"><button type="button" className="button button--gold" disabled={Boolean(busyId)} onClick={() => setApproveTarget(claim)}><Check size={16} />Verify & approve</button><button type="button" className="button button--quiet" disabled={Boolean(busyId)} onClick={() => { setRejectTarget(claim); setRejectReason(''); }}><X size={16} />Reject</button></div>}
        </article>)}
      </div> : <EmptyState title={`No ${filter} claims`} note={search ? 'Try a different search term.' : 'Claims will appear here after a member submits a UTR.'} />}
    </section>

    {approveTarget && <ConfirmDialog
      title="Verify and approve this UPI claim?"
      description={`Confirm you checked your bank app/SMS and verified that ${approveTarget.memberName} paid ${formatINR(approveTarget.amount)} for ${claimPurpose(approveTarget)} with UTR ${approveTarget.utr}. Approval will append the existing ledger record and update this target. No payment is made by the app.`}
      confirmLabel={busyId === approveTarget.id ? 'Saving…' : 'I verified it — approve'}
      onCancel={() => { if (!busyId) setApproveTarget(null); }} onConfirm={() => void approve()}
    />}
    {rejectTarget && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !busyId && setRejectTarget(null)}><section className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="upi-reject-title"><p className="eyebrow">REJECT UPI CLAIM</p><h2 id="upi-reject-title">Reject {rejectTarget.memberName}'s claim?</h2><p className="muted">The member's ledger stays unpaid. The reason is visible to that member. They can submit a corrected claim with a different UTR.</p><form className="form-stack" onSubmit={(event) => void reject(event)}><label>Reason (required)<textarea maxLength={240} minLength={1} required value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} placeholder="For example, UTR or amount does not match the bank record" /></label><div className="dialog-actions"><button type="button" className="button button--quiet" disabled={Boolean(busyId)} onClick={() => setRejectTarget(null)}>Cancel</button><button className="button button--danger" disabled={Boolean(busyId) || !rejectReason.trim()}>{busyId === rejectTarget.id ? 'Saving…' : 'Reject claim'}</button></div></form></section></div>}
  </>;
}
