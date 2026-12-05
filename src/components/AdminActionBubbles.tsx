import { Headphones, MessageCircle, ReceiptText } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context';
import { subscribeHelpRequests } from '../services/helpRequests';
import { subscribePaymentClaims } from '../services/paymentClaims';
function ActionBubble({ to, label, count = 0, children }: { to: string; label: string; count?: number; children: ReactNode }) { return <Link className="admin-action-bubble" to={to} aria-label={`${label}${count ? `, ${count} pending` : ''}`} title={label}><span className="admin-action-bubble__icon">{children}</span><span className="admin-action-bubble__label">{label}</span>{count > 0 && <span className="admin-action-bubble__badge">{count > 99 ? '99+' : count}</span>}</Link>; }
export function GlobalActionBubbles() {
  const { profile } = useAuth(); const location = useLocation(); const [claims, setClaims] = useState(0); const [help, setHelp] = useState(0);
  const conversation = location.pathname === '/chat' || location.pathname.startsWith('/chats') || location.pathname === '/help' || location.pathname.startsWith('/help/');
  useEffect(() => { if (profile?.role !== 'admin') { setClaims(0); setHelp(0); return; } const stopClaims = subscribePaymentClaims('', true, (rows) => setClaims(rows.filter((row) => row.status === 'pending').length), () => undefined, () => undefined); const stopHelp = subscribeHelpRequests((rows) => setHelp(rows.filter((row) => row.status === 'open').length), () => undefined); return () => { stopClaims(); stopHelp(); }; }, [profile?.role]);
  if (!profile || conversation) return null;
  if (profile.role === 'admin') return <aside className="admin-action-bubbles" aria-label="Admin shortcuts"><ActionBubble to="/chats" label="Chat"><MessageCircle size={23} /></ActionBubble><ActionBubble to="/upi-review" label="UPI Claims" count={claims}><ReceiptText size={23} /></ActionBubble><ActionBubble to="/help/inbox" label="Help" count={help}><Headphones size={23} /></ActionBubble></aside>;
  return <aside className="admin-action-bubbles member-action-bubbles" aria-label="Member shortcuts"><ActionBubble to="/chat" label="Chat"><MessageCircle size={23} /></ActionBubble></aside>;
}
export function AdminActionBubbles() { return <GlobalActionBubbles />; }
