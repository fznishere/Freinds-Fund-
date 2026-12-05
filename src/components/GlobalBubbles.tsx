import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { CircleHelp, MessageCircle, WalletCards } from 'lucide-react';
import { useAuth } from '../context';
import { requireDb } from '../firebase';
import { COLLECTIONS } from '../constants/config';
import { subscribeChatThread, subscribeChatThreads } from '../services/chats';
import { subscribePaymentClaims } from '../services/paymentClaims';

export function GlobalBubbles() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [chatUnread, setChatUnread] = useState(0);
  const [claimCount, setClaimCount] = useState(0);
  const [helpCount, setHelpCount] = useState(0);
  const [scrolling, setScrolling] = useState(false);
  const isAdmin = profile?.role === 'admin';
  const hide = !profile || location.pathname === '/chat' || location.pathname.startsWith('/chats/') || location.pathname.startsWith('/help/requests/') || location.pathname.startsWith('/help/inbox/');

  useEffect(() => {
    if (!profile) return;
    let stopChat: (() => void) | undefined;
    if (isAdmin) stopChat = subscribeChatThreads((rows) => setChatUnread(rows.reduce((sum, row) => sum + row.adminUnread, 0)), () => setChatUnread(0));
    else if (profile.uid) stopChat = subscribeChatThread(profile.uid, (row) => setChatUnread(row?.memberUnread ?? 0), () => setChatUnread(0));
    return () => stopChat?.();
  }, [isAdmin, profile?.uid]);

  useEffect(() => {
    if (!isAdmin) { setClaimCount(0); return; }
    return subscribePaymentClaims('', true, (rows) => setClaimCount(rows.filter((row) => row.status === 'pending').length), () => setClaimCount(0), () => undefined);
  }, [isAdmin]);

  useEffect(() => {
    if (!isAdmin) { setHelpCount(0); return; }
    return onSnapshot(query(collection(requireDb(), COLLECTIONS.helpRequests), where('status', '==', 'open')), (snap) => setHelpCount(snap.size), () => setHelpCount(0));
  }, [isAdmin]);

  useEffect(() => {
    if (hide) return;
    let timer: number | undefined;
    const fade = () => { setScrolling(true); window.clearTimeout(timer); timer = window.setTimeout(() => setScrolling(false), 220); };
    window.addEventListener('scroll', fade, { passive: true });
    return () => { window.removeEventListener('scroll', fade); window.clearTimeout(timer); };
  }, [hide]);

  if (hide) return null;
  const items = isAdmin ? [
    { label: 'Chat', Icon: MessageCircle, count: chatUnread, path: '/chats', tone: 'chat' },
    { label: 'UPI Claims', Icon: WalletCards, count: claimCount, path: '/upi-review', tone: 'upi' },
    { label: 'Help', Icon: CircleHelp, count: helpCount, path: '/help/inbox', tone: 'help' },
  ] : [
    { label: 'Chat', Icon: MessageCircle, count: chatUnread, path: '/chat', tone: 'chat' },
    { label: 'Help', Icon: CircleHelp, count: 0, path: '/help', tone: 'help' },
  ];
  return <div className={`global-bubbles${scrolling ? ' is-scrolling' : ''}`} aria-label="Quick actions">
    {items.map(({ label, Icon, count, path, tone }) => <button key={label} type="button" className={`global-bubble global-bubble--${tone}`} onClick={() => navigate(path, { state: { from: location.pathname } })} aria-label={`${label}${count ? `, ${count} unread` : ''}`}>
      <Icon size={20} aria-hidden="true" /><span>{label}</span>{count > 0 && <b className="global-bubble__badge">{count > 99 ? '99+' : count}</b>}
    </button>)}
  </div>;
}
