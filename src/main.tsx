import React from 'react';
import ReactDOM from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { HashRouter, Navigate, Outlet, Route, Routes, useNavigate, useLocation } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, LogOut, RefreshCw } from 'lucide-react';
import { AuthProvider, SettingsProvider, ThemeProvider, useAuth, useFundSettings } from './context';
import { AppShell, AlertMessage, BusyState, Footer, BrandLogo } from './components';
import { HelpBubble } from './components/HelpBubble';
import { IntroScreens } from './components/IntroScreens';
import { logout, refreshVerifiedUser, sendVerificationEmail } from './services/auth';
import { createFirstAdmin, readBootstrapState, claimMemberProfile } from './services/members';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { FundsPage } from './pages/FundsPage';
import { MembersPage } from './pages/MembersPage';
import { ContributionsPage } from './pages/ContributionsPage';
import { TransactionsPage } from './pages/TransactionsPage';
import { LoansPage } from './pages/LoansPage';
import { SettingsPage } from './pages/SettingsPage';
import { ProfilePage } from './pages/ProfilePage';
import { AdminChatThreadPage, AdminChatsPage, MemberChatPage } from './pages/ChatPages';
import { MemberPaymentPage } from './pages/MemberPaymentPage';
import { AdminPaymentReviewPage } from './pages/AdminPaymentReviewPage';
import { subscribePaymentClaims } from './services/paymentClaims';
import { cancelWeeklyReminder, notifyAdminOfPendingClaims, notifyMemberClaimStatus, scheduleWeeklyReminder } from './services/localNotifications';
import { loadWeeklyPledge } from './services/weeklyPledges';
import { LocalNotifications } from '@capacitor/local-notifications';
import { notificationCapabilities, ensureNotificationPermission } from './services/localNotifications';
import { ShieldCheck } from 'lucide-react';
import { AdminHelpInboxPage, AdminHelpRequestDetailPage, HelpRequestDetailPage, HelpRequestFormPage, HelpSupportPage } from './pages/HelpPages';
import './styles.css';
import './styles-professional.css';
import './styles-export.css';
import './styles-semantic.css';
import './styles-premium-theme.css';
import './styles-neon-2026.css';

if (Capacitor.isNativePlatform()) {
  void StatusBar.setOverlaysWebView({ overlay: false }).then(() => Promise.all([
    StatusBar.setBackgroundColor({ color: '#030817' }),
    StatusBar.setStyle({ style: Style.Dark }),
  ])).catch(() => undefined);
}

