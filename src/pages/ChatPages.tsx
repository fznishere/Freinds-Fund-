import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent, type UIEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { AlertCircle, ArrowDown, ArrowLeft, Camera as CameraIcon, FileText, ImagePlus, MessageCircle, Paperclip, RotateCcw, Search, Send, Smile, X, Download } from 'lucide-react';
import { useAuth } from '../context';
import type { ChatMessage, ChatThread, UserProfile } from '../types';
import { AlertMessage, BusyState, EmptyState, PageHeading } from '../components';
import { ProfileAvatar } from '../components/ProfilePhoto';
import { ensureChatThread, getChatAttachmentDataUrl, markChatRead, sendChatAttachment, sendChatMessage, subscribeChatMessages, subscribeChatThread, subscribeChatThreads } from '../services/chats';
import { listMembers } from '../services/members';
import { loadPublicAdminProfile, type PublicAdminProfile } from '../services/profilePhotos';

const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;
const EMOJIS = ['😀','😁','😂','🤣','😊','😍','🥰','😘','😎','🤝','🙏','👍','👏','🎉','❤️','💙','✨','🔥','💯','😢','😅','🤔','🙌','✅'];

function formatMessageTime(value?: { toDate: () => Date }) {
  return value ? value.toDate().toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : 'Sending…';
}

function messageDateKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function messageDateLabel(date: Date) {
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const key = messageDateKey(date);
  if (key === messageDateKey(today)) return 'Today';
  if (key === messageDateKey(yesterday)) return 'Yesterday';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

function AttachmentPreview({ file }: { file: File }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return <div className="chat-attachment-preview">
    {file.type.startsWith('image/') && url ? <img src={url} alt="Selected attachment preview" /> : <FileText size={20} />}
    <div><strong>{file.name}</strong><small>{(file.size / 1024).toFixed(0)} KB · Ready to send</small></div>
  </div>;
}

function MessageAttachment({ attachment, memberUid }: { attachment: NonNullable<ChatMessage['attachment']>; memberUid: string }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = async () => {
    if (url || loading) return;
    if (!attachment.fileId && !attachment.storagePath) { setError('Attachment no longer available.'); return; }
    setLoading(true); setError('');
    try { setUrl(await getChatAttachmentDataUrl(memberUid, attachment.fileId ?? '', attachment.storagePath)); }
    catch { setError('Attachment no longer available.'); }
    finally { setLoading(false); }
  };
  if (error) return <div className="chat-file-card chat-file-card--error"><AlertCircle size={17} /><span>{error}</span></div>;
  if (!url) return <button type="button" className="chat-file-card" onClick={() => void load()} disabled={loading}><FileText size={18} /><span>{loading ? 'Loading attachment…' : attachment.fileName} · Tap to open</span></button>;
  if (attachment.contentType.startsWith('image/')) return <a className="chat-image-attachment" href={url} target="_blank" rel="noreferrer"><img src={url} alt={attachment.fileName} loading="lazy" /><span>{attachment.fileName}</span></a>;
  return <a className="chat-file-card" href={url} target="_blank" rel="noreferrer" download={attachment.fileName}><FileText size={20} /><span><strong>{attachment.fileName}</strong><small>{(attachment.size / 1024).toFixed(0)} KB · Open or save</small></span><Download size={17} /></a>;
}

function ChatConversation({ memberUid, memberName, memberPhoto = '', adminMode }: {
  memberUid: string; memberName: string; memberPhoto?: string; adminMode: boolean;
}) {
  const { profile } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [adminPublic, setAdminPublic] = useState<PublicAdminProfile>({ displayName: 'Admin', photoDataUrl: '' });
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sendError, setSendError] = useState('');
  const [chatViewportHeight, setChatViewportHeight] = useState(() => typeof window === 'undefined' ? 0 : window.visualViewport?.height ?? window.innerHeight);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const galleryRef = useRef<HTMLInputElement>(null);
  const documentRef = useRef<HTMLInputElement>(null);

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

  useEffect(() => {
    const viewport = window.visualViewport;
    const updateHeight = () => setChatViewportHeight(viewport?.height ?? window.innerHeight);
    updateHeight();
    window.addEventListener('resize', updateHeight);
    viewport?.addEventListener('resize', updateHeight);
    return () => { window.removeEventListener('resize', updateHeight); viewport?.removeEventListener('resize', updateHeight); };
  }, []);

  useEffect(() => {
    if (stickToBottomRef.current) endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleMessageScroll = (event: UIEvent<HTMLDivElement>) => {
    const element = event.currentTarget;
    const atBottom = element.scrollHeight - element.scrollTop - element.clientHeight < 56;
    stickToBottomRef.current = atBottom;
    setShowScrollBottom(!atBottom && messages.length > 0);
  };

  const scrollToBottom = () => {
    stickToBottomRef.current = true;
    setShowScrollBottom(false);
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  };

  const validateFile = (candidate: File) => {
    const allowed = ['image/jpeg','image/png','application/pdf','text/plain','application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
    if (!allowed.includes(candidate.type)) { setError('Supported attachments: JPG, PNG, PDF, TXT, DOC and DOCX.'); return false; }
    if (candidate.size <= 0 || candidate.size > MAX_ATTACHMENT_SIZE) { setError('File too big. Maximum attachment size is 10 MB.'); return false; }
    setError(''); setFile(candidate); return true;
  };

  const selectFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    event.target.value = '';
    if (!selected) return;
    validateFile(selected);
  };

  const takePhoto = async () => {
    setError('');
    try {
      const photo = await Camera.getPhoto({ quality: 88, resultType: CameraResultType.DataUrl, source: CameraSource.Camera, allowEditing: false, correctOrientation: true });
      if (!photo.dataUrl) throw new Error('Camera image could not be read.');
      const response = await fetch(photo.dataUrl);
      const blob = await response.blob();
      validateFile(new File([blob], `friends-fund-${Date.now()}.jpg`, { type: 'image/jpeg' }));
    } catch (issue) {
      if (!(issue instanceof Error && /cancel/i.test(issue.message))) setError(issue instanceof Error ? issue.message : 'Camera could not be opened.');
    }
  };

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!profile || (!text.trim() && !file)) return;
    setBusy(true); setError(''); setSendError('');
    try {
      if (file) {
        setUploadProgress(0);
        await sendChatAttachment(memberUid, profile.uid ?? '', profile.role, memberName, file, text, setUploadProgress);
        setFile(null); setText('');
      } else {
        await sendChatMessage(memberUid, profile.uid ?? '', profile.role, memberName, text);
        setText('');
      }
      setEmojiOpen(false);
    } catch (issue) {
      setSendError(issue instanceof Error ? issue.message : 'Message could not be sent.');
    }
    finally { setBusy(false); }
  };

  if (loading) return <BusyState label="Opening private chat…" />;
  const headingName = adminMode ? memberName : adminPublic.displayName;
  const headingPhoto = adminMode ? memberPhoto : adminPublic.photoDataUrl;
  const viewportStyle = { '--chat-viewport-height': `${chatViewportHeight || window.innerHeight}px` } as CSSProperties & { '--chat-viewport-height': string };
  return <section className="panel chat-conversation chat-conversation--thread" style={viewportStyle}>
    <div className="chat-conversation__header"><Link to={adminMode ? '/chats' : '/profile'} className="button button--quiet button--small" aria-label="Back"><ArrowLeft size={17} /></Link><ProfileAvatar name={headingName} photoDataUrl={headingPhoto} size="sm" className="chat-avatar" /><div className="chat-conversation__identity"><strong>{headingName}</strong><span><i className="chat-status-dot" />{adminMode ? 'Member · private 1:1 chat' : 'Admin · private 1:1 chat'}</span></div></div>
    {error && <AlertMessage>{error}</AlertMessage>}
    <div className="chat-messages" role="log" aria-label="Chat messages" aria-live="polite" onScroll={handleMessageScroll}>
      {!messages.length && <EmptyState title="No messages yet" note="Send a private message to start the conversation." icon={<MessageCircle size={20} />} />}
      {messages.map((message, index) => {
        const own = message.senderUid === profile?.uid;
        const date = message.createdAt?.toDate();
        const previousDate = index > 0 ? messages[index - 1].createdAt?.toDate() : undefined;
        const showDate = date && (!previousDate || messageDateKey(date) !== messageDateKey(previousDate));
        return <div className="chat-message-group" key={message.id}>{showDate && <div className="chat-date-separator"><span>{messageDateLabel(date)}</span></div>}<article className={`chat-message${own ? ' chat-message--own' : ''}`}><span className="chat-message__sender">{own ? 'You' : adminMode ? 'Member' : 'Admin'}</span>{message.text && <p>{message.text}</p>}{message.attachment && <MessageAttachment attachment={message.attachment} memberUid={memberUid} />}<time dateTime={date?.toISOString()}>{formatMessageTime(message.createdAt)}</time></article></div>;
      })}<div ref={endRef} />
      {showScrollBottom && <button type="button" className="chat-scroll-bottom" onClick={scrollToBottom} aria-label="Scroll to latest messages"><ArrowDown size={17} />Latest</button>}
    </div>
    <form className="chat-composer" onSubmit={(event) => void send(event)}>
      {file && <div className={`chat-selected-file${file.type.startsWith('image/') ? ' chat-selected-file--image' : ''}`}><AttachmentPreview file={file} />{file.type.startsWith('image/') ? <div className="chat-selected-file__actions"><button type="submit" className="button button--gold button--small" disabled={busy}><Send size={14} />{busy ? 'Sending…' : 'Send photo'}</button><button type="button" className="chat-cancel-attachment" disabled={busy} onClick={() => setFile(null)}>Cancel</button></div> : <button type="button" aria-label="Remove attachment" disabled={busy} onClick={() => setFile(null)}><X size={17} /></button>}</div>}
      {emojiOpen && <div className="chat-emoji-picker" aria-label="Emoji picker">{EMOJIS.map((emoji) => <button type="button" key={emoji} onClick={() => setText((current) => `${current}${emoji}`)}>{emoji}</button>)}</div>}
      <div className="chat-composer__tools">
        <button type="button" className="chat-tool-button" aria-label="Choose emoji" aria-expanded={emojiOpen} disabled={busy} onClick={() => setEmojiOpen((open) => !open)}><Smile size={19} /></button>
        <button type="button" className="chat-tool-button" aria-label="Take a photo" disabled={busy} onClick={() => void takePhoto()}><CameraIcon size={19} /></button>
        <button type="button" className="chat-tool-button" aria-label="Choose image" disabled={busy} onClick={() => galleryRef.current?.click()}><ImagePlus size={19} /></button>
        <button type="button" className="chat-tool-button" aria-label="Attach document" disabled={busy} onClick={() => documentRef.current?.click()}><Paperclip size={19} /></button>
        <input ref={galleryRef} className="chat-hidden-input" type="file" accept="image/jpeg,image/png" onChange={selectFile} />
        <input ref={documentRef} className="chat-hidden-input" type="file" accept="application/pdf,text/plain,.doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={selectFile} />
      </div>
      <small className="chat-attachment-limit">JPG, PNG, PDF, TXT, DOC or DOCX · Up to 10 MB</small>
      <textarea aria-label="Message" maxLength={1000} rows={2} disabled={busy} placeholder="Write a private message…" value={text} onChange={(event) => setText(event.target.value)} />
      {sendError && <div className="chat-send-error" role="alert"><span><AlertCircle size={16} />{sendError}</span><button type="button" disabled={busy} onClick={() => void send()}><RotateCcw size={14} />Retry</button></div>}
      {busy && file && <p className="chat-sending-state" role="status">Uploading attachment… {uploadProgress}%</p>}
      {busy && !file && <p className="chat-sending-state" role="status">Sending message…</p>}
      <div><span>{text.length}/1000</span>{!(file?.type.startsWith('image/')) && <button className="button button--gold" disabled={busy || (!text.trim() && !file)}><Send size={16} />{busy ? 'Sending…' : file ? 'Send file' : 'Send'}</button>}</div>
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
  return <><PageHeading title="Chats" subtitle="Private one-to-one member conversations." />{error && <AlertMessage>{error}</AlertMessage>}{loading ? <BusyState label="Loading chats…" /> : members.length === 0 ? <EmptyState title="No active member accounts" note="Members will appear here after activating their registered account." /> : <><label className="chat-search"><Search size={16} /><input type="search" aria-label="Search members in chats" placeholder="Search members" value={search} onChange={(event) => setSearch(event.target.value)} /></label>{filteredMembers.length === 0 ? <EmptyState title="No matching members" note="Try another name, email or Member ID." /> : <section className="panel"><div className="card-list">{filteredMembers.map((member) => { const thread = threads.find((row) => row.memberUid === member.uid); const unreadCount = unread.get(member.uid ?? '') ?? 0; return <button key={member.uid} className="chat-list-row" onClick={() => navigate(`/chats/${member.uid}`)}><ProfileAvatar name={member.fullName} photoDataUrl={member.photoDataUrl} size="md" /><span className="chat-list-row__main"><strong>{member.fullName}</strong><small>{thread?.lastMessage || 'No messages yet'}</small>{thread?.lastMessage && <small>{formatMessageTime(thread.lastAt)}</small>}</span>{unreadCount > 0 && <span className="chat-unread-badge">{unreadCount}</span>}</button>; })}</div></section>}</>}</>;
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
