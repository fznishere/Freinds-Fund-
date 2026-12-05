import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { AlertCircle, ArrowLeft, Camera as CameraIcon, FileText, ImagePlus, MessageCircle, Search, Send, Smile, X, Download, RotateCw } from 'lucide-react';
import { useAuth } from '../context';
import type { ChatMessage, ChatThread, UserProfile } from '../types';
import { AlertMessage, BusyState, EmptyState, PageHeading } from '../components';
import { ProfileAvatar } from '../components/ProfilePhoto';
import { ensureChatThread, getChatAttachmentDataUrl, markChatRead, sendChatImage, sendChatMessage, subscribeChatMessages, subscribeChatThread, subscribeChatThreads } from '../services/chats';
import { listMembers } from '../services/members';
import { loadPublicAdminProfile, type PublicAdminProfile } from '../services/profilePhotos';
import { compressHelpPhoto, type CompressedHelpPhoto } from '../lib/help';

const EMOJIS = ['😀','😁','😂','🤣','😊','😍','🥰','😘','😎','🤝','🙏','👍','👏','🎉','❤️','💙','✨','🔥','💯','😢','😅','🤔','🙌','✅'];

function formatMessageTime(value?: { toDate: () => Date }) {
  return value ? value.toDate().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'Sending…';
}

type ChatImage = CompressedHelpPhoto & { name: string };
function AttachmentPreview({ image }: { image: ChatImage }) {
  return <div className="chat-attachment-preview"><img src={image.dataUrl} alt="Selected chat image preview" />
    <div><strong>{image.name}</strong><small>{(image.size / 1024).toFixed(0)} KB · Ready to send</small></div>
  </div>;
}

