import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { KeyRound, Mail, ShieldCheck, UserRound, UserPlus } from 'lucide-react';
import { useAuth } from '../context';
import { activateInvitedAccount, requestPasswordReset, signInWithEmail, signInWithUsername, logout } from '../services/auth';
import { getProfileForAuth } from '../services/members';
import { AlertMessage, Footer, BrandLogo } from '../components';

export function LoginPage() {
  const navigate = useNavigate();
  const { authUser, profile } = useAuth();
  const [tab, setTab] = useState<'member' | 'admin'>('member');
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [showActivate, setShowActivate] = useState(false);
  const [activateEmail, setActivateEmail] = useState('');
  const [activatePassword, setActivatePassword] = useState('');
  const [showReset, setShowReset] = useState(false);
  const [resetEmail, setResetEmail] = useState('');

  useEffect(() => {
    if (authUser && !authUser.emailVerified) navigate('/verify', { replace: true });
    else if (authUser && profile?.status === 'active') navigate('/dashboard', { replace: true });
  }, [authUser, profile, navigate]);

  const submitLogin = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const user = tab === 'admin'
        ? await signInWithEmail(identity, password)
        : identity.includes('@')
          ? await signInWithEmail(identity, password)
          : await signInWithUsername(identity, password);
      if (tab === 'admin') {
        if (!user.emailVerified) { navigate('/verify'); return; }
        const account = user.email ? await getProfileForAuth(user.email) : null;
        if (account && account.role !== 'admin') {
          await logout();
          throw new Error('This account is not an Admin account. Use Member Login instead.');
        }
        if (!account) { navigate('/setup-admin'); return; }
      }
      if (!user.emailVerified) { navigate('/verify'); return; }
      navigate('/dashboard');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign-in failed. Check your details and try again.');
    } finally { setBusy(false); }
  };

  const submitActivation = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      await activateInvitedAccount(activateEmail, activatePassword);
      setMessage('Account created for a pre-registered member. Check your email and spam folder for the verification link.');
      setShowActivate(false);
      navigate('/verify');
    } catch (e) { setError(e instanceof Error ? e.message : 'Account activation failed.'); }
    finally { setBusy(false); }
  };

  const submitReset = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try { await requestPasswordReset(resetEmail); setMessage('If that account is registered, a password reset email has been sent. Check your spam folder too.'); setShowReset(false); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not request a password reset.'); }
    finally { setBusy(false); }
  };

  return <div className="auth-page auth-page--login page-container">
    <div className="auth-card auth-card--login">
      <BrandLogo />
      <p className="eyebrow">PRIVATE FRIENDS SAVINGS & LOAN FUND</p>
      <h1>FRIENDS <span>FUND</span></h1>
      <p className="muted auth-intro">A shared record of payments confirmed by the Admin.</p>
      <div className="login-tabs" role="tablist" aria-label="Login type">
        <button className={tab === 'member' ? 'is-active' : ''} role="tab" aria-selected={tab === 'member'} onClick={() => { setTab('member'); setError(''); }}><UserRound size={16} />Member Login</button>
        <button className={tab === 'admin' ? 'is-active' : ''} role="tab" aria-selected={tab === 'admin'} onClick={() => { setTab('admin'); setError(''); }}><ShieldCheck size={16} />Admin Login</button>
      </div>
      {error && <AlertMessage>{error}</AlertMessage>}
      {message && <AlertMessage kind="success">{message}</AlertMessage>}
      {showReset ? <form className="form-stack" onSubmit={(event) => void submitReset(event)}>
        <label>Email address<input type="email" autoComplete="email" required value={resetEmail} onChange={(event) => setResetEmail(event.target.value)} placeholder="name@example.com" /></label>
        <button className="button button--gold button--full" disabled={busy}><Mail size={16} />Send reset email</button>
        <button type="button" className="link-button" onClick={() => setShowReset(false)}>Back to login</button>
      </form> : showActivate ? <form className="form-stack" onSubmit={(event) => void submitActivation(event)}>
        <div className="subsection-heading"><UserPlus size={17} /><strong>Activate invited membership</strong></div>
        <p className="muted small">The Admin must add your email first. Other emails cannot register.</p>
        <label>Pre-registered email<input type="email" autoComplete="email" required value={activateEmail} onChange={(event) => setActivateEmail(event.target.value)} /></label>
        <label>Create password<input type="password" minLength={6} autoComplete="new-password" required value={activatePassword} onChange={(event) => setActivatePassword(event.target.value)} /></label>
        <button className="button button--gold button--full" disabled={busy}>Create account and send verification</button>
        <button type="button" className="link-button" onClick={() => setShowActivate(false)}>Back to login</button>
      </form> : <form className="form-stack" onSubmit={(event) => void submitLogin(event)}>
        <label>{tab === 'admin' ? 'Admin email' : 'Email or username'}
          <input type={tab === 'admin' || identity.includes('@') ? 'email' : 'text'} autoComplete="username" required value={identity} onChange={(event) => setIdentity(event.target.value)} placeholder={tab === 'admin' ? 'admin@example.com' : 'Email or username'} />
        </label>
        <label>Password<input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></label>
        <button className="button button--gold button--full" disabled={busy}><KeyRound size={17} />{busy ? 'Signing in…' : `Sign in as ${tab === 'admin' ? 'Admin' : 'Member'}`}</button>
        <div className="form-links form-links--login"><button type="button" className="link-button" onClick={() => { setShowReset(true); setResetEmail(identity.includes('@') ? identity : ''); setError(''); }}>Forgot Password?</button><button type="button" className="link-button" onClick={() => { setShowActivate(true); setActivateEmail(identity.includes('@') ? identity : ''); setError(''); }}>I was added by Admin</button></div>
      </form>}
      <div className="auth-divider" />
      <a href="#/setup-admin" className="setup-link">First Admin setup <span>One-time, only if no Admin exists</span></a>
      <p className="cash-disclosure auth-terms">This app does not process payments. Members pay the Admin directly (cash or UPI) and the app only records what the Admin confirms.</p>
    </div>
    <Footer />
  </div>;
}
