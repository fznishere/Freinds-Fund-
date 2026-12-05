import {
  collection, doc, getDoc, onSnapshot, orderBy, query, runTransaction, serverTimestamp,
  type DocumentData, type Unsubscribe,
} from 'firebase/firestore';
import { getBlob, ref } from 'firebase/storage';
import { COLLECTIONS } from '../constants/config';
import type { ChatAttachment, ChatMessage, ChatThread, UserRole } from '../types';
import { requireDb, requireStorage } from '../firebase';
import { createNotificationEventRef, queueEventInTransaction } from './notificationEvents';

const threadRef = (memberUid: string) => doc(requireDb(), COLLECTIONS.chats, memberUid);
const messagesRef = (memberUid: string) => collection(requireDb(), COLLECTIONS.chats, memberUid, 'messages');
const asThread = (id: string, data: DocumentData): ChatThread => ({
  id, memberUid: String(data.memberUid ?? id), memberName: String(data.memberName ?? 'Member'),
  lastMessage: String(data.lastMessage ?? ''), lastAt: data.lastAt,
  adminUnread: Number(data.adminUnread ?? 0), memberUnread: Number(data.memberUnread ?? 0),
  adminDisplayName: typeof data.adminDisplayName === 'string' ? data.adminDisplayName : undefined,
  adminPhotoDataUrl: typeof data.adminPhotoDataUrl === 'string' ? data.adminPhotoDataUrl : undefined,
});
const asMessage = (id: string, data: DocumentData): ChatMessage => ({
  id, senderUid: String(data.senderUid ?? ''), senderRole: data.senderRole === 'admin' ? 'admin' : 'member',
  text: String(data.text ?? ''), createdAt: data.createdAt,
  attachment: data.attachment && typeof data.attachment === 'object' ? data.attachment as ChatAttachment : undefined,
  type: data.type === 'image' ? 'image' : undefined,
  imageData: typeof data.imageData === 'string' ? data.imageData : undefined,
  width: Number.isFinite(data.width) ? Number(data.width) : undefined,
  height: Number.isFinite(data.height) ? Number(data.height) : undefined,
});

export async function ensureChatThread(memberUid: string, memberName: string): Promise<void> {
  await runTransaction(requireDb(), async (transaction) => {
    const ref = threadRef(memberUid);
    const snap = await transaction.get(ref);
    if (!snap.exists()) transaction.set(ref, {
      memberUid, memberName: memberName.trim(), lastMessage: '', lastAt: serverTimestamp(),
      adminUnread: 0, memberUnread: 0,
    });
  });
}

export function subscribeChatThreads(onRows: (rows: ChatThread[]) => void, onError: (error: Error) => void): Unsubscribe {
  return onSnapshot(collection(requireDb(), COLLECTIONS.chats), (snapshot) => {
    const rows = snapshot.docs.map((item) => asThread(item.id, item.data()))
      .sort((a, b) => (b.lastAt?.toMillis() ?? 0) - (a.lastAt?.toMillis() ?? 0));
    onRows(rows);
  }, (error) => onError(error));
}

export function subscribeChatThread(memberUid: string, onRow: (row: ChatThread | null) => void, onError: (error: Error) => void): Unsubscribe {
  return onSnapshot(threadRef(memberUid), (snapshot) => onRow(snapshot.exists() ? asThread(snapshot.id, snapshot.data()) : null), onError);
}

export function subscribeChatMessages(memberUid: string, onRows: (rows: ChatMessage[]) => void, onError: (error: Error) => void): Unsubscribe {
  return onSnapshot(query(messagesRef(memberUid), orderBy('createdAt', 'asc')),
    (snapshot) => onRows(snapshot.docs.map((item) => asMessage(item.id, item.data()))), onError);
}

async function writeMessage(memberUid: string, senderUid: string, senderRole: UserRole, memberName: string, text: string, attachment?: ChatAttachment, messageId?: string): Promise<void> {
  const clean = text.trim();
  if (!clean) throw new Error('Type a message or attach a file first.');
  if (clean.length > 1000) throw new Error('Messages must be 1,000 characters or fewer.');
  const firestore = requireDb();
  const ref = doc(firestore, COLLECTIONS.chats, memberUid);
  const messageRef = messageId ? doc(firestore, COLLECTIONS.chats, memberUid, 'messages', messageId)
    : doc(collection(firestore, COLLECTIONS.chats, memberUid, 'messages'));
  const eventRef = createNotificationEventRef(firestore);
  await runTransaction(firestore, async (transaction) => {
    const snap = await transaction.get(ref);
    if (snap.exists() && snap.data().memberUid !== memberUid) throw new Error('This chat thread is not available.');
    const previous = snap.exists() ? snap.data() : {};
    const update = {
      lastMessage: clean,
      lastAt: serverTimestamp(),
      lastMessageId: messageRef.id,
      adminUnread: senderRole === 'member' ? Number(previous.adminUnread ?? 0) + 1 : 0,
      memberUnread: senderRole === 'admin' ? Number(previous.memberUnread ?? 0) + 1 : 0,
    };
    if (snap.exists()) transaction.update(ref, update);
    else transaction.set(ref, { memberUid, memberName: memberName.trim(), ...update });
    transaction.set(messageRef, { senderUid, senderRole, text: clean, ...(attachment ? { attachment } : {}), createdAt: serverTimestamp() });
    queueEventInTransaction(transaction, eventRef, {
      type: 'chat_message', title: senderRole === 'admin' ? 'New message from Admin' : 'New chat message',
      body: clean.slice(0, 300), route: senderRole === 'admin' ? '/chat' : '/chats',
      recipientRole: senderRole === 'admin' ? 'member' : 'admin', recipientUid: senderRole === 'admin' ? memberUid : '',
      sourcePath: `ff_chats/${memberUid}/messages/${messageRef.id}`, sourceId: messageRef.id,
    });
  });
}

