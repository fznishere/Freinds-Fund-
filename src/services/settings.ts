import { doc, getDoc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { APP_CONFIG, COLLECTIONS, type FundSettings, type SettingKey } from '../constants/config';
import { requireDb } from '../firebase';
import { validateSettingsUpdate } from '../lib/validation';
import { addAuditToTransaction } from './audit';

const settingsRef = () => doc(requireDb(), COLLECTIONS.settings, APP_CONFIG.settingsDocumentId);

export async function loadSettings(): Promise<FundSettings> {
  const snap = await getDoc(settingsRef());
  if (!snap.exists()) throw new Error('Fund settings are not ready yet. Ask the Admin to finish setup.');
  const data = snap.data();
  return {
    MAX_MEMBERS: Number(data.MAX_MEMBERS),
    WEEKLY_CONTRIBUTION: Number(data.WEEKLY_CONTRIBUTION),
    MAX_LOAN: Number(data.MAX_LOAN),
    WITNESSES_REQUIRED: Number(data.WITNESSES_REQUIRED),
    REPAYMENT_DAYS: Number(data.REPAYMENT_DAYS),
    PENALTY_FIRST: Number(data.PENALTY_FIRST),
    PENALTY_STEP: Number(data.PENALTY_STEP),
    activeMemberCount: Number(data.activeMemberCount ?? 0),
  };
}

export async function saveSettings(current: FundSettings, next: FundSettings, adminEmail: string): Promise<void> {
  const error = validateSettingsUpdate(current, next);
  if (error) throw new Error(error);
  await runTransaction(requireDb(), async (transaction) => {
    const ref = settingsRef();
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error('Fund settings were not found.');
    const liveData = snap.data();
    const liveSettings: FundSettings = {
      ...next,
      activeMemberCount: Number(liveData.activeMemberCount ?? 0),
    };
    const liveError = validateSettingsUpdate(liveSettings, next);
    if (liveError) throw new Error(liveError);
    const values: Record<SettingKey, number> = {
      MAX_MEMBERS: next.MAX_MEMBERS,
      WEEKLY_CONTRIBUTION: next.WEEKLY_CONTRIBUTION,
      MAX_LOAN: next.MAX_LOAN,
      WITNESSES_REQUIRED: next.WITNESSES_REQUIRED,
      REPAYMENT_DAYS: next.REPAYMENT_DAYS,
      PENALTY_FIRST: next.PENALTY_FIRST,
      PENALTY_STEP: next.PENALTY_STEP,
    };
    transaction.update(ref, { ...values, updatedAt: serverTimestamp(), updatedBy: adminEmail });
    addAuditToTransaction(transaction, adminEmail, 'settings.updated', { before: liveSettings, after: next });
  });
}
