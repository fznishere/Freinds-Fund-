import {
  collection, doc, getDoc, getDocs, query, serverTimestamp, where, writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import type { UserProfile } from '../types';
import { requireDb } from '../firebase';
import { addAuditToBatch } from './audit';
import { ensureChatThread, sendChatMessage } from './chats';
import type { HelpAttachment, HelpTopic } from '../lib/help';
import { helpTopicLabel, validateHelpAttachments, validateHelpReason } from '../lib/help';
import { createNotificationEventRef, queueEventInBatch } from './notificationEvents';

export type HelpRequestStatus = 'open' | 'resolved';
export interface HelpRequest {
  id: string;
  memberUid: string;
  memberName: string;
  topic: HelpTopic;
  reason: string;
  status: HelpRequestStatus;
  attachmentCount: number;
  createdAt?: { toDate: () => Date };
  resolvedAt?: { toDate: () => Date } | null;
  resolvedBy?: string;
}
export interface StoredHelpAttachment extends Omit<HelpAttachment, 'kind'> {}

const requestCollection = () => collection(requireDb(), COLLECTIONS.helpRequests);
const asHelpRequest = (id: string, data: DocumentData): HelpRequest => ({
  id,
  memberUid: String(data.memberUid ?? ''),
  memberName: String(data.memberName ?? 'Member'),
  topic: data.topic as HelpTopic,
  reason: String(data.reason ?? ''),
  status: data.status === 'resolved' ? 'resolved' : 'open',
  attachmentCount: Number(data.attachmentCount ?? 0),
  createdAt: data.createdAt,
  resolvedAt: data.resolvedAt,
  resolvedBy: String(data.resolvedBy ?? ''),
});

export async function createHelpRequest(profile: UserProfile, topic: HelpTopic, reason: string, attachments: HelpAttachment[]): Promise<{ id: string; chatNotified: boolean }> {
  const cleanReason = reason.trim();
  const reasonError = validateHelpReason(cleanReason);
  if (reasonError) throw new Error(reasonError);
  const attachmentError = validateHelpAttachments(attachments);
  if (attachmentError) throw new Error(attachmentError);
  if (profile.role !== 'member' || profile.status !== 'active' || !profile.uid) throw new Error('Only an active member can send a help request.');

  const db = requireDb();
  const requestRef = doc(requestCollection());
  const batch = writeBatch(db);
  const eventRef = createNotificationEventRef(db);
  batch.set(requestRef, {
    memberUid: profile.uid,
    memberName: profile.fullName,
    topic,
    reason: cleanReason,
    status: 'open',
    attachmentCount: attachments.length,
    createdAt: serverTimestamp(),
    resolvedAt: null,
    resolvedBy: '',
  });
  attachments.forEach((attachment, index) => {
    const fileRef = doc(db, COLLECTIONS.helpRequests, requestRef.id, 'files', String(index));
    batch.set(fileRef, {
      name: attachment.name.slice(0, 160),
      mimeType: attachment.mimeType,
      size: attachment.size,
      dataUrl: attachment.dataUrl,
    });
  });
  queueEventInBatch(batch, eventRef, {
    type: 'help_request_created', title: 'New Help request', body: `${profile.fullName}: ${helpTopicLabel(topic)}`.slice(0, 300),
    route: '/help/inbox', recipientRole: 'admin', recipientUid: '', sourcePath: `${COLLECTIONS.helpRequests}/${requestRef.id}`, sourceId: requestRef.id,
  });
  await batch.commit();
  let chatNotified = true;
  try {
    await ensureChatThread(profile.uid, profile.fullName);
    await sendChatMessage(profile.uid, profile.uid, 'member', profile.fullName, `Help request: ${helpTopicLabel(topic)}`);
  } catch {
    chatNotified = false;
  }
  return { id: requestRef.id, chatNotified };
}

export async function listHelpRequests(uid: string, isAdmin: boolean): Promise<HelpRequest[]> {
  if (!isAdmin && !uid) return [];
  const base = requestCollection();
  const snapshot = await getDocs(isAdmin ? base : query(base, where('memberUid', '==', uid)));
  return snapshot.docs.map((item) => asHelpRequest(item.id, item.data()))
    .sort((a, b) => (b.createdAt?.toDate().getTime() ?? 0) - (a.createdAt?.toDate().getTime() ?? 0));
}

export async function getHelpRequest(requestId: string): Promise<HelpRequest | null> {
  const snapshot = await getDoc(doc(requireDb(), COLLECTIONS.helpRequests, requestId));
  return snapshot.exists() ? asHelpRequest(snapshot.id, snapshot.data()) : null;
}

export async function getHelpRequestFiles(requestId: string): Promise<StoredHelpAttachment[]> {
  const snapshot = await getDocs(collection(requireDb(), COLLECTIONS.helpRequests, requestId, 'files'));
  return snapshot.docs.map((item) => ({
    name: String(item.data().name ?? 'Attachment'),
    mimeType: item.data().mimeType as StoredHelpAttachment['mimeType'],
    size: Number(item.data().size ?? 0),
    dataUrl: String(item.data().dataUrl ?? ''),
  })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function resolveHelpRequest(request: HelpRequest, adminEmail: string): Promise<void> {
  if (request.status !== 'open') throw new Error('This help request is already resolved.');
  const db = requireDb();
  const batch = writeBatch(db);
  const requestRef = doc(db, COLLECTIONS.helpRequests, request.id);
  batch.update(requestRef, { status: 'resolved', resolvedAt: serverTimestamp(), resolvedBy: adminEmail });
  addAuditToBatch(batch, adminEmail, 'help.request_resolved', {
    requestId: request.id, memberUid: request.memberUid, topic: request.topic,
  });
  await batch.commit();
}
