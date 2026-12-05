import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { APP_CONFIG, COLLECTIONS } from '../constants/config';
import type { UserProfile } from '../types';
import { normalizedEmail, normalizedUsername, validateMemberInput } from '../lib/validation';
import { requireDb } from '../firebase';
import { addAuditToBatch, addAuditToTransaction } from './audit';

const db = () => requireDb();
const profileRef = (email: string) => doc(db(), COLLECTIONS.users, normalizedEmail(email));
const randomAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function makeMemberId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const suffix = Array.from(bytes, (byte) => randomAlphabet[byte % randomAlphabet.length]).join('');
  return `FF-${suffix}`;
}

function toProfile(id: string, data: Record<string, unknown>): UserProfile {
  return {
    id,
    email: String(data.email ?? id),
    uid: typeof data.uid === 'string' ? data.uid : null,
    memberId: String(data.memberId ?? ''),
    fullName: String(data.fullName ?? ''),
    phone: String(data.phone ?? ''),
    username: String(data.username ?? ''),
    joinedAt: String(data.joinedAt ?? ''),
    role: data.role === 'admin' ? 'admin' : 'member',
    status: data.status === 'inactive' ? 'inactive' : 'active',
    totalDeposited: typeof data.totalDeposited === 'number' ? data.totalDeposited : 0,
    photoDataUrl: typeof data.photoDataUrl === 'string' ? data.photoDataUrl : undefined,
    photoUpdatedAt: data.photoUpdatedAt as UserProfile['photoUpdatedAt'],
  };
}

export async function readBootstrapState(): Promise<boolean> {
  const snap = await getDoc(doc(db(), COLLECTIONS.settings, APP_CONFIG.bootstrapDocumentId));
  return snap.exists();
}

export async function getProfileForAuth(email: string): Promise<UserProfile | null> {
  const snap = await getDoc(profileRef(email));
  return snap.exists() ? toProfile(snap.id, snap.data()) : null;
}

export async function claimMemberProfile(user: User): Promise<UserProfile> {
  if (!user.email || !user.emailVerified) throw new Error('Verify your email before activating your membership.');
  const ref = profileRef(user.email);
  const directoryRef = doc(db(), COLLECTIONS.memberDirectory, user.uid);
  let profile: UserProfile | null = null;
  await runTransaction(db(), async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error('This email is not registered by the Admin. Ask the Admin to add you first.');
    const data = snap.data();
    if (data.role !== 'member' || data.status !== 'active') throw new Error('This member account is not active. Contact the Admin.');
    if (data.uid && data.uid !== user.uid) throw new Error('This member profile is already linked to another account. Contact the Admin.');
    if (!data.uid) {
      transaction.update(ref, { uid: user.uid, claimedAt: serverTimestamp() });
      transaction.set(directoryRef, { displayName: String(data.fullName ?? '').trim().split(/\s+/)[0], status: 'active' });
    }
    profile = toProfile(snap.id, { ...data, uid: user.uid });
  });
  if (!profile) throw new Error('Could not activate this member profile. Please try again.');
  return profile;
}

export async function createFirstAdmin(user: User): Promise<void> {
  if (!user.email || !user.emailVerified) throw new Error('Verify your email before setting up the Admin account.');
  const email = normalizedEmail(user.email);
  const ref = profileRef(email);
  const configRef = doc(db(), COLLECTIONS.settings, APP_CONFIG.settingsDocumentId);
  const bootstrapRef = doc(db(), COLLECTIONS.settings, APP_CONFIG.bootstrapDocumentId);
  const batch = writeBatch(db());
  const profileData = {
    email, uid: user.uid, memberId: 'FF-ADMIN', fullName: user.displayName || email.split('@')[0],
    phone: '', username: email.split('@')[0], joinedAt: new Date().toISOString().slice(0, 10),
    role: 'admin', status: 'active', createdAt: serverTimestamp(),
  };
  batch.set(ref, profileData);
  batch.set(configRef, { ...APP_CONFIG.defaultSettings, activeMemberCount: 0, updatedAt: serverTimestamp(), updatedBy: email });
  batch.set(bootstrapRef, { adminEmail: email, adminUid: user.uid, createdAt: serverTimestamp() });
  batch.set(doc(db(), COLLECTIONS.adminProfile, 'public'), {
    displayName: String(profileData.fullName).trim().split(/\s+/)[0], photoDataUrl: '', photoUpdatedAt: serverTimestamp(),
  });
  batch.set(doc(db(), COLLECTIONS.memberIndex, `email__${email}`), { kind: 'email', email, memberId: 'FF-ADMIN' });
  batch.set(doc(db(), COLLECTIONS.memberIndex, `username__${normalizedUsername(email.split('@')[0])}`), { kind: 'username', email, memberId: 'FF-ADMIN' });
  addAuditToBatch(batch, email, 'admin.bootstrap', { email });
  await batch.commit();
}

