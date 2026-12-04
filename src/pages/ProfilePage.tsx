import { useEffect, useState, type FormEvent } from 'react';
import { Bell, ChevronRight, KeyRound, LogOut, MessageCircle, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth, useFundSettings } from '../context';
import { changeCurrentPassword, logout } from '../services/auth';
import { AlertMessage, PageHeading, StatusBadge, useInlineConfirm } from '../components';
import { ProfilePhotoPicker } from '../components/ProfilePhoto';
import { saveProfilePhoto } from '../services/profilePhotos';
import { loadWeeklyPledge, saveWeeklyPledge } from '../services/weeklyPledges';
import { cancelWeeklyReminder, ensureNotificationPermission, isNotificationPreferenceEnabled, scheduleWeeklyReminder, setNotificationPreference } from '../services/localNotifications';
import { ThemeSelector } from '../components/ThemeSelector';

export function ProfilePage() {
  const navigate = useNavigate();
  const { authUser, profile, refreshProfile } = useAuth();
  const { settings } = useFundSettings();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderWeekday, setReminderWeekday] = useState(1);
  const [reminderTime, setReminderTime] = useState('09:00');
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderError, setReminderError] = useState('');
  const [reminderMessage, setReminderMessage] = useState('');
  const [notificationsEnabled, setNotificationsEnabled] = useState(isNotificationPreferenceEnabled());
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState('');
  const { confirm, element } = useInlineConfirm();

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!authUser) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await changeCurrentPassword(authUser, currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setMessage('Password changed.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Password could not be changed.');
    } finally {
      setBusy(false);
    }
  };


  useEffect(() => {
    if (profile?.role !== 'member' || !profile.uid) return;
    let active = true;
    void loadWeeklyPledge(profile.uid).then((pledge) => {
      if (!active || !pledge) return;
      setReminderEnabled(pledge.enabled);
      setReminderWeekday(pledge.weekday);
      setReminderTime(`${String(pledge.hour).padStart(2, '0')}:${String(pledge.minute).padStart(2, '0')}`);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [profile?.uid, profile?.role]);

  const saveReminder = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile?.uid || !settings) return;
    setReminderBusy(true); setReminderError(''); setReminderMessage('');
    try {
      const [hour, minute] = reminderTime.split(':').map(Number);
      if (reminderEnabled && !(await ensureNotificationPermission())) throw new Error('Allow notifications to turn on the weekly reminder.');
      await saveWeeklyPledge(profile.uid, { enabled: reminderEnabled, weekday: reminderWeekday, hour, minute, amount: settings.WEEKLY_CONTRIBUTION });
      if (reminderEnabled) await scheduleWeeklyReminder(reminderWeekday, hour, minute, settings.WEEKLY_CONTRIBUTION);
      else await cancelWeeklyReminder();
      setReminderMessage(reminderEnabled ? 'Weekly reminder saved on this device.' : 'Weekly reminder turned off.');
    } catch (issue) { setReminderError(issue instanceof Error ? issue.message : 'Weekly reminder could not be saved.'); }
    finally { setReminderBusy(false); }
  };

  const toggleNotifications = async (enabled: boolean) => {
    setNotificationBusy(true); setNotificationMessage('');
    try {
      if (enabled && !(await ensureNotificationPermission())) {
        setNotificationsEnabled(false);
        await setNotificationPreference(false);
        setNotificationMessage('Notifications are not enabled on this device. FRIENDS FUND will continue working normally.');
        return;
      }
      await setNotificationPreference(enabled);
      setNotificationsEnabled(enabled);
      setNotificationMessage(enabled ? 'Notifications enabled on this device.' : 'Notifications turned off on this device.');
    } catch {
      setNotificationsEnabled(false);
      await setNotificationPreference(false);
      setNotificationMessage('Notification settings could not be changed. The app will continue working normally.');
    } finally { setNotificationBusy(false); }
  };

  const signOut = () => confirm('Are you sure?', 'Are you sure you want to sign out of FRIENDS FUND?', () => { void logout(); }, true);
  if (!profile) return null;

  const updatePhoto = async (dataUrl: string) => {
    await saveProfilePhoto(profile, dataUrl, profile);
    await refreshProfile();
  };

  const removePhoto = async () => {
    await saveProfilePhoto(profile, '', profile);
    await refreshProfile();
  };

  return <div className="profile-page">
    <PageHeading title="Profile" subtitle="Your registered details and account security." />


    <section className="panel profile-identity" aria-label="Your profile summary">
      <ProfilePhotoPicker name={profile.fullName} photoDataUrl={profile.photoDataUrl} onSave={updatePhoto} onRemove={removePhoto} />
      <h2 className="profile-identity__name">{profile.fullName}</h2>
      <div className="profile-identity__chips">
        <span className="identity-chip">{profile.role === 'admin' ? 'ADMIN' : `MEMBER · ${profile.memberId}`}</span>
        <StatusBadge tone={profile.status === 'active' ? 'ok' : 'neutral'}>{profile.status}</StatusBadge>
      </div>
    </section>

    <section className="panel profile-details">
      <div className="panel-heading"><div><h2>Your details</h2><p>Contact Admin to change your details.</p></div><ShieldCheck color="#5ce1ff" size={18} /></div>
      <dl className="profile-details__rows">
        <div className="profile-detail-row"><dt>Name</dt><dd>{profile.fullName}</dd></div>
        {profile.role === 'member' && <div className="profile-detail-row"><dt>Member ID</dt><dd>{profile.memberId}</dd></div>}
        <div className="profile-detail-row"><dt>Phone</dt><dd>{profile.phone || '—'}</dd></div>
        <div className="profile-detail-row"><dt>Email</dt><dd>{profile.email}</dd></div>
        <div className="profile-detail-row"><dt>Username</dt><dd>{profile.username || '—'}</dd></div>
        <div className="profile-detail-row"><dt>Joined date</dt><dd>{profile.joinedAt || '—'}</dd></div>
      </dl>
    </section>


    <section className="panel profile-notification-settings">
      <div className="panel-heading"><div><h2>Notification settings</h2><p>Control reminders and account updates on this device.</p></div><Bell color="#5ce1ff" size={18} /></div>
      {notificationMessage && <AlertMessage kind="info">{notificationMessage}</AlertMessage>}
      <label className="weekly-reminder-toggle"><input type="checkbox" checked={notificationsEnabled} disabled={notificationBusy} onChange={(event) => void toggleNotifications(event.target.checked)} /><span>Enable app notifications</span></label>
    </section>

    {profile.role === 'member' && <section className="panel autopay-unavailable-panel">
      <div className="panel-heading"><div><h2>UPI AutoPay</h2><p>Automatic weekly ₹50 collection is not enabled.</p></div><span className="autopay-status">Not available</span></div>
      <p className="muted small">A real AutoPay mandate needs an approved merchant payment-gateway account, member consent in a supported UPI app, a secure server scheduler and verified payment webhooks. This app currently supports manual UPI payment claims and local reminders only. No money will be debited automatically.</p>
    </section>}

    {profile.role === 'member' && <section className="panel weekly-reminder-panel">
      <div className="panel-heading"><div><h2>Weekly payment reminder</h2><p>A reminder only — this does not debit money or create a UPI mandate.</p></div><span className="weekly-reminder-icon">◷</span></div>
      {reminderError && <AlertMessage>{reminderError}</AlertMessage>}{reminderMessage && <AlertMessage kind="success">{reminderMessage}</AlertMessage>}
      <form className="form-stack" onSubmit={(event) => void saveReminder(event)}>
        <label className="weekly-reminder-toggle"><input type="checkbox" checked={reminderEnabled} onChange={(event) => setReminderEnabled(event.target.checked)} /><span>Enable weekly reminder</span></label>
        <label>Reminder day<select value={reminderWeekday} onChange={(event) => setReminderWeekday(Number(event.target.value))}>{['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((day, index) => <option key={day} value={index + 1}>{day}</option>)}</select></label>
        <label>Reminder time<input type="time" value={reminderTime} onChange={(event) => setReminderTime(event.target.value)} /></label>
        <p className="muted small">This is not UPI AutoPay. Your money is never taken automatically; you pay the Admin yourself. Notifications are scheduled on this device for {settings ? `the configured ${settings.WEEKLY_CONTRIBUTION.toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 })} contribution` : 'the configured contribution'}.</p>
        <button className="button button--gold" disabled={reminderBusy || !settings}>{reminderBusy ? 'Saving…' : 'Save reminder'}</button>
      </form>
    </section>}

    <section className="panel profile-password">
      <div className="panel-heading"><div><h2>Change password</h2><p>Use your current password to confirm this change.</p></div><KeyRound color="#5ce1ff" size={18} /></div>
      {error && <AlertMessage>{error}</AlertMessage>}
      {message && <AlertMessage kind="success">{message}</AlertMessage>}
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <label>Current password<input type="password" autoComplete="current-password" required value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
        <label>New password<input type="password" autoComplete="new-password" minLength={8} required value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
        <button className="button button--gold" disabled={busy}>{busy ? 'Changing…' : 'Change password'}</button>
      </form>
    </section>

    {profile.role === 'member' && <button type="button" className="profile-chat-row" onClick={() => navigate('/chat')}>
      <span className="profile-chat-row__icon"><MessageCircle size={19} aria-hidden="true" /></span>
      <span><strong>Chat with Admin</strong><small>Send a private message</small></span>
      <ChevronRight size={18} aria-hidden="true" />
    </button>}

    <div className="profile-theme-selector"><ThemeSelector /></div>

    <button type="button" className="button profile-logout" onClick={signOut}><LogOut size={17} aria-hidden="true" />Log Out</button>
    {element}
  </div>;
}
