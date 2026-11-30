import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { BusyState } from '../components';

export function UpiQr({ value, label = 'UPI payment QR code' }: { value: string; label?: string }) {
  const [image, setImage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    setImage('');
    setError('');
    void QRCode.toDataURL(value, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 264,
      color: { dark: '#06101B', light: '#FFFFFF' },
    }).then((result) => { if (live) setImage(result); })
      .catch(() => { if (live) setError('QR preview could not be generated. Copy the UPI ID instead.'); });
    return () => { live = false; };
  }, [value]);

  return <div className="upi-qr" aria-live="polite">
    {image ? <img src={image} alt={label} width={264} height={264} /> : error ? <p className="muted small">QR preview could not be generated. Copy the UPI ID instead.</p> : <BusyState label="Creating secure on-device QR…" />}
  </div>;
}
