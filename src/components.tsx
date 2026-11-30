import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { CircleHelp, Home, Landmark, ListChecks, MessageCircle, Settings as SettingsIcon, Users, Wallet } from 'lucide-react';
import { APP_CONFIG } from './constants/config';
import { useAuth } from './context';
import { EXTERNAL_LINKS, openExternalLink } from './services/externalLinks';
import logoImage from './assets/logo.png';
import { ProfileAvatar } from './components/ProfilePhoto';
import { subscribeChatThreads } from './services/chats';
import { subscribePaymentClaims } from './services/paymentClaims';

export function BrandLogo({ compact = false }: { compact?: boolean }) {
  return <div className={`brand-logo${compact ? ' brand-logo--compact' : ''}`}>
    <img src={logoImage} alt="FRIENDS FUND logo" />
  </div>;
}

export function Footer() {
  const text = APP_CONFIG.footerText;
  const marker = text.indexOf('INS4N3');
  const separator = text.indexOf(' x ', marker);
  const prefix = marker >= 0 ? text.slice(0, marker) : 'Powered by ';
  const suffix = separator >= 0 ? text.slice(separator + 3) : '4 S A K E N';
  return <footer className="app-footer">
    <span>{prefix}</span>
    <a className="app-footer__link" href={EXTERNAL_LINKS.insane} aria-label="Open INS4N3 Instagram" onClick={(event) => { event.preventDefault(); void openExternalLink(EXTERNAL_LINKS.insane); }}>INS4N3</a>
    <span> x </span>
    <a className="app-footer__link" href={EXTERNAL_LINKS.forsaken} aria-label="Open 4SAKEN Instagram" onClick={(event) => { event.preventDefault(); void openExternalLink(EXTERNAL_LINKS.forsaken); }}>{suffix}</a>
  </footer>;
}

