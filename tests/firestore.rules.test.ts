import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  deleteDoc,
  getDoc,
  getDocs,
  query,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { APP_CONFIG, COLLECTIONS } from '../src/constants/config';

const PROJECT_ID = 'demo-friends-fund';
let testEnv: RulesTestEnvironment;
const defaultConfig = (overrides: Record<string, number> = {}) => ({
  ...APP_CONFIG.defaultSettings,
  activeMemberCount: 4,
  ...overrides,
});
const userRecord = (email: string, uid: string | null, role: 'admin' | 'member', memberId: string) => ({
  email, uid, role, memberId, fullName: email.split('@')[0], phone: '', username: email.split('@')[0],
  joinedAt: '2026-01-01', status: 'active',
});
const loanRecord = (amount: number) => ({
  borrowerEmail: 'borrower@example.com', borrowerId: 'FF-BORROWER', borrowerName: 'Borrower', amount,
  reason: 'Emergency', status: 'pending_witnesses',
  witnesses: [
    { email: 'w1@example.com', memberId: 'FF-WITNESS1', fullName: 'Witness One', status: 'pending' },
    { email: 'w2@example.com', memberId: 'FF-WITNESS2', fullName: 'Witness Two', status: 'pending' },
    { email: 'w3@example.com', memberId: 'FF-WITNESS3', fullName: 'Witness Three', status: 'pending' },
  ],
  witnessEmails: ['w1@example.com', 'w2@example.com', 'w3@example.com'],
  witnessDecisions: { 'w1@example.com': 'pending', 'w2@example.com': 'pending', 'w3@example.com': 'pending' },
});

async function seedCommon() {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, COLLECTIONS.settings, APP_CONFIG.settingsDocumentId), defaultConfig());
    await setDoc(doc(db, COLLECTIONS.settings, APP_CONFIG.paymentSettingsDocumentId), {
      enabled: true, payeeName: 'Friends Fund Admin', upiId: 'friendsfund@bank', updatedBy: 'admin@example.com',
    });
    await setDoc(doc(db, COLLECTIONS.settings, APP_CONFIG.bootstrapDocumentId), { adminEmail: 'admin@example.com', adminUid: 'admin-uid' });
    await setDoc(doc(db, COLLECTIONS.users, 'admin@example.com'), userRecord('admin@example.com', 'admin-uid', 'admin', 'FF-ADMIN'));
    await setDoc(doc(db, COLLECTIONS.users, 'member@example.com'), userRecord('member@example.com', 'member-uid', 'member', 'FF-MEMBER'));
    await setDoc(doc(db, COLLECTIONS.users, 'other@example.com'), userRecord('other@example.com', 'other-uid', 'member', 'FF-OTHER'));
  });
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8') },
  });
});
afterEach(async () => { await testEnv.clearFirestore(); });
afterAll(async () => { await testEnv.cleanup(); });

