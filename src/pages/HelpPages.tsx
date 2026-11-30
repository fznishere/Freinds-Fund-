import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams, Link } from 'react-router-dom';
import { AppLauncher } from '@capacitor/app-launcher';
import { Browser } from '@capacitor/browser';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { ArrowLeft, Clock3, CircleHelp, CircleX, Download, FileText, HandCoins, ImagePlus, MessageCircle, Send, Sparkles, Wallet, X } from 'lucide-react';
import { useAuth } from '../context';
import { Footer, BusyState, AlertMessage, EmptyState, ConfirmDialog, StatusBadge } from '../components';
import { EXTERNAL_LINKS, openExternalLink } from '../services/externalLinks';
import { HELP_TOPICS, MAX_HELP_FILE_BYTES, MAX_HELP_FILES, MAX_HELP_PHOTOS, type HelpAttachment, type HelpTopic, compressHelpPhoto, helpTopicLabel, isHelpTopic, validateHelpAttachments, validateHelpReason } from '../lib/help';
import { createHelpRequest, getHelpRequest, getHelpRequestFiles, listHelpRequests, resolveHelpRequest, type HelpRequest, type StoredHelpAttachment } from '../services/helpRequests';

const whatsappForTopic = (topic: string) => `https://wa.me/918873935618?text=${encodeURIComponent(`Hi, I need help with FRIENDS FUND: ${helpTopicLabel(topic)}`)}`;
const TopicIcon = ({ topic }: { topic: string }) => {
  const Icon = topic === 'paymentNotPaid' ? Wallet : topic === 'withdrawalPending' ? Clock3 : topic === 'withdrawalFailed' ? CircleX : topic === 'loanNotApproved' ? HandCoins : CircleHelp;
  return <Icon size={20} aria-hidden="true" />;
};

