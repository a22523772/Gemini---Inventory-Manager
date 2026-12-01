import { useEffect } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Home, Package, ScanLine, ArrowRightLeft, Settings } from 'lucide-react';
import { cn } from '../lib/utils';
import { useStore } from '../store/useStore';

export default function BottomNav() {
  const syncQueue = useStore(state => state.syncQueue);
  const lastPaths = useStore(state => state.lastPaths);
  const setLastPath = useStore(state => state.setLastPath);
  const location = useLocation();

  const currentPath = location.pathname + location.search;

  // Track and remember route changes per main sector
  useEffect(() => {
    let sector: 'home' | 'orders' | 'products' | 'scan' | 'manage' | 'setup' | null = null;
    if (location.pathname === '/') {
      sector = 'home';
    } else if (location.pathname.startsWith('/orders')) {
      sector = 'orders';
    } else if (location.pathname.startsWith('/products') || location.pathname.startsWith('/add-product') || location.pathname.startsWith('/edit-product')) {
      sector = 'products';
    } else if (location.pathname.startsWith('/scan')) {
      sector = 'scan';
    } else if (location.pathname.startsWith('/manage') || location.pathname.startsWith('/transactions')) {
      sector = 'manage';
    } else if (location.pathname.startsWith('/setup')) {
      sector = 'setup';
    }

    if (sector && lastPaths[sector] !== currentPath) {
      setLastPath(sector, currentPath);
    }
  }, [location.pathname, location.search, setLastPath, currentPath, lastPaths]);

  const navItems = [
    { to: lastPaths.home || '/', activeBase: '/', icon: Home, label: '首頁' },
    { to: lastPaths.products || '/products', activeBase: '/products', icon: Package, label: '商品庫存' },
    { to: lastPaths.scan || '/scan', activeBase: '/scan', icon: ScanLine, label: '掃描' },
    { to: lastPaths.manage || '/manage', activeBase: '/manage', icon: ArrowRightLeft, label: '進出貨' },
    { to: lastPaths.setup || '/setup', activeBase: '/setup', icon: Settings, label: '設定', badge: syncQueue.length > 0 ? syncQueue.length : 0 },
  ];

  return (
    <nav
      aria-label="行動端底部導覽列"
      className="fixed bottom-0 left-0 right-0 z-50 bg-[var(--bg-surface)]/95 backdrop-blur-md border-t border-[var(--border-hairline)] pb-safe"
    >
      <div className="grid grid-cols-5 items-center h-[60px]">
        {navItems.map((item) => {
          const isActive =
            item.activeBase === '/'
              ? location.pathname === '/'
              : item.activeBase === '/products'
                ? location.pathname.startsWith('/products') ||
                  location.pathname.startsWith('/add-product') ||
                  location.pathname.startsWith('/edit-product')
                : location.pathname.startsWith(item.activeBase);

          return (
            <NavLink
              key={item.activeBase}
              to={item.to}
              className={cn(
                'relative flex flex-col items-center justify-center min-h-[48px] h-full px-1 transition-colors select-none',
                isActive
                  ? 'text-sky-600 dark:text-sky-400'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-sky-600 dark:bg-sky-400"
                />
              )}
              <div className="relative flex items-center justify-center">
                <item.icon className="w-[22px] h-[22px]" strokeWidth={isActive ? 2.25 : 1.85} />
                {item.badge ? (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 flex items-center justify-center rounded-full bg-amber-500 text-[9px] font-bold text-slate-950 font-mono tabular-nums">
                    {item.badge}
                  </span>
                ) : null}
              </div>
              <span className="text-[10px] font-semibold tracking-tight mt-1 whitespace-nowrap">
                {item.label}
              </span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
