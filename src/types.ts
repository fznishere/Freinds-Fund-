import type { Timestamp } from 'firebase/firestore';
import type { FundSettings } from './constants/config';

export type UserRole = 'admin' | 'member';
export type MemberStatus = 'active' | 'inactive';
export type CashType = 'weekly' | 'repayment' | 'penalty' | 'loan_given' | 'reversal' | 'withdrawal';
export type LoanStatus = 'pending_witnesses' | 'active' | 'rejected' | 'closed';
export type PaymentPurpose = 'weekly' | 'loan' | 'penalty';
export type PaymentClaimStatus = 'pending' | 'approved' | 'rejected';
export type WithdrawalMethod = 'bank' | 'upi';
export type WithdrawalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'PAID';

export interface WithdrawalSettings {
  enabled: boolean;
  bankEnabled: boolean;
  upiEnabled: boolean;
  updatedAt?: Timestamp;
  updatedBy: string;
}

export interface MemberWithdrawalBalance {
  uid: string;
  assignedBalance: number;
  reservedBalance: number;
  paidTotal: number;
  eligible: boolean;
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface Withdrawal {
  id: string;
  memberUid: string;
  memberEmail: string;
  memberName: string;
  memberId: string;
  amount: number;
  method: WithdrawalMethod;
  holderName: string;
  accountNumber: string;
  ifscCode: string;
  upiId: string;
  status: WithdrawalStatus;
  reservedAmount: number;
  createdAt?: Timestamp;
  approvedBy: string;
  approvedAt?: Timestamp | null;
  completedBy: string;
  completedAt?: Timestamp | null;
  rejectionReason: string;
  payoutReference: string;
}

export interface UserProfile {
  id: string;
  email: string;
  uid: string | null;
  memberId: string;
  fullName: string;
  phone: string;
  username: string;
  joinedAt: string;
  role: UserRole;
  status: MemberStatus;
  totalDeposited?: number;
  photoDataUrl?: string;
  photoUpdatedAt?: Timestamp;
}

export interface LedgerTransaction {
  id: string;
  memberEmail: string;
  memberId: string;
  memberName: string;
  type: CashType;
  amount: number;
  date: string;
  note: string;
  reason?: string;
  reversalOf?: string;
  weekKey?: string;
  loanId?: string;
  deadlineKey?: string;
  createdAt?: Timestamp;
  method?: 'cash' | 'upi';
  utr?: string;
}

export interface ContributionRecord {
  id: string;
  memberEmail: string;
  memberId: string;
  memberName: string;
  weekKey: string;
  amount: number;
  transactionId: string;
  date: string;
}

export interface MemberDirectoryEntry {
  uid: string;
  displayName: string;
  status: MemberStatus;
}

export interface ChatThread {
  id: string;
  memberUid: string;
  memberName: string;
  lastMessage: string;
  lastAt?: Timestamp;
  adminUnread: number;
  memberUnread: number;
  adminDisplayName?: string;
  adminPhotoDataUrl?: string;
}

export interface ChatAttachment {
  fileName: string;
  contentType: string;
  size: number;
  kind?: 'image' | 'file';
  fileId?: string;
  storagePath?: string;
}

export interface ChatMessage {
  id: string;
  senderUid: string;
  senderRole: UserRole;
  text: string;
  attachment?: ChatAttachment;
  createdAt?: Timestamp;
}

export interface WitnessRecord {
  uid?: string;
  email?: string;
  memberId?: string;
  fullName?: string;
  displayName?: string;
  status: 'pending';
}

export interface LoanRecord {
  id: string;
  borrowerEmail?: string;
  borrowerId?: string;
  borrowerName?: string;
  borrowerUid?: string;
  borrowerDisplayName?: string;
  amount: number;
  reason: string;
  repaymentDays?: number;
  remainingAmount?: number;
  status: LoanStatus;
  witnesses: WitnessRecord[];
  witnessEmails?: string[];
  witnessUids?: string[];
  witnessDecisions: Record<string, 'pending' | 'approved' | 'rejected'>;
  requestedAt?: Timestamp;
  fundedAt?: Timestamp;
  dueAt?: Timestamp;
  closedAt?: Timestamp;
}

export interface PenaltyRecord {
  id: string;
  loanId: string;
  deadlineKey: string;
  memberEmail: string;
  memberId: string;
  amount: number;
  delayNumber: number;
  reason: string;
  date: string;
  status?: 'due' | 'paid';
  transactionId?: string;
}

export interface SettingsDocument extends FundSettings {
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface PaymentSettings {
  enabled: boolean;
  payeeName: string;
  upiId: string;
  updatedAt?: Timestamp;
  updatedBy?: string;
}

export interface PaymentClaim {
  id: string;
  memberUid: string;
  memberName: string;
  memberEmail: string;
  memberId: string;
  purpose: PaymentPurpose;
  weekKey: string;
  loanId: string;
  penaltyId: string;
  targetKey: string;
  targetLockId: string;
  amount: number;
  utr: string;
  paidDate: string;
  status: PaymentClaimStatus;
  createdAt?: Timestamp;
  reviewedBy: string;
  reviewedAt?: Timestamp | null;
  rejectReason: string;
}

export type HelpTopic = 'paymentNotPaid' | 'withdrawalPending' | 'withdrawalFailed' | 'loanNotApproved' | 'others';
export type HelpRequestStatus = 'open' | 'resolved';
export interface HelpRequest {
  id: string;
  memberUid: string;
  memberName: string;
  topic: HelpTopic;
  reason: string;
  status: HelpRequestStatus;
  attachmentCount: number;
  createdAt?: Timestamp;
  resolvedAt?: Timestamp | null;
  resolvedBy?: string;
}
export interface HelpRequestFile {
  id?: string;
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  size: number;
  dataUrl: string;
}

export interface WeeklyPledge {
  uid: string;
  enabled: boolean;
  weekday: number;
  hour: number;
  minute: number;
  amount: number;
  acceptedAt?: Timestamp;
  updatedAt?: Timestamp;
}
