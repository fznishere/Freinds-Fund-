import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Copy, MessageCircle, Plus, Search, UserRoundPen, UserX } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth, useFundSettings } from '../context';
import type { ChatThread, UserProfile } from '../types';
import { addMember, deactivateMember, listMembers, synchronizeMemberDirectory, updateMember } from '../services/members';
import { AlertMessage, EmptyState, PageHeading, StatusBadge } from '../components';
import { useInlineConfirm } from '../components';
import { ProfileAvatar, ProfilePhotoPicker } from '../components/ProfilePhoto';
import { saveProfilePhoto } from '../services/profilePhotos';
import { subscribeChatThreads } from '../services/chats';

const dateToday = () => new Date().toISOString().slice(0, 10);

function MemberDialog({
  member, onClose, onSave, onPhotoSave, onPhotoRemove,
}: { member: UserProfile | null; onClose: () => void; onSave: (value: Record<string, string>) => Promise<void>; onPhotoSave: (dataUrl: string) => Promise<void>; onPhotoRemove: () => Promise<void> }) {
  const [fullName, setFullName] = useState(member?.fullName ?? '');
  const [phone, setPhone] = useState(member?.phone ?? '');
  const [email, setEmail] = useState(member?.email ?? '');
  const [username, setUsername] = useState(member?.username ?? '');
  const [joinedAt, setJoinedAt] = useState(member?.joinedAt ?? dateToday());
  const [status, setStatus] = useState<'active' | 'inactive'>(member?.status ?? 'active');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try { await onSave({ fullName, phone, email, username, joinedAt, status }); onClose(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Member profile could not be saved.'); }
    finally { setBusy(false); }
  };
  return <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}><section className="dialog-card" role="dialog" aria-modal="true"><div className="panel-heading"><div><p className="eyebrow">MEMBER PROFILE</p><h2>{member ? 'Edit member' : 'Add member'}</h2></div></div>{error && <AlertMessage>{error}</AlertMessage>}{member && <ProfilePhotoPicker name={member.fullName} photoDataUrl={member.photoDataUrl} onSave={onPhotoSave} onRemove={onPhotoRemove} disabled={member.role !== 'member' && member.uid === null} />}<form className="form-grid" onSubmit={(event) => void submit(event)}>
    <label className="field span-two">Full name<input required value={fullName} onChange={(event) => setFullName(event.target.value)} /></label>
    <label className="field">Phone<input required value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+91 …" /></label>
    <label className="field">Username<input required minLength={3} value={username} onChange={(event) => setUsername(event.target.value)} /></label>
    <label className="field span-two">Email address<input type="email" required disabled={Boolean(member)} value={email} onChange={(event) => setEmail(event.target.value)} />{member && <small className="muted">Email is fixed after profile creation and cannot be changed in this app.</small>}</label>
    <label className="field">Joined date<input type="date" required value={joinedAt} onChange={(event) => setJoinedAt(event.target.value)} /></label>
    {member && <label className="field">Status<select value={status} onChange={(event) => setStatus(event.target.value as 'active' | 'inactive')}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>}
    <div className="span-two dialog-actions"><button type="button" className="button button--quiet" onClick={onClose}>Cancel</button><button className="button button--gold" disabled={busy}>{busy ? 'Saving…' : member ? 'Save changes' : 'Add member'}</button></div>
  </form></section></div>;
}

