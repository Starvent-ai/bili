import { useCallback, useEffect, useState } from 'react';
import { useClubEvent } from '../../lib/useClubEvent';
import { OpenTabsListModal } from './OpenTabsListModal';
import { NewTabModal } from './NewTabModal';
import { TabDetailModal } from './TabDetailModal';
import './opentabs.css';

export function OpenTabsMenu({ employeeId, shiftId }: { employeeId: number | null; shiftId: number | null }) {
  const [tabs, setTabs] = useState<any[]>([]);
  const [warningHours, setWarningHours] = useState(3);
  const [listOpen, setListOpen] = useState(false);
  const [newTabOpen, setNewTabOpen] = useState(false);
  const [detailTabId, setDetailTabId] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());

  const load = useCallback(async () => {
    setTabs(await window.api.openTabs.list());
    const s = await window.api.settings.getAll();
    setWarningHours(Number(s.open_tab_warning_hours ?? 3));
  }, []);
  useClubEvent(['open_tabs', 'settings'], load);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const anyWarn = tabs.some((t) => now - new Date(t.created_at).getTime() > warningHours * 3600_000);

  return (
    <>
      <button className={`topbar-tabs-btn ${anyWarn ? 'topbar-tabs-btn-warn' : ''}`} onClick={() => setListOpen(true)}>
        حساب‌های باز ({tabs.length.toLocaleString('fa-IR')})
      </button>

      {listOpen && (
        <OpenTabsListModal
          tabs={tabs}
          warningHours={warningHours}
          now={now}
          onClose={() => setListOpen(false)}
          onOpenNew={() => setNewTabOpen(true)}
          onOpenDetail={(id) => setDetailTabId(id)}
        />
      )}

      {newTabOpen && (
        <NewTabModal
          onClose={() => setNewTabOpen(false)}
          onCreated={(id) => {
            setNewTabOpen(false);
            setDetailTabId(id);
          }}
        />
      )}

      {detailTabId != null && (
        <TabDetailModal
          tabId={detailTabId}
          employeeId={employeeId}
          shiftId={shiftId}
          allTabs={tabs}
          onClose={() => setDetailTabId(null)}
          onClosedTab={() => {
            setDetailTabId(null);
            setListOpen(false);
          }}
        />
      )}
    </>
  );
}
