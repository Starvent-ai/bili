import { useState } from 'react';
import { useClubEvent } from '../../lib/useClubEvent';
import { toman } from '../../lib/persian';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/Button';
import '../checkout/CheckoutModal.css';
import './opentabs.css';

interface UnitLite {
  id: number;
  name: string;
  unit_type_kind: 'billiard' | 'ps';
  ps_tier1_price: number;
  ps_tier2_price: number;
  ps_tier3_price: number;
  ps_tier4_price: number;
}

type Step = 'choose' | 'new' | 'existing' | 'tiers';

export function StartGameWithTabModal({ unit, onClose }: { unit: UnitLite; onClose: () => void }) {
  const [step, setStep] = useState<Step>('choose');
  const [tabs, setTabs] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [pendingTabId, setPendingTabId] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);

  // quick new-tab fields
  const [title, setTitle] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [guestCount, setGuestCount] = useState('');

  const load = async () => setTabs(await window.api.openTabs.list());
  useClubEvent(['open_tabs'], load);

  async function proceedToNextStep(tabId: number) {
    setPendingTabId(tabId);
    if (unit.unit_type_kind === 'ps') setStep('tiers');
    else await startNow(tabId);
  }

  async function createTabAndProceed() {
    setStarting(true);
    try {
      const id = await window.api.openTabs.create({
        title: title.trim() || undefined,
        customerName: customerName.trim() || undefined,
        phone: phone.trim() || undefined,
        guestCount: guestCount ? Number(guestCount) : undefined,
      });
      await proceedToNextStep(id);
    } finally {
      setStarting(false);
    }
  }

  async function startNow(tabId: number, tiers?: number) {
    setStarting(true);
    try {
      await window.api.units.start(unit.id, undefined, tiers, tabId);
      onClose();
    } finally {
      setStarting(false);
    }
  }

  const query = search.trim().toLowerCase();
  const filteredTabs = query
    ? tabs.filter((t) => [t.title, t.customer_name].filter(Boolean).some((f: string) => String(f).toLowerCase().includes(query)))
    : tabs;

  if (step === 'choose') {
    return (
      <Modal title={`شروع بازی با حساب باز — ${unit.name}`} onClose={onClose} width={400}>
        <div className="opentabs-start-choice">
          <button onClick={() => setStep('new')}>+ ایجاد حساب جدید</button>
          <button onClick={() => setStep('existing')}>اتصال به حساب باز موجود</button>
        </div>
        <div className="checkout-actions">
          <Button variant="ghost" onClick={onClose}>
            انصراف
          </Button>
        </div>
      </Modal>
    );
  }

  if (step === 'new') {
    return (
      <Modal title="حساب جدید" onClose={onClose} width={400}>
        <input className="checkout-input" placeholder="عنوان دلخواه (اختیاری)" value={title} onChange={(e) => setTitle(e.target.value)} />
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
        <div className="checkout-actions">
          <Button variant="primary" disabled={starting} onClick={createTabAndProceed}>
            ایجاد و شروع بازی
          </Button>
          <Button variant="ghost" onClick={() => setStep('choose')}>
            بازگشت
          </Button>
        </div>
      </Modal>
    );
  }

  if (step === 'existing') {
    return (
      <Modal title="اتصال به حساب باز" onClose={onClose} width={420}>
        <input
          className="checkout-input opentabs-search"
          placeholder="جستجوی نام یا عنوان…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {filteredTabs.length === 0 && <p className="pos-empty">حساب باز فعالی وجود ندارد</p>}
        <div className="opentabs-list">
          {filteredTabs.map((t) => (
            <button key={t.id} className="opentabs-row" onClick={() => proceedToNextStep(t.id)}>
              <div className="opentabs-row-main">
                <span className="opentabs-row-title">{t.title}</span>
              </div>
              <span className="opentabs-row-amount">{toman(t.grand_total)}</span>
            </button>
          ))}
        </div>
        <div className="checkout-actions">
          <Button variant="ghost" onClick={() => setStep('choose')}>
            بازگشت
          </Button>
        </div>
      </Modal>
    );
  }

  // step === 'tiers' (PS only)
  return <TiersStep unit={unit} onConfirm={(tiers) => pendingTabId != null && startNow(pendingTabId, tiers)} onBack={() => setStep('choose')} />;
}

function TiersStep({
  unit,
  onConfirm,
  onBack,
}: {
  unit: UnitLite;
  onConfirm: (tiers: number) => void;
  onBack: () => void;
}) {
  const [tiers, setTiers] = useState(1);
  const tierPrices = [unit.ps_tier1_price, unit.ps_tier2_price, unit.ps_tier3_price, unit.ps_tier4_price];
  const total = tierPrices.slice(0, tiers).reduce((s, p) => s + p, 0);

  return (
    <Modal title={`تعداد دسته — ${unit.name}`} onClose={onBack} width={360}>
      <p className="settings-hint" style={{ marginTop: 0 }}>
        تعداد دسته‌های فعال برای این بازی را انتخاب کنید
      </p>
      <div className="tier-picker-grid">
        {[1, 2, 3, 4].map((n) => (
          <button key={n} className={`tier-picker-choice ${tiers === n ? 'active' : ''}`} onClick={() => setTiers(n)}>
            {n} دسته
          </button>
        ))}
      </div>
      <div className="tier-picker-total">{toman(total)} / ساعت</div>
      <div className="checkout-actions">
        <Button variant="primary" onClick={() => onConfirm(tiers)}>
          شروع بازی
        </Button>
        <Button variant="ghost" onClick={onBack}>
          بازگشت
        </Button>
      </div>
    </Modal>
  );
}
