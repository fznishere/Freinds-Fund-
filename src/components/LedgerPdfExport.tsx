import { useMemo, useState } from 'react';
import { Download, FileText } from 'lucide-react';
import { downloadLedgerPdf } from '../services/ledgerPdf';
import type { LedgerTransaction, UserProfile } from '../types';
import { AlertMessage, EmptyState } from '../components';

interface Props {
  transactions: LedgerTransaction[];
  profile: UserProfile;
  members: UserProfile[];
  isAdmin: boolean;
}

const localKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
function monthStart(monthOffset = 0): string {
  const now = new Date();
  return localKey(new Date(now.getFullYear(), now.getMonth() + monthOffset, 1));
}
function monthEnd(monthOffset = 0): string {
  const now = new Date();
  return localKey(new Date(now.getFullYear(), now.getMonth() + monthOffset + 1, 0));
}

export function LedgerPdfExport({ transactions, profile, members, isAdmin }: Props) {
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [memberEmail, setMemberEmail] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const person = isAdmin && memberEmail !== 'all' ? members.find((item) => item.email === memberEmail) : undefined;
  const scopedTransactions = useMemo(() => (isAdmin && person
    ? transactions.filter((row) => row.memberEmail === person.email)
    : isAdmin ? transactions : transactions.filter((row) => row.memberEmail === profile.email)), [transactions, isAdmin, person, profile.email]);
  const matchingRange = scopedTransactions.filter((row) => (!fromDate || row.date >= fromDate) && (!toDate || row.date <= toDate));

  const setQuickRange = (range: 'this-month' | 'last-month' | 'last-three' | 'financial-year' | 'all') => {
    const today = localKey(new Date());
    if (range === 'all') { setFromDate(''); setToDate(''); return; }
    if (range === 'this-month') { setFromDate(monthStart()); setToDate(today); return; }
    if (range === 'last-month') { setFromDate(monthStart(-1)); setToDate(monthEnd(-1)); return; }
    if (range === 'last-three') { setFromDate(monthStart(-2)); setToDate(today); return; }
    const now = new Date();
    const startYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    setFromDate(`${startYear}-04-01`);
    setToDate(today);
  };

  const exportPdf = async () => {
    setError(''); setMessage('');
    if (fromDate && toDate && fromDate > toDate) { setError('From date cannot be after To date.'); return; }
    if (isAdmin && memberEmail !== 'all' && !person) { setError('Select an available member or All members.'); return; }
    setBusy(true);
    try {
      await downloadLedgerPdf({ transactions: scopedTransactions, fromDate, toDate, member: person, title: person ? `${person.fullName} · MEMBER LEDGER` : undefined });
      setMessage(matchingRange.length ? 'Ledger PDF prepared.' : 'No transactions in this period. The PDF will include the opening and closing balances.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not prepare the ledger PDF. Please try again.');
    } finally { setBusy(false); }
  };

  return <section className="panel ledger-export">
    <div className="panel-heading"><div><h2><FileText size={16} /> Download Ledger PDF</h2><p>Choose a date range. The PDF includes credits, debits and running balances.</p></div></div>
    <div className="ledger-export__quick" aria-label="Quick date ranges">
      <button type="button" className="button button--quiet button--small" onClick={() => setQuickRange('this-month')}>This month</button>
      <button type="button" className="button button--quiet button--small" onClick={() => setQuickRange('last-month')}>Last month</button>
      <button type="button" className="button button--quiet button--small" onClick={() => setQuickRange('last-three')}>Last 3 months</button>
      <button type="button" className="button button--quiet button--small" onClick={() => setQuickRange('financial-year')}>This financial year</button>
      <button type="button" className="button button--quiet button--small" onClick={() => setQuickRange('all')}>All time</button>
    </div>
    <div className="ledger-export__fields">
      <label>From date<input type="date" value={fromDate} onChange={(event) => setFromDate(event.target.value)} /></label>
      <label>To date<input type="date" value={toDate} onChange={(event) => setToDate(event.target.value)} /></label>
      {isAdmin && <label>Ledger scope<select value={memberEmail} onChange={(event) => setMemberEmail(event.target.value)}><option value="all">All members</option>{members.filter((item) => item.role === 'member').map((member) => <option key={member.email} value={member.email}>{member.fullName} · {member.memberId}</option>)}</select></label>}
      <button type="button" className="button button--gold" onClick={() => void exportPdf()} disabled={busy}><Download size={16} />{busy ? 'Preparing PDF…' : 'Download Ledger PDF'}</button>
    </div>
    {error && <AlertMessage>{error}</AlertMessage>}
    {message && <AlertMessage kind={matchingRange.length ? 'success' : 'info'}>{message}</AlertMessage>}
    {!busy && !error && !message && (fromDate && toDate && fromDate > toDate) && <AlertMessage>From date cannot be after To date.</AlertMessage>}
    {!busy && !error && !message && (fromDate || toDate) && fromDate <= toDate && matchingRange.length === 0 && <div className="ledger-export__empty"><EmptyState title="No transactions in this period" note="You can still download a PDF showing the opening and closing balance." icon={<FileText size={18} />} /></div>}
  </section>;
}
