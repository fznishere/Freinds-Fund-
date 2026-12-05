export const APP_CONFIG = {
  name: 'FRIENDS FUND',
  appId: 'com.friendsfund.app',
  currency: 'INR',
  language: 'en',
  locale: 'en-IN',
  collectionPrefix: 'ff_',
  footerText: 'Powered by INS4N3 x 4SAKEN',
  settingsDocumentId: 'config',
  paymentSettingsDocumentId: 'payment',
  bootstrapDocumentId: 'bootstrap',
  defaultSettings: {
    MAX_MEMBERS: 50,
    WEEKLY_CONTRIBUTION: 50,
    MAX_LOAN: 2000,
    WITNESSES_REQUIRED: 3,
    REPAYMENT_DAYS: 45,
    PENALTY_FIRST: 50,
    PENALTY_STEP: 50,
  },
} as const;

export const COLLECTIONS = {
  users: `${APP_CONFIG.collectionPrefix}users`,
  memberIndex: `${APP_CONFIG.collectionPrefix}memberIndex`,
  memberDirectory: `${APP_CONFIG.collectionPrefix}memberDirectory`,
  chats: `${APP_CONFIG.collectionPrefix}chats`,
  adminProfile: `${APP_CONFIG.collectionPrefix}adminProfile`,
  contributions: `${APP_CONFIG.collectionPrefix}contributions`,
  loans: `${APP_CONFIG.collectionPrefix}loans`,
  loanLocks: `${APP_CONFIG.collectionPrefix}loanLocks`,
  transactions: `${APP_CONFIG.collectionPrefix}transactions`,
  reversalLocks: `${APP_CONFIG.collectionPrefix}reversalLocks`,
  penalties: `${APP_CONFIG.collectionPrefix}penalties`,
  notifications: `${APP_CONFIG.collectionPrefix}notifications`,
  adminNotifications: `${APP_CONFIG.collectionPrefix}admin_notifications`,
  auditLog: `${APP_CONFIG.collectionPrefix}auditLog`,
  settings: `${APP_CONFIG.collectionPrefix}settings`,
  paymentClaims: 'ff_payment_claims',
  utrLocks: `${APP_CONFIG.collectionPrefix}utrLocks`,
  weeklyPledges: `${APP_CONFIG.collectionPrefix}weeklyPledges`,
  helpRequests: `${APP_CONFIG.collectionPrefix}helpRequests`,
  withdrawalSettings: `${APP_CONFIG.collectionPrefix}withdrawalSettings`,
  withdrawalRequests: `${APP_CONFIG.collectionPrefix}withdrawalRequests`,
  withdrawalTransactions: `${APP_CONFIG.collectionPrefix}withdrawalTransactions`,
} as const;

export type SettingKey = keyof typeof APP_CONFIG.defaultSettings;
export type FundSettings = Record<SettingKey, number> & { activeMemberCount: number };

export function formatINR(amount: number): string {
  return new Intl.NumberFormat(APP_CONFIG.locale, {
    style: 'currency',
    currency: APP_CONFIG.currency,
    maximumFractionDigits: 0,
  }).format(Number.isFinite(amount) ? amount : 0);
}