describe('Firestore security rules', () => {
  it('allows a verified first Admin to create bootstrap exactly once in one atomic batch', async () => {
    const db = testEnv.authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true }).firestore();
    const batch = writeBatch(db);
    batch.set(doc(db, COLLECTIONS.users, 'admin@example.com'), userRecord('admin@example.com', 'admin-uid', 'admin', 'FF-ADMIN'));
    batch.set(doc(db, COLLECTIONS.settings, APP_CONFIG.settingsDocumentId), defaultConfig({ activeMemberCount: 0 }));
    batch.set(doc(db, COLLECTIONS.settings, APP_CONFIG.bootstrapDocumentId), { adminEmail: 'admin@example.com', adminUid: 'admin-uid' });
    batch.set(doc(db, COLLECTIONS.memberIndex, 'email__admin@example.com'), { kind: 'email', email: 'admin@example.com', memberId: 'FF-ADMIN' });
    batch.set(doc(db, COLLECTIONS.memberIndex, 'username__admin'), { kind: 'username', email: 'admin@example.com', memberId: 'FF-ADMIN' });
    batch.set(doc(db, COLLECTIONS.auditLog, 'bootstrap-audit'), { actorEmail: 'admin@example.com', action: 'admin.bootstrap' });
    await assertSucceeds(batch.commit());
    // Pre-login username/email lookup is intentionally an exact-document read.
    // Collection enumeration remains forbidden for unauthenticated clients.
    const anonymousDb = testEnv.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(anonymousDb, COLLECTIONS.memberIndex, 'username__admin')));
    await assertSucceeds(getDoc(doc(anonymousDb, COLLECTIONS.memberIndex, 'email__admin@example.com')));
    await assertFails(getDocs(collection(anonymousDb, COLLECTIONS.memberIndex)));
    await assertSucceeds(getDoc(doc(db, COLLECTIONS.memberIndex, 'username__admin')));
    await assertFails(getDocs(collection(db, COLLECTIONS.memberIndex)));

    const second = testEnv.authenticatedContext('second-uid', { email: 'second@example.com', email_verified: true }).firestore();
    await assertFails(setDoc(doc(second, COLLECTIONS.settings, APP_CONFIG.bootstrapDocumentId), { adminEmail: 'second@example.com', adminUid: 'second-uid' }));
  });

  it('limits members to their own records, denies cross-member reads and keeps transactions append-only', async () => {
    await seedCommon();
    const memberDb = testEnv.authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true }).firestore();
    const adminDb = testEnv.authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true }).firestore();
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, COLLECTIONS.transactions, 'member-tx'), { memberEmail: 'member@example.com', memberId: 'FF-MEMBER', type: 'weekly', amount: APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION, date: '2026-01-01' });
      await setDoc(doc(db, COLLECTIONS.transactions, 'other-tx'), { memberEmail: 'other@example.com', memberId: 'FF-OTHER', type: 'weekly', amount: APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION, date: '2026-01-01' });
    });
    await assertSucceeds(getDoc(doc(memberDb, COLLECTIONS.users, 'member@example.com')));
    await assertFails(getDoc(doc(memberDb, COLLECTIONS.users, 'other@example.com')));
    await assertSucceeds(getDoc(doc(memberDb, COLLECTIONS.transactions, 'member-tx')));
    await assertFails(getDoc(doc(memberDb, COLLECTIONS.transactions, 'other-tx')));
    await assertSucceeds(getDocs(query(collection(memberDb, COLLECTIONS.transactions), where('memberEmail', '==', 'member@example.com'))));
    await assertFails(getDocs(collection(memberDb, COLLECTIONS.transactions)));
    await assertSucceeds(getDocs(collection(adminDb, COLLECTIONS.users)));
    await assertSucceeds(updateDoc(doc(adminDb, COLLECTIONS.users, 'member@example.com'), { fullName: 'Updated Member Name' }));
    await assertFails(updateDoc(doc(adminDb, COLLECTIONS.transactions, 'member-tx'), { amount: 1 }));
    await assertFails(getDocs(collection(memberDb, COLLECTIONS.memberIndex)));
  });

  it('enforces MAX_MEMBERS for Admin-created active profiles and the matching count update', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, COLLECTIONS.settings, APP_CONFIG.settingsDocumentId), defaultConfig({ MAX_MEMBERS: 1, activeMemberCount: 0 }));
      await setDoc(doc(db, COLLECTIONS.settings, APP_CONFIG.bootstrapDocumentId), { adminEmail: 'admin@example.com', adminUid: 'admin-uid' });
      await setDoc(doc(db, COLLECTIONS.users, 'admin@example.com'), userRecord('admin@example.com', 'admin-uid', 'admin', 'FF-ADMIN'));
    });
    const adminDb = testEnv.authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true }).firestore();
    await assertFails(updateDoc(doc(adminDb, COLLECTIONS.settings, APP_CONFIG.settingsDocumentId), { activeMemberCount: 1 }));
    const batch = writeBatch(adminDb);
    batch.set(doc(adminDb, COLLECTIONS.users, 'one@example.com'), userRecord('one@example.com', null, 'member', 'FF-ONE'));
    batch.set(doc(adminDb, COLLECTIONS.memberIndex, 'email__one@example.com'), { kind: 'email', email: 'one@example.com', memberId: 'FF-ONE' });
    batch.set(doc(adminDb, COLLECTIONS.memberIndex, 'username__one'), { kind: 'username', email: 'one@example.com', memberId: 'FF-ONE' });
    batch.update(doc(adminDb, COLLECTIONS.settings, APP_CONFIG.settingsDocumentId), { activeMemberCount: 1, countChangeEmail: 'one@example.com' });
    await assertSucceeds(batch.commit());

    const overflow = writeBatch(adminDb);
    overflow.set(doc(adminDb, COLLECTIONS.users, 'two@example.com'), userRecord('two@example.com', null, 'member', 'FF-TWO'));
    overflow.update(doc(adminDb, COLLECTIONS.settings, APP_CONFIG.settingsDocumentId), { activeMemberCount: 2, countChangeEmail: 'two@example.com' });
    await assertFails(overflow.commit());
  });

  it('enforces configured loan maximum, exact witness count, own witness decision and no witness impersonation', async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, COLLECTIONS.settings, APP_CONFIG.settingsDocumentId), defaultConfig({ activeMemberCount: 5 }));
      await setDoc(doc(db, COLLECTIONS.settings, APP_CONFIG.bootstrapDocumentId), { adminEmail: 'admin@example.com', adminUid: 'admin-uid' });
      await setDoc(doc(db, COLLECTIONS.users, 'admin@example.com'), userRecord('admin@example.com', 'admin-uid', 'admin', 'FF-ADMIN'));
      for (const [email, uid, id] of [
        ['borrower@example.com', 'borrower-uid', 'FF-BORROWER'],
        ['w1@example.com', 'w1-uid', 'FF-WITNESS1'],
        ['w2@example.com', 'w2-uid', 'FF-WITNESS2'],
        ['w3@example.com', 'w3-uid', 'FF-WITNESS3'],
        ['outside@example.com', 'outside-uid', 'FF-OUTSIDE'],
      ]) await setDoc(doc(db, COLLECTIONS.users, email), userRecord(email, uid, 'member', id));
    });
    const borrower = testEnv.authenticatedContext('borrower-uid', { email: 'borrower@example.com', email_verified: true }).firestore();
    await assertFails(setDoc(doc(borrower, COLLECTIONS.loans, 'too-large'), loanRecord(APP_CONFIG.defaultSettings.MAX_LOAN + APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION)));
    await assertFails(setDoc(doc(borrower, COLLECTIONS.loans, 'wrong-witness-count'), { ...loanRecord(APP_CONFIG.defaultSettings.MAX_LOAN), witnessEmails: ['w1@example.com'], witnesses: [{ email: 'w1@example.com' }], witnessDecisions: { 'w1@example.com': 'pending' } }));
    const validLoanRef = doc(borrower, COLLECTIONS.loans, 'valid-loan');
    const lockRef = doc(borrower, COLLECTIONS.loanLocks, 'borrower@example.com');
    const requestBatch = writeBatch(borrower);
    requestBatch.set(validLoanRef, loanRecord(APP_CONFIG.defaultSettings.MAX_LOAN));
    requestBatch.set(lockRef, { borrowerEmail: 'borrower@example.com', loanId: 'valid-loan', witnessEmails: ['w1@example.com', 'w2@example.com', 'w3@example.com'], status: 'pending' });
    await assertSucceeds(requestBatch.commit());
    await assertFails(setDoc(doc(borrower, COLLECTIONS.loans, 'duplicate-open-loan'), loanRecord(APP_CONFIG.defaultSettings.MAX_LOAN)));

    const witness = testEnv.authenticatedContext('w1-uid', { email: 'w1@example.com', email_verified: true }).firestore();
    await assertSucceeds(updateDoc(doc(witness, COLLECTIONS.loans, 'valid-loan'), {
      witnessDecisions: { 'w1@example.com': 'approved', 'w2@example.com': 'pending', 'w3@example.com': 'pending' },
    }));
    await assertFails(updateDoc(doc(witness, COLLECTIONS.loans, 'valid-loan'), {
      witnessDecisions: { 'w1@example.com': 'approved', 'w2@example.com': 'approved', 'w3@example.com': 'pending' },
    }));
    const outsider = testEnv.authenticatedContext('outside-uid', { email: 'outside@example.com', email_verified: true }).firestore();
    await assertFails(getDoc(doc(outsider, COLLECTIONS.loans, 'valid-loan')));

    const witnessTwo = testEnv.authenticatedContext('w2-uid', { email: 'w2@example.com', email_verified: true }).firestore();
    const rejectBatch = writeBatch(witnessTwo);
    rejectBatch.update(doc(witnessTwo, COLLECTIONS.loans, 'valid-loan'), {
      witnessDecisions: { 'w1@example.com': 'approved', 'w2@example.com': 'rejected', 'w3@example.com': 'pending' },
    });
    rejectBatch.delete(doc(witnessTwo, COLLECTIONS.loanLocks, 'borrower@example.com'));
    await assertSucceeds(rejectBatch.commit());

    const retryBatch = writeBatch(borrower);
    retryBatch.set(doc(borrower, COLLECTIONS.loans, 'request-after-rejection'), loanRecord(APP_CONFIG.defaultSettings.MAX_LOAN));
    retryBatch.set(doc(borrower, COLLECTIONS.loanLocks, 'borrower@example.com'), {
      borrowerEmail: 'borrower@example.com', loanId: 'request-after-rejection', witnessEmails: ['w1@example.com', 'w2@example.com', 'w3@example.com'], status: 'pending',
    });
    await assertSucceeds(retryBatch.commit());
  });

  it('exposes only minimal member-directory data and isolates append-only one-to-one chats', async () => {
    await seedCommon();
    const adminDb = testEnv.authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true }).firestore();
    const memberDb = testEnv.authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true }).firestore();
    const otherDb = testEnv.authenticatedContext('other-uid', { email: 'other@example.com', email_verified: true }).firestore();

    const directoryRef = doc(adminDb, COLLECTIONS.memberDirectory, 'member-uid');
    await assertSucceeds(setDoc(directoryRef, { displayName: 'member', status: 'active' }));
    await assertSucceeds(getDoc(doc(memberDb, COLLECTIONS.memberDirectory, 'member-uid')));
    await assertSucceeds(getDocs(collection(otherDb, COLLECTIONS.memberDirectory)));
    await assertFails(setDoc(doc(memberDb, COLLECTIONS.memberDirectory, 'other-uid'), { displayName: 'other', status: 'active' }));

    const threadRef = doc(memberDb, COLLECTIONS.chats, 'member-uid');
    await assertSucceeds(setDoc(threadRef, {
      memberUid: 'member-uid', memberName: 'member', lastMessage: '', lastAt: Timestamp.now(),
      adminUnread: 0, memberUnread: 0,
    }));
    await assertFails(getDoc(doc(otherDb, COLLECTIONS.chats, 'member-uid')));
    await assertFails(getDoc(doc(memberDb, COLLECTIONS.chats, 'other-uid')));
    await assertFails(setDoc(doc(memberDb, COLLECTIONS.chats, 'other-uid'), {
      memberUid: 'other-uid', memberName: 'other', lastMessage: '', lastAt: Timestamp.now(),
      adminUnread: 0, memberUnread: 0,
    }));

    const memberMessage = doc(memberDb, COLLECTIONS.chats, 'member-uid', 'messages', 'member-message');
    const memberSend = writeBatch(memberDb);
    memberSend.update(threadRef, {
      lastMessage: 'Hello Admin', lastAt: Timestamp.now(), lastMessageId: 'member-message', adminUnread: 1,
    });
    memberSend.set(memberMessage, {
      senderUid: 'member-uid', senderRole: 'member', text: 'Hello Admin', createdAt: Timestamp.now(),
    });
    await assertSucceeds(memberSend.commit());
    await assertSucceeds(getDoc(doc(adminDb, COLLECTIONS.chats, 'member-uid', 'messages', 'member-message')));
    await assertFails(getDoc(doc(otherDb, COLLECTIONS.chats, 'member-uid', 'messages', 'member-message')));
    await assertFails(updateDoc(memberMessage, { text: 'Edited' }));

    const fileMessage = doc(memberDb, COLLECTIONS.chats, 'member-uid', 'messages', 'member-file-message');
    const fileBatch = writeBatch(memberDb);
    fileBatch.update(threadRef, {
      lastMessage: '📎 receipt.pdf', lastAt: Timestamp.now(), lastMessageId: 'member-file-message', adminUnread: 2,
    });
    fileBatch.set(fileMessage, {
      senderUid: 'member-uid', senderRole: 'member', text: '📎 receipt.pdf', createdAt: Timestamp.now(),
      attachment: {
        fileName: 'receipt.pdf', contentType: 'application/pdf', size: 10 * 1024 * 1024,
        storagePath: 'ff_chat_attachments/member-uid/member-file-message/receipt.pdf',
      },
    });
    await assertSucceeds(fileBatch.commit());
    const oversizedMessage = doc(memberDb, COLLECTIONS.chats, 'member-uid', 'messages', 'oversized-file-message');
    const oversizedBatch = writeBatch(memberDb);
    oversizedBatch.update(threadRef, {
      lastMessage: '📎 oversized.pdf', lastAt: Timestamp.now(), lastMessageId: 'oversized-file-message', adminUnread: 3,
    });
    oversizedBatch.set(oversizedMessage, {
      senderUid: 'member-uid', senderRole: 'member', text: '📎 oversized.pdf', createdAt: Timestamp.now(),
      attachment: {
        fileName: 'oversized.pdf', contentType: 'application/pdf', size: 10 * 1024 * 1024 + 1,
        storagePath: 'ff_chat_attachments/member-uid/oversized-file-message/oversized.pdf',
      },
    });
    await assertFails(oversizedBatch.commit());

    const adminMessage = doc(adminDb, COLLECTIONS.chats, 'member-uid', 'messages', 'admin-message');
    const adminSend = writeBatch(adminDb);
    adminSend.update(doc(adminDb, COLLECTIONS.chats, 'member-uid'), {
      lastMessage: 'I received your message', lastAt: Timestamp.now(), lastMessageId: 'admin-message', adminUnread: 0, memberUnread: 1,
    });
    adminSend.set(adminMessage, {
      senderUid: 'admin-uid', senderRole: 'admin', text: 'I received your message', createdAt: Timestamp.now(),
    });
    await assertSucceeds(adminSend.commit());
    await assertSucceeds(updateDoc(threadRef, { memberUnread: 0 }));
    await assertSucceeds(updateDoc(doc(adminDb, COLLECTIONS.chats, 'member-uid'), { adminUnread: 0 }));
    await assertFails(updateDoc(threadRef, { adminUnread: 9 }));
  });

  it('limits photo changes to the owner or Admin and enforces atomic one-time weekly reversals', async () => {
    await seedCommon();
    const adminDb = testEnv.authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true }).firestore();
    const memberDb = testEnv.authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true }).firestore();
    const otherDb = testEnv.authenticatedContext('other-uid', { email: 'other@example.com', email_verified: true }).firestore();
    const memberProfile = doc(memberDb, COLLECTIONS.users, 'member@example.com');
    const photo = 'data:image/jpeg;base64,Zm9v';
    await assertSucceeds(updateDoc(memberProfile, { photoDataUrl: photo, photoUpdatedAt: Timestamp.now() }));
    await assertSucceeds(updateDoc(memberProfile, { fullName: 'Changed by member' }));
    await assertFails(updateDoc(memberProfile, { fullName: 'x'.repeat(101) }));
    await assertFails(updateDoc(memberProfile, { photoDataUrl: 'x'.repeat(45001), photoUpdatedAt: Timestamp.now() }));
    await assertFails(updateDoc(doc(otherDb, COLLECTIONS.users, 'member@example.com'), {
      photoDataUrl: photo, photoUpdatedAt: Timestamp.now(),
    }));
    await assertSucceeds(updateDoc(doc(adminDb, COLLECTIONS.users, 'member@example.com'), {
      photoDataUrl: photo, photoUpdatedAt: Timestamp.now(),
    }));

    const originalRef = doc(adminDb, COLLECTIONS.transactions, 'weekly-original');
    const contributionRef = doc(adminDb, COLLECTIONS.contributions, 'FF-MEMBER__2026-W01');
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore();
      await setDoc(doc(db, COLLECTIONS.transactions, 'weekly-original'), {
        memberEmail: 'member@example.com', memberId: 'FF-MEMBER', memberName: 'member',
        type: 'weekly', amount: APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION,
        date: '2026-01-05', weekKey: '2026-W01', note: 'Weekly payment',
      });
      await setDoc(doc(db, COLLECTIONS.contributions, 'FF-MEMBER__2026-W01'), {
        memberEmail: 'member@example.com', memberId: 'FF-MEMBER', memberName: 'member',
        weekKey: '2026-W01', amount: APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION,
        transactionId: 'weekly-original', date: '2026-01-05',
      });
    });
    const reversalRef = doc(adminDb, COLLECTIONS.transactions, 'weekly-reversal');
    const lockRef = doc(adminDb, COLLECTIONS.reversalLocks, 'weekly-original');
    const reversalBatch = writeBatch(adminDb);
    reversalBatch.set(reversalRef, {
      memberEmail: 'member@example.com', memberId: 'FF-MEMBER', memberName: 'member',
      type: 'reversal', amount: APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION,
      date: '2026-11-16', weekKey: '2026-W01', note: 'Weekly contribution marked unpaid',
      reason: 'Cash was not received', reversalOf: 'weekly-original', createdAt: Timestamp.now(),
      createdBy: 'admin@example.com',
    });
    reversalBatch.set(lockRef, {
      originalTransactionId: 'weekly-original', reversalTransactionId: 'weekly-reversal',
      memberEmail: 'member@example.com', weekKey: '2026-W01',
      amount: APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION, createdAt: Timestamp.now(),
    });
    reversalBatch.delete(contributionRef);
    await assertSucceeds(reversalBatch.commit());
    await assertSucceeds(getDoc(originalRef));
    await assertFails(updateDoc(originalRef, { note: 'Original cannot be edited' }));
    await assertFails(setDoc(doc(adminDb, COLLECTIONS.transactions, 'empty-reason-reversal'), {
      memberEmail: 'member@example.com', type: 'reversal', amount: APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION,
      reason: '', reversalOf: 'weekly-original', weekKey: '2026-W01',
    }));
    await assertFails(updateDoc(lockRef, { reversalTransactionId: 'replacement' }));
  });

  it('allows members to manage only their own weekly reminder consent and lets Admin read all', async () => {
    await seedCommon();
    const memberDb = testEnv.authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true }).firestore();
    const otherDb = testEnv.authenticatedContext('other-uid', { email: 'other@example.com', email_verified: true }).firestore();
    const adminDb = testEnv.authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true }).firestore();
    const acceptedAt = Timestamp.now();
    const pledge = { enabled: true, weekday: 1, hour: 9, minute: 30, amount: APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION, acceptedAt, updatedAt: Timestamp.now() };
    await assertSucceeds(setDoc(doc(memberDb, COLLECTIONS.weeklyPledges, 'member-uid'), pledge));
    await assertSucceeds(getDoc(doc(memberDb, COLLECTIONS.weeklyPledges, 'member-uid')));
    await assertFails(getDoc(doc(memberDb, COLLECTIONS.weeklyPledges, 'other-uid')));
    await assertFails(getDoc(doc(otherDb, COLLECTIONS.weeklyPledges, 'member-uid')));
    await assertFails(setDoc(doc(memberDb, COLLECTIONS.weeklyPledges, 'other-uid'), pledge));
    await assertFails(setDoc(doc(memberDb, COLLECTIONS.weeklyPledges, 'member-uid'), { ...pledge, amount: 999 }));
    await assertFails(updateDoc(doc(memberDb, COLLECTIONS.weeklyPledges, 'member-uid'), { acceptedAt: Timestamp.fromMillis(acceptedAt.toMillis() + 1000) }));
    await assertSucceeds(updateDoc(doc(memberDb, COLLECTIONS.weeklyPledges, 'member-uid'), { enabled: false, updatedAt: Timestamp.now() }));
    await assertSucceeds(getDocs(collection(adminDb, COLLECTIONS.weeklyPledges)));
  });

  it('enforces one pending UPI claim per weekly target and a unique 12-digit UTR', async () => {
    await seedCommon();
    const memberDb = testEnv.authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true }).firestore();
    const otherDb = testEnv.authenticatedContext('other-uid', { email: 'other@example.com', email_verified: true }).firestore();
    const utr = '123456789012';
    const weekKey = '2026-11-23';
    const targetLockId = `target__member-uid__weekly__${weekKey}`;
    const claimId = 'AbCdEfGhIjKlMnOpQrSt';
    const claim = {
      memberUid: 'member-uid', memberName: 'member', memberEmail: 'member@example.com', memberId: 'FF-MEMBER',
      purpose: 'weekly', weekKey, loanId: '', penaltyId: '', targetKey: `weekly__${weekKey}`, targetLockId,
      amount: APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION, utr, paidDate: '', status: 'pending',
      createdAt: Timestamp.now(), reviewedBy: '', reviewedAt: null, rejectReason: '',
    };
    const batch = writeBatch(memberDb);
    batch.set(doc(memberDb, COLLECTIONS.paymentClaims, claimId), claim);
    batch.set(doc(memberDb, COLLECTIONS.utrLocks, utr), {
      kind: 'utr', claimId, utr, memberUid: 'member-uid', targetLockId, createdAt: Timestamp.now(),
    });
    batch.set(doc(memberDb, COLLECTIONS.utrLocks, targetLockId), {
      kind: 'target', claimId, memberUid: 'member-uid', purpose: 'weekly', targetKey: claim.targetKey, utr, createdAt: Timestamp.now(),
    });
    batch.set(doc(memberDb, COLLECTIONS.notifications, claimId), { type: 'claim_submitted', memberUid: 'member-uid', memberEmail: 'member@example.com', claimId, utr, status: 'pending', createdAt: Timestamp.now() });
    batch.set(doc(memberDb, COLLECTIONS.adminNotifications, 'claim-notice'), { title: 'Payment Claim Review', body: 'A member submitted a payment claim.', type: 'payment_claim_review', claimId, isRead: false, createdAt: Timestamp.now() });
    await assertSucceeds(batch.commit());
    await assertSucceeds(getDoc(doc(memberDb, COLLECTIONS.paymentClaims, claimId)));
    await assertSucceeds(getDocs(query(collection(memberDb, COLLECTIONS.paymentClaims), where('memberUid', '==', 'member-uid'))));
    await assertFails(getDoc(doc(otherDb, COLLECTIONS.paymentClaims, claimId)));
    await assertFails(getDocs(query(collection(otherDb, COLLECTIONS.paymentClaims), where('memberUid', '==', 'member-uid'))));

    const duplicateTarget = writeBatch(memberDb);
    const secondUtr = '123456789013';
    duplicateTarget.set(doc(memberDb, COLLECTIONS.paymentClaims, 'ZyXwVuTsRqPoNmLkJiHg'), { ...claim, utr: secondUtr });
    duplicateTarget.set(doc(memberDb, COLLECTIONS.utrLocks, secondUtr), {
      kind: 'utr', claimId: 'ZyXwVuTsRqPoNmLkJiHg', utr: secondUtr, memberUid: 'member-uid', targetLockId, createdAt: Timestamp.now(),
    });
    duplicateTarget.set(doc(memberDb, COLLECTIONS.utrLocks, targetLockId), {
      kind: 'target', claimId: 'ZyXwVuTsRqPoNmLkJiHg', memberUid: 'member-uid', purpose: 'weekly', targetKey: claim.targetKey, utr: secondUtr, createdAt: Timestamp.now(),
    });
    await assertFails(duplicateTarget.commit());
    await assertFails(setDoc(doc(memberDb, COLLECTIONS.paymentClaims, claimId), { ...claim, amount: 1 }));
  });

  it('enforces atomic member withdrawal requests and Admin approval/rejection with secure ledger recording', async () => {
    await seedCommon();
    const memberDb = testEnv.authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true }).firestore();
    const otherDb = testEnv.authenticatedContext('other-uid', { email: 'other@example.com', email_verified: true }).firestore();
    const adminDb = testEnv.authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true }).firestore();
    const makeRequest = (uid: string, email: string, memberId: string) => ({
      memberUid: uid, memberEmail: email, memberId, memberName: email.split('@')[0], amount: 125,
      payoutMethod: 'upi' as const, payoutName: 'Member', payoutAddress: 'member@bank', reason: 'Emergency need',
      status: 'pending', createdAt: Timestamp.now(), reviewedAt: null, reviewedBy: '', payoutReference: '', rejectReason: '',
    });
    const first = makeRequest('member-uid', 'member@example.com', 'FF-MEMBER');
    const firstBatch = writeBatch(memberDb);
    firstBatch.set(doc(memberDb, COLLECTIONS.withdrawalRequests, 'withdrawal-approve'), first);
    firstBatch.set(doc(memberDb, COLLECTIONS.withdrawalLocks, 'member-uid'), { requestId: 'withdrawal-approve', memberUid: 'member-uid', createdAt: Timestamp.now() });
    firstBatch.set(doc(memberDb, COLLECTIONS.notifications, 'withdrawal-approve'), { type: 'withdrawal_requested', memberUid: 'member-uid', memberEmail: 'member@example.com', requestId: 'withdrawal-approve', status: 'pending', createdAt: Timestamp.now() });
    await assertSucceeds(firstBatch.commit());
    await assertFails(updateDoc(doc(memberDb, COLLECTIONS.withdrawalRequests, 'withdrawal-approve'), { status: 'approved' }));
    const duplicate = writeBatch(memberDb);
    duplicate.set(doc(memberDb, COLLECTIONS.withdrawalRequests, 'second-request'), { ...first, amount: 50 });
    duplicate.set(doc(memberDb, COLLECTIONS.withdrawalLocks, 'member-uid'), { requestId: 'second-request', memberUid: 'member-uid', createdAt: Timestamp.now() });
    duplicate.set(doc(memberDb, COLLECTIONS.notifications, 'second-request'), { type: 'withdrawal_requested', memberUid: 'member-uid', memberEmail: 'member@example.com', requestId: 'second-request', status: 'pending', createdAt: Timestamp.now() });
    await assertFails(duplicate.commit());

    const approve = writeBatch(adminDb);
    approve.update(doc(adminDb, COLLECTIONS.withdrawalRequests, 'withdrawal-approve'), { status: 'approved', reviewedAt: Timestamp.now(), reviewedBy: 'admin@example.com', payoutReference: 'BANK-123', rejectReason: '' });
    approve.set(doc(adminDb, COLLECTIONS.transactions, 'withdrawal__withdrawal-approve'), {
      memberEmail: 'member@example.com', memberId: 'FF-MEMBER', memberName: 'member', type: 'withdrawal', amount: 125,
      date: '2026-12-05', weekKey: '', note: 'Withdrawal payout - BANK-123', reason: 'Emergency need', loanId: '', deadlineKey: '',
      createdAt: Timestamp.now(), createdBy: 'admin@example.com', withdrawalRequestId: 'withdrawal-approve',
    });
    approve.delete(doc(adminDb, COLLECTIONS.withdrawalLocks, 'member-uid'));
    approve.set(doc(adminDb, COLLECTIONS.notifications, 'withdrawal-approve_decision'), { type: 'withdrawal_decision', memberUid: 'member-uid', memberEmail: 'member@example.com', requestId: 'withdrawal-approve', status: 'approved', createdAt: Timestamp.now() });
    await assertSucceeds(approve.commit());
    await assertFails(updateDoc(doc(adminDb, COLLECTIONS.transactions, 'withdrawal__withdrawal-approve'), { amount: 1 }));

    const second = makeRequest('other-uid', 'other@example.com', 'FF-OTHER');
    const rejectRequest = writeBatch(otherDb);
    rejectRequest.set(doc(otherDb, COLLECTIONS.withdrawalRequests, 'withdrawal-reject'), second);
    rejectRequest.set(doc(otherDb, COLLECTIONS.withdrawalLocks, 'other-uid'), { requestId: 'withdrawal-reject', memberUid: 'other-uid', createdAt: Timestamp.now() });
    rejectRequest.set(doc(otherDb, COLLECTIONS.notifications, 'withdrawal-reject'), { type: 'withdrawal_requested', memberUid: 'other-uid', memberEmail: 'other@example.com', requestId: 'withdrawal-reject', status: 'pending', createdAt: Timestamp.now() });
    await assertSucceeds(rejectRequest.commit());
    const reject = writeBatch(adminDb);
    reject.update(doc(adminDb, COLLECTIONS.withdrawalRequests, 'withdrawal-reject'), { status: 'rejected', reviewedAt: Timestamp.now(), reviewedBy: 'admin@example.com', payoutReference: '', rejectReason: 'Details did not match' });
    reject.delete(doc(adminDb, COLLECTIONS.withdrawalLocks, 'other-uid'));
    reject.set(doc(adminDb, COLLECTIONS.notifications, 'withdrawal-reject_decision'), { type: 'withdrawal_decision', memberUid: 'other-uid', memberEmail: 'other@example.com', requestId: 'withdrawal-reject', status: 'rejected', createdAt: Timestamp.now() });
    await assertSucceeds(reject.commit());
    await assertFails(getDoc(doc(memberDb, COLLECTIONS.withdrawalRequests, 'withdrawal-reject')));
  });

  it('allows Admin UPI claim approval only with its linked transaction and contribution in the same write', async () => {
    await seedCommon();
    const memberDb = testEnv.authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true }).firestore();
    const adminDb = testEnv.authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true }).firestore();
    const claimId = 'AbCdEfGhIjKlMnOpQrSt';
    const utr = '987654321012';
    const weekKey = '2026-11-23';
    const targetLockId = `target__member-uid__weekly__${weekKey}`;
    const claim = {
      memberUid: 'member-uid', memberName: 'member', memberEmail: 'member@example.com', memberId: 'FF-MEMBER',
      purpose: 'weekly', weekKey, loanId: '', penaltyId: '', targetKey: `weekly__${weekKey}`, targetLockId,
      amount: APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION, utr, paidDate: '', status: 'pending',
      createdAt: Timestamp.now(), reviewedBy: '', reviewedAt: null, rejectReason: '',
    };
    const submit = writeBatch(memberDb);
    submit.set(doc(memberDb, COLLECTIONS.paymentClaims, claimId), claim);
    submit.set(doc(memberDb, COLLECTIONS.utrLocks, utr), { kind: 'utr', claimId, utr, memberUid: 'member-uid', targetLockId, createdAt: Timestamp.now() });
    submit.set(doc(memberDb, COLLECTIONS.utrLocks, targetLockId), { kind: 'target', claimId, memberUid: 'member-uid', purpose: 'weekly', targetKey: claim.targetKey, utr, createdAt: Timestamp.now() });
    submit.set(doc(memberDb, COLLECTIONS.notifications, claimId), { type: 'claim_submitted', memberUid: 'member-uid', memberEmail: 'member@example.com', claimId, utr, status: 'pending', createdAt: Timestamp.now() });
    submit.set(doc(memberDb, COLLECTIONS.adminNotifications, 'approval-notice'), { title: 'Payment Claim Review', body: 'Member submitted claim', type: 'payment_claim_review', claimId, isRead: false, createdAt: Timestamp.now() });
    await assertSucceeds(submit.commit());
    await assertFails(updateDoc(doc(memberDb, COLLECTIONS.paymentClaims, claimId), { status: 'approved' }));

    const transactionId = `upi__${utr}`;
    const approval = writeBatch(adminDb);
    approval.update(doc(adminDb, COLLECTIONS.paymentClaims, claimId), { status: 'approved', reviewedBy: 'admin@example.com', reviewedAt: Timestamp.now(), rejectReason: '' });
    approval.delete(doc(adminDb, COLLECTIONS.utrLocks, targetLockId));
    approval.set(doc(adminDb, COLLECTIONS.transactions, transactionId), {
      memberEmail: 'member@example.com', memberId: 'FF-MEMBER', memberName: 'member', type: 'weekly', amount: claim.amount,
      date: '2026-11-23', weekKey, note: `UPI UTR ${utr} verified by Admin`, createdAt: Timestamp.now(), createdBy: 'admin@example.com',
      method: 'upi', utr, claimId,
    });
    approval.set(doc(adminDb, COLLECTIONS.contributions, `FF-MEMBER__${weekKey}`), {
      memberEmail: 'member@example.com', memberId: 'FF-MEMBER', memberName: 'member', weekKey,
      amount: claim.amount, transactionId, createdAt: Timestamp.now(),
    });
    await assertSucceeds(approval.commit());
    await assertSucceeds(getDoc(doc(memberDb, COLLECTIONS.paymentClaims, claimId)));
    await assertSucceeds(getDoc(doc(adminDb, COLLECTIONS.utrLocks, utr)));
    await assertFails(updateDoc(doc(adminDb, COLLECTIONS.paymentClaims, claimId), { status: 'rejected', rejectReason: 'undo' }));
  });

  it('keeps a rejected UTR permanently reserved while releasing its target lock', async () => {
    await seedCommon();
    const memberDb = testEnv.authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true }).firestore();
    const adminDb = testEnv.authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true }).firestore();
    const claimId = 'AbCdEfGhIjKlMnOpQrSt';
    const utr = '123456789012';
    const targetLockId = 'target__member-uid__weekly__2026-11-23';
    const claim = {
      memberUid: 'member-uid', memberName: 'member', memberEmail: 'member@example.com', memberId: 'FF-MEMBER',
      purpose: 'weekly', weekKey: '2026-11-23', loanId: '', penaltyId: '', targetKey: 'weekly__2026-11-23', targetLockId,
      amount: APP_CONFIG.defaultSettings.WEEKLY_CONTRIBUTION, utr, paidDate: '', status: 'pending',
      createdAt: Timestamp.now(), reviewedBy: '', reviewedAt: null, rejectReason: '',
    };
    const submit = writeBatch(memberDb);
    submit.set(doc(memberDb, COLLECTIONS.paymentClaims, claimId), claim);
    submit.set(doc(memberDb, COLLECTIONS.utrLocks, utr), { kind: 'utr', claimId, utr, memberUid: 'member-uid', targetLockId, createdAt: Timestamp.now() });
    submit.set(doc(memberDb, COLLECTIONS.utrLocks, targetLockId), { kind: 'target', claimId, memberUid: 'member-uid', purpose: 'weekly', targetKey: claim.targetKey, utr, createdAt: Timestamp.now() });
    submit.set(doc(memberDb, COLLECTIONS.notifications, claimId), { type: 'claim_submitted', memberUid: 'member-uid', memberEmail: 'member@example.com', claimId, utr, status: 'pending', createdAt: Timestamp.now() });
    submit.set(doc(memberDb, COLLECTIONS.adminNotifications, 'claim-notice'), { title: 'Payment Claim Review', body: 'Member submitted claim', type: 'payment_claim_review', claimId, isRead: false, createdAt: Timestamp.now() });
    await assertSucceeds(submit.commit());
    const reject = writeBatch(adminDb);
    reject.update(doc(adminDb, COLLECTIONS.paymentClaims, claimId), { status: 'rejected', reviewedBy: 'admin@example.com', reviewedAt: Timestamp.now(), rejectReason: 'Receipt did not match' });
    reject.delete(doc(adminDb, COLLECTIONS.utrLocks, targetLockId));
    await assertSucceeds(reject.commit());
    await assertSucceeds(getDoc(doc(adminDb, COLLECTIONS.utrLocks, utr)));
    await assertFails(deleteDoc(doc(adminDb, COLLECTIONS.utrLocks, utr)));
    const reuse = writeBatch(memberDb);
    const nextId = 'ZyXwVuTsRqPoNmLkJiHg';
    const nextTarget = 'target__member-uid__weekly__2026-11-30';
    reuse.set(doc(memberDb, COLLECTIONS.paymentClaims, nextId), { ...claim, weekKey: '2026-11-30', targetKey: 'weekly__2026-11-30', targetLockId: nextTarget });
    reuse.set(doc(memberDb, COLLECTIONS.utrLocks, nextTarget), { kind: 'target', claimId: nextId, memberUid: 'member-uid', purpose: 'weekly', targetKey: 'weekly__2026-11-30', utr, createdAt: Timestamp.now() });
    reuse.set(doc(memberDb, COLLECTIONS.notifications, nextId), { type: 'claim_submitted', memberUid: 'member-uid', memberEmail: 'member@example.com', claimId: nextId, utr, status: 'pending', createdAt: Timestamp.now() });
    reuse.set(doc(memberDb, COLLECTIONS.adminNotifications, 'claim-notice-next'), { title: 'Payment Claim Review', body: 'Member submitted claim', type: 'payment_claim_review', claimId: nextId, isRead: false, createdAt: Timestamp.now() });
    await assertFails(reuse.commit());
  });

  it('allows active members to read payment settings and confines Help requests and files to their owner or Admin', async () => {
    await seedCommon();
    const memberDb = testEnv.authenticatedContext('member-uid', { email: 'member@example.com', email_verified: true }).firestore();
    const otherDb = testEnv.authenticatedContext('other-uid', { email: 'other@example.com', email_verified: true }).firestore();
    const adminDb = testEnv.authenticatedContext('admin-uid', { email: 'admin@example.com', email_verified: true }).firestore();
    await assertSucceeds(getDoc(doc(memberDb, COLLECTIONS.settings, APP_CONFIG.paymentSettingsDocumentId)));

    const requestRef = doc(memberDb, COLLECTIONS.helpRequests, 'member-help');
    const request = {
      memberUid: 'member-uid', memberName: 'member', topic: 'paymentNotPaid', reason: 'My payment is not showing.',
      status: 'open', attachmentCount: 1, createdAt: Timestamp.now(), resolvedAt: null, resolvedBy: '',
    };
    const fileRef = doc(memberDb, COLLECTIONS.helpRequests, 'member-help', 'files', '0');
    const createBatch = writeBatch(memberDb);
    createBatch.set(requestRef, request);
    createBatch.set(fileRef, { name: 'receipt.jpg', mimeType: 'image/jpeg', size: 128, dataUrl: 'data:image/jpeg;base64,Zm9v' });
    await assertSucceeds(createBatch.commit());
    await assertSucceeds(getDoc(requestRef));
    await assertSucceeds(getDoc(fileRef));
    await assertSucceeds(getDocs(query(collection(memberDb, COLLECTIONS.helpRequests), where('memberUid', '==', 'member-uid'))));
    await assertFails(getDocs(collection(memberDb, COLLECTIONS.helpRequests)));
    await assertFails(getDoc(doc(otherDb, COLLECTIONS.helpRequests, 'member-help')));
    await assertFails(getDoc(doc(otherDb, COLLECTIONS.helpRequests, 'member-help', 'files', '0')));
    await assertFails(setDoc(doc(otherDb, COLLECTIONS.helpRequests, 'member-help', 'files', '1'), {
      name: 'other.jpg', mimeType: 'image/jpeg', size: 128, dataUrl: 'data:image/jpeg;base64,Zm9v',
    }));
    await assertFails(setDoc(doc(memberDb, COLLECTIONS.helpRequests, 'member-help', 'files', '1'), {
      name: 'extra.jpg', mimeType: 'image/jpeg', size: 128, dataUrl: 'data:image/jpeg;base64,Zm9v',
    }));
    await assertFails(setDoc(doc(memberDb, COLLECTIONS.helpRequests, 'member-help', 'files', '4'), {
      name: 'extra.jpg', mimeType: 'image/jpeg', size: 128, dataUrl: 'data:image/jpeg;base64,Zm9v',
    }));
    await assertSucceeds(getDoc(doc(adminDb, COLLECTIONS.helpRequests, 'member-help')));
    await assertSucceeds(getDoc(doc(adminDb, COLLECTIONS.helpRequests, 'member-help', 'files', '0')));

    await assertFails(setDoc(doc(memberDb, COLLECTIONS.helpRequests, 'wrong-topic'), { ...request, topic: 'anythingElse' }));
    await assertFails(setDoc(doc(memberDb, COLLECTIONS.helpRequests, 'long-reason'), { ...request, reason: 'x'.repeat(1001) }));
    await assertSucceeds(setDoc(doc(memberDb, COLLECTIONS.helpRequests, 'oversized-parent'), { ...request, attachmentCount: 0 }));
    await assertFails(setDoc(doc(memberDb, COLLECTIONS.helpRequests, 'oversized-parent', 'files', '0'), {
      name: 'big.pdf', mimeType: 'application/pdf', size: 512000, dataUrl: 'data:application/pdf;base64,Zm9v',
    }));

    await assertFails(updateDoc(requestRef, { status: 'resolved', resolvedAt: Timestamp.now(), resolvedBy: 'member@example.com' }));
    await assertSucceeds(updateDoc(doc(adminDb, COLLECTIONS.helpRequests, 'member-help'), {
      status: 'resolved', resolvedAt: Timestamp.now(), resolvedBy: 'admin@example.com',
    }));
  });
});