export function MembersPage() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { settings } = useFundSettings();
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [unreadByMember, setUnreadByMember] = useState<Map<string, number>>(new Map());
  const [search, setSearch] = useState('');
  const [dialogMember, setDialogMember] = useState<UserProfile | null | undefined>(undefined);
  const [newMember, setNewMember] = useState<UserProfile | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const { confirm, element: confirmDialog } = useInlineConfirm();

  const reload = async () => { setBusy(true); try { if (profile?.role === 'admin') await synchronizeMemberDirectory(profile.email); setMembers(await listMembers()); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'Members could not be loaded.'); } finally { setBusy(false); } };
  useEffect(() => {
    void reload();
    if (profile?.role !== 'admin') return;
    return subscribeChatThreads((rows: ChatThread[]) => setUnreadByMember(new Map(rows.map((row) => [row.memberUid, row.adminUnread]))), (issue) => setError(issue.message));
  }, [profile?.role]);
  const active = members.filter((member) => member.role === 'member' && member.status === 'active');
  const filtered = useMemo(() => members.filter((member) => [member.fullName, member.email, member.username, member.memberId, member.phone].some((value) => value.toLowerCase().includes(search.toLowerCase()))), [members, search]);

  const save = async (value: Record<string, string>) => {
    if (!profile) return;
    if (dialogMember) {
      await updateMember(dialogMember, {
        fullName: value.fullName, phone: value.phone, username: value.username, joinedAt: value.joinedAt,
        status: value.status as 'active' | 'inactive',
      }, profile.email);
    } else {
      const created = await addMember({ fullName: value.fullName, phone: value.phone, email: value.email, username: value.username, joinedAt: value.joinedAt }, profile.email);
      setNewMember(created);
    }
    await reload();
  };

  const savePhoto = async (dataUrl: string) => {
    if (!profile || !dialogMember) return;
    await saveProfilePhoto(dialogMember, dataUrl, profile);
    setDialogMember({ ...dialogMember, photoDataUrl: dataUrl });
    setMembers((current) => current.map((item) => item.email === dialogMember.email ? { ...item, photoDataUrl: dataUrl } : item));
  };

  const removePhoto = async () => {
    if (!profile || !dialogMember) return;
    await saveProfilePhoto(dialogMember, '', profile);
    setDialogMember({ ...dialogMember, photoDataUrl: '' });
    setMembers((current) => current.map((item) => item.email === dialogMember.email ? { ...item, photoDataUrl: '' } : item));
  };

  const deactivate = (member: UserProfile) => confirm('Deactivate this member?', `${member.fullName} will no longer be able to use the app. Their records stay in the fund history.`, () => {
    if (!profile) return;
    void deactivateMember(member, profile.email).then(reload).catch((e) => setError(e instanceof Error ? e.message : 'Member could not be deactivated.'));
  }, true);

  const shareMemberId = async (member: UserProfile) => {
    const text = `FRIENDS FUND Member ID: ${member.memberId}\nEmail: ${member.email}`;
    try {
      if (navigator.share) await navigator.share({ title: 'FRIENDS FUND membership', text });
      else { await navigator.clipboard.writeText(text); setError('Member details copied to clipboard.'); }
    } catch { setError('Sharing was cancelled.'); }
  };

  if (profile?.role !== 'admin') return <><PageHeading title="My profile" /><EmptyState title="Admin access only" note="Member management is available to the Admin." /></>;
  return <>
    <PageHeading title="Members" subtitle={`${active.length} active · ${settings?.MAX_MEMBERS ?? '—'} maximum`} action={<button className="button button--gold" onClick={() => { setNewMember(null); setDialogMember(null); }}><Plus size={16} />Add member</button>} />
    {error && <AlertMessage kind={error.includes('copied') ? 'success' : 'error'}>{error}</AlertMessage>}
    {newMember && <section className="panel new-member-card"><div className="panel-heading"><div><p className="eyebrow">MEMBER ADDED</p><h2>{newMember.fullName}</h2><p>Share this random Member ID with them.</p></div><button className="button button--quiet button--small" onClick={() => setNewMember(null)}>Dismiss</button></div><div className="member-id-display"><strong>{newMember.memberId}</strong><button className="button button--gold button--small" onClick={() => void shareMemberId(newMember)}><Copy size={14} />Share ID</button></div><p className="muted small">They must activate an account with <b>{newMember.email}</b>. Only this pre-registered email can join.</p></section>}
    <div className="toolbar"><label className="search-field"><Search size={15} /><input type="search" placeholder="Search name, email or ID" value={search} onChange={(event) => setSearch(event.target.value)} /></label></div>
    {busy ? <div className="busy-state">Loading members…</div> : filtered.length ? <section className="panel"><div className="card-list">{filtered.map((member) => <article className="member-card" key={member.email}>
      <div className="member-card__top"><ProfileAvatar name={member.fullName} photoDataUrl={member.photoDataUrl} size="sm" className="member-card__avatar" /><div className="list-row__main"><strong>{member.fullName}</strong><span>{member.email} · {member.phone || 'No phone number'}</span></div><StatusBadge tone={member.status === 'active' ? 'ok' : 'neutral'}>{member.status.toUpperCase()}</StatusBadge></div>
      <div className="member-card__meta"><span><small>Member ID</small><b>{member.memberId}</b></span><span><small>Role</small><b>{member.role}</b></span><span><small>Username</small><b>{member.username}</b></span><span><small>Joined</small><b>{member.joinedAt || '—'}</b></span></div>
      <div className="list-row__actions"><button className="button button--quiet button--small" disabled={member.role !== 'member' || !member.uid} onClick={() => member.uid && navigate(`/chats/${member.uid}`, { state: { from: '/members' } })}><MessageCircle size={13} />Message{member.uid && (unreadByMember.get(member.uid) ?? 0) > 0 && <span className="chat-unread-badge">{unreadByMember.get(member.uid)}</span>}</button><button className="button button--quiet button--small" onClick={() => void shareMemberId(member)}><Copy size={13} />Share ID</button><button className="button button--quiet button--small" onClick={() => setDialogMember(member)}><UserRoundPen size={13} />Edit</button><button className="button button--danger button--small" disabled={member.role !== 'member' || member.status !== 'active'} onClick={() => deactivate(member)}><UserX size={13} />Deactivate</button></div>
    </article>)}</div></section> : <EmptyState title="No matching members" note="Try another search, or add the first member." />}
    {dialogMember !== undefined && <MemberDialog member={dialogMember} onClose={() => setDialogMember(undefined)} onSave={save} onPhotoSave={savePhoto} onPhotoRemove={removePhoto} />}
    {confirmDialog}
  </>;
}
