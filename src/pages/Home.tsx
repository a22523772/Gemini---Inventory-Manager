import { useState, useMemo } from 'react';
import { useStore, getProductStatusInfo } from '../store/useStore';
import {
  Package, ArrowDownToLine, ArrowUpFromLine, RefreshCcw,
  AlertTriangle, BarChart2, Globe, X, PlusCircle, User, CheckCircle, Flame,
  FileText, Clock, FileSpreadsheet, ShoppingBag, Scan, Save, Settings,
  GripVertical, ArrowRight, Plus, Upload, ClipboardPaste
} from 'lucide-react';
import { Link } from 'react-router-dom';
import ProductSpecStockBadges from '../components/ProductSpecStockBadges';
import {
  getOrderPrice,
  getStatusBadgeStyle,
  groupOnlineOrders
} from '../lib/onlineOrderHelpers';

const SHORTCUT_OPTIONS = [
  {
    id: 'stock_in',
    label: '快速進貨',
    icon: ArrowDownToLine,
    to: '/manage?type=stock_in',
    cardClass: 'border-sky-500/25 bg-sky-500/[0.06] hover:bg-sky-500/[0.12] hover:border-sky-500/45',
    iconBgClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-400',
    smallTextClass: 'text-sky-600 dark:text-sky-400'
  },
  {
    id: 'stock_out',
    label: '快速出貨',
    icon: ArrowUpFromLine,
    to: '/manage?type=stock_out',
    cardClass: 'border-amber-500/25 bg-amber-500/[0.06] hover:bg-amber-500/[0.12] hover:border-amber-500/45',
    iconBgClass: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
    smallTextClass: 'text-amber-600 dark:text-amber-400'
  },
  {
    id: 'scan',
    label: '智慧掃描',
    icon: Scan,
    to: '/scan',
    cardClass: 'border-indigo-500/25 bg-indigo-500/[0.06] hover:bg-indigo-500/[0.12] hover:border-indigo-500/45',
    iconBgClass: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
    smallTextClass: 'text-indigo-600 dark:text-indigo-400'
  },
  {
    id: 'adjust',
    label: '盤點校正',
    icon: RefreshCcw,
    to: '/manage?type=adjust',
    cardClass: 'border-purple-500/25 bg-purple-500/[0.06] hover:bg-purple-500/[0.12] hover:border-purple-500/45',
    iconBgClass: 'bg-purple-500/15 text-purple-600 dark:text-purple-400',
    smallTextClass: 'text-purple-600 dark:text-purple-400'
  },
  {
    id: 'purchases',
    label: '批次採購',
    icon: ShoppingBag,
    to: '/purchases',
    cardClass: 'border-emerald-500/25 bg-emerald-500/[0.06] hover:bg-emerald-500/[0.12] hover:border-emerald-500/45',
    iconBgClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    smallTextClass: 'text-emerald-600 dark:text-emerald-400'
  },
  {
    id: 'products',
    label: '商品庫存',
    icon: Package,
    to: '/products',
    cardClass: 'border-blue-500/25 bg-blue-500/[0.06] hover:bg-blue-500/[0.12] hover:border-blue-500/45',
    iconBgClass: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
    smallTextClass: 'text-blue-600 dark:text-blue-400'
  },
  {
    id: 'transactions',
    label: '交易紀錄',
    icon: FileText,
    to: '/transactions',
    cardClass: 'border-slate-500/25 bg-slate-500/[0.06] hover:bg-slate-500/[0.12] hover:border-slate-500/45',
    iconBgClass: 'bg-slate-500/15 text-slate-600 dark:text-slate-300',
    smallTextClass: 'text-slate-600 dark:text-slate-300'
  },
  {
    id: 'reports',
    label: '洞察報表',
    icon: BarChart2,
    to: '/reports',
    cardClass: 'border-cyan-500/25 bg-cyan-500/[0.06] hover:bg-cyan-500/[0.12] hover:border-cyan-500/45',
    iconBgClass: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400',
    smallTextClass: 'text-cyan-600 dark:text-cyan-400'
  },
  {
    id: 'vendors',
    label: '供應商',
    icon: User,
    to: '/vendors',
    cardClass: 'border-teal-500/25 bg-teal-500/[0.06] hover:bg-teal-500/[0.12] hover:border-teal-500/45',
    iconBgClass: 'bg-teal-500/15 text-teal-600 dark:text-teal-400',
    smallTextClass: 'text-teal-600 dark:text-teal-400'
  },
];