export async function sendChatMessage(memberUid: string, senderUid: string, senderRole: UserRole, memberName: string, text: string): Promise<void> {
  await writeMessage(memberUid, senderUid, senderRole, memberName, text);
}

export async function sendChatImage(
  memberUid: string, senderUid: string, senderRole: UserRole, memberName: string,
  image: { dataUrl: string; width: number; height: number; size: number }, caption: string,
  onProgress: (percent: number) => void,
): Promise<void> {
  const allowed = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
  if (!allowed.test(image.dataUrl) || image.size <= 0 || image.size > 480 * 1024 || image.dataUrl.length >= 700_000) {
    throw new Error('Image is too large. Please choose another image.');
  }
  if (caption.trim().length > 1000) throw new Error('Messages must be 1,000 characters or fewer.');
  const db = requireDb();
  const thread = threadRef(memberUid);
  const messageRef = doc(collection(db, COLLECTIONS.chats, memberUid, 'messages'));
  const eventRef = createNotificationEventRef(db);
  const clean = caption.trim() || '📷 Image';
  onProgress(10);
  await runTransaction(db, async (transaction) => {
    const snap = await transaction.get(thread);
    if (snap.exists() && snap.data().memberUid !== memberUid) throw new Error('This chat thread is not available.');
    const previous = snap.exists() ? snap.data() : {};
    const update = {
      lastMessage: clean, lastAt: serverTimestamp(), lastMessageId: messageRef.id,
      adminUnread: senderRole === 'member' ? Number(previous.adminUnread ?? 0) + 1 : 0,
      memberUnread: senderRole === 'admin' ? Number(previous.memberUnread ?? 0) + 1 : 0,
    };
    if (snap.exists()) transaction.update(thread, update);
    else transaction.set(thread, { memberUid, memberName: memberName.trim(), ...update });
    transaction.set(messageRef, {
      senderUid, senderRole, text: clean, type: 'image', imageData: image.dataUrl,
      width: image.width, height: image.height, createdAt: serverTimestamp(),
    });
    queueEventInTransaction(transaction, eventRef, {
      type: 'chat_message', title: senderRole === 'admin' ? 'New message from Admin' : 'New chat message',
      body: clean.slice(0, 300), route: senderRole === 'admin' ? '/chat' : '/chats',
      recipientRole: senderRole === 'admin' ? 'member' : 'admin', recipientUid: senderRole === 'admin' ? memberUid : '',
      sourcePath: `ff_chats/${memberUid}/messages/${messageRef.id}`, sourceId: messageRef.id,
    });
  });
  onProgress(100);
}

export async function getChatAttachmentDataUrl(memberUid: string, fileId: string, storagePath?: string): Promise<string> {
  if (storagePath) {
    if (!storagePath.startsWith(`ff_chat_attachments/${memberUid}/`)) throw new Error('Attachment path is invalid.');
    const blob = await getBlob(ref(requireStorage(), storagePath));
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Attachment could not be opened.'));
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.readAsDataURL(blob);
    });
  }
  // Legacy attachments created by older app versions remain readable.
  const snapshot = await getDoc(doc(requireDb(), COLLECTIONS.chats, memberUid, 'files', fileId));
  if (!snapshot.exists()) throw new Error('Attachment no longer available.');
  const value = snapshot.data().dataUrl;
  if (typeof value !== 'string' || !value.startsWith('data:')) throw new Error('Attachment no longer available.');
  return value;
}

export async function markChatRead(memberUid: string, readerRole: UserRole): Promise<void> {
  const ref = threadRef(memberUid);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  await runTransaction(requireDb(), async (transaction) => {
    const fresh = await transaction.get(ref);
    if (!fresh.exists()) return;
    transaction.update(ref, readerRole === 'admin' ? { adminUnread: 0 } : { memberUnread: 0 });
  });
}
