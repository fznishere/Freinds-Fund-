export const HELP_TOPICS = [
  { id: 'paymentNotPaid', label: 'Payment Not Paid', icon: 'Wallet' },
  { id: 'withdrawalPending', label: 'Withdrawal Pending', icon: 'Clock3' },
  { id: 'withdrawalFailed', label: 'Withdrawal Failed', icon: 'CircleX' },
  { id: 'loanNotApproved', label: 'Loan Not Approved', icon: 'HandCoins' },
  { id: 'others', label: 'Others', icon: 'CircleHelp' },
] as const;

export type HelpTopic = (typeof HELP_TOPICS)[number]['id'];
export interface HelpAttachment {
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'application/pdf';
  size: number;
  dataUrl: string;
  kind: 'photo' | 'file';
}

export const MAX_HELP_PHOTOS = 3;
export const MAX_HELP_FILES = 1;
export const MAX_HELP_FILE_BYTES = 500 * 1024;
export const MAX_HELP_PHOTO_BYTES = 350 * 1024;
export const MAX_HELP_DATA_URL_CHARS = 700_000;
export const ALLOWED_HELP_MIME_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const;

export function helpTopicLabel(topic: string): string {
  return HELP_TOPICS.find((item) => item.id === topic)?.label ?? 'Others';
}

export function isHelpTopic(topic: string | undefined): topic is HelpTopic {
  return HELP_TOPICS.some((item) => item.id === topic);
}

export function validateHelpReason(reason: string): string | null {
  const length = reason.trim().length;
  return length >= 10 && length <= 1000 ? null : 'Reason must be between 10 and 1,000 characters.';
}

export function validateHelpAttachment(attachment: Pick<HelpAttachment, 'mimeType' | 'size' | 'dataUrl'>): string | null {
  if (!(ALLOWED_HELP_MIME_TYPES as readonly string[]).includes(attachment.mimeType)) return 'Choose a PDF, JPG, or PNG file.';
  if (!Number.isInteger(attachment.size) || attachment.size <= 0 || attachment.size >= MAX_HELP_FILE_BYTES) return 'File too big, maximum 500 KB.';
  if (typeof attachment.dataUrl !== 'string' || attachment.dataUrl.length >= MAX_HELP_DATA_URL_CHARS) return 'This attachment is too large to send. Choose a smaller file.';
  return null;
}

export function validateHelpAttachments(items: HelpAttachment[]): string | null {
  const photos = items.filter((item) => item.kind === 'photo');
  const files = items.filter((item) => item.kind === 'file');
  if (photos.length > MAX_HELP_PHOTOS) return 'Add up to 3 photos.';
  if (files.length > MAX_HELP_FILES) return 'Add up to 1 file.';
  for (const item of items) {
    const error = validateHelpAttachment(item);
    if (error) return error;
    if (item.kind === 'photo' && item.size > MAX_HELP_PHOTO_BYTES) return 'Photo compression could not reduce this image below 350 KB. Choose another photo.';
  }
  return null;
}

export interface CompressedHelpPhoto { dataUrl: string; size: number; width: number; height: number }

export async function compressHelpPhoto(
  dataUrl: string,
  maxBytes = MAX_HELP_PHOTO_BYTES,
  errorMessage = 'Photo compression could not reduce this image below 350 KB. Choose another photo.',
): Promise<CompressedHelpPhoto> {
  const image = new Image();
  image.src = dataUrl;
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('This photo could not be opened. Choose a different image.'));
  });
  let scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
  while (scale >= 0.2) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo compression is unavailable on this device.');
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    let quality = 0.78;
    let compressed = canvas.toDataURL('image/jpeg', quality);
    const actualBytes = (value: string) => {
      const base64 = value.split(',')[1] ?? '';
      const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
      return Math.floor(base64.length * 3 / 4) - padding;
    };
    while (actualBytes(compressed) > maxBytes && quality > 0.34) {
      quality = Math.max(0.34, quality - 0.07);
      compressed = canvas.toDataURL('image/jpeg', quality);
    }
    const size = actualBytes(compressed);
    if (size <= maxBytes && compressed.length < MAX_HELP_DATA_URL_CHARS) {
      return { dataUrl: compressed, size, width: canvas.width, height: canvas.height };
    }
    scale *= 0.82;
  }
  throw new Error(errorMessage);
}
