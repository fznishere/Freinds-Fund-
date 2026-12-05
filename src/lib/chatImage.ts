const MAX_CHAT_IMAGE_BYTES = 1024 * 1024;

export async function compressChatImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/')) throw new Error('Only images are allowed in chat.');
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('This image could not be opened. Choose another image.'));
    });
    const scale = Math.min(1, 1280 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image compression is unavailable on this device.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (let quality = 0.86; quality >= 0.25; quality -= 0.07) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (blob && blob.size <= MAX_CHAT_IMAGE_BYTES) {
        return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'image'}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
      }
    }
    throw new Error('Image is too large. Please choose a smaller image.');
  } finally {
    URL.revokeObjectURL(source);
  }
}
