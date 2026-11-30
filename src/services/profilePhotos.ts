import { doc, getDoc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import type { UserProfile } from '../types';
import { requireDb } from '../firebase';
import { addAuditToBatch } from './audit';

export interface PublicAdminProfile {
  displayName: string;
  photoDataUrl: string;
}

export async function saveProfilePhoto(target: UserProfile, dataUrl: string, actor: UserProfile): Promise<void> {
  if (dataUrl !== '' && (!/^data:image\/jpeg;base64,/.test(dataUrl) || dataUrl.length > 45000)) {
    throw new Error('Choose a square photo smaller than 45 KB.');
  }
  const firestore = requireDb();
  const batch = writeBatch(firestore);
  batch.update(doc(firestore, COLLECTIONS.users, target.email), {
    photoDataUrl: dataUrl,
    photoUpdatedAt: serverTimestamp(),
  });
  if (target.role === 'admin') {
    batch.set(doc(firestore, COLLECTIONS.adminProfile, 'public'), {
      displayName: target.fullName.trim().split(/\s+/)[0],
      photoDataUrl: dataUrl,
      photoUpdatedAt: serverTimestamp(),
    }, { merge: true });
  }
  if (actor.role === 'admin') {
    addAuditToBatch(batch, actor.email, 'member.photo_updated', { memberId: target.memberId, targetEmail: target.email });
  }
  await batch.commit();
}

export async function loadPublicAdminProfile(): Promise<PublicAdminProfile> {
  const snap = await getDoc(doc(requireDb(), COLLECTIONS.adminProfile, 'public'));
  if (!snap.exists()) return { displayName: 'Admin', photoDataUrl: '' };
  return {
    displayName: String(snap.data().displayName ?? 'Admin'),
    photoDataUrl: String(snap.data().photoDataUrl ?? ''),
  };
}