function VerificationPage() {
  const { authUser } = useAuth();
  const navigate = useNavigate();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!authUser) return <Navigate to="/" replace />;
  const resend = async () => {
    setBusy(true); setError(''); setMessage('');
    try { await sendVerificationEmail(authUser); setMessage('Verification email sent. Check your inbox and spam folder.'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not send the email.'); }
    finally { setBusy(false); }
  };
  const check = async () => {
    setBusy(true); setError('');
    try {
      const user = await refreshVerifiedUser(authUser);
      if (!user.emailVerified) { setError('Email is not verified yet. Open the email link, then try again.'); return; }
      navigate('/dashboard', { replace: true });
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not check verification.'); }
    finally { setBusy(false); }
  };
  return <div className="auth-page page-container"><div className="auth-card"><BrandLogo /><p className="eyebrow">EMAIL CHECK</p><h1>Verify your email</h1><p className="muted">We sent a verification link to <strong>{authUser.email}</strong>. Open it before using FRIENDS FUND. Please check your spam folder too.</p>{error && <AlertMessage>{error}</AlertMessage>}{message && <AlertMessage kind="success">{message}</AlertMessage>}<button className="button button--gold button--full" disabled={busy} onClick={() => void check()}><CheckCircle2 size={17} />I verified my email</button><button className="button button--quiet button--full" disabled={busy} onClick={() => void resend()}><RefreshCw size={16} />Resend verification email</button><button className="link-button" onClick={() => void logout()}>Sign out</button></div><Footer /></div>;
}

function SetupAdminPage() {
  const { authUser, profile, refreshProfile } = useAuth();
  const [bootstrapExists, setBootstrapExists] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  useEffect(() => { void readBootstrapState().then(setBootstrapExists).catch((e) => setError(e instanceof Error ? e.message : 'Could not check setup status.')); }, []);
  const setup = async () => {
    if (!authUser) return;
    setBusy(true); setError('');
    try { await createFirstAdmin(authUser); await refreshProfile(); setDone(true); }
    catch (e) { setError(e instanceof Error ? e.message : 'First Admin setup failed.'); }
    finally { setBusy(false); }
  };
  return <div className="auth-page page-container"><div className="auth-card"><BrandLogo /><p className="eyebrow">ONE-TIME SETUP</p><h1>First Admin setup</h1>{profile ? <AlertMessage kind="success">Admin account is set up.</AlertMessage> : !authUser ? <><p className="muted">Sign in with a verified email first. If no Admin exists, the first verified account can claim setup once.</p><a className="button button--gold button--full" href="#/">Go to login</a></> : !authUser.emailVerified ? <p className="muted">Verify your email before creating the first Admin. <a href="#/verify">Open verification</a></p> : bootstrapExists === null ? <BusyState label="Checking the one-time setup…" /> : bootstrapExists ? <AlertMessage>The first Admin setup has already been completed. Ask the current Admin to add your member profile.</AlertMessage> : <><p className="muted">This creates the Admin profile, settings document, and one-time setup record together. It can only be done once.</p>{error && <AlertMessage>{error}</AlertMessage>}<button className="button button--gold button--full" disabled={busy} onClick={() => void setup()}>{busy ? 'Setting up…' : 'Create the first Admin account'}</button></>}{done && <a className="button button--quiet button--full" href="#/dashboard">Open dashboard</a>}<Footer /></div></div>;
}

function ClaimPage() {
  const { authUser, profile, refreshProfile } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (profile) navigate('/dashboard', { replace: true }); }, [profile, navigate]);
  if (!authUser) return <Navigate to="/" replace />;
  if (!authUser.emailVerified) return <Navigate to="/verify" replace />;
  const claim = async () => {
    setBusy(true); setError('');
    try { await claimMemberProfile(authUser); await refreshProfile(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not activate this account.'); }
    finally { setBusy(false); }
  };
  return <div className="auth-page page-container"><div className="auth-card"><BrandLogo /><p className="eyebrow">MEMBER ACTIVATION</p><h1>Check your invitation</h1><p className="muted">Your email is verified. Only an email already entered by the Admin can be linked to a member account.</p>{error && <AlertMessage>{error}</AlertMessage>}<button className="button button--gold button--full" disabled={busy} onClick={() => void claim()}>{busy ? 'Checking…' : 'Activate my invited membership'}</button><a className="button button--quiet button--full" href="#/setup-admin">First Admin setup, if no Admin exists</a><button className="button button--quiet button--full" onClick={() => void logout()}><LogOut size={16} />Sign out</button><Footer /></div></div>;
}

function RequireSignedIn() {
  const { authUser, loading } = useAuth();
  if (loading) return <BusyState />;
  if (!authUser) return <Navigate to="/" replace />;
  if (!authUser.emailVerified) return <Navigate to="/verify" replace />;
  return <Outlet />;
}

function RequireProfile() {
  const { authUser, profile, loading } = useAuth();
  if (loading) return <BusyState />;
  if (!authUser) return <Navigate to="/" replace />;
  if (!authUser.emailVerified) return <Navigate to="/verify" replace />;
  if (!profile) return <Navigate to="/claim" replace />;
  if (profile.status !== 'active') return <div className="auth-page page-container"><div className="auth-card"><BrandLogo /><h1>Account inactive</h1><p className="muted">This profile has been deactivated. Contact the Admin if you think this is a mistake.</p><button className="button button--quiet button--full" onClick={() => void logout()}>Sign out</button><Footer /></div></div>;
  return <Outlet />;
}

function FundSettingsGate() {
  const { settings, settingsError, settingsLoading, refreshSettings } = useFundSettings();
  if (settingsLoading) return <BusyState label="Loading the fund settings…" />;
  if (settingsError || !settings) return <div className="auth-page page-container"><div className="auth-card"><BrandLogo /><h1>Fund settings unavailable</h1><AlertMessage>{settingsError || 'Ask the Admin to finish setup.'}</AlertMessage><button className="button button--quiet button--full" onClick={() => void refreshSettings()}>Try again</button><Footer /></div></div>;
  return <AppShell />;
}

function PermissionsPage() {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const caps = notificationCapabilities();
  const continueToApp = async () => {
    setBusy(true); setMessage('');
    try {
      const granted = await ensureNotificationPermission();
      setMessage(granted ? 'Local notifications are enabled on this device.' : 'Notification permission was not granted or local notifications are unavailable. You can change this later in Android settings.');
    } catch { setMessage('Notifications could not be configured on this device. You can retry later in Profile → Permissions.'); }
    localStorage.setItem('ff_permissions_seen_v1', 'yes');
    setTimeout(() => navigate('/dashboard', { replace: true }), 450);
    setBusy(false);
  };
  return <div className="auth-page page-container"><section className="auth-card"><BrandLogo /><ShieldCheck size={28} /><h1>App permissions</h1><p className="muted">FRIENDS FUND uses notifications only for local reminders and claim-status alerts on this device. You can continue without granting permission.</p><p className="muted">Local notifications: {caps.localAvailable ? 'available' : 'not available in this environment'}. Remote push: {caps.remotePushAvailable ? 'native plugin detected; backend configuration still needs verification' : 'not configured (Firebase messaging plugin/configuration is missing)'}.</p>{message && <AlertMessage kind="info">{message}</AlertMessage>}<button className="button button--gold button--full" disabled={busy} onClick={() => void continueToApp()}>{busy ? 'Checking…' : 'Continue'}</button></section><Footer /></div>;
}

function RouteTree() {
  const { authUser, profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [exitPrompt, setExitPrompt] = useState(false);
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const listener = CapApp.addListener('backButton', ({ canGoBack }) => {
      const overlay = document.querySelector('[role="dialog"], .upi-sheet-backdrop, .chat-emoji-picker');
      if (overlay) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return; }
      if (canGoBack && location.pathname !== '/' && location.pathname !== '/dashboard') { navigate(-1); return; }
      setExitPrompt(true);
    });
    return () => { void listener.then((handle) => handle.remove()); };
  }, [navigate, location.pathname]);
  useEffect(() => {
    if (authUser && profile && !localStorage.getItem('ff_permissions_seen_v1') && location.pathname !== '/permissions') navigate('/permissions', { replace: true });
    if (authUser && profile && location.pathname === '/permissions') return;
    if (authUser && profile && window.location.hash === '#/') window.location.hash = '#/dashboard';
    if (authUser && !authUser.emailVerified && window.location.hash === '#/') window.location.hash = '#/verify';
  }, [authUser, profile]);
  return <><Routes>
    <Route path="/" element={<LoginPage />} />
    <Route path="/setup-admin" element={<SetupAdminPage />} />
    <Route path="/verify" element={<VerificationPage />} />
    <Route path="/claim" element={<ClaimPage />} />
    <Route path="/help" element={<HelpSupportPage />} />
    <Route path="/permissions" element={<PermissionsPage />} />
    <Route element={<RequireSignedIn />}><Route element={<RequireProfile />}><Route element={<FundSettingsGate />}>
      <Route path="/dashboard" element={<DashboardPage />} />
      <Route path="/members" element={<MembersPage />} />
      <Route path="/contributions" element={<ContributionsPage />} />
      <Route path="/transactions" element={<TransactionsPage />} />
      <Route path="/loans" element={<LoansPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/profile" element={<ProfilePage />} />
      <Route path="/permissions" element={<PermissionsPage />} />
      <Route path="/chat" element={<MemberChatPage />} />
      <Route path="/chats" element={<AdminChatsPage />} />
      <Route path="/chats/:memberUid" element={<AdminChatThreadPage />} />
      <Route path="/pay" element={<MemberPaymentPage />} />
      <Route path="/funds" element={<FundsPage />} />
      <Route path="/upi-review" element={<AdminPaymentReviewPage />} />
      <Route path="/help/new/:topic" element={<HelpRequestFormPage />} />
      <Route path="/help/requests/:id" element={<HelpRequestDetailPage />} />
      <Route path="/help/inbox" element={<AdminHelpInboxPage />} />
      <Route path="/help/inbox/:id" element={<AdminHelpRequestDetailPage />} />
    </Route></Route></Route>
    <Route path="*" element={<Navigate to={authUser ? '/dashboard' : '/'} replace />} />
  </Routes>{exitPrompt && <div className="ff-exit-backdrop" role="presentation" onClick={() => setExitPrompt(false)}>
    <section className="ff-exit-dialog" role="dialog" aria-modal="true" aria-labelledby="ff-exit-title" onClick={(event) => event.stopPropagation()}>
      <h2 id="ff-exit-title">Exit Friends Fund?</h2>
      <p>Your work is saved. You can close the app now.</p>
      <div><button className="button button--quiet" onClick={() => setExitPrompt(false)}>Stay</button><button className="button button--primary" onClick={() => void CapApp.exitApp()}>Exit app</button></div>
    </section>
  </div>}</>;
}

function App() {
  return <HashRouter><ThemeProvider><AuthProvider><SettingsProvider><AppContent /></SettingsProvider></AuthProvider></ThemeProvider></HashRouter>;
}

function AppContent() {
  const { authUser, profile, loading } = useAuth();
  const { settings } = useFundSettings();
  const [introComplete, setIntroComplete] = useState(false);
  const previousStatuses = useRef<Map<string, string>>(new Map());
  const location = useLocation();

  useEffect(() => {
    if (!profile?.uid) { previousStatuses.current.clear(); return; }
    return subscribePaymentClaims(profile.role === 'admin' ? '' : profile.uid, profile.role === 'admin', (rows) => {
      if (profile.role !== 'member') return;
      const next = new Map<string, string>();
      rows.forEach((claim) => {
        next.set(claim.id, claim.status);
        const previous = previousStatuses.current.get(claim.id);
        if (previous === 'pending' && (claim.status === 'approved' || claim.status === 'rejected')) {
          void notifyMemberClaimStatus(claim.status, claim.amount).catch(() => undefined);
        }
      });
      previousStatuses.current = next;
    }, (count) => { if (profile.role === 'admin') void notifyAdminOfPendingClaims(count).catch(() => undefined); }, () => undefined);
  }, [profile?.uid, profile?.role]);

  useEffect(() => {
    if (profile?.role !== 'member' || !profile.uid || !settings) return;
    let active = true;

    void loadWeeklyPledge(profile.uid).then(async (pledge) => {
      if (!active) return;
      if (pledge?.enabled) await scheduleWeeklyReminder(pledge.weekday, pledge.hour, pledge.minute, settings.WEEKLY_CONTRIBUTION);
      else await cancelWeeklyReminder();
    }).catch(() => undefined);
    return () => { active = false; };
  }, [profile?.uid, profile?.role, settings?.WEEKLY_CONTRIBUTION]);

  useEffect(() => {
    let removeActionListener: (() => void) | undefined;
    void LocalNotifications.addListener('localNotificationActionPerformed', (action) => {
      const route = action.notification.extra?.route;
      if (typeof route === 'string' && route.startsWith('/')) window.location.hash = `#${route}`;
    }).then((listener) => { removeActionListener = () => { void listener.remove(); }; }).catch(() => undefined);
    return () => { removeActionListener?.(); };
  }, []);

  if (loading) return <BusyState />;
  if (!authUser && !introComplete) return <IntroScreens onComplete={() => setIntroComplete(true)} />;
  const isChatRoute = location.pathname === '/chat' || location.pathname.startsWith('/chats');
  return <><RouteTree />{!isChatRoute && <HelpBubble />}</>;
}

ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