export function PageHeading({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <div className="page-heading">
    <div><p className="eyebrow">FRIENDS FUND · CASH LEDGER</p><h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div>
    {action && <div className="page-heading__action">{action}</div>}
  </div>;
}

export function StatusBadge({ tone, children }: { tone: 'ok' | 'pending' | 'late' | 'neutral'; children: ReactNode }) {
  return <span className={`status-badge status-badge--${tone}`}><span className="status-badge__dot" />{children}</span>;
}

export function EmptyState({ title, note, icon }: { title: string; note: string; icon?: ReactNode }) {
  return <div className="empty-state">{icon ?? <CircleHelp size={20} />}<strong>{title}</strong><span>{note}</span></div>;
}

export function BusyState({ label = 'Loading fund records…' }: { label?: string }) {
  return <div className="busy-state"><span className="spinner" />{label}</div>;
}

export function AlertMessage({ kind = 'error', children }: { kind?: 'error' | 'success' | 'info'; children: ReactNode }) {
  return <div className={`alert-message alert-message--${kind}`} role="status">{children}</div>;
}

export function ConfirmDialog({
  title,
  description,
  confirmLabel = 'Confirm',
  onConfirm,
  onCancel,
  danger = false,
}: {
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
  danger?: boolean;
}) {
  return <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
    <section className="dialog-card" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <p className="eyebrow">PLEASE CONFIRM</p><h2 id="dialog-title">{title}</h2><p className="muted">{description}</p>
      <div className="dialog-actions"><button className="button button--quiet" onClick={onCancel}>Cancel</button><button className={`button ${danger ? 'button--danger' : 'button--gold'}`} onClick={onConfirm}>{confirmLabel}</button></div>
    </section>
  </div>;
}

const navItems = [
  { to: '/dashboard', label: 'Home', Icon: Home },
  { to: '/members', label: 'Members', Icon: Users, adminOnly: true },
  { to: '/contributions', label: 'Weekly', Icon: ListChecks },
  { to: '/transactions', label: 'History', Icon: Landmark },
  { to: '/loans', label: 'Loans', Icon: CircleHelp },
  { to: '/settings', label: 'Settings', Icon: SettingsIcon, adminOnly: true },
];

export function AppShell() {
  const { profile } = useAuth();
  const [chatUnread, setChatUnread] = useState(0);
  const [pendingPayments, setPendingPayments] = useState(0);
  useEffect(() => {
    if (profile?.role !== 'admin') { setChatUnread(0); return; }
    return subscribeChatThreads((rows) => setChatUnread(rows.reduce((total, row) => total + row.adminUnread, 0)), () => setChatUnread(0));
  }, [profile?.role]);
  useEffect(() => {
    if (profile?.role !== 'admin') { setPendingPayments(0); return; }
    return subscribePaymentClaims('', true, (rows) => setPendingPayments(rows.filter((claim) => claim.status === 'pending').length), () => undefined, () => setPendingPayments(0));
  }, [profile?.role]);
  const mobileItems = profile?.role === 'admin'
    ? [navItems[0], navItems[1], navItems[2], navItems[4], navItems[5]]
    : [navItems[0], navItems[2], navItems[3], navItems[4], { to: '/profile', label: 'Profile', Icon: Users }];
  return <div className="app-frame">
    <header className="topbar">
      <Link to="/dashboard" className="topbar-brand topbar-brand--text-only" aria-label="FRIENDS FUND home"><span className="topbar-brand__name">FRIENDS <b>FUND</b></span></Link>
      <div className="topbar-actions">
        {profile?.role === 'admin' && <Link to="/upi-review" className="topbar-payment" aria-label={`Payment requests${pendingPayments ? `, ${pendingPayments} pending` : ''}`}><Wallet size={19} aria-hidden="true" />{pendingPayments > 0 && <span className="chat-unread-badge">{pendingPayments > 99 ? '99+' : pendingPayments}</span>}</Link>}
        <Link to={profile?.role === 'admin' ? '/chats' : '/chat'} className="topbar-chat" aria-label={profile?.role === 'admin' ? 'Open Chats' : 'Chat with Admin'}>
          <MessageCircle size={19} aria-hidden="true" />
          {profile?.role === 'admin' && chatUnread > 0 && <span className="chat-unread-badge">{chatUnread}</span>}
        </Link>
        <Link to="/profile" className="topbar-profile" aria-label={`Open ${profile?.fullName ?? 'your'} profile`}>
          <ProfileAvatar name={profile?.fullName ?? 'User'} photoDataUrl={profile?.photoDataUrl} size="sm" />
        </Link>
      </div>
    </header>
    <div className="app-layout">
      <aside className="side-nav">
        {navItems.filter((item) => !item.adminOnly || profile?.role === 'admin').map(({ to, label, Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}><Icon size={17} /><span>{label}</span></NavLink>)}
        <NavLink to="/profile" className={({ isActive }) => `nav-link${isActive ? ' is-active' : ''}`}><Users size={17} /><span>Profile</span></NavLink>
      </aside>
      <main className="main-column page-container"><Outlet /><Footer /></main>
      <nav className="bottom-nav" aria-label="Main navigation">
        {mobileItems.map(({ to, label, Icon }) => <NavLink key={to} to={to} className={({ isActive }) => `bottom-nav__item${isActive ? ' is-active' : ''}`}><Icon size={18} /><span>{label}</span></NavLink>)}
      </nav>
    </div>
  </div>;
}

export function useInlineConfirm() {
  const [dialog, setDialog] = useState<{ title: string; description: string; action: () => void; danger?: boolean } | null>(null);
  const confirm = (title: string, description: string, action: () => void, danger = false) => setDialog({ title, description, action, danger });
  const close = () => setDialog(null);
  const element = dialog ? <ConfirmDialog title={dialog.title} description={dialog.description} danger={dialog.danger} onCancel={close} onConfirm={() => { const action = dialog.action; close(); action(); }} /> : null;
  return { confirm, element };
}
