import { useEffect, useState } from 'react';
import { Button } from './Button';
import './PinLock.css';

export function PinLock({ children }: { children: React.ReactNode }) {
  const [required, setRequired] = useState<boolean | null>(null);
  const [unlocked, setUnlocked] = useState(false);
  const [pin, setPin] = useState('');
  const [error, setError] = useState(false);

  useEffect(() => {
    window.api.settingsPin.isSet().then(setRequired);
  }, []);

  async function submit() {
    const ok = await window.api.settingsPin.check(pin);
    if (ok) {
      setUnlocked(true);
      setError(false);
    } else {
      setError(true);
      setPin('');
    }
  }

  if (required === null) return null;
  if (!required || unlocked) return <>{children}</>;

  return (
    <div className="pinlock-wrap">
      <div className="pinlock-panel">
        <div className="pinlock-title">قفل تنظیمات</div>
        <p className="pinlock-subtitle">برای ورود به تنظیمات، رمز عبور را وارد کنید</p>
        <input
          className="pinlock-input"
          type="password"
          inputMode="numeric"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          autoFocus
          placeholder="••••"
        />
        {error && <div className="pinlock-error">رمز اشتباه است</div>}
        <Button variant="primary" onClick={submit} disabled={pin.length < 4}>
          ورود
        </Button>
      </div>
    </div>
  );
}
