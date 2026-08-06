import { useEffect, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/Button';
import { formatDuration } from '../../lib/format';
import { toman } from '../../lib/persian';
import { useEnabledPaymentMethods } from '../../lib/usePaymentMethods';
import './CheckoutModal.css';

interface UnitLite {
  id: number;
  name: string;
  start_time: string | null;
}

type PaymentMethod = 'card' | 'cardTransfer' | 'cash' | 'credit';

// Order and naming fixed app-wide: pos، کارت‌به‌کارت، نقدی، حساب دفتری
export const PAYMENT_METHOD_ORDER: PaymentMethod[] = ['card', 'cardTransfer', 'cash', 'credit'];
export const METHOD_LABEL: Record<PaymentMethod, string> = {
  card: 'POS',
  cardTransfer: 'کارت‌به‌کارت',
  cash: 'نقدی',
  credit: 'حساب دفتری',
};

export function CheckoutModal({
  unit,
  employeeId,
  shiftId,
  onClose,
}: {
  unit: UnitLite;
  employeeId: number | null;
  shiftId: number | null;
  onClose: () => void;
}) {
  const [calc, setCalc] = useState<{ exactMinutes: number; exactAmount: number; roundedAmount: number } | null>(null);
  const [cafeTab, setCafeTab] = useState<any[]>([]);
  const [manual, setManual] = useState(false);
  const [manualAmount, setManualAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [customers, setCustomers] = useState<any[]>([]);
  const [customerId, setCustomerId] = useState<number | ''>('');
  const [submitting, setSubmitting] = useState(false);
  const enabledMethods = useEnabledPaymentMethods();

  useEffect(() => {
    if (!enabledMethods.includes(method)) setMethod(enabledMethods[0] ?? 'cash');
  }, [enabledMethods, method]);

  useEffect(() => {
    (async () => {
      setCafeTab(await window.api.cafeOrder.listForUnit(unit.id));
      setCustomers(await window.api.customers.list());
    })();
  }, [unit.id]);

  // Live-tick the exact price + duration every second while the modal is open.
  useEffect(() => {
    let cancelled = false;
    async function tick() {
      const result = await window.api.units.calcAmount(unit.id);
      if (!cancelled) setCalc(result);
    }
    tick();
    const t = setInterval(tick, 1000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [unit.id]);

  const cafeAmount = cafeTab.reduce((s, i) => s + i.qty * i.unit_price, 0);
  const unitAmount = manual ? Number(manualAmount || 0) : calc?.roundedAmount ?? 0;
  const total = unitAmount + cafeAmount;

  async function confirm() {
    if (method === 'credit' && !customerId) return;
    setSubmitting(true);
    try {
      await window.api.checkout.run({
        unitId: unit.id,
        paymentMethod: method,
        customerId: method === 'credit' ? customerId : undefined,
        employeeId: employeeId ?? undefined,
        shiftId: shiftId ?? undefined,
        manualAmount: manual ? Number(manualAmount || 0) : undefined,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal title={`تسویه — ${unit.name}`} onClose={onClose} width={480}>
      <div className="checkout-summary">
        <div className="checkout-row">
          <span>مدت دقیق بازی</span>
          <span>{unit.start_time && calc ? formatDuration(calc.exactMinutes * 60000) : '—'}</span>
        </div>
        <div className="checkout-row">
          <span>هزینه دقیق (تا آخرین تومان)</span>
          <span>{toman(calc?.exactAmount ?? 0)}</span>
        </div>
        <div className="checkout-row checkout-row-rounded">
          <span>مبلغ نهایی (گردشده به ۵٬۰۰۰ تومان)</span>
          <span>{toman(unitAmount)}</span>
        </div>
        <div className="checkout-row">
          <span>سفارش کافه</span>
          <span>{toman(cafeAmount)}</span>
        </div>
        <div className="checkout-row total">
          <span>مبلغ نهایی قابل پرداخت</span>
          <span>{toman(total)}</span>
        </div>
      </div>

      <label className="checkout-override-toggle">
        <input type="checkbox" checked={manual} onChange={(e) => setManual(e.target.checked)} />
        ورود دستی مبلغ (به‌دلیل قطعی برق یا تسویه توافقی)
      </label>
      {manual && (
        <input
          className="checkout-input"
          type="number"
          placeholder="مبلغ دریافتی (تومان)"
          value={manualAmount}
          onChange={(e) => setManualAmount(e.target.value)}
        />
      )}

      <div className="checkout-methods">
        {PAYMENT_METHOD_ORDER.filter((m) => enabledMethods.includes(m)).map((m) => (
          <button key={m} className={`checkout-method ${method === m ? 'active' : ''}`} onClick={() => setMethod(m)}>
            {METHOD_LABEL[m]}
          </button>
        ))}
      </div>

      {method === 'credit' && (
        <select className="checkout-input" value={customerId} onChange={(e) => setCustomerId(Number(e.target.value))}>
          <option value="">انتخاب مشتری…</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} {c.phone ? `— ${c.phone}` : ''}
            </option>
          ))}
        </select>
      )}

      <div className="checkout-actions">
        <Button variant="primary" disabled={submitting || (method === 'credit' && !customerId)} onClick={confirm}>
          ثبت تسویه
        </Button>
        <Button variant="ghost" onClick={onClose}>
          انصراف
        </Button>
      </div>
    </Modal>
  );
}
