import { useCallback, useEffect, useState } from 'react';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { doc, getDoc } from 'firebase/firestore';
import { ArrowLeft, Bell, Camera as CameraIcon, CheckCircle2, Circle, ImagePlus, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context';
import { requireDb } from '../firebase';
import { isBackHandlerRegistered, subscribeBackHandler } from '../lib/backNavigation';
import { getPushPermission } from '../services/appNotifications';
import { getLocalNotificationDiagnostics, requestExactAlarmPermission, requestNotificationPermission, sendTestNotification } from '../services/localNotifications';
import { isBatteryOptimizationIgnored, openBatteryOptimizationSettings } from '../services/deviceDiagnostics';
import { AlertMessage, PageHeading } from '../components';

type Check = { name: string; state: 'ok' | 'bad' | 'unknown'; detail: string };

export function DiagnosticsPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [checks, setChecks] = useState<Check[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [backRegistered, setBackRegistered] = useState(isBackHandlerRegistered());
  const [pushSaved, setPushSaved] = useState(false);
  const [pending, setPending] = useState<Array<{ id: number; at: Date }>>([]);

  const refresh = useCallback(async () => {
    if (!profile) return;
    const [local, battery, pushPermission, camera] = await Promise.all([
      getLocalNotificationDiagnostics().catch(() => ({ permission: 'unknown', exactAlarm: 'unknown', scheduled: [] })),
      isBatteryOptimizationIgnored(), getPushPermission(), Camera.checkPermissions().catch(() => ({ camera: 'prompt', photos: 'prompt' })),
    ]);
    setPending(local.scheduled);
    let firestoreStatus: 'ok' | 'bad' = 'bad';
    try {
      const userSnapshot = await getDoc(doc(requireDb(), 'ff_users', profile.email));
      const value = userSnapshot.data()?.fcmToken;
      setPushSaved(typeof value === 'string' && value.length > 0);
    } catch { setPushSaved(false); }
    try { await getDoc(doc(requireDb(), 'ff_settings', 'config')); firestoreStatus = 'ok'; }
    catch { firestoreStatus = 'bad'; }
    const permitted = local.permission === 'granted';
    const exactOkay = local.exactAlarm === 'granted' || local.exactAlarm === 'not-applicable';
    setChecks([
      { name: 'Notification permission granted', state: permitted ? 'ok' : 'bad', detail: local.permission },
      { name: 'Exact alarm permission granted', state: exactOkay ? 'ok' : 'bad', detail: local.exactAlarm },
      { name: 'Battery optimization ignored', state: battery === null ? 'unknown' : battery ? 'ok' : 'bad', detail: battery === null ? 'Not available outside supported Android app' : battery ? 'Yes' : 'No' },
      { name: 'FCM token saved', state: pushPermission === 'granted' && pushSaved ? 'ok' : 'bad', detail: pushSaved ? 'Token stored in this account' : `Permission: ${pushPermission}; token not confirmed` },
      { name: 'Back handler registered', state: isBackHandlerRegistered() ? 'ok' : 'bad', detail: isBackHandlerRegistered() ? 'yes' : 'no' },
      { name: 'Camera/gallery permission status', state: camera.camera === 'granted' || camera.photos === 'granted' || !Capacitor.isNativePlatform() ? 'ok' : 'bad', detail: `Camera ${camera.camera}; gallery ${camera.photos}` },
      { name: 'Firestore connection OK', state: firestoreStatus, detail: firestoreStatus === 'bad' ? 'Read failed' : 'Settings read succeeded' },
    ]);
  }, [profile]);

  useEffect(() => { const stop = subscribeBackHandler(setBackRegistered); void refresh(); const timer = window.setInterval(() => void refresh(), 15000); return () => { stop(); window.clearInterval(timer); }; }, [refresh]);
  useEffect(() => { setChecks((rows) => rows.map((row) => row.name === 'Back handler registered' ? { ...row, state: backRegistered ? 'ok' : 'bad', detail: backRegistered ? 'yes' : 'no' } : row)); }, [backRegistered]);

  const run = async (name: string, action: () => Promise<void>) => { setBusy(name); setError(''); try { await action(); await refresh(); } catch (e) { setError(e instanceof Error ? e.message : 'That diagnostic action could not be completed.'); } finally { setBusy(''); } };
  const testImage = async () => {
    if (Capacitor.isNativePlatform()) await Camera.getPhoto({ source: CameraSource.Prompt, resultType: CameraResultType.DataUrl, quality: 75 });
    else await new Promise<void>((resolve) => { const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*'; input.onchange = () => resolve(); input.oncancel = () => resolve(); input.click(); window.setTimeout(resolve, 30000); });
  };
  const permit = async () => { const granted = await requestNotificationPermission(); if (!granted) throw new Error('Notification permission was not granted. Enable it in Android settings.'); await requestExactAlarmPermission(); };

  return <div className="diagnostics-page">
    <button type="button" className="button button--quiet button--small" onClick={() => navigate(-1)}><ArrowLeft size={16} />Back</button>
    <PageHeading title="Diagnostics" subtitle="Live checks for this device and FRIENDS FUND connectivity." />
    {error && <AlertMessage>{error}</AlertMessage>}
    <section className="panel"><div className="panel-heading"><div><h2>Device checklist</h2><p>Updates automatically while this screen is open.</p></div><ShieldCheck size={19} color="#5ce1ff" /></div>
      <div className="diagnostics-checklist">{checks.map((check) => <div className="diagnostics-row" key={check.name}><span className={`diagnostics-mark diagnostics-mark--${check.state}`}>{check.state === 'ok' ? <CheckCircle2 size={17} /> : <Circle size={17} />}</span><span><strong>{check.name}</strong><small>{check.name === 'Back handler registered' ? (backRegistered ? 'yes' : 'no') : check.detail}</small></span></div>)}</div>
      <button className="button button--quiet" onClick={() => void run('refresh', refresh)} disabled={Boolean(busy)}><Bell size={16} />Refresh checks</button>
    </section>
    <section className="panel"><div className="panel-heading"><div><h2>Scheduled local reminders</h2><p>{pending.length} pending reminder{pending.length === 1 ? '' : 's'}</p></div></div>
      {pending.length ? <ol className="diagnostics-schedule">{pending.slice(0, 3).map((item) => <li key={item.id}>{item.at.toLocaleString()}</li>)}</ol> : <p className="muted">No weekly reminders are currently pending on this device.</p>}
      <button className="button button--quiet" onClick={() => void run('battery', openBatteryOptimizationSettings)} disabled={Boolean(busy)}>Allow background activity</button>
    </section>
    <section className="panel"><div className="panel-heading"><div><h2>Test actions</h2><p>Use these to verify Android permissions and device services.</p></div></div>
      <div className="diagnostics-actions">
        <button className="button button--gold" disabled={Boolean(busy)} onClick={() => void run('notify', () => sendTestNotification())}><Bell size={16} />{busy === 'notify' ? 'Sending…' : 'Send test notification now'}</button>
        <button className="button button--quiet" disabled={Boolean(busy)} onClick={() => void run('minute', () => sendTestNotification(60_000))}><Bell size={16} />{busy === 'minute' ? 'Scheduling…' : 'Schedule test reminder in 1 minute'}</button>
        <button className="button button--quiet" disabled={Boolean(busy)} onClick={() => void run('image', testImage)}><CameraIcon size={16} /><ImagePlus size={16} />Test image pick</button>
        <button className="button button--quiet" disabled={Boolean(busy)} onClick={() => void run('permissions', permit)}>Request notification permissions</button>
      </div>
    </section>
  </div>;
}