export async function listMembers(): Promise<UserProfile[]> {
  const snap = await getDocs(collection(db(), COLLECTIONS.users));
  return snap.docs.map((item) => toProfile(item.id, item.data()));
}

export async function listMemberDirectory(): Promise<import('../types').MemberDirectoryEntry[]> {
  const snap = await getDocs(collection(db(), COLLECTIONS.memberDirectory));
  return snap.docs.map((item) => ({
    uid: item.id,
    displayName: String(item.data().displayName ?? '').trim().split(/\s+/)[0],
    status: item.data().status === 'inactive' ? 'inactive' : 'active',
  }));
}

export async function synchronizeMemberDirectory(adminEmail: string): Promise<void> {
  const [members, directory] = await Promise.all([
    listMembers(), getDocs(collection(db(), COLLECTIONS.memberDirectory)),
  ]);
  const existing = new Map(directory.docs.map((item) => [item.id, item.data()]));
  const batch = writeBatch(db());
  let changed = 0;
  members.filter((member) => member.role === 'member' && member.uid).forEach((member) => {
    const current = existing.get(member.uid!);
    const displayName = member.fullName.trim().split(/\s+/)[0];
    if (!current || current.displayName !== displayName || current.status !== member.status) {
      batch.set(doc(db(), COLLECTIONS.memberDirectory, member.uid!), { displayName, status: member.status });
      changed += 1;
    }
  });
  if (changed) {
    addAuditToBatch(batch, adminEmail, 'member.directory_synchronized', { count: changed });
    await batch.commit();
  }
}

export async function addMember(input: {
  fullName: string;
  phone: string;
  email: string;
  username: string;
  joinedAt: string;
}, adminEmail: string): Promise<UserProfile> {
  const error = validateMemberInput(input);
  if (error) throw new Error(error);
  const email = normalizedEmail(input.email);
  const username = normalizedUsername(input.username);
  const userRef = profileRef(email);
  const emailIndexRef = doc(db(), COLLECTIONS.memberIndex, `email__${email}`);
  const usernameIndexRef = doc(db(), COLLECTIONS.memberIndex, `username__${username}`);
  const configRef = doc(db(), COLLECTIONS.settings, APP_CONFIG.settingsDocumentId);
  let created: UserProfile | null = null;

  await runTransaction(db(), async (transaction) => {
    const [existing, emailIndex, usernameIndex, settings] = await Promise.all([
      transaction.get(userRef), transaction.get(emailIndexRef), transaction.get(usernameIndexRef), transaction.get(configRef),
    ]);
    if (existing.exists() || emailIndex.exists()) throw new Error('A member profile already exists for this email.');
    if (usernameIndex.exists()) throw new Error('That username is already in use. Choose another.');
    if (!settings.exists()) throw new Error('Fund settings have not been initialized. Complete first Admin setup first.');
    const config = settings.data();
    const activeCount = Number(config.activeMemberCount ?? 0);
    const max = Number(config.MAX_MEMBERS ?? APP_CONFIG.defaultSettings.MAX_MEMBERS);
    if (activeCount >= max) throw new Error(`The group has reached its maximum of ${max} active members.`);
    const memberId = makeMemberId();
    const profileData = {
      email, uid: null, memberId, fullName: input.fullName.trim(), phone: input.phone.trim(), username,
      joinedAt: input.joinedAt, role: 'member', status: 'active', totalDeposited: 0, createdAt: serverTimestamp(),
    };
    transaction.set(userRef, profileData);
    transaction.set(emailIndexRef, { kind: 'email', email, memberId });
    transaction.set(usernameIndexRef, { kind: 'username', email, memberId });
    transaction.update(configRef, { activeMemberCount: activeCount + 1, countChangeEmail: email });
    addAuditToTransaction(transaction, adminEmail, 'member.created', { memberId, email });
    created = toProfile(email, profileData);
  });
  if (!created) throw new Error('The member could not be added. Please try again.');
  return created;
}

