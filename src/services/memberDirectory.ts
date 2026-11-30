import { collection, getDocs } from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import type { MemberDirectoryEntry } from '../types';
import { requireDb } from '../firebase';

export async function listMemberDirectory(activeOnly = false): Promise<MemberDirectoryEntry[]> {
  const snap = await getDocs(collection(requireDb(), COLLECTIONS.memberDirectory));
  return snap.docs.map((item): MemberDirectoryEntry => ({
    uid: item.id,
    displayName: String(item.data().displayName ?? ''),
    status: item.data().status === 'inactive' ? 'inactive' : 'active',
  })).filter((item) => !activeOnly || item.status === 'active')
    .sort((a, b) => a.displayName.localeCompare(b.displayName));
}
