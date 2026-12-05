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

export async function compressHelpPhoto(dataUrl: string): Promise<{ dataUrl: string; size: number }> {
  const response = await fetch(dataUrl);
  const sourceBlob = await response.blob();
  let source: ImageBitmap | HTMLImageElement;
  if (typeof createImageBitmap === 'function') {
    try { source = await createImageBitmap(sourceBlob, { imageOrientation: 'from-image' }); }
    catch { source = await loadImage(dataUrl); }
  } else source = await loadImage(dataUrl);
  const width = source instanceof ImageBitmap ? source.width : source.naturalWidth;
  const height = source instanceof ImageBitmap ? source.height : source.naturalHeight;
  const scale = Math.min(1, 1280 / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Photo compression is unavailable on this device.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  if (source instanceof ImageBitmap) source.close();
  let quality = 0.72;
  let compressed = canvas.toDataURL('image/jpeg', quality);
  while (compressed.length > MAX_HELP_PHOTO_BYTES * 1.37 && quality > 0.4) {
    quality = Math.max(0.4, quality - 0.08);
    compressed = canvas.toDataURL('image/jpeg', quality);
  }
  const base64 = compressed.split(',')[1] ?? '';
  const size = Math.floor(base64.length * 3 / 4);
  if (size > MAX_HELP_PHOTO_BYTES) throw new Error('Photo compression could not reduce this image below 350 KB. Choose another photo.');
  return { dataUrl: compressed, size };
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = dataUrl;
  return new Promise((resolve, reject) => {
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('This photo could not be opened. Choose a different image.'));
  });
}