function HelpFrame({ title, backTo, children }: { title: string; backTo?: string; children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  return <div className="help-screen page-container">
    <header className="help-screen__header"><button className="help-screen__back" type="button" aria-label="Go back" onClick={() => backTo ? navigate(backTo) : navigate(-1)}><ArrowLeft size={19} /></button><strong>{title}</strong></header>
    <div className="help-screen__content">{children}</div>{location.pathname === '/help' && <Footer />}
  </div>;
}

function openExternal(url: string) {
  if (Capacitor.isNativePlatform() && url.startsWith('https://')) void Browser.open({ url }).catch(() => openExternalLink(url));
  else if (Capacitor.isNativePlatform()) void AppLauncher.openUrl({ url }).catch(() => openExternalLink(url));
  else void openExternalLink(url);
}

function HelpBanners({ onRate }: { onRate: () => void }) {
  return <div className="help-banners">
    <section className="help-banner help-banner--whatsapp"><MessageCircle size={23} /><div><strong>Admin on WhatsApp</strong><span>Chat with the Admin directly</span></div><button type="button" className="button button--quiet" onClick={() => openExternal(EXTERNAL_LINKS.help)}>Open WhatsApp</button></section>
    <section className="help-banner help-banner--rate"><Sparkles size={23} /><div><strong>Rate This App</strong><span>Share your feedback on Instagram @umbryx.faizz</span></div><button type="button" className="button button--quiet" onClick={onRate}>Rate Now</button></section>
  </div>;
}

export function HelpSupportPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [requests, setRequests] = useState<HelpRequest[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [ratingOpen, setRatingOpen] = useState(false);
  const [selectedRating, setSelectedRating] = useState(0);
  const location = useLocation();
  const backTo = profile ? (profile.role === 'admin' ? '/dashboard' : '/dashboard') : '/';
  useEffect(() => {
    if (profile?.role !== 'member' || !profile.uid) return;
    let live = true;
    setLoading(true);
    void listHelpRequests(profile.uid, false).then((rows) => { if (live) setRequests(rows); })
      .catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'Your help requests could not be loaded.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [profile?.uid, profile?.role, location.key]);

  const chooseTopic = (topic: HelpTopic) => {
    if (profile?.role === 'member') navigate(`/help/new/${topic}`);
    else openExternal(whatsappForTopic(topic));
  };
  return <HelpFrame title="Help & Support" backTo={backTo}>
    <p className="help-screen__intro">Choose a topic and tell the Admin what happened.</p>
    {profile?.role === 'admin' && <Link className="button button--gold button--full" to="/help/inbox">Open Help requests inbox</Link>}
    <section className="help-topic-section"><h2>What do you need help with?</h2><div className="help-topic-grid">{HELP_TOPICS.map((topic) => <button className="help-topic-card" key={topic.id} onClick={() => chooseTopic(topic.id)}><span><TopicIcon topic={topic.id} /></span><strong>{topic.label}</strong></button>)}</div></section>
    <HelpBanners onRate={() => { setSelectedRating(0); setRatingOpen(true); }} />
    {ratingOpen && <div className="rating-sheet-backdrop" role="presentation" onClick={() => setRatingOpen(false)}>
      <section className="rating-sheet" role="dialog" aria-modal="true" aria-labelledby="rating-sheet-title" onClick={(event) => event.stopPropagation()}>
        <div className="rating-sheet__top"><span /><button type="button" aria-label="Close rating" onClick={() => setRatingOpen(false)}>×</button></div>
        <Sparkles size={26} className="rating-sheet__icon" />
        <h2 id="rating-sheet-title">Rate FRIENDS FUND</h2>
        <p>How was your experience?</p>
        <div className="rating-sheet__stars" role="group" aria-label="Choose a rating from 1 to 5">
          {[1, 2, 3, 4, 5].map((star) => <button type="button" key={star} aria-label={`${star} star${star > 1 ? 's' : ''}`} aria-pressed={selectedRating === star} className={star <= selectedRating ? 'is-selected' : ''} onClick={() => setSelectedRating(star)}>★</button>)}
        </div>
        <p className="rating-sheet__selection" aria-live="polite">{selectedRating ? `You selected ${selectedRating} out of 5 stars.` : 'Select a star rating to continue.'}</p>
        <button type="button" className="button button--gold button--full" disabled={!selectedRating} onClick={() => {
          const feedback = `Hi, I want to rate FRIENDS FUND ${selectedRating}/5 stars.`;
          setRatingOpen(false);
          openExternal(`https://wa.me/918873935618?text=${encodeURIComponent(feedback)}`);
        }}>Continue to WhatsApp</button>
        <small>Your rating opens WhatsApp and is sent only if you press Send there.</small>
      </section>
    </div>}
    {profile?.role === 'member' && <section className="help-my-requests"><div className="panel-heading"><div><h2>My help requests</h2><p>Private to your account. The Admin may reply in Chat.</p></div></div>
      {error && <AlertMessage>{error}</AlertMessage>}{loading ? <BusyState label="Loading your requests…" /> : requests.length ? <div className="card-list">{requests.map((request) => <Link to={`/help/requests/${request.id}`} key={request.id} className="list-row help-request-list-row"><div className="list-row__main"><strong>{helpTopicLabel(request.topic)}</strong><span>{request.createdAt?.toDate().toLocaleString('en-IN') ?? 'Recently sent'}</span></div><StatusBadge tone={request.status === 'resolved' ? 'ok' : 'pending'}>{request.status === 'resolved' ? 'RESOLVED' : 'OPEN'}</StatusBadge></Link>)}</div> : <EmptyState title="No help requests yet" note="Choose a topic above to send a private note to the Admin." />}
    </section>}
  </HelpFrame>;
}

export function HelpRequestFormPage() {
  const { topic: topicParam } = useParams();
  const { profile } = useAuth();
  const [reason, setReason] = useState('');
  const [attachments, setAttachments] = useState<HelpAttachment[]>([]);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [chatWarning, setChatWarning] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const topic = isHelpTopic(topicParam) ? topicParam : null;
  const photos = attachments.filter((item) => item.kind === 'photo');
  const files = attachments.filter((item) => item.kind === 'file');

  if (!topic) return <HelpFrame title="Help request" backTo="/help"><EmptyState title="Topic not found" note="Return to Help & Support and choose one of the listed topics." /></HelpFrame>;
  if (profile?.role !== 'member') return <HelpFrame title={helpTopicLabel(topic)} backTo="/help"><AlertMessage kind="info">Sign in to send a request. You can contact the Admin on WhatsApp from the Help screen.</AlertMessage></HelpFrame>;

  const addPhoto = async (source: CameraSource) => {
    if (photos.length >= MAX_HELP_PHOTOS) { setError('Add up to 3 photos.'); return; }
    setError('');
    try {
      const photo = await Camera.getPhoto({ quality: 85, resultType: CameraResultType.DataUrl, source, allowEditing: false, correctOrientation: true });
      if (!photo.dataUrl) throw new Error('The selected photo could not be read. Try again.');
      const compressed = await compressHelpPhoto(photo.dataUrl);
      const name = `Photo ${photos.length + 1}.jpg`;
      setAttachments((current) => [...current, { name, mimeType: 'image/jpeg', size: compressed.size, dataUrl: compressed.dataUrl, kind: 'photo' }]);
    } catch (cause) {
      if (cause instanceof Error && /cancel/i.test(cause.message)) return;
      setError(cause instanceof Error ? cause.message : 'Could not add this photo. Please try again.');
    }
  };
  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (files.length >= MAX_HELP_FILES) { setError('Add up to 1 file.'); return; }
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    const byExtension: Record<string, HelpAttachment['mimeType']> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' };
    const allowedMime = ['image/jpeg', 'image/png', 'application/pdf'].includes(file.type);
    const mime = allowedMime ? file.type as HelpAttachment['mimeType'] : byExtension[extension];
    if (!mime) { setError('Choose a PDF, JPG, or PNG file.'); return; }
    if (file.size >= MAX_HELP_FILE_BYTES) { setError('File too big, maximum 500 KB.'); return; }
    const reader = new FileReader();
    reader.onerror = () => setError('This file could not be read. Choose it again.');
    reader.onload = () => {
      const rawDataUrl = String(reader.result ?? '');
      const dataUrl = rawDataUrl.replace(/^data:[^,]*,/, `data:${mime};base64,`);
      const attachment: HelpAttachment = { name: file.name, mimeType: mime, size: file.size, dataUrl, kind: 'file' };
      const validation = validateHelpAttachments([...attachments, attachment]);
      if (validation) { setError(validation); return; }
      setError(''); setAttachments((current) => [...current, attachment]);
    };
    reader.readAsDataURL(file);
  };
  const submit = async () => {
    if (!profile) return;
    setError('');
    const reasonError = validateHelpReason(reason);
    if (reasonError) { setError(reasonError); return; }
    const attachmentError = validateHelpAttachments(attachments);
    if (attachmentError) { setError(attachmentError); return; }
    setBusy(true);
    try {
      const created = await createHelpRequest(profile, topic, reason, attachments);
      setChatWarning(!created.chatNotified);
      setSuccess(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Your request could not be sent. Please try again.'); }
    finally { setBusy(false); }
  };
  return <HelpFrame title={helpTopicLabel(topic)} backTo="/help">
    <p className="help-screen__intro">Tell the Admin what happened. Your request is private to your account.</p>
    {success ? <section className="panel help-success"><div className="help-success__mark"><Send size={24} /></div><h2>{chatWarning ? 'Your request was saved to the Help inbox.' : 'Sent to Admin. You will get a reply in Chat.'}</h2><p className="muted">{chatWarning ? 'The Admin can still review your request in Help requests.' : 'Your request is saved and the Admin has been notified in Chat.'}</p>{chatWarning && <AlertMessage kind="info">The Chat notification could not be sent. Do not submit again; contact the Admin directly if needed.</AlertMessage>}<Link className="button button--gold button--full" to="/help">Back to Help & Support</Link></section> : <section className="panel help-form-card">
      {error && <AlertMessage>{error}</AlertMessage>}
      <label className="form-field">Reason<textarea required minLength={10} maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Please explain what happened and what you need help with…" aria-describedby="help-reason-count" /></label>
      <div id="help-reason-count" className="help-character-count">{reason.length} / 1,000 characters · minimum 10</div>
      <div className="help-attachment-controls"><button className="button button--quiet" type="button" disabled={photos.length >= MAX_HELP_PHOTOS} onClick={() => void addPhoto(CameraSource.Camera)}><ImagePlus size={16} />Take photo ({photos.length}/{MAX_HELP_PHOTOS})</button><button className="button button--quiet" type="button" disabled={photos.length >= MAX_HELP_PHOTOS} onClick={() => void addPhoto(CameraSource.Photos)}><ImagePlus size={16} />Choose photos</button><button className="button button--quiet" type="button" disabled={files.length >= MAX_HELP_FILES} onClick={() => fileInput.current?.click()}><FileText size={16} />Add file ({files.length}/{MAX_HELP_FILES})</button><input ref={fileInput} className="help-hidden-file" type="file" accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png" onChange={(event) => void readFile(event)} /></div>
      <small className="muted help-file-hint">Up to 3 compressed photos and 1 PDF, JPG or PNG file. Maximum file size 500 KB.</small>
      {attachments.length > 0 && <div className="help-attachment-list">{attachments.map((item, index) => <div className="help-attachment-chip" key={`${item.name}-${index}`}>{item.kind === 'photo' ? <img src={item.dataUrl} alt={item.name} /> : <FileText size={18} />}<span>{item.name}<small>{Math.ceil(item.size / 1024)} KB</small></span><button type="button" aria-label={`Remove ${item.name}`} onClick={() => setAttachments((current) => current.filter((_, i) => i !== index))}><X size={16} /></button></div>)}</div>}
      <button type="button" className="button button--gold button--full" disabled={busy || reason.trim().length < 10} onClick={() => void submit()}>{busy ? 'Sending request…' : 'Submit help request'}</button>
    </section>}
  </HelpFrame>;
}

function AttachmentViewer({ attachment, onClose }: { attachment: StoredHelpAttachment; onClose: () => void }) {
  const [error, setError] = useState('');
  const saveOrShare = async () => {
    setError('');
    try {
      if (!Capacitor.isNativePlatform()) {
        const anchor = document.createElement('a'); anchor.href = attachment.dataUrl; anchor.download = attachment.name; anchor.click(); return;
      }
      const base64 = attachment.dataUrl.split(',')[1] ?? '';
      const saved = await Filesystem.writeFile({ path: `friends-fund-help-${Date.now()}-${attachment.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`, directory: Directory.Cache, data: base64 });
      await Share.share({ title: attachment.name, text: 'FRIENDS FUND help request attachment', files: [saved.uri], dialogTitle: 'Download or share attachment' });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The attachment could not be shared.'); }
  };
  const isImage = attachment.mimeType.startsWith('image/');
  return <div className="help-viewer" role="presentation" onClick={(event) => event.target === event.currentTarget && onClose()}><section className="help-viewer__card" role="dialog" aria-modal="true" aria-label={`View ${attachment.name}`}><header><strong>{attachment.name}</strong><button type="button" className="icon-button" onClick={onClose} aria-label="Close attachment"><X size={20} /></button></header>{isImage ? <img className="help-viewer__image" src={attachment.dataUrl} alt={attachment.name} /> : <iframe title={attachment.name} src={attachment.dataUrl} />}{error && <AlertMessage>{error}</AlertMessage>}<button className="button button--quiet button--full" type="button" onClick={() => void saveOrShare()}><Download size={16} />Download / Share</button></section></div>;
}

export function HelpRequestDetailPage() {
  const { id = '' } = useParams();
  const { profile } = useAuth();
  const [request, setRequest] = useState<HelpRequest | null>(null);
  const [attachments, setAttachments] = useState<StoredHelpAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [viewer, setViewer] = useState<StoredHelpAttachment | null>(null);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const [row, files] = await Promise.all([getHelpRequest(id), getHelpRequestFiles(id)]);
        if (!live) return;
        if (!row || (profile?.role !== 'admin' && row.memberUid !== profile?.uid)) throw new Error('This help request is not available to your account.');
        setRequest(row); setAttachments(files);
      } catch (cause) { if (live) setError(cause instanceof Error ? cause.message : 'Could not load this help request.'); }
      finally { if (live) setLoading(false); }
    })();
    return () => { live = false; };
  }, [id, profile?.uid, profile?.role]);
  const backTo = profile?.role === 'admin' ? '/help/inbox' : '/help';
  return <HelpFrame title={request ? helpTopicLabel(request.topic) : 'My help request'} backTo={backTo}>
    {loading ? <BusyState label="Loading your request…" /> : error ? <AlertMessage>{error}</AlertMessage> : request ? <section className="panel help-detail-card"><div className="help-detail-heading"><div><p className="eyebrow">{request.createdAt?.toDate().toLocaleString('en-IN') ?? 'Recently sent'}</p><h2>{helpTopicLabel(request.topic)}</h2></div><StatusBadge tone={request.status === 'resolved' ? 'ok' : 'pending'}>{request.status.toUpperCase()}</StatusBadge></div><p className="help-detail-reason">{request.reason}</p>{attachments.length > 0 && <div className="help-detail-files"><h3>Attachments</h3><div className="help-attachment-list">{attachments.map((item, index) => <button className="help-attachment-chip help-attachment-chip--button" key={`${item.name}-${index}`} type="button" onClick={() => setViewer(item)}>{item.mimeType.startsWith('image/') ? <img src={item.dataUrl} alt="" /> : <FileText size={18} />}<span>{item.name}<small>{Math.ceil(item.size / 1024)} KB</small></span></button>)}</div></div>}<Link className="button button--quiet button--full" to={profile?.role === 'admin' ? `/chats/${request.memberUid}` : '/chat'}><MessageCircle size={16} />Reply in Chat</Link></section> : null}
    {viewer && <AttachmentViewer attachment={viewer} onClose={() => setViewer(null)} />}
  </HelpFrame>;
}