function ChatImageView({ dataUrl, width, height }: { dataUrl: string; width?: number; height?: number }) {
  const [viewerOpen, setViewerOpen] = useState(false);
  useEffect(() => {
    if (!viewerOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setViewerOpen(false); };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [viewerOpen]);
  return <><button type="button" className="chat-image-attachment" aria-label="Open chat image" onClick={() => setViewerOpen(true)}><img src={dataUrl} alt="Chat image" loading="lazy" width={width} height={height} /></button>{viewerOpen && <div className="chat-image-viewer" role="dialog" aria-modal="true" aria-label="Image viewer" onClick={() => setViewerOpen(false)}><button type="button" aria-label="Close image" onClick={() => setViewerOpen(false)}><ArrowLeft size={22} />Close</button><img src={dataUrl} alt="Chat image full screen" onClick={(event) => event.stopPropagation()} /></div>}</>;
}

function MessageAttachment({ attachment, memberUid }: { attachment: NonNullable<ChatMessage['attachment']>; memberUid: string }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  useEffect(() => {
    if (!viewerOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setViewerOpen(false); };
    document.addEventListener('keydown', closeOnEscape);
    return () => document.removeEventListener('keydown', closeOnEscape);
  }, [viewerOpen]);
  const load = async () => {
    if (url || loading) return;
    if (!attachment.fileId && !attachment.storagePath) { setError('Attachment no longer available.'); return; }
    setLoading(true); setError('');
    try { setUrl(await getChatAttachmentDataUrl(memberUid, attachment.fileId ?? '', attachment.storagePath)); }
    catch { setError('Attachment no longer available.'); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    if (attachment.contentType?.startsWith?.('image/')) void load();
  }, [memberUid, attachment.fileId, attachment.storagePath, attachment.contentType]);
  if (error) return <div className="chat-file-card chat-file-card--error"><AlertCircle size={17} /><span>{error}</span><button type="button" onClick={() => void load()}>Retry</button></div>;
  if (!url) return <button type="button" className="chat-file-card" onClick={() => void load()} disabled={loading}><FileText size={18} /><span>{loading ? 'Loading attachment…' : attachment.fileName} · Tap to open</span></button>;
  if (attachment.contentType?.startsWith?.('image/')) return <><button type="button" className="chat-image-attachment" onClick={() => setViewerOpen(true)}><img src={url} alt={attachment.fileName || 'Chat image'} loading="lazy" /><span>{attachment.fileName || 'Image attachment'}</span></button>{viewerOpen && <div className="chat-image-viewer" role="dialog" aria-modal="true" aria-label="Image viewer" onClick={() => setViewerOpen(false)}><button type="button" aria-label="Close image" onClick={() => setViewerOpen(false)}><ArrowLeft size={22} />Close</button><img src={url} alt={attachment.fileName || 'Chat image'} onClick={(event) => event.stopPropagation()} /></div>}</>;
  return <a className="chat-file-card" href={url} target="_blank" rel="noreferrer" download={attachment.fileName}><FileText size={20} /><span><strong>{attachment.fileName}</strong><small>{(attachment.size / 1024).toFixed(0)} KB · Open or save</small></span><Download size={17} /></a>;
}

function ChatConversation({ memberUid, memberName, memberPhoto = '', adminMode }: {
  memberUid: string; memberName: string; memberPhoto?: string; adminMode: boolean;
}) {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [adminPublic, setAdminPublic] = useState<PublicAdminProfile>({ displayName: 'Admin', photoDataUrl: '' });
  const [text, setText] = useState('');
  const [file, setFile] = useState<ChatImage | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!memberUid || !profile) return;
    let active = true;
    if (!adminMode) void loadPublicAdminProfile().then((value) => { if (active) setAdminPublic(value); }).catch(() => undefined);
    void ensureChatThread(memberUid, memberName).catch((issue) => { if (active) setError(issue instanceof Error ? issue.message : 'Chat could not be opened.'); });
    const unThread = subscribeChatThread(memberUid, (row) => {
      if (!active) return;
      setLoading(false);
      const unread = adminMode ? row?.adminUnread : row?.memberUnread;
      if (unread) void markChatRead(memberUid, adminMode ? 'admin' : 'member').catch(() => undefined);
    }, (issue) => { if (active) { setError(issue.message); setLoading(false); } });
    const unMessages = subscribeChatMessages(memberUid, setMessages, (issue) => { if (active) setError(issue.message); });
    return () => { active = false; unThread(); unMessages(); };
  }, [memberUid, memberName, adminMode, profile?.uid]);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [messages.length]);
  useEffect(() => {
    const closeEmoji = (event: KeyboardEvent) => { if (event.key === 'Escape') setEmojiOpen(false); };
    document.addEventListener('keydown', closeEmoji);
    return () => document.removeEventListener('keydown', closeEmoji);
  }, []);

  const selectFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (!selected) return;
    if (!selected.type.startsWith('image/')) { setError('Only images are allowed in chat.'); return; }
    setError('');
    try {
      const source = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result ?? '')); reader.onerror = () => reject(new Error('This image could not be read. Choose it again.')); reader.readAsDataURL(selected); });
      const compressed = await compressHelpPhoto(source, 450 * 1024, 'Image is too large. Please choose another image.');
      setFile({ ...compressed, name: selected.name || 'chat-image.jpg' });
    }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Image could not be prepared.'); }
  };

  const takePhoto = async () => {
    setError('');
    try {
      const photo = await Camera.getPhoto({ quality: 88, resultType: CameraResultType.DataUrl, source: CameraSource.Camera, allowEditing: false, correctOrientation: true });
      if (!photo.dataUrl) throw new Error('Camera image could not be read.');
      const compressed = await compressHelpPhoto(photo.dataUrl, 450 * 1024, 'Image is too large. Please choose another image.');
      setFile({ ...compressed, name: `friends-fund-${Date.now()}.jpg` });
    } catch (issue) {
      if (!(issue instanceof Error && /cancel/i.test(issue.message))) setError(issue instanceof Error ? issue.message : 'Camera could not be opened.');
    }
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!profile || (!text.trim() && !file)) return;
    setBusy(true); setError('');
    try {
      if (file) {
        setUploadProgress(0);
        await sendChatImage(memberUid, profile.uid ?? '', profile.role, memberName, file, text, setUploadProgress);
        setFile(null); setText('');
      } else {
        await sendChatMessage(memberUid, profile.uid ?? '', profile.role, memberName, text);
        setText('');
      }
      setEmojiOpen(false);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Message could not be sent.');
    }
    finally { setBusy(false); }
  };

  if (loading) return <BusyState label="Opening private chat…" />;
  const headingName = adminMode ? memberName : adminPublic.displayName;
  const headingPhoto = adminMode ? memberPhoto : adminPublic.photoDataUrl;
  return <section className="panel chat-conversation">
    <div className="chat-conversation__header"><button type="button" className="button button--quiet button--small" aria-label="Back" onClick={() => navigate((location.state as { from?: string } | null)?.from ?? (adminMode ? '/chats' : '/profile'))}><ArrowLeft size={17} /></button><ProfileAvatar name={headingName} photoDataUrl={headingPhoto} size="sm" className="chat-avatar" /><div><strong>{headingName}</strong><span>{adminMode ? 'Private member conversation' : 'Private chat with Admin'}</span></div></div>
    {error && <AlertMessage>{error}</AlertMessage>}
    <div className="chat-messages" role="log" aria-label="Chat messages">
      {!messages.length && <EmptyState title="No messages yet" note="Send a private message to start the conversation." icon={<MessageCircle size={20} />} />}
      {messages.map((message) => {
        const own = message.senderUid === profile?.uid;
        return <article key={message.id} className={`chat-message${own ? ' chat-message--own' : ''}`}><span className="chat-message__sender">{own ? 'You' : adminMode ? 'Member' : 'Admin'}</span>{message.text && message.text !== '📷 Image' && <p>{message.text}</p>}{message.imageData && <ChatImageView dataUrl={message.imageData} width={message.width} height={message.height} />}{message.attachment && <MessageAttachment attachment={message.attachment} memberUid={memberUid} />}<time>{formatMessageTime(message.createdAt)}</time></article>;
      })}<div ref={endRef} />
    </div>
    <form className="chat-composer" onSubmit={(event) => void send(event)}>
      {file && <div className="chat-selected-file"><AttachmentPreview image={file} /><button type="button" aria-label="Remove attachment" disabled={busy} onClick={() => setFile(null)}><X size={17} /></button></div>}
      {emojiOpen && <div className="chat-emoji-picker" aria-label="Emoji picker">{EMOJIS.map((emoji) => <button type="button" key={emoji} onClick={() => setText((current) => `${current}${emoji}`)}>{emoji}</button>)}</div>}
      <div className="chat-composer__tools">
        <button type="button" className="chat-tool-button" aria-label="Choose emoji" aria-expanded={emojiOpen} disabled={busy} onClick={() => setEmojiOpen((open) => !open)}><Smile size={19} /></button>
        <button type="button" className="chat-tool-button" aria-label="Take a photo" disabled={busy} onClick={() => void takePhoto()}><CameraIcon size={19} /></button>
        <button type="button" className="chat-tool-button" aria-label="Choose image" disabled={busy} onClick={() => galleryRef.current?.click()}><ImagePlus size={19} /></button>
        <input ref={galleryRef} className="chat-hidden-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => void selectFile(event)} />
      </div>
      <small className="chat-attachment-limit">Images only · JPG, PNG or WEBP</small>
      <textarea aria-label="Message" maxLength={1000} rows={2} disabled={busy} placeholder="Write a private message…" value={text} onChange={(event) => setText(event.target.value)} />
      {busy && file && <p className="chat-sending-state" role="status"><span style={{ width: `${uploadProgress}%` }} />Uploading image… {uploadProgress}%</p>}
      <div><span>{text.length}/1000</span><button className="button button--gold" disabled={busy || (!text.trim() && !file)}>{busy ? <><RotateCw size={16} />Uploading…</> : <><Send size={16} />{file && error ? 'Retry' : 'Send'}</>}</button></div>
    </form>
  </section>;
}