export async function updateMember(
  existing: UserProfile,
  changes: Pick<UserProfile, 'fullName' | 'phone' | 'username' | 'joinedAt' | 'status'>,
  adminEmail: string,
): Promise<void> {
  const oldUsername = normalizedUsername(existing.username);
  const newUsername = normalizedUsername(changes.username);
  if (!changes.fullName.trim()) throw new Error('Enter the member’s full name.');
  if (!/^[+0-9()\s-]{7,20}$/.test(changes.phone.trim())) throw new Error('Enter a valid phone number.');
  if (!/^[a-zA-Z0-9._-]{3,24}$/.test(changes.username.trim())) throw new Error('Enter a valid username.');
  const userRef = profileRef(existing.email);
  const configRef = doc(db(), COLLECTIONS.settings, APP_CONFIG.settingsDocumentId);
  const oldIndex = doc(db(), COLLECTIONS.memberIndex, `username__${oldUsername}`);
  const newIndex = doc(db(), COLLECTIONS.memberIndex, `username__${newUsername}`);
  await runTransaction(db(), async (transaction) => {
    const [settings, index, current] = await Promise.all([transaction.get(configRef), transaction.get(newIndex), transaction.get(userRef)]);
    if (!current.exists()) throw new Error('Member profile was not found.');
    if (oldUsername !== newUsername && index.exists()) throw new Error('That username is already in use.');
    if (!settings.exists()) throw new Error('Fund settings were not found.');
    const live = current.data();
    const wasActive = live.role === 'member' && live.status === 'active';
    const isActive = live.role === 'member' && changes.status === 'active';
    const activeCount = Number(settings.data().activeMemberCount ?? 0);
    const max = Number(settings.data().MAX_MEMBERS ?? APP_CONFIG.defaultSettings.MAX_MEMBERS);
    if (!wasActive && isActive && activeCount >= max) throw new Error(`The group has reached its maximum of ${max} active members.`);
    transaction.update(userRef, {
      fullName: changes.fullName.trim(), phone: changes.phone.trim(), username: newUsername,
      joinedAt: changes.joinedAt, status: changes.status,
    });
    if (live.role === 'member' && typeof live.uid === 'string') {
      transaction.set(doc(db(), COLLECTIONS.memberDirectory, live.uid), {
        displayName: changes.fullName.trim().split(/\s+/)[0], status: changes.status,
      });
    }
    if (oldUsername !== newUsername) {
      transaction.delete(oldIndex);
      transaction.set(newIndex, { kind: 'username', email: existing.email, memberId: existing.memberId });
    }
    if (wasActive !== isActive) transaction.update(configRef, {
      activeMemberCount: activeCount + (isActive ? 1 : -1), countChangeEmail: existing.email,
    });
    addAuditToTransaction(transaction, adminEmail, changes.status === 'inactive' ? 'member.deactivated' : 'member.updated', { memberId: existing.memberId, changes });
  });
}

export async function deactivateMember(member: UserProfile, adminEmail: string): Promise<void> {
  await updateMember(member, {
    fullName: member.fullName, phone: member.phone, username: member.username,
    joinedAt: member.joinedAt, status: 'inactive',
  }, adminEmail);
}

export async function updateOwnFullName(profile: UserProfile, fullName: string): Promise<void> {
  const cleanName = fullName.trim().replace(/\s+/g, ' ');
  if (cleanName.length < 2 || cleanName.length > 100) throw new Error('Enter your full name (2–100 characters).');
  if (!profile.uid || profile.role !== 'member' || profile.status !== 'active') throw new Error('Only an active member can edit this name.');
  const batch = writeBatch(db());
  batch.update(profileRef(profile.email), { fullName: cleanName });
  batch.update(doc(db(), COLLECTIONS.memberDirectory, profile.uid), { displayName: cleanName, status: 'active' });
  await batch.commit();
}
