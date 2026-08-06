import { useEffect, useState } from 'react';
import { jalaliLongDate, jalaliTime } from '../lib/persian';
import { OpenTabsMenu } from '../modules/opentabs/OpenTabsMenu';
import './TopBar.css';

export function TopBar({
  employeeName,
  employeeId,
  shiftId,
}: {
  employeeName: string | null;
  employeeId: number | null;
  shiftId: number | null;
}) {
  const [now, setNow] = useState(new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="app-topbar">
      <div className="app-topbar-employee">
        <span className="app-topbar-employee-dot" />
        {employeeName ?? 'شیفت باز نیست'}
      </div>
      <div className="app-topbar-center">
        <OpenTabsMenu employeeId={employeeId} shiftId={shiftId} />
      </div>
      <div className="app-topbar-clock">
        {jalaliLongDate(now)} — {jalaliTime(now)}
      </div>
    </div>
  );
}
