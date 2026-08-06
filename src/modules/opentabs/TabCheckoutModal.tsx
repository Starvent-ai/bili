import { useEffect, useState } from 'react';
import { Modal } from '../../components/Modal';
import { Button } from '../../components/Button';
import { toman } from '../../lib/persian';
import { useEnabledPaymentMethods } from '../../lib/usePaymentMethods';
import { PAYMENT_METHOD_ORDER, METHOD_LABEL } from '../checkout/CheckoutModal';
import '../checkout/CheckoutModal.css';

type PaymentMethod = 'card' | 'cardTransfer' | 'cash' | 'credit';

export function TabCheckoutModal({
  tabId,
  totals,
  employeeId,
  shiftId,
  onClose,
  onDone,
}: {
  tabId: number;
  totals: { cafeTotal: number; billiardTotal: number; psTotal: number; unitTotal: number; total: number };
  employeeId: number | null;
  shiftId: number | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [customers, setCustomers] = useState<any[]>([]);
  const [customerId, setCustomerId] = useState<number | ''>('');
  const [submitting, setSubmitting] = useState(false);
  const enabledMethods = useEnabledPaymentMethods();

  useEffect(() => {
    if (!enabledMethods.includes(method)) setMethod(enabledMethods[0] ?? 'cash');
  }, [enabledMethods, method]);

  useEffect(() => {
    (async () => setCustomers(await window.api.customers.list()))();
  }, []);

  async function confirm() {
    if (method === 'credit' && !customerId) return;
    setSubmitting(true);
    try {
      await window.api.openTabs.checkout({
        tabId,
        paymentMethod: method,
        customerId: method === 'credit' && customerId ? customerId : undefined,
        employeeId: employeeId ?? undefined,
        shiftId: shiftId ?? undefined,
      });
      onDone();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal title="تسویه حساب باز" onClose={onClose} width={440}>
      <div className="checkout-summary">
        <div className="checkout-row">
          <span>جمع کافه</span>
          <span>{toman(totals.cafeTotal)}</span>
        </div>
        <div className="checkout-row">
          <span>جمع بیلیارد</span>
          <span>{toman(totals.billiardTotal)}</span>
        </div>
        <div className="checkout-row">
          <span>جمع PS</span>
          <span>{toman(totals.psTotal)}</span>
        </div>
        <div className="checkout-row total">
          <span>مبلغ نهایی قابل پرداخت</span>
          <span>{toman(totals.total)}</span>
        </div>
      </div>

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
