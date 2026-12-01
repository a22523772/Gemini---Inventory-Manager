import { useState } from 'react';
import { ChevronDown, List } from 'lucide-react';

interface StorageLocationSelectorProps {
  location: string;
  floor: string;
  area: string;
  onChange: (fields: { location?: string; floor?: string; area?: string }) => void;
  availableLocations: string[];
  availableFloors: string[];
  availableAreas: string[];
}

export default function StorageLocationSelector({
  location,
  floor,
  area,
  onChange,
  availableLocations,
  availableFloors,
  availableAreas
}: StorageLocationSelectorProps) {
  const [isCustomLocation, setIsCustomLocation] = useState(!availableLocations.includes(location) && !!location);
  const [isCustomFloor, setIsCustomFloor] = useState(!availableFloors.includes(floor) && !!floor);
  const [isCustomArea, setIsCustomArea] = useState(!availableAreas.includes(area) && !!area);

  const selectCls =
    'w-full h-10 md:h-8 bg-[var(--bg-input)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] rounded-lg md:rounded-md px-2 py-1 text-sm md:text-xs text-[var(--text-primary)] appearance-none pr-6 cursor-pointer focus:outline-none focus:border-sky-500';
  const customInputCls =
    'w-full h-10 md:h-8 bg-[var(--bg-input)] border border-indigo-500/60 rounded-lg md:rounded-md px-2 py-1 text-sm md:text-xs text-[var(--text-primary)] pr-6 focus:outline-none focus:border-indigo-500';

  return (
    <div className="grid grid-cols-3 gap-1.5 w-full min-w-0 sm:min-w-[220px]">
      {/* 1. Location / Warehouse */}
      <div className="min-w-0">
        {!isCustomLocation ? (
          <div className="relative">
            <select
              value={location}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__CUSTOM__') {
                  setIsCustomLocation(true);
                  return;
                }
                onChange({ location: val });
              }}
              className={selectCls}
              title="選擇存放倉庫/地點"
            >
              <option value="">-- 地點 --</option>
              {availableLocations.map(loc => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
              <option value="__CUSTOM__">+ 自訂新地點...</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        ) : (
          <div className="relative flex items-center">
            <input
              type="text"
              autoFocus
              value={location}
              onChange={(e) => onChange({ location: e.target.value })}
              placeholder="新地點"
              className={customInputCls}
            />
            <button
              type="button"
              onClick={() => setIsCustomLocation(false)}
              className="absolute right-1 text-[var(--text-muted)] hover:text-sky-600 dark:hover:text-sky-400 p-1 cursor-pointer"
              title="切換回下拉選單"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 2. Floor */}
      <div className="min-w-0">
        {!isCustomFloor ? (
          <div className="relative">
            <select
              value={floor}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__CUSTOM__') {
                  setIsCustomFloor(true);
                  return;
                }
                onChange({ floor: val });
              }}
              className={selectCls}
              title="選擇樓層"
            >
              <option value="">-- 樓層 --</option>
              {availableFloors.map(fl => (
                <option key={fl} value={fl}>
                  {fl}
                </option>
              ))}
              <option value="__CUSTOM__">+ 自訂樓層...</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        ) : (
          <div className="relative flex items-center">
            <input
              type="text"
              autoFocus
              value={floor}
              onChange={(e) => onChange({ floor: e.target.value })}
              placeholder="新樓層"
              className={customInputCls}
            />
            <button
              type="button"
              onClick={() => setIsCustomFloor(false)}
              className="absolute right-1 text-[var(--text-muted)] hover:text-sky-600 dark:hover:text-sky-400 p-1 cursor-pointer"
              title="切換回下拉選單"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 3. Area */}
      <div className="min-w-0">
        {!isCustomArea ? (
          <div className="relative">
            <select
              value={area}
              onChange={(e) => {
                const val = e.target.value;
                if (val === '__CUSTOM__') {
                  setIsCustomArea(true);
                  return;
                }
                onChange({ area: val });
              }}
              className={selectCls}
              title="選擇分區"
            >
              <option value="">-- 分區 --</option>
              {availableAreas.map(ar => (
                <option key={ar} value={ar}>
                  {ar}
                </option>
              ))}
              <option value="__CUSTOM__">+ 自訂分區...</option>
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-[var(--text-muted)] absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>
        ) : (
          <div className="relative flex items-center">
            <input
              type="text"
              autoFocus
              value={area}
              onChange={(e) => onChange({ area: e.target.value })}
              placeholder="新分區"
              className={customInputCls}
            />
            <button
              type="button"
              onClick={() => setIsCustomArea(false)}
              className="absolute right-1 text-[var(--text-muted)] hover:text-sky-600 dark:hover:text-sky-400 p-1 cursor-pointer"
              title="切換回下拉選單"
            >
              <List className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