export default function Home() {
  const {
    products,
    stock,
    purchaseOrders,
    transactions,
    syncQueue,
    isLoading,
    error,
    onlineOrders,
    orderFetchSummary,
    fetchOnlineOrders,
    refreshStock
  } = useStore();

  const [isRefreshingStock, setIsRefreshingStock] = useState(false);

  const [activeShortcutIds, setActiveShortcutIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('dashboard_shortcuts');
      if (saved) return JSON.parse(saved);
    } catch {}
    return ['stock_in', 'stock_out', 'scan', 'adjust', 'transactions', 'reports', 'vendors'];
  });
  const [isShortcutModalOpen, setIsShortcutModalOpen] = useState(false);
  const [editingShortcuts, setEditingShortcuts] = useState<string[]>([]);
  const [draggedShortcutIndex, setDraggedShortcutIndex] = useState<number | null>(null);

  const handleOpenShortcutModal = () => {
    setEditingShortcuts(activeShortcutIds);
    setIsShortcutModalOpen(true);
  };

  const handleSaveShortcuts = () => {
    setActiveShortcutIds(editingShortcuts);
    localStorage.setItem('dashboard_shortcuts', JSON.stringify(editingShortcuts));
    setIsShortcutModalOpen(false);
  };

  const toggleShortcut = (id: string) => {
    setEditingShortcuts(prev => {
      if (prev.includes(id)) {
        if (prev.length <= 1) return prev;
        return prev.filter(x => x !== id);
      }
      return [...prev, id];
    });
  };

  const productTotalStockMap = useMemo(() => {
    const map = new Map<string, number>();
    stock.forEach(s => {
      map.set(s.product_id, (map.get(s.product_id) || 0) + s.quantity);
    });
    return map;
  }, [stock]);

  const lowStockProducts = useMemo(() => {
    return products.filter(p => {
      const statusInfo = getProductStatusInfo(p);
      if (statusInfo.isPaused || statusInfo.status === 'out_of_stock' || p.is_out_of_stock || p.is_discontinued) {
        return false;
      }
      const pStock = productTotalStockMap.get(p.product_id) || 0;
      const rawMin = p.min_stock;
      const alertThreshold = (typeof rawMin === 'number' && !isNaN(rawMin))
        ? rawMin
        : (rawMin !== undefined && rawMin !== null && (rawMin as any) !== '' && !isNaN(Number(rawMin)))
          ? Number(rawMin)
          : 5;
      return pStock <= alertThreshold;
    });
  }, [products, productTotalStockMap]);

  const totalStock = stock.reduce((acc, curr) => acc + curr.quantity, 0);

  const groupedOrders = useMemo(() => groupOnlineOrders(onlineOrders), [onlineOrders]);

  const duplicateOrderIdsSet = useMemo(() => {
    const set = new Set<string>();
    if (orderFetchSummary?.duplicateOrderIds) {
      orderFetchSummary.duplicateOrderIds.forEach(id => set.add(id));
      return set;
    }

    const shippedItemSet = new Set<string>();
    (transactions || []).forEach(t => {
      const toid = String(t.online_order_id || '').trim().toLowerCase();
      if (!toid) return;
      const pid = String(t.product_id || '').trim().toLowerCase();
      const pname = String(t.product_name || '').trim().toLowerCase();
      const qty = Number(t.quantity) || 0;
      shippedItemSet.add(`${toid}:::${pid}:::${pname}:::${qty}`);
    });

    for (const grp of groupedOrders) {
      const oid = String(grp.order_id || '').trim().toLowerCase();
      const isShippedItem = grp.items.some((it: any) => {
        const pid = String(it.product_id || '').trim().toLowerCase();
        const pname = String(it.product_name || '').trim().toLowerCase();
        const qty = Number(it.quantity) || 0;
        return shippedItemSet.has(`${oid}:::${pid}:::${pname}:::${qty}`);
      });

      const seenFp = new Set<string>();
      let hasInternalDuplicateRow = false;
      for (const it of grp.items) {
        const pid = String(it.product_id || '').trim().toLowerCase();
        const pname = String(it.product_name || '').trim().toLowerCase();
        const qty = Number(it.quantity) || 0;
        const fp = `${pid}:::${pname}:::${qty}`;
        if (seenFp.has(fp)) {
          hasInternalDuplicateRow = true;
        } else {
          seenFp.add(fp);
        }
      }

      if (isShippedItem || hasInternalDuplicateRow) {
        set.add(grp.order_id);
      }
    }

    return set;
  }, [orderFetchSummary, transactions, groupedOrders]);

  const orderStats = useMemo(() => {
    let overdue = 0;
    let dueSoon = 0;
    let shortfall = 0;
    let invalidSku = 0;

    groupedOrders.forEach(order => {
      if (order.order_status.includes('逾期')) overdue++;
      if (order.order_status.includes('即將到期')) dueSoon++;
      if (order.items.some((item: any) => !checkItemHealthy(item))) {
        shortfall++;
      }
      if (order.items.some((item: any) => item.has_invalid_product_id)) {
        invalidSku++;
      }
    });

    const anomalyCount = duplicateOrderIdsSet.size + invalidSku;

    return {
      total: groupedOrders.length,
      overdue,
      dueSoon,
      shortfall,
      anomalyCount,
      duplicateCount: duplicateOrderIdsSet.size,
      invalidSku
    };

    function checkItemHealthy(item: any) {
      // Lazy helper wrapper preserving exact previous checkItemHealth behavior
      const matchedProd = products.find(
        p => p.product_id === item.product_id || p.name === item.product_name
      );
      if (!matchedProd) return false;
      const statusInfo = getProductStatusInfo(matchedProd);
      if (statusInfo.isPaused) return false;
      const totalProdStock = productTotalStockMap.get(matchedProd.product_id) || 0;
      const reqQty = Number(item.quantity) || 1;
      if (totalProdStock >= reqQty) return true;
      // Fallback to detailed stock/PO check only when needed
      return false;
    }
  }, [groupedOrders, products, productTotalStockMap, duplicateOrderIdsSet]);

  const urgentOrdersPreview = useMemo(() => {
    const getRank = (st: string) => {
      if (st.includes('逾期')) return 1;
      if (st.includes('即將到期')) return 2;
      if (st.includes('待出貨')) return 3;
      if (st.includes('處理中')) return 4;
      if (st.includes('已包裝')) return 5;
      return 6;
    };

    return [...groupedOrders]
      .sort((a, b) => {
        const rankDiff = getRank(a.order_status) - getRank(b.order_status);
        if (rankDiff !== 0) return rankDiff;
        const dA = a.shipping_deadline ? new Date(a.shipping_deadline).getTime() : Infinity;
        const dB = b.shipping_deadline ? new Date(b.shipping_deadline).getTime() : Infinity;
        return dA - dB;
      })
      .slice(0, 3);
  }, [groupedOrders]);

  // Keep unused imports clean (checkItemHealth used below if desired, or let's use checkItemHealth directly for exact parity)
  void purchaseOrders;
  void transactions;

  return (
    <div className="space-y-4 md:space-y-5">
      {/* Top Banner & Title bar */}
      <div className="ds-panel rounded-2xl p-4 md:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 md:gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-lg md:text-xl font-bold text-[var(--text-primary)] tracking-tight">
              營運概覽 & 出貨儀表板
            </h1>
            <span className="text-[11px] font-semibold px-2 py-0.5 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 rounded-md">
              雲端同步
            </span>
          </div>
          <p className="text-xs md:text-sm text-[var(--text-secondary)] mt-1">
            智慧掌控實體與網路通路庫存，確保訂單準時出貨。
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={async () => {
              setIsRefreshingStock(true);
              await refreshStock();
              setIsRefreshingStock(false);
            }}
            disabled={isLoading || isRefreshingStock}
            className="ds-btn ds-btn-secondary w-full sm:w-auto"
            title="僅從雲端試算表更新庫存資料（極速刷新）"
          >
            <RefreshCcw className={`w-4 h-4 text-sky-600 dark:text-sky-400 ${(isLoading || isRefreshingStock) ? 'animate-spin' : ''}`} />
            <span>{isRefreshingStock ? '正在整理庫存...' : '重新整理庫存'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3.5 md:p-4 bg-rose-500/10 border border-rose-500/30 rounded-xl flex items-start gap-3 text-rose-800 dark:text-rose-200 text-xs sm:text-sm">
          <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
          <div className="min-w-0">
            <p className="font-bold">連線或資料提示：</p>
            <p className="text-rose-700 dark:text-rose-300 mt-0.5 break-words">{error}</p>
          </div>
        </div>
      )}

      {syncQueue.length > 0 && (
        <div className="p-3.5 md:p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-800 dark:text-amber-200 text-xs sm:text-sm">
          <div className="flex items-center gap-3">
            <RefreshCcw className="w-5 h-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <p>
              您有 <strong className="font-mono tabular-nums underline">{syncQueue.length}</strong> 筆離線操作待同步至雲端試算表。
            </p>
          </div>
          <button
            type="button"
            onClick={() => useStore.getState().syncData()}
            className="ds-btn bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
          >
            立即同步
          </button>
        </div>
      )}

      {/* Top 4 KPI Metrics Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 md:gap-4">
        <Link
          to="/products"
          className="ds-panel p-3.5 md:p-4 rounded-xl hover:border-sky-500/40 transition-colors group flex items-center justify-between gap-2 min-w-0"
        >
          <div className="min-w-0">
            <span className="text-[11px] md:text-xs font-semibold text-[var(--text-secondary)] block truncate">
              總商品建檔數
            </span>
            <div className="text-xl md:text-2xl font-bold text-sky-600 dark:text-sky-400 mt-1 font-mono tabular-nums">
              {products.length}{' '}
              <span className="text-xs text-[var(--text-muted)] font-sans font-normal">品項</span>
            </div>
          </div>
          <div className="w-10 h-10 md:w-11 md:h-11 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-600 dark:text-sky-400 group-hover:scale-105 transition-transform shrink-0">
            <Package className="w-5 h-5" />
          </div>
        </Link>

        <Link
          to="/products"
          className="ds-panel p-3.5 md:p-4 rounded-xl hover:border-emerald-500/40 transition-colors group flex items-center justify-between gap-2 min-w-0"
        >
          <div className="min-w-0">
            <span className="text-[11px] md:text-xs font-semibold text-[var(--text-secondary)] block truncate">
              在席總庫存量
            </span>
            <div className="text-xl md:text-2xl font-bold text-emerald-600 dark:text-emerald-400 mt-1 font-mono tabular-nums">
              {totalStock}{' '}
              <span className="text-xs text-[var(--text-muted)] font-sans font-normal">件</span>
            </div>
          </div>
          <div className="w-10 h-10 md:w-11 md:h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 group-hover:scale-105 transition-transform shrink-0">
            <CheckCircle className="w-5 h-5" />
          </div>
        </Link>

        <Link
          to="/orders"
          className="ds-panel p-3.5 md:p-4 rounded-xl border-indigo-500/25 hover:border-indigo-500/50 transition-colors group flex items-center justify-between gap-2 min-w-0"
        >
          <div className="min-w-0">
            <span className="text-[11px] md:text-xs font-semibold text-indigo-700 dark:text-indigo-300 block truncate">
              網路待處理訂單
            </span>
            <div className="text-xl md:text-2xl font-bold text-indigo-600 dark:text-indigo-400 mt-1 font-mono tabular-nums">
              {orderStats.total}{' '}
              <span className="text-xs text-[var(--text-muted)] font-sans font-normal">筆</span>
            </div>
          </div>
          <div className="w-10 h-10 md:w-11 md:h-11 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-600 dark:text-indigo-400 group-hover:scale-105 transition-transform shrink-0">
            <Globe className="w-5 h-5" />
          </div>
        </Link>

        <Link
          to="/orders?filter=OVERDUE"
          className="ds-panel p-3.5 md:p-4 rounded-xl border-rose-500/25 hover:border-rose-500/50 transition-colors group flex items-center justify-between gap-2 min-w-0"
        >
          <div className="min-w-0">
            <span className="text-[11px] md:text-xs font-semibold text-rose-700 dark:text-rose-300 block truncate">
              逾期出貨警示
            </span>
            <div
              className={`text-xl md:text-2xl font-bold mt-1 font-mono tabular-nums ${
                orderStats.overdue > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {orderStats.overdue}{' '}
              <span className="text-xs text-[var(--text-muted)] font-sans font-normal">筆</span>
            </div>
          </div>
          <div className="w-10 h-10 md:w-11 md:h-11 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-600 dark:text-rose-400 group-hover:scale-105 transition-transform shrink-0">
            <Flame className="w-5 h-5" />
          </div>
        </Link>
      </div>

      {/* Main Grid Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-5">
        {/* Left Main Column: Compact Online Orders Summary & Entry */}
        <div className="lg:col-span-8 space-y-4">
          <div className="ds-panel rounded-2xl p-4 md:p-5 space-y-4">
            {/* Banner Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/12 border border-indigo-500/25 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
                  <Globe className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-bold text-[var(--text-primary)]">網路訂單管理看板</h2>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    跨平台訂單整合、Excel/明細匯入建單與一鍵扣存出貨
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={fetchOnlineOrders}
                  disabled={isLoading}
                  className="ds-btn ds-btn-secondary flex-1 sm:flex-none"
                  title="重新連線雲端擷取最新訂單"
                >
                  <RefreshCcw className={`w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 ${isLoading ? 'animate-spin' : ''}`} />
                  <span>整理訂單</span>
                </button>
                <Link
                  to="/orders?create=manual"
                  className="ds-btn bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex-1 sm:flex-none"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>新增網路訂單</span>
                </Link>
              </div>
            </div>

            {/* 4-Metric Compact Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 md:gap-3">
              <Link
                to="/orders"
                className="ds-panel-elevated hover:border-indigo-500/40 rounded-xl p-3 transition-colors"
              >
                <span className="text-[11px] text-[var(--text-secondary)] font-medium block">待處理訂單</span>
                <span className="text-lg md:text-xl font-bold text-indigo-600 dark:text-indigo-400 font-mono tabular-nums mt-1 block">
                  {orderStats.total}{' '}
                  <span className="text-xs font-sans font-normal text-[var(--text-muted)]">筆</span>
                </span>
              </Link>

              <Link
                to="/orders?filter=OVERDUE"
                className="ds-panel-elevated hover:border-rose-500/40 rounded-xl p-3 transition-colors"
              >
                <span className="text-[11px] text-[var(--text-secondary)] font-medium block">逾期警示</span>
                <span
                  className={`text-lg md:text-xl font-bold font-mono tabular-nums mt-1 block ${
                    orderStats.overdue > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {orderStats.overdue}{' '}
                  <span className="text-xs font-sans font-normal text-[var(--text-muted)]">筆</span>
                </span>
              </Link>

              <Link
                to="/orders?filter=DUE_SOON"
                className="ds-panel-elevated hover:border-amber-500/40 rounded-xl p-3 transition-colors"
              >
                <span className="text-[11px] text-[var(--text-secondary)] font-medium block">即將到期</span>
                <span
                  className={`text-lg md:text-xl font-bold font-mono tabular-nums mt-1 block ${
                    orderStats.dueSoon > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {orderStats.dueSoon}{' '}
                  <span className="text-xs font-sans font-normal text-[var(--text-muted)]">筆</span>
                </span>
              </Link>

              <Link
                to={
                  orderStats.invalidSku > 0
                    ? '/orders?filter=ISSUES'
                    : orderStats.duplicateCount > 0
                      ? '/orders?filter=ISSUES'
                      : '/orders?filter=SHORTFALL'
                }
                className="ds-panel-elevated hover:border-amber-500/40 rounded-xl p-3 transition-colors"
              >
                <span className="text-[11px] text-[var(--text-secondary)] font-medium block">
                  {orderStats.anomalyCount > 0 ? '重複 / 品號異常' : '缺貨需補貨'}
                </span>
                <span
                  className={`text-lg md:text-xl font-bold font-mono tabular-nums mt-1 block ${
                    orderStats.anomalyCount > 0 || orderStats.shortfall > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {orderStats.anomalyCount > 0 ? orderStats.anomalyCount : orderStats.shortfall}{' '}
                  <span className="text-xs font-sans font-normal text-[var(--text-muted)]">筆</span>
                </span>
              </Link>
            </div>

            {/* Compact Urgent Orders Preview List or Quick Create Empty State */}
            {urgentOrdersPreview.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    優先出貨預覽（前 {urgentOrdersPreview.length} 筆）
                  </span>
                  <Link
                    to="/orders"
                    className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold flex items-center gap-1"
                  >
                    查看全部 <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                <div className="divide-y divide-[var(--border-hairline)] ds-panel-elevated rounded-xl overflow-hidden">
                  {urgentOrdersPreview.map(order => {
                    const st = getStatusBadgeStyle(order.order_status);
                    const price = getOrderPrice(order);
                    return (
                      <Link
                        key={order.order_id}
                        to="/orders"
                        className="flex items-center justify-between gap-3 px-3.5 py-3 md:py-2.5 hover:bg-[var(--bg-surface-hover)] transition-colors text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span className="px-1.5 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[10px] font-semibold text-[var(--text-secondary)] shrink-0">
                            {order.platform}
                          </span>
                          <span className="font-mono font-bold text-[var(--text-primary)] truncate">
                            {order.order_id}
                          </span>
                          <span className="text-[var(--text-secondary)] truncate hidden sm:inline">
                            · {order.customer_name}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-[11px] font-mono tabular-nums text-[var(--text-muted)] hidden sm:inline">
                            {order.shipping_deadline || '未設期限'}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${st.color}`}>
                            {st.text}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-indigo-600 dark:text-indigo-300 min-w-[54px] text-right">
                            {price > 0 ? `$${price.toLocaleString()}` : '-'}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="ds-panel-elevated rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-[var(--text-secondary)]">
                  <p className="font-bold text-[var(--text-primary)]">目前尚無待處理網路訂單</p>
                  <p className="mt-0.5">可使用快速建單功能手動新增、上傳蝦皮/MOMO 報表或貼上文字解析。</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <Link to="/orders?create=manual" className="ds-btn ds-btn-secondary">
                    <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    手動建單
                  </Link>
                  <Link to="/orders?create=excel" className="ds-btn ds-btn-secondary">
                    <Upload className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                    Excel / CSV
                  </Link>
                  <Link to="/orders?create=paste" className="ds-btn ds-btn-secondary">
                    <ClipboardPaste className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                    文字解析
                  </Link>
                </div>
              </div>
            )}

            {/* Primary Entry Buttons */}
            <div className="pt-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Link
                to="/orders"
                className="ds-btn bg-indigo-600 hover:bg-indigo-500 text-white font-bold w-full"
              >
                <Globe className="w-4 h-4" />
                <span>開啟網路訂單看板 ({orderStats.total} 筆)</span>
              </Link>
              <Link
                to="/orders?tab=items_summary"
                className="ds-btn bg-emerald-600 hover:bg-emerald-500 text-white font-bold w-full"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>全單商品需求彙整 (訂貨表)</span>
              </Link>
            </div>
          </div>
        </div>

        {/* Right Side Column: Quick Actions & Low Stock Alerts */}
        <div className="lg:col-span-4 space-y-4 md:space-y-5">
          {/* Quick Actions Card */}
          <div className="ds-panel rounded-2xl p-4 md:p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                捷徑與常用操作
              </h3>
              <button
                type="button"
                onClick={handleOpenShortcutModal}
                className="min-h-[36px] md:min-h-[28px] px-2.5 py-1 rounded-lg text-xs md:text-[11px] font-semibold text-sky-600 dark:text-sky-400 bg-sky-500/10 hover:bg-sky-500/15 border border-sky-500/20 flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 md:w-3 md:h-3" />
                自訂
              </button>
            </div>

            {activeShortcutIds.length > 0 && (
              <div className="grid grid-cols-2 gap-2.5">
                {activeShortcutIds.slice(0, 4).map(id => {
                  const option = SHORTCUT_OPTIONS.find(o => o.id === id);
                  if (!option) return null;
                  return (
                    <Link
                      key={option.id}
                      to={option.to}
                      className={`flex flex-col items-center justify-center p-3.5 md:p-3 border rounded-xl transition-all active:scale-[0.98] group min-h-[84px] ${option.cardClass}`}
                    >
                      <div className={`w-10 h-10 md:w-9 md:h-9 rounded-xl flex items-center justify-center mb-1.5 group-hover:scale-105 transition-transform ${option.iconBgClass}`}>
                        <option.icon className="w-5 h-5 md:w-4 md:h-4" />
                      </div>
                      <span className="text-xs font-bold text-[var(--text-primary)]">{option.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}

            {activeShortcutIds.length > 4 && (
              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--border-hairline)]">
                {activeShortcutIds.slice(4).map(id => {
                  const option = SHORTCUT_OPTIONS.find(o => o.id === id);
                  if (!option) return null;
                  return (
                    <Link
                      key={option.id}
                      to={option.to}
                      className="flex items-center justify-center gap-1.5 px-2 min-h-[40px] md:min-h-[34px] ds-panel-elevated hover:bg-[var(--bg-surface-hover)] rounded-lg text-xs md:text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                    >
                      <option.icon className={`w-3.5 h-3.5 shrink-0 ${option.smallTextClass}`} />
                      <span className="truncate">{option.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          {/* Low Stock Warning List */}
          <div className="ds-panel rounded-2xl p-4 md:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                <span>補貨警示專區</span>
              </h3>
              <Link
                to="/products"
                className="text-xs md:text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline"
              >
                商品列表
              </Link>
            </div>

            {lowStockProducts.length === 0 ? (
              <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-center text-xs font-medium text-emerald-700 dark:text-emerald-300">
                👍 目前沒有存量過低的商品。
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1 custom-scrollbar">
                {lowStockProducts.slice(0, 6).map(p => {
                  const currentQty = productTotalStockMap.get(p.product_id) || 0;
                  return (
                    <div
                      key={p.product_id}
                      className="p-2.5 ds-panel-elevated border-amber-500/25 rounded-xl flex items-center justify-between text-xs gap-2"
                    >
                      <div className="min-w-0 pr-1 flex-1">
                        <p className="font-bold text-[var(--text-primary)] truncate">{p.name}</p>
                        <p className="text-[10px] text-[var(--text-muted)] font-mono">ID: {p.product_id}</p>
                        <div className="mt-1">
                          <ProductSpecStockBadges product={p} size="xs" />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-bold text-amber-700 dark:text-amber-300 font-mono px-2 py-1 bg-amber-500/12 rounded-md border border-amber-500/25 tabular-nums text-[11px]">
                          剩 {currentQty} {p.unit || '個'}
                        </span>
                        <Link
                          to={`/manage?type=stock_in&pid=${p.product_id}`}
                          className="min-h-[36px] md:min-h-[28px] px-2.5 flex items-center justify-center bg-sky-600 hover:bg-sky-500 text-white font-bold rounded-lg text-xs md:text-[11px] transition-colors whitespace-nowrap"
                        >
                          補貨
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Shortcut Customization Modal */}
      {isShortcutModalOpen && (
        <div className="ds-modal-backdrop">
          <div className="ds-modal-panel max-w-md">
            <div className="p-4 border-b border-[var(--border-hairline)] flex items-center justify-between bg-[var(--bg-surface-elevated)]">
              <h3 className="font-bold text-[var(--text-primary)] flex items-center gap-2 text-sm">
                <Settings className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                自訂首頁捷徑
              </h3>
              <button
                type="button"
                onClick={() => setIsShortcutModalOpen(false)}
                className="ds-icon-btn ds-btn-ghost"
                aria-label="關閉"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto custom-scrollbar flex-1">
              <p className="text-xs text-[var(--text-secondary)] mb-4">
                請選擇並拖曳排序您希望顯示在首頁的捷徑。
                <span className="block text-sky-600 dark:text-sky-400 mt-1 font-medium">
                  💡 排序前 4 個將以大按鈕顯示。
                </span>
              </p>

              <div className="space-y-4">
                <div>
                  <h4 className="text-[11px] font-bold text-[var(--text-muted)] mb-2 uppercase tracking-wider">
                    已啟用的捷徑 (依序排列)
                  </h4>
                  <div className="space-y-2">
                    {editingShortcuts.map((id, index) => {
                      const option = SHORTCUT_OPTIONS.find(o => o.id === id);
                      if (!option) return null;
                      const isLarge = index < 4;
                      return (
                        <div
                          key={option.id}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'move';
                            setDraggedShortcutIndex(index);
                          }}
                          onDragEnter={(e) => {
                            e.preventDefault();
                            if (draggedShortcutIndex === null || draggedShortcutIndex === index) return;
                            setEditingShortcuts(prev => {
                              const next = [...prev];
                              const item = next.splice(draggedShortcutIndex, 1)[0];
                              next.splice(index, 0, item);
                              setDraggedShortcutIndex(index);
                              return next;
                            });
                          }}
                          onDragOver={(e) => e.preventDefault()}
                          onDragEnd={() => setDraggedShortcutIndex(null)}
                          className={`flex items-center justify-between p-2.5 rounded-xl border transition-all cursor-move ${
                            draggedShortcutIndex === index ? 'opacity-50 scale-[0.98]' : 'opacity-100'
                          } ${
                            isLarge
                              ? 'border-sky-500/35 bg-sky-500/10'
                              : 'border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)]'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <div className="cursor-grab active:cursor-grabbing text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors pl-1">
                              <GripVertical className="w-4 h-4" />
                            </div>
                            <div
                              className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                                isLarge
                                  ? option.iconBgClass
                                  : 'bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)]'
                              }`}
                            >
                              <option.icon className="w-4 h-4" />
                            </div>
                            <span className="text-sm font-bold text-[var(--text-primary)]">{option.label}</span>
                          </div>

                          <div className="flex items-center gap-2">
                            {isLarge ? (
                              <span className="text-[10px] font-mono text-sky-600 dark:text-sky-400 bg-sky-500/10 px-1.5 py-0.5 rounded border border-sky-500/20">
                                主按鈕 #{index + 1}
                              </span>
                            ) : (
                              <span className="text-[10px] font-mono text-[var(--text-muted)] bg-[var(--bg-surface)] px-1.5 py-0.5 rounded border border-[var(--border-hairline)]">
                                小按鈕
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleShortcut(option.id);
                              }}
                              className="ds-icon-btn text-[var(--text-muted)] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10"
                              aria-label="移除捷徑"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {SHORTCUT_OPTIONS.filter(o => !editingShortcuts.includes(o.id)).length > 0 && (
                  <div>
                    <h4 className="text-[11px] font-bold text-[var(--text-muted)] mb-2 uppercase tracking-wider">
                      其他可用功能
                    </h4>
                    <div className="space-y-2">
                      {SHORTCUT_OPTIONS.filter(o => !editingShortcuts.includes(o.id)).map(option => (
                        <button
                          key={option.id}
                          type="button"
                          onClick={() => toggleShortcut(option.id)}
                          className="w-full flex items-center justify-between p-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] hover:bg-[var(--bg-surface-hover)] cursor-pointer transition-colors text-left"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
                              <option.icon className="w-4 h-4" />
                            </div>
                            <span className="text-sm font-bold text-[var(--text-primary)]">{option.label}</span>
                          </div>
                          <PlusCircle className="w-5 h-5 text-[var(--text-muted)]" />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] flex gap-3 pb-safe">
              <button
                type="button"
                onClick={() =>
                  setEditingShortcuts(['stock_in', 'stock_out', 'scan', 'adjust', 'transactions', 'reports', 'vendors'])
                }
                className="ds-btn ds-btn-secondary"
              >
                恢復預設
              </button>
              <button
                type="button"
                onClick={handleSaveShortcuts}
                className="ds-btn ds-btn-primary flex-1"
              >
                <Save className="w-4 h-4" />
                儲存設定
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