export function MemberChatPage() {
  const { profile } = useAuth();
  if (!profile || profile.role !== 'member') return <><PageHeading title="Chat with Admin" /><EmptyState title="Member access only" note="This private chat is available to active members." /></>;
  if (!profile.uid) return <><PageHeading title="Chat with Admin" /><AlertMessage>Your member account needs to be linked before starting a chat.</AlertMessage></>;
  return <><PageHeading title="Chat with Admin" subtitle="One-to-one private messages with the fund Admin." /><ChatConversation memberUid={profile.uid} memberName={profile.fullName} adminMode={false} /></>;
}

export function AdminChatsPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (profile?.role !== 'admin') return;
    let active = true;
    void listMembers().then((rows) => { if (active) { setMembers(rows.filter((member) => member.role === 'member' && member.uid)); setLoading(false); } })
      .catch((issue) => { if (active) { setError(issue instanceof Error ? issue.message : 'Members could not be loaded.'); setLoading(false); } });
    const unsubscribe = subscribeChatThreads(setThreads, (issue) => setError(issue.message));
    return () => { active = false; unsubscribe(); };
  }, [profile?.role]);
  const unread = useMemo(() => new Map(threads.map((thread) => [thread.memberUid, thread.adminUnread])), [threads]);
  const filteredMembers = useMemo(() => members.filter((member) => [member.fullName, member.email, member.memberId].some((value) => value.toLowerCase().includes(search.trim().toLowerCase()))), [members, search]);
  if (profile?.role !== 'admin') return <><PageHeading title="Chats" /><EmptyState title="Admin access only" note="Only the Admin can open the chat inbox." /></>;
  const backTo = (location.state as { from?: string } | null)?.from ?? '/dashboard';
  return <><div className="chats-page-heading"><button type="button" className="button button--quiet button--small" aria-label="Back" onClick={() => navigate(backTo)}><ArrowLeft size={16} />Back</button><PageHeading title="Chats" subtitle="Private one-to-one member conversations." /></div>{error && <AlertMessage>{error}</AlertMessage>}{loading ? <BusyState label="Loading chats…" /> : members.length === 0 ? <EmptyState title="No active member accounts" note="Members will appear here after activating their registered account." /> : <><label className="chat-search"><Search size={16} /><input type="search" aria-label="Search members in chats" placeholder="Search members" value={search} onChange={(event) => setSearch(event.target.value)} /></label>{filteredMembers.length === 0 ? <EmptyState title="No matching members" note="Try another name, email or Member ID." /> : <section className="panel"><div className="card-list">{filteredMembers.map((member) => { const thread = threads.find((row) => row.memberUid === member.uid); const unreadCount = unread.get(member.uid ?? '') ?? 0; return <button key={member.uid} className="chat-list-row" onClick={() => navigate(`/chats/${member.uid}`, { state: { from: '/chats' } })}><ProfileAvatar name={member.fullName} photoDataUrl={member.photoDataUrl} size="md" /><span className="chat-list-row__main"><strong>{member.fullName}</strong><small>{thread?.lastMessage || 'No messages yet'}</small>{thread?.lastMessage && <small>{formatMessageTime(thread.lastAt)}</small>}</span>{unreadCount > 0 && <span className="chat-unread-badge">{unreadCount}</span>}</button>; })}</div></section>}</>}</>;
}

export function AdminChatThreadPage() {
  const { profile } = useAuth();
  const { memberUid = '' } = useParams();
  const [member, setMember] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    if (profile?.role !== 'admin' || !memberUid) return;
    let active = true;
    void listMembers().then((rows) => { const found = rows.find((item) => item.uid === memberUid && item.role === 'member'); if (active) { setMember(found ?? null); setLoading(false); if (!found) setError('This member account is not available.'); } })
      .catch((issue) => { if (active) { setError(issue instanceof Error ? issue.message : 'Member profile could not be loaded.'); setLoading(false); } });
    return () => { active = false; };
  }, [profile?.role, memberUid]);
  if (profile?.role !== 'admin') return <><PageHeading title="Chat" /><EmptyState title="Admin access only" note="Only the Admin can open member threads." /></>;
  if (loading) return <BusyState label="Loading member chat…" />;
  return <><PageHeading title={member?.fullName ?? 'Chat'} action={<Link to="/chats" className="button button--quiet button--small"><ArrowLeft size={15} />All chats</Link>} />{error && <AlertMessage>{error}</AlertMessage>}{member?.uid && <ChatConversation memberUid={member.uid} memberName={member.fullName} memberPhoto={member.photoDataUrl} adminMode />}</>;
}
