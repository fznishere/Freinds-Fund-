import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import type { WeeklyPledge } from '../types';
import { requireDb } from '../firebase';

export async function loadWeeklyPledge(uid: string): Promise<WeeklyPledge | null> {
  const snapshot = await getDoc(doc(requireDb(), COLLECTIONS.weeklyPledges, uid));
  return snapshot.exists() ? ({ uid: snapshot.id, ...snapshot.data() } as WeeklyPledge) : null;
}

export async function saveWeeklyPledge(uid: string, input: Omit<WeeklyPledge, 'acceptedAt' | 'updatedAt' | 'uid'>): Promise<void> {
  if (!Number.isInteger(input.weekday) || input.weekday < 1 || input.weekday > 7
    || !Number.isInteger(input.hour) || input.hour < 0 || input.hour > 23
    || !Number.isInteger(input.minute) || input.minute < 0 || input.minute > 59
    || !Number.isInteger(input.amount) || input.amount <= 0) throw new Error('Choose a valid reminder day, time and contribution amount.');
  const reference = doc(requireDb(), COLLECTIONS.weeklyPledges, uid);
  const existing = await getDoc(reference);
  const payload = {
    enabled: input.enabled,
    weekday: input.weekday,
    hour: input.hour,
    minute: input.minute,
    amount: input.amount,
    acceptedAt: existing.exists() ? existing.data().acceptedAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(reference, payload);
}
