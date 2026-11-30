import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Camera, CameraResultType, CameraSource } from '@capacitor/camera';
import { Capacitor } from '@capacitor/core';
import { Camera as CameraIcon, ImagePlus, Trash2, X } from 'lucide-react';

type AvatarSize = 'xs' | 'sm' | 'md' | 'lg';

export function ProfileAvatar({
  name,
  photoDataUrl,
  size = 'sm',
  className = '',
}: { name: string; photoDataUrl?: string; size?: AvatarSize; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photoDataUrl]);
  const initials = name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || '?';
  return <span className={`profile-avatar profile-avatar--${size}${className ? ` ${className}` : ''}`} role="img" aria-label={`${name} profile photo`}>
    {photoDataUrl && !failed
      ? <img src={photoDataUrl} alt="" onError={() => setFailed(true)} />
      : <span className="profile-avatar__initials" aria-hidden="true">{initials}</span>}
  </span>;
}

async function cropAndCompress(file: File): Promise<string> {
  const source = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = source;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo editing is unavailable in this browser.');
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    const sx = (image.naturalWidth - side) / 2;
    const sy = (image.naturalHeight - side) / 2;
    context.drawImage(image, sx, sy, side, side, 0, 0, 256, 256);
    for (const quality of [0.78, 0.66, 0.54, 0.42, 0.32]) {
      const dataUrl = canvas.toDataURL('image/jpeg', quality);
      if (dataUrl.length <= 45000) return dataUrl;
    }
    canvas.width = 192;
    canvas.height = 192;
    context.drawImage(image, sx, sy, side, side, 0, 0, 192, 192);
    const fallback = canvas.toDataURL('image/jpeg', 0.55);
    if (fallback.length <= 45000) return fallback;
    throw new Error('This image is too large to save. Please choose a different photo.');
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error('The selected photo could not be processed. Please try another image.');
  } finally {
    URL.revokeObjectURL(source);
  }
}

function wasCancelled(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /cancel|dismiss/i.test(message);
}

export function ProfilePhotoPicker({
  name,
  photoDataUrl,
  onSave,
  onRemove,
  disabled = false,
}: {
  name: string;
  photoDataUrl?: string;
  onSave: (dataUrl: string) => Promise<void>;
  onRemove?: () => Promise<void>;
  disabled?: boolean;
}) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [toastKind, setToastKind] = useState<'success' | 'error'>('success');
  const galleryInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const showError = (message: string) => {
    setError(message);
    setToastKind('error');
    setToast(message);
  };

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const processFile = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    setError('');
    setToast('');
    try {
      setPreview(await cropAndCompress(file));
      setSheetOpen(false);
    } catch (issue) {
      showError(issue instanceof Error ? issue.message : 'Photo could not be prepared. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const pick = async (source: 'camera' | 'gallery') => {
    setError('');
    if (!Capacitor.isNativePlatform()) {
      (source === 'camera' ? cameraInput.current : galleryInput.current)?.click();
      return;
    }
    setBusy(true);
    try {
      const photo = await Camera.getPhoto({
        source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
        resultType: CameraResultType.DataUrl,
        quality: 90,
        width: 1600,
        height: 1600,
        correctOrientation: true,
        allowEditing: false,
      });
      if (!photo.dataUrl) throw new Error('The camera did not return a photo. Please try again.');
      const blob = await (await fetch(photo.dataUrl)).blob();
      await processFile(new File([blob], 'profile-photo.jpg', { type: 'image/jpeg' }));
    } catch (issue) {
      if (!wasCancelled(issue)) showError('We could not open the camera or gallery. Please try again or choose a different photo.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!preview) return;
    setBusy(true);
    setError('');
    try {
      await onSave(preview);
      setPreview('');
      setSheetOpen(false);
      setToastKind('success');
      setToast('Profile photo saved.');
    } catch (issue) {
      showError('Photo could not be saved. Please check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!onRemove) return;
    setBusy(true);
    setError('');
    try {
      await onRemove();
      setPreview('');
      setSheetOpen(false);
      setToastKind('success');
      setToast('Profile photo removed.');
    } catch (issue) {
      showError('Photo could not be removed. Please check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    void processFile(file);
  };

  return <>
    <div className="profile-photo-control">
      <div className="profile-photo-control__avatar">
        <ProfileAvatar name={name} photoDataUrl={photoDataUrl} size="lg" />
        <button type="button" className="profile-photo-camera" disabled={disabled || busy} aria-label="Change profile photo" onClick={() => { setPreview(''); setError(''); setSheetOpen(true); }}>
          <CameraIcon size={17} aria-hidden="true" />
        </button>
      </div>
      <button type="button" className="profile-photo-change" disabled={disabled || busy} onClick={() => { setPreview(''); setError(''); setSheetOpen(true); }}>
        {busy ? 'Working…' : 'Change photo'}
      </button>
      {toast && <div className={`photo-toast photo-toast--${toastKind}`} role={toastKind === 'error' ? 'alert' : 'status'}>{toast}</div>}
      {error && !sheetOpen && <span className="profile-photo-error" role="alert">{error}</span>}
      <input ref={cameraInput} className="photo-fallback-input" type="file" accept="image/*" capture="environment" aria-label="Take a profile photo" onChange={handleFileChange} />
      <input ref={galleryInput} className="photo-fallback-input" type="file" accept="image/*" aria-label="Choose a profile photo from gallery" onChange={handleFileChange} />
    </div>

    {(sheetOpen || preview) && <div className="photo-sheet-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && !busy && (preview ? setPreview('') : setSheetOpen(false))}>
      <section className="photo-sheet" role="dialog" aria-modal="true" aria-labelledby="photo-sheet-title">
        <div className="photo-sheet__handle" />
        <div className="photo-sheet__heading"><div><p className="eyebrow">PROFILE PHOTO</p><h2 id="photo-sheet-title">{preview ? 'Preview your photo' : 'Update your photo'}</h2></div><button type="button" className="photo-sheet__close" aria-label="Close" disabled={busy} onClick={() => { setPreview(''); setSheetOpen(false); }}><X size={18} /></button></div>
        {error && <p className="photo-sheet__error" role="alert">{error}</p>}
        {preview ? <>
          <div className="photo-preview"><ProfileAvatar name={name} photoDataUrl={preview} size="lg" /><span>Centered square crop · JPEG · under 45 KB</span></div>
          <div className="photo-sheet__actions"><button type="button" className="button button--quiet" disabled={busy} onClick={() => setPreview('')}>Choose another</button><button type="button" className="button button--gold" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save photo'}</button></div>
        </> : <div className="photo-sheet__options">
          <button type="button" className="photo-sheet__option" disabled={busy} onClick={() => void pick('camera')}><span className="photo-sheet__icon"><CameraIcon size={19} /></span><span><strong>Take photo</strong><small>Use your camera</small></span></button>
          <button type="button" className="photo-sheet__option" disabled={busy} onClick={() => void pick('gallery')}><span className="photo-sheet__icon"><ImagePlus size={19} /></span><span><strong>Choose from gallery</strong><small>Select an existing picture</small></span></button>
          {photoDataUrl && onRemove && <button type="button" className="photo-sheet__option photo-sheet__option--danger" disabled={busy} onClick={() => void remove()}><span className="photo-sheet__icon"><Trash2 size={19} /></span><span><strong>Remove photo</strong><small>Show initials instead</small></span></button>}
        </div>}
      </section>
    </div>}
  </>;
}
