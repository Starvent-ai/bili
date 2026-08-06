import { useCallback, useEffect, useState } from 'react';
import { useClubEvent } from '../../lib/useClubEvent';
import { jalaliLongDate, jalaliTime, jalaliShortDayMonth } from '../../lib/persian';
import { Card } from '../../components/Card';
import './DashboardPage.css';

export function DashboardPage() {
  const [data, setData] = useState<any | null>(null);
  const [trend, setTrend] = useState<{ date: string; revenue: number }[]>([]);
  const [now, setNow] = useState(new Date());

  const load = useCallback(async () => {
    const from = startOfToday();
    const to = new Date().toISOString();
    setData(await window.api.reports.range(from, to));
    setTrend(await window.api.reports.last7Days());
  }, []);
  useClubEvent(['transactions', 'cafe_order_items'], load);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  if (!data) return null;
  const t = data.totals;
  const maxTrend = Math.max(1, ...trend.map((d) => d.revenue));
  const totalPlayHours = (t.total_play_minutes / 60).toLocaleString('fa-IR', { maximumFractionDigits: 1 });

  return (
    <div className="dashboard-page">
      <div className="kpi-grid">
        <Card className="kpi-card">
          <div className="kpi-label">درآمد امروز</div>
          <div className="kpi-value">{t.total_revenue.toLocaleString('fa-IR')}</div>
          <div className="kpi-breakdown">
            <span>نقد {t.cash.toLocaleString('fa-IR')}</span>
            <span>POS {t.card.toLocaleString('fa-IR')}</span>
            <span>حساب دفتری {t.credit.toLocaleString('fa-IR')}</span>
          </div>
        </Card>

        <Card className="kpi-card">
          <div className="kpi-label">سود روزانه (خالص تراکنش‌ها)</div>
          <div className="kpi-value gold">{t.total_revenue.toLocaleString('fa-IR')}</div>
          <div className="kpi-breakdown">
            <span>میزها {t.unit_revenue.toLocaleString('fa-IR')}</span>
            <span>کافه {t.cafe_revenue.toLocaleString('fa-IR')}</span>
          </div>
        </Card>

        <Card className="kpi-card">
          <div className="kpi-label">تعداد فاکتورها</div>
          <div className="kpi-breakdown kpi-breakdown-stacked">
            <span>فاکتور بیلیارد: {data.invoiceCounts.billiard.toLocaleString('fa-IR')}</span>
            <span>فاکتور PS: {data.invoiceCounts.ps.toLocaleString('fa-IR')}</span>
            <span>فاکتور کافه و بوفه: {data.invoiceCounts.cafe.toLocaleString('fa-IR')}</span>
          </div>
        </Card>

        <Card className="kpi-card">
          <div className="kpi-label">{jalaliLongDate(now)}</div>
          <div className="kpi-value">{jalaliTime(now)}</div>
          <div className="kpi-breakdown">
            <span>مجموع ساعت بازی امروز: {totalPlayHours} ساعت</span>
          </div>
        </Card>
      </div>

      <Card>
        <div className="card-header">
          <h3>روند درآمد ۷ روز اخیر</h3>
        </div>
        <div className="revenue-trend-chart">
          <svg viewBox="0 0 700 180" preserveAspectRatio="none" className="revenue-trend-svg">
            <polyline
              fill="none"
              stroke="var(--gold-300)"
              strokeWidth="2.5"
              points={trend
                .map((d, i) => {
                  const x = (i / Math.max(1, trend.length - 1)) * 680 + 10;
                  const y = 160 - (d.revenue / maxTrend) * 140;
                  return `${x},${y}`;
                })
                .join(' ')}
            />
            {trend.map((d, i) => {
              const x = (i / Math.max(1, trend.length - 1)) * 680 + 10;
              const y = 160 - (d.revenue / maxTrend) * 140;
              return <circle key={d.date} cx={x} cy={y} r="4" fill="var(--gold-100)" />;
            })}
          </svg>
          <div className="revenue-trend-labels">
            {trend.map((d) => (
              <span key={d.date}>{jalaliShortDayMonth(d.date)}</span>
            ))}
          </div>
        </div>
      </Card>

      <Card>
        <div className="card-header">
          <h3>درآمد به تفکیک نوع واحد</h3>
        </div>
        <div className="type-bars">
          {data.byUnitType.map((row: any) => {
            const max = Math.max(1, ...data.byUnitType.map((r: any) => r.revenue));
            return (
              <div className="type-bar-row" key={row.name}>
                <span className="type-bar-label">{row.name}</span>
                <div className="type-bar-track">
                  <div className="type-bar-fill" style={{ width: `${(row.revenue / max) * 100}%` }} />
                </div>
                <span className="type-bar-value">{row.revenue.toLocaleString('fa-IR')}</span>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}
