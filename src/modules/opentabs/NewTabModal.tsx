import { useState } from 'react';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/Button';
import '../checkout/CheckoutModal.css';
import './opentabs.css';

export function NewTabModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => void }) {
  const [title, setTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [guestCount, setGuestCount] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const id = await window.api.openTabs.create({
        title: title.trim() || undefined,
        customerName: customerName.trim() || undefined,
        phone: phone.trim() || undefined,
        guestCount: guestCount ? Number(guestCount) : undefined,
        note: note.trim() || undefined,
      });
      onCreated(id);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title="حساب جدید" onClose={onClose} width={420}>
      <input
        className="checkout-input"
        placeholder="عنوان دلخواه (مثل: گروه علی، VIP، میز پنجره)"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <input
        className="checkout-input"
        placeholder="نام مشتری (اختیاری)"
        value={customerName}
        onChange={(e) => setCustomerName(e.target.value)}
      />
      <input className="checkout-input" placeholder="شماره موبایل (اختیاری)" value={phone} onChange={(e) => setPhone(e.target.value)} />
      <input
        className="checkout-input"
        type="number"
        placeholder="تعداد نفرات (اختیاری)"
        value={guestCount}
        onChange={(e) => setGuestCount(e.target.value)}
      />
      <textarea
        className="checkout-input opentabs-note"
        placeholder="توضیحات (اختیاری)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
      />
      <p className="settings-hint" style={{ marginTop: 0 }}>
        اگر هیچ اطلاعاتی وارد نکنید، حساب به‌طور خودکار با نامی مثل «مهمان ۱» ساخته می‌شود.
      </p>
      <div className="checkout-actions">
        <Button variant="primary" disabled={saving} onClick={save}>
          ایجاد حساب
        </Button>
        <Button variant="ghost" onClick={onClose}>
          انصراف
        </Button>
      </div>
    </Modal>
  );
}