export function AdminHelpInboxPage() {
  const { profile } = useAuth();
  const [requests, setRequests] = useState<HelpRequest[]>([]);
  const [filter, setFilter] = useState<'open' | 'resolved'>('open');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    if (profile?.role !== 'admin') { setLoading(false); return; }
    let live = true;
    void listHelpRequests('', true).then((rows) => { if (live) setRequests(rows); })
      .catch((cause) => { if (live) setError(cause instanceof Error ? cause.message : 'Help requests could not be loaded.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [profile?.uid, profile?.role]);
  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return requests.filter((request) => request.status === filter && (!needle || request.memberName.toLowerCase().includes(needle)));
  }, [requests, filter, search]);
  if (profile?.role !== 'admin') return <HelpFrame title="Help requests" backTo="/dashboard"><EmptyState title="Admin access only" note="Only the Admin can view incoming requests." /></HelpFrame>;
  return <HelpFrame title="Help requests" backTo="/dashboard"><p className="help-screen__intro">Review member requests and reply in Chat.</p>{error && <AlertMessage>{error}</AlertMessage>}<div className="upi-review-filters" role="tablist" aria-label="Filter help requests"><button role="tab" aria-selected={filter === 'open'} className={filter === 'open' ? 'is-active' : ''} onClick={() => setFilter('open')}>Open <span>{requests.filter((item) => item.status === 'open').length}</span></button><button role="tab" aria-selected={filter === 'resolved'} className={filter === 'resolved' ? 'is-active' : ''} onClick={() => setFilter('resolved')}>Resolved <span>{requests.filter((item) => item.status === 'resolved').length}</span></button></div><label className="field help-search">Search by member name<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Member name" /></label>{loading ? <BusyState label="Loading help requests…" /> : visible.length ? <div className="card-list help-inbox-list">{visible.map((request) => <Link className="list-row help-request-list-row" to={`/help/inbox/${request.id}`} key={request.id}><div className="list-row__main"><strong>{request.memberName} · {helpTopicLabel(request.topic)}</strong><span>{request.createdAt?.toDate().toLocaleString('en-IN') ?? 'Recently sent'}</span></div><StatusBadge tone={request.status === 'resolved' ? 'ok' : 'pending'}>{request.status.toUpperCase()}</StatusBadge></Link>)}</div> : <EmptyState title={`No ${filter} help requests`} note={search ? 'Try another member name.' : 'New requests appear here.'} />}</HelpFrame>;
}

export function AdminHelpRequestDetailPage() {
  const { id = '' } = useParams();
  const { profile } = useAuth();
  const [request, setRequest] = useState<HelpRequest | null>(null);
  const [attachments, setAttachments] = useState<StoredHelpAttachment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [viewer, setViewer] = useState<StoredHelpAttachment | null>(null);
  const load = async () => {
    setLoading(true); setError('');
    try {
      const [row, files] = await Promise.all([getHelpRequest(id), getHelpRequestFiles(id)]);
      setRequest(row); setAttachments(files);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not load this help request.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { if (profile?.role === 'admin') void load(); else setLoading(false); }, [id, profile?.role]);
  const resolve = async () => {
    if (!request || !profile) return;
    setBusy(true); setError('');
    try { await resolveHelpRequest(request, profile.email); setConfirm(false); await load(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not resolve this request.'); }
    finally { setBusy(false); }
  };
  if (profile?.role !== 'admin') return <HelpFrame title="Help request" backTo="/dashboard"><EmptyState title="Admin access only" note="Only the Admin can view request details." /></HelpFrame>;
  return <HelpFrame title="Help request" backTo="/help/inbox">{loading ? <BusyState label="Loading request details…" /> : error && !request ? <AlertMessage>{error}</AlertMessage> : request ? <section className="panel help-detail-card"><div className="help-detail-heading"><div><p className="eyebrow">MEMBER REQUEST</p><h2>{request.memberName}</h2><span className="muted">{helpTopicLabel(request.topic)} · {request.createdAt?.toDate().toLocaleString('en-IN') ?? 'Recently sent'}</span></div><StatusBadge tone={request.status === 'resolved' ? 'ok' : 'pending'}>{request.status.toUpperCase()}</StatusBadge></div><p className="help-detail-reason">{request.reason}</p>{error && <AlertMessage>{error}</AlertMessage>}<div className="help-detail-files"><h3>Attachments</h3>{attachments.length ? <div className="help-attachment-list">{attachments.map((item, index) => <button className="help-attachment-chip help-attachment-chip--button" key={`${item.name}-${index}`} type="button" onClick={() => setViewer(item)}>{item.mimeType.startsWith('image/') ? <img src={item.dataUrl} alt="" /> : <FileText size={18} />}<span>{item.name}<small>{Math.ceil(item.size / 1024)} KB</small></span></button>)}</div> : <p className="muted small">No attachments.</p>}</div><Link className="button button--quiet button--full" to={`/chats/${request.memberUid}`}><MessageCircle size={16} />Reply in Chat</Link>{request.status === 'open' && <button type="button" className="button button--gold button--full" disabled={busy} onClick={() => setConfirm(true)}>Mark as resolved</button>}</section> : null}{confirm && request && <ConfirmDialog title="Mark this request as resolved?" description="This changes the request status to Resolved and writes an audit-log entry. The member's request and attachments remain available." confirmLabel={busy ? 'Saving…' : 'Mark as resolved'} onCancel={() => !busy && setConfirm(false)} onConfirm={() => void resolve()} />}{viewer && <AttachmentViewer attachment={viewer} onClose={() => setViewer(null)} />}</HelpFrame>;
}
