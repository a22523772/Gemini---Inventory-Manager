import { useState, useEffect } from 'react';
import { Outlet, NavLink, useLocation } from 'react-router-dom';
import BottomNav from './BottomNav';
import { useStore } from '../store/useStore';
import { useTheme } from '../lib/useTheme';
import {
  Home,
  Package,
  ScanLine,
  ArrowRightLeft,
  Settings,
  BarChart2,
  Users,
  FileText,
  RefreshCw,
  Layers,
  CheckCircle2,
  CloudOff,
  UserCheck,
  Truck,
  Menu,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Minus,
  AlertCircle,
  Globe,
  Sun,
  Moon
} from 'lucide-react';
import { cn } from '../lib/utils';
import { groupOnlineOrders } from '../lib/onlineOrderHelpers';

interface NavItemConfig {
  to: string;
  activeBase: string;
  icon: typeof Home;
  label: string;
  desc: string;
  badge?: number;
  badgeTone?: 'sky' | 'amber';
}

interface NavSectionConfig {
  id: string;
  title: string;
  items: NavItemConfig[];
}

export default function Layout() {
  const location = useLocation();
  const {
    syncQueue,
    lastPaths,
    operator,
    syncData,
    isLoading,
    gasApiUrl,
    purchaseOrders,
    onlineOrders
  } = useStore();
  const { isDark, toggleTheme } = useTheme();

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [desktopCollapsed, setDesktopCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    setMobileDrawerOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    if (!mobileDrawerOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileDrawerOpen]);

  const toggleDesktopCollapse = () => {
    setDesktopCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('sidebar_collapsed', String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const pendingPOCount = (purchaseOrders || []).filter(
    po => po.status === 'pending' || po.status === 'partial'
  ).length;

  const groupedOnlineOrders = groupOnlineOrders(onlineOrders || []);
  const pendingOnlineOrdersCount = groupedOnlineOrders.length;
  const overdueOnlineOrdersCount = groupedOnlineOrders.filter(o =>
    o.order_status.includes('逾期')
  ).length;

  const getPageMeta = (pathname: string): { section: string; title: string } => {
    if (pathname === '/') return { section: '營運總覽', title: '首頁儀表板' };
    if (pathname.startsWith('/orders')) return { section: '日常進銷存', title: '網路訂單管理看板' };
    if (pathname.startsWith('/purchases')) return { section: '日常進銷存', title: '採購與進貨管理' };
    if (pathname.startsWith('/manage')) return { section: '日常進銷存', title: '庫存進出貨 / 盤點' };
    if (pathname.startsWith('/scan')) return { section: '日常進銷存', title: '條碼快速掃描' };
    if (pathname.startsWith('/products')) return { section: '商品與廠商', title: '商品庫存管理' };
    if (pathname.startsWith('/add-product') || pathname.startsWith('/edit-product')) {
      return { section: '商品與廠商', title: '新增 / 編輯商品' };
    }
    if (pathname.startsWith('/vendors')) return { section: '商品與廠商', title: '供應商資料' };
    if (pathname.startsWith('/transactions')) return { section: '紀錄與報表', title: '交易歷史紀錄' };
    if (pathname.startsWith('/reports')) return { section: '紀錄與報表', title: '營運數據與報表' };
    if (pathname.startsWith('/setup')) return { section: '系統管理', title: '系統設定與備份' };
    return { section: '工作區', title: '進銷存管理系統' };
  };

  const pageMeta = getPageMeta(location.pathname);

  const navSections: NavSectionConfig[] = [
    {
      id: 'overview',
      title: '營運總覽',
      items: [
        {
          to: lastPaths.home || '/',
          activeBase: '/',
          icon: Home,
          label: '首頁儀表板',
          desc: '總覽、出貨與警示'
        }
      ]
    },
    {
      id: 'operations',
      title: '日常進銷存',
      items: [
        {
          to: lastPaths.orders || '/orders',
          activeBase: '/orders',
          icon: Globe,
          label: '網路訂單',
          desc: '看板、匯入建單與出貨',
          badge: pendingOnlineOrdersCount > 0 ? pendingOnlineOrdersCount : undefined,
          badgeTone: overdueOnlineOrdersCount > 0 ? 'amber' : 'sky'
        },
        {
          to: '/purchases',
          activeBase: '/purchases',
          icon: Truck,
          label: '採購進貨',
          desc: '在途追蹤、拍照入庫',
          badge: pendingPOCount > 0 ? pendingPOCount : undefined,
          badgeTone: 'sky'
        },
        {
          to: lastPaths.manage || '/manage',
          activeBase: '/manage',
          icon: ArrowRightLeft,
          label: '進出貨盤點',
          desc: '快速進貨、出貨、盤點'
        },
        {
          to: '/scan',
          activeBase: '/scan',
          icon: ScanLine,
          label: '條碼掃描',
          desc: '相機與掃描槍找貨'
        }
      ]
    },
    {
      id: 'catalog',
      title: '商品與廠商',
      items: [
        {
          to: lastPaths.products || '/products',
          activeBase: '/products',
          icon: Package,
          label: '商品庫存',
          desc: '商品規格與庫存分析'
        },
        {
          to: '/vendors',
          activeBase: '/vendors',
          icon: Users,
          label: '供應商管理',
          desc: '聯絡人與免運門檻'
        }
      ]
    },
    {
      id: 'analytics',
      title: '紀錄與報表',
      items: [
        {
          to: '/transactions',
          activeBase: '/transactions',
          icon: FileText,
          label: '交易紀錄',
          desc: '進出貨與盤點明細'
        },
        {
          to: '/reports',
          activeBase: '/reports',
          icon: BarChart2,
          label: '報表分析',
          desc: '效期預警、統計排行'
        }
      ]
    },
    {
      id: 'system',
      title: '系統管理',
      items: [
        {
          to: lastPaths.setup || '/setup',
          activeBase: '/setup',
          icon: Settings,
          label: '系統設定',
          desc: '試算表同步與備份',
          badge: syncQueue.length > 0 ? syncQueue.length : undefined,
          badgeTone: 'amber'
        }
      ]
    }
  ];

  const isNavItemActive = (activeBase: string) => {
    if (activeBase === '/') {
      return location.pathname === '/';
    }
    if (activeBase === '/products') {
      return (
        location.pathname.startsWith('/products') ||
        location.pathname.startsWith('/add-product') ||
        location.pathname.startsWith('/edit-product')
      );
    }
    return location.pathname.startsWith(activeBase);
  };

  const renderSyncSummary = () => {
    if (!gasApiUrl) {
      return {
        icon: CloudOff,
        iconClass: 'text-amber-600 dark:text-amber-400',
        text: '尚未連結試算表',
        textClass: 'text-amber-700 dark:text-amber-300'
      };
    }
    if (!isOnline) {
      return {
        icon: CloudOff,
        iconClass: 'text-amber-600 dark:text-amber-400',
        text: '離線暫存模式',
        textClass: 'text-amber-700 dark:text-amber-300'
      };
    }
    if (syncQueue.length > 0) {
      return {
        icon: AlertCircle,
        iconClass: 'text-amber-600 dark:text-amber-400',
        text: `待同步 ${syncQueue.length} 筆`,
        textClass: 'text-amber-700 dark:text-amber-300 tabular-nums font-mono'
      };
    }
    return {
      icon: CheckCircle2,
      iconClass: 'text-emerald-600 dark:text-emerald-400',
      text: '雲端已同步',
      textClass: 'text-[var(--text-secondary)]'
    };
  };

  const syncSummary = renderSyncSummary();
  const SyncStatusIcon = syncSummary.icon;

  const renderSidebarSections = (collapsed: boolean, isMobile: boolean) => (
    <nav aria-label="主要功能選單" className="flex-1 overflow-y-auto px-3 py-3 space-y-3.5 custom-scrollbar">
      {isMobile && (
        <div className="grid grid-cols-2 gap-2 pb-3 border-b border-[var(--border-hairline)]">
          <NavLink
            to="/manage?type=stock_in"
            onClick={() => setMobileDrawerOpen(false)}
            className="ds-btn ds-btn-primary w-full"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>快速進貨</span>
          </NavLink>
          <NavLink
            to="/manage?type=stock_out"
            onClick={() => setMobileDrawerOpen(false)}
            className="min-h-[44px] flex items-center justify-center gap-1.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <Minus className="w-4 h-4 stroke-[2.5]" />
            <span>快速出貨</span>
          </NavLink>
        </div>
      )}

      {navSections.map((section, sIdx) => (
        <div
          key={section.id}
          className={cn(sIdx > 0 && 'pt-3 border-t border-[var(--border-hairline)]')}
        >
          {!collapsed ? (
            <div className="px-2.5 pb-1.5 text-[11px] font-semibold text-[var(--text-muted)] tracking-wide select-none">
              {section.title}
            </div>
          ) : (
            <div className="sr-only">{section.title}</div>
          )}

          <div className="space-y-0.5">
            {section.items.map(item => {
              const active = isNavItemActive(item.activeBase);
              return (
                <NavLink
                  key={item.activeBase}
                  to={item.to}
                  onClick={() => {
                    if (isMobile) setMobileDrawerOpen(false);
                  }}
                  title={collapsed ? `${item.label} — ${item.desc}` : undefined}
                  className={cn(
                    'group relative flex items-center rounded-xl md:rounded-lg transition-colors duration-150',
                    collapsed
                      ? 'justify-center p-2 min-h-[44px] md:min-h-[38px]'
                      : 'justify-between px-2.5 py-2 md:py-1.5 min-h-[46px] md:min-h-[38px]',
                    active
                      ? 'bg-sky-500/10 dark:bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/25 dark:border-sky-500/30 font-semibold'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] border border-transparent font-medium'
                  )}
                >
                  <div className={cn('flex items-center min-w-0', collapsed ? 'justify-center' : 'gap-2.5')}>
                    <div
                      className={cn(
                        'w-8 h-8 md:w-7 md:h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors',
                        active
                          ? 'bg-sky-500/15 dark:bg-sky-500/20 text-sky-600 dark:text-sky-300'
                          : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] group-hover:text-[var(--text-primary)]'
                      )}
                    >
                      <item.icon className="w-4 h-4 md:w-3.5 md:h-3.5" />
                    </div>

                    {!collapsed && (
                      <div className="min-w-0">
                        <span className="block text-sm md:text-[13px] leading-tight truncate">
                          {item.label}
                        </span>
                        <span
                          className={cn(
                            'block text-[11px] leading-tight mt-0.5 truncate',
                            active
                              ? 'text-sky-600/80 dark:text-sky-200/75 font-normal'
                              : 'text-[var(--text-muted)] font-normal'
                          )}
                        >
                          {item.desc}
                        </span>
                      </div>
                    )}
                  </div>

                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={cn(
                        'font-mono tabular-nums font-bold shrink-0',
                        collapsed
                          ? 'absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 flex items-center justify-center rounded-full text-[10px]'
                          : 'ml-2 px-1.5 py-0.5 rounded-md text-[11px] border',
                        item.badgeTone === 'amber'
                          ? collapsed
                            ? 'bg-amber-500 text-slate-950'
                            : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                          : collapsed
                            ? 'bg-sky-500 text-white dark:text-slate-950'
                            : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                      )}
                    >
                      {item.badge}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  const renderSidebarFooter = (collapsed: boolean, isMobile: boolean) => (
    <div className="p-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] space-y-2 shrink-0">
      {!collapsed ? (
        <>
          <div className="flex items-center justify-between px-3 py-2 bg-[var(--bg-surface)] rounded-xl md:rounded-lg border border-[var(--border-hairline)] text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <UserCheck className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
              <span className="text-[var(--text-muted)] shrink-0">操作員</span>
              <span className="font-semibold text-[var(--text-primary)] truncate">
                {operator === 'admin' ? '管理員' : operator === 'staff' ? '一般員工' : operator || '預設人員'}
              </span>
            </div>
            <div className="flex items-center gap-1 shrink-0 text-[11px] font-medium">
              <SyncStatusIcon className={cn('w-3.5 h-3.5', syncSummary.iconClass)} />
              <span className={syncSummary.textClass}>{syncSummary.text}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => syncData()}
              disabled={isLoading}
              className={cn(
                'flex-1 flex items-center justify-center gap-1.5 bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/25 rounded-xl md:rounded-lg font-semibold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap',
                isMobile ? 'min-h-[44px] px-3 text-xs' : 'h-9 px-3 text-xs'
              )}
            >
              <RefreshCw className={cn('w-3.5 h-3.5 shrink-0', isLoading && 'animate-spin')} />
              <span>{isLoading ? '同步中...' : '同步試算表'}</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? '切換為淺色模式' : '切換為深色模式'}
              title={isDark ? '切換為淺色模式' : '切換為深色模式'}
              className={cn(
                'flex items-center justify-center bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-[var(--text-primary)] rounded-xl md:rounded-lg transition-colors cursor-pointer shrink-0',
                isMobile ? 'min-h-[44px] min-w-[44px]' : 'h-9 w-9'
              )}
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
            </button>
          </div>
        </>
      ) : (
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? '切換為淺色模式' : '切換為深色模式'}
            title={isDark ? '切換為淺色模式' : '切換為深色模式'}
            className="w-9 h-9 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] flex items-center justify-center cursor-pointer transition-colors"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
          </button>
          <button
            type="button"
            onClick={() => syncData()}
            disabled={isLoading}
            className="w-9 h-9 flex items-center justify-center bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/25 rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
            title={`立即同步試算表 · ${syncSummary.text}`}
          >
            <RefreshCw className={cn('w-4 h-4', isLoading && 'animate-spin')} />
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)] flex flex-col md:flex-row font-sans">
      {/* Desktop Sidebar Navigation */}
      <aside
        className={cn(
          'hidden md:flex flex-col bg-[var(--bg-surface)] border-r border-[var(--border-hairline)] shrink-0 h-screen sticky top-0 z-30 select-none transition-[width] duration-200',
          desktopCollapsed ? 'w-[70px]' : 'w-60 lg:w-[252px]'
        )}
      >
        {/* Brand Header (aligned with Desktop Top Bar h-14) */}
        <div
          className={cn(
            'h-14 border-b border-[var(--border-hairline)] flex items-center shrink-0',
            desktopCollapsed ? 'justify-center px-2' : 'justify-between px-4'
          )}
        >
          {!desktopCollapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-600 dark:text-sky-400 shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <span className="font-bold text-[var(--text-primary)] text-sm tracking-tight truncate whitespace-nowrap">
                進銷存管理
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={toggleDesktopCollapse}
            aria-label={desktopCollapsed ? '展開側邊欄' : '收合側邊欄'}
            title={desktopCollapsed ? '展開側邊欄' : '收合側邊欄'}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer shrink-0"
          >
            {desktopCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        {renderSidebarSections(desktopCollapsed, false)}
        {renderSidebarFooter(desktopCollapsed, false)}
      </aside>

      {/* Mobile Slide-Over Sidebar Drawer */}
      <div
        aria-hidden={!mobileDrawerOpen}
        className={cn(
          'md:hidden fixed inset-0 z-[70] transition-[visibility] duration-200',
          mobileDrawerOpen ? 'visible pointer-events-auto' : 'invisible pointer-events-none'
        )}
      >
        {/* Backdrop */}
        <div
          onClick={() => setMobileDrawerOpen(false)}
          className={cn(
            'absolute inset-0 bg-slate-950/60 dark:bg-black/75 backdrop-blur-xs transition-opacity duration-200',
            mobileDrawerOpen ? 'opacity-100' : 'opacity-0'
          )}
        />

        {/* Drawer Panel */}
        <aside
          className={cn(
            'relative h-[100dvh] w-[288px] max-w-[85vw] bg-[var(--bg-surface)] border-r border-[var(--border-hairline)] flex flex-col shadow-2xl transition-transform duration-200 ease-out pb-safe',
            mobileDrawerOpen ? 'translate-x-0' : '-translate-x-full'
          )}
        >
          {/* Mobile Drawer Header */}
          <div className="h-[52px] px-4 border-b border-[var(--border-hairline)] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-600 dark:text-sky-400 shrink-0">
                <Layers className="w-4 h-4" />
              </div>
              <span className="font-bold text-[var(--text-primary)] text-sm leading-tight truncate">
                進銷存管理
              </span>
            </div>

            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              aria-label="關閉側邊欄"
              className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {renderSidebarSections(false, true)}
          {renderSidebarFooter(false, true)}
        </aside>
      </div>

      {/* Main Layout Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {/* Desktop Top Header Bar (compact 56px height) */}
        <header className="hidden md:flex items-center justify-between gap-6 h-14 px-6 bg-[var(--bg-surface)]/95 backdrop-blur-md border-b border-[var(--border-hairline)] sticky top-0 z-20">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-xs font-medium text-[var(--text-muted)] whitespace-nowrap shrink-0">
              {pageMeta.section}
            </span>
            <span className="text-[var(--text-muted)] opacity-50 shrink-0" aria-hidden="true">
              /
            </span>
            <h2 className="text-sm font-bold text-[var(--text-primary)] tracking-tight truncate">
              {pageMeta.title}
            </h2>

            {syncQueue.length > 0 && (
              <NavLink
                to="/setup"
                className="ml-2 px-2.5 py-1 text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 tabular-nums font-mono"
                title="點擊前往系統設定管理待同步佇列"
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>待同步 {syncQueue.length} 筆</span>
              </NavLink>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? '切換為淺色模式' : '切換為深色模式'}
              title={isDark ? '切換為淺色模式' : '切換為深色模式'}
              className="h-8 px-2.5 flex items-center gap-1.5 rounded-lg bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-700" />}
              <span>{isDark ? '淺色' : '深色'}</span>
            </button>
            <NavLink
              to="/scan"
              className="h-8 flex items-center gap-1.5 px-3 bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-hairline)] text-[var(--text-primary)] rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <ScanLine className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>掃描</span>
            </NavLink>
            <NavLink
              to="/manage?type=stock_in"
              className="h-8 flex items-center gap-1 px-3 bg-sky-600 hover:bg-sky-500 dark:bg-sky-500 dark:hover:bg-sky-400 text-white dark:text-slate-950 font-semibold rounded-lg text-xs transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>進貨</span>
            </NavLink>
            <NavLink
              to="/manage?type=stock_out"
              className="h-8 flex items-center gap-1 px-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold rounded-lg text-xs transition-colors whitespace-nowrap shrink-0"
            >
              <Minus className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>出貨</span>
            </NavLink>
          </div>
        </header>

        {/* Mobile Top App Header (compact height h-[52px]) */}
        <header className="md:hidden h-[52px] flex items-center justify-between gap-2 px-3 bg-[var(--bg-surface)]/95 backdrop-blur-md border-b border-[var(--border-hairline)] sticky top-0 z-20">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="開啟功能側邊欄"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] active:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="min-w-0">
              <span className="block text-[10px] font-medium text-[var(--text-muted)] leading-tight truncate">
                {pageMeta.section}
              </span>
              <h1 className="font-bold text-[var(--text-primary)] text-sm leading-tight truncate">
                {pageMeta.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {syncQueue.length > 0 && (
              <NavLink
                to="/setup"
                className="min-h-[36px] px-2 py-1 bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-lg text-[11px] font-bold flex items-center gap-1 tabular-nums font-mono whitespace-nowrap"
              >
                <AlertCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{syncQueue.length}</span>
              </NavLink>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? '切換為淺色模式' : '切換為深色模式'}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
            >
              {isDark ? <Sun className="w-[18px] h-[18px] text-amber-400" /> : <Moon className="w-[18px] h-[18px] text-slate-700" />}
            </button>
            <button
              type="button"
              onClick={() => syncData()}
              disabled={isLoading}
              aria-label="同步雲端資料"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-[var(--bg-surface-elevated)] text-sky-600 dark:text-sky-400 rounded-xl border border-[var(--border-hairline)] active:bg-[var(--bg-surface-hover)] disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={cn('w-4 h-4', isLoading && 'animate-spin')} />
            </button>
          </div>
        </header>

        {/* Main Route Content */}
        <main className="flex-1 overflow-y-auto pb-[72px] md:pb-8">
          <div className="max-w-[1600px] mx-auto w-full p-3 sm:p-5 md:p-6">
            <Outlet />
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <div className="md:hidden">
        <BottomNav />
      </div>
    </div>
  );
}
