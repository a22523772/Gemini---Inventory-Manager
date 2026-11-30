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
  checkItemHealth,
  getOrderPrice,
  getStatusBadgeStyle,
  groupOnlineOrders
} from '../lib/onlineOrderHelpers';

const SHORTCUT_OPTIONS = [
  { id: 'stock_in', label: '快速進貨', icon: ArrowDownToLine, to: '/manage?type=stock_in', colorClass: 'from-sky-500/10 to-sky-600/5 hover:from-sky-500/20 hover:to-sky-600/10 border-sky-500/20', iconBgClass: 'bg-sky-500/20 text-sky-400', smallTextClass: 'text-sky-400' },
  { id: 'stock_out', label: '快速出貨', icon: ArrowUpFromLine, to: '/manage?type=stock_out', colorClass: 'from-amber-500/10 to-amber-600/5 hover:from-amber-500/20 hover:to-amber-600/10 border-amber-500/20', iconBgClass: 'bg-amber-500/20 text-amber-400', smallTextClass: 'text-amber-400' },
  { id: 'scan', label: '智慧掃描', icon: Scan, to: '/scan', colorClass: 'from-indigo-500/10 to-indigo-600/5 hover:from-indigo-500/20 hover:to-indigo-600/10 border-indigo-500/20', iconBgClass: 'bg-indigo-500/20 text-indigo-400', smallTextClass: 'text-indigo-400' },
  { id: 'adjust', label: '盤點校正', icon: RefreshCcw, to: '/manage?type=adjust', colorClass: 'from-purple-500/10 to-purple-600/5 hover:from-purple-500/20 hover:to-purple-600/10 border-purple-500/20', iconBgClass: 'bg-purple-500/20 text-purple-400', smallTextClass: 'text-purple-400' },
  { id: 'purchases', label: '批次採購', icon: ShoppingBag, to: '/purchases', colorClass: 'from-emerald-500/10 to-emerald-600/5 hover:from-emerald-500/20 hover:to-emerald-600/10 border-emerald-500/20', iconBgClass: 'bg-emerald-500/20 text-emerald-400', smallTextClass: 'text-emerald-400' },
  { id: 'products', label: '商品管理', icon: Package, to: '/products', colorClass: 'from-blue-500/10 to-blue-600/5 hover:from-blue-500/20 hover:to-blue-600/10 border-blue-500/20', iconBgClass: 'bg-blue-500/20 text-blue-400', smallTextClass: 'text-blue-400' },
  { id: 'transactions', label: '交易紀錄', icon: FileText, to: '/transactions', colorClass: 'from-slate-500/10 to-slate-600/5 hover:from-slate-500/20 hover:to-slate-600/10 border-slate-500/20', iconBgClass: 'bg-slate-500/20 text-slate-400', smallTextClass: 'text-slate-400' },
  { id: 'reports', label: '洞察報表', icon: BarChart2, to: '/reports', colorClass: 'from-cyan-500/10 to-cyan-600/5 hover:from-cyan-500/20 hover:to-cyan-600/10 border-cyan-500/20', iconBgClass: 'bg-cyan-500/20 text-cyan-400', smallTextClass: 'text-cyan-400' },
  { id: 'vendors', label: '供應商', icon: User, to: '/vendors', colorClass: 'from-teal-500/10 to-teal-600/5 hover:from-teal-500/20 hover:to-teal-600/10 border-teal-500/20', iconBgClass: 'bg-teal-500/20 text-teal-400', smallTextClass: 'text-teal-400' },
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
      if (order.items.some((item: any) => !checkItemHealth(item, products, stock, purchaseOrders, transactions).ok)) {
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
  }, [groupedOrders, products, stock, purchaseOrders, transactions, duplicateOrderIdsSet]);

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

  return (
    <div className="space-y-6">
      {/* Top Banner & Title bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-gradient-to-r from-slate-900/90 via-sky-950/40 to-slate-900/90 border border-white/10 p-4 sm:p-6 rounded-2xl shadow-xl backdrop-blur-md">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black text-white tracking-tight">營運概覽 & 出貨儀表板</h1>
            <span className="text-[10px] font-bold px-2 py-0.5 bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 rounded-md">
              雲端同步
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">智慧掌控實體與網路通路庫存，確保訂單準時出貨。</p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={async () => {
              setIsRefreshingStock(true);
              await refreshStock();
              setIsRefreshingStock(false);
            }}
            disabled={isLoading || isRefreshingStock}
            className="flex items-center gap-2 px-3.5 py-2 bg-sky-500/10 hover:bg-sky-500/20 text-sky-300 border border-sky-500/30 rounded-xl text-xs font-bold transition-all active:scale-95 disabled:opacity-50 cursor-pointer shadow-sm"
            title="僅從雲端試算表更新庫存資料（極速刷新）"
          >
            <RefreshCcw className={`w-4 h-4 text-sky-400 ${(isLoading || isRefreshingStock) ? 'animate-spin' : ''}`} />
            <span>{isRefreshingStock ? '正在整理庫存...' : '重新整理庫存'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 bg-red-950/50 border border-red-500/40 rounded-2xl flex items-start space-x-3 text-red-200 text-xs sm:text-sm shadow-lg animate-in fade-in">
          <AlertTriangle className="w-5 h-5 shrink-0 text-red-400" />
          <div>
            <p className="font-bold">連線或資料提示：</p>
            <p className="text-red-300 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {syncQueue.length > 0 && (
        <div className="p-4 bg-amber-950/40 border border-amber-500/40 rounded-2xl flex items-center justify-between text-amber-200 text-xs sm:text-sm shadow-lg animate-in fade-in">
          <div className="flex items-center space-x-3">
            <RefreshCcw className="w-5 h-5 shrink-0 text-amber-400" />
            <p>您有 <strong className="text-white underline">{syncQueue.length}</strong> 筆離線操作待同步至雲端試算表。</p>
          </div>
          <button
            onClick={() => useStore.getState().syncData()}
            className="px-3 py-1.5 bg-amber-500 text-slate-950 font-black rounded-lg text-xs hover:bg-amber-400 transition-colors cursor-pointer"
          >
            立即同步
          </button>
        </div>
      )}

      {/* Top 4 KPI Metrics Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Link to="/products" className="glass-panel p-3 sm:p-4 rounded-2xl border border-white/10 hover:border-sky-500/40 transition-all group flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <span className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider block">總商品建檔數</span>
            <div className="text-xl sm:text-3xl font-black text-sky-400 mt-1 font-mono tabular-nums">{products.length} <span className="text-xs text-slate-400 font-normal">品項</span></div>
          </div>
          <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-400 group-hover:scale-105 transition-transform shrink-0">
            <Package className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
        </Link>

        <Link to="/products" className="glass-panel p-3 sm:p-4 rounded-2xl border border-white/10 hover:border-emerald-500/40 transition-all group flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <span className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider block">在席總庫存量</span>
            <div className="text-xl sm:text-3xl font-black text-emerald-400 mt-1 font-mono tabular-nums">{totalStock} <span className="text-xs text-slate-400 font-normal">件</span></div>
          </div>
          <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400 group-hover:scale-105 transition-transform shrink-0">
            <CheckCircle className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
        </Link>

        <Link to="/orders" className="glass-panel p-3 sm:p-4 rounded-2xl border border-indigo-500/30 hover:border-indigo-500/60 transition-all group flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <span className="text-[10px] sm:text-xs font-bold text-indigo-300 uppercase tracking-wider block">網路待處理訂單</span>
            <div className="text-xl sm:text-3xl font-black text-indigo-400 mt-1 font-mono tabular-nums">{orderStats.total} <span className="text-xs text-slate-400 font-normal">筆</span></div>
          </div>
          <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 group-hover:scale-105 transition-transform shrink-0">
            <Globe className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
        </Link>

        <Link to="/orders?filter=OVERDUE" className="glass-panel p-3 sm:p-4 rounded-2xl border border-rose-500/30 hover:border-rose-500/60 transition-all group flex items-center justify-between gap-2 min-w-0">
          <div className="min-w-0">
            <span className="text-[10px] sm:text-xs font-bold text-rose-300 uppercase tracking-wider block">逾期出貨警示</span>
            <div className={`text-xl sm:text-3xl font-black mt-1 font-mono tabular-nums ${orderStats.overdue > 0 ? 'text-rose-400' : 'text-slate-400'}`}>
              {orderStats.overdue} <span className="text-xs text-slate-400 font-normal">筆</span>
            </div>
          </div>
          <div className="w-9 h-9 sm:w-12 sm:h-12 rounded-xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-center text-rose-400 group-hover:scale-105 transition-transform shrink-0">
            <Flame className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
        </Link>
      </div>

      {/* Main Grid Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Main Column: Compact Online Orders Summary & Entry */}
        <div className="lg:col-span-8 space-y-4">
          <div className="glass-panel border-indigo-500/30 bg-slate-900/80 rounded-2xl p-5 sm:p-6 space-y-5 shadow-xl relative overflow-hidden">
            {/* Banner Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-white">網路訂單管理看板</h2>
                  <p className="text-xs text-slate-400 mt-0.5">跨平台訂單整合、Excel/明細匯入建單與一鍵扣存出貨</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  onClick={fetchOnlineOrders}
                  disabled={isLoading}
                  className="px-3 py-2 text-xs bg-white/5 hover:bg-white/10 text-indigo-300 border border-indigo-500/30 font-bold rounded-xl flex items-center gap-1.5 transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                  title="重新連線雲端擷取最新訂單"
                >
                  <RefreshCcw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
                  <span>整理訂單</span>
                </button>
                <Link
                  to="/orders?create=manual"
                  className="px-3 py-2 text-xs bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold rounded-xl flex items-center gap-1.5 transition-all active:scale-95 shadow-md shadow-emerald-500/20"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>新增網路訂單</span>
                </Link>
              </div>
            </div>

            {/* 4-Metric Compact Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Link
                to="/orders"
                className="bg-black/30 border border-white/10 hover:border-indigo-500/40 rounded-xl p-3 transition-all"
              >
                <span className="text-[11px] text-slate-400 font-medium block">待處理訂單</span>
                <span className="text-xl font-black text-indigo-400 font-mono tabular-nums mt-1 block">
                  {orderStats.total} <span className="text-xs font-normal text-slate-500">筆</span>
                </span>
              </Link>

              <Link
                to="/orders?filter=OVERDUE"
                className="bg-black/30 border border-white/10 hover:border-rose-500/40 rounded-xl p-3 transition-all"
              >
                <span className="text-[11px] text-slate-400 font-medium block">逾期警示</span>
                <span className={`text-xl font-black font-mono tabular-nums mt-1 block ${orderStats.overdue > 0 ? 'text-rose-400' : 'text-slate-400'}`}>
                  {orderStats.overdue} <span className="text-xs font-normal text-slate-500">筆</span>
                </span>
              </Link>

              <Link
                to="/orders?filter=DUE_SOON"
                className="bg-black/30 border border-white/10 hover:border-amber-500/40 rounded-xl p-3 transition-all"
              >
                <span className="text-[11px] text-slate-400 font-medium block">即將到期</span>
                <span className={`text-xl font-black font-mono tabular-nums mt-1 block ${orderStats.dueSoon > 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                  {orderStats.dueSoon} <span className="text-xs font-normal text-slate-500">筆</span>
                </span>
              </Link>

              <Link
                to={orderStats.invalidSku > 0 ? '/orders?filter=INVALID_PRODUCT_ID' : orderStats.duplicateCount > 0 ? '/orders?filter=DUPLICATE' : '/orders?filter=SHORTFALL'}
                className="bg-black/30 border border-white/10 hover:border-amber-500/40 rounded-xl p-3 transition-all"
              >
                <span className="text-[11px] text-slate-400 font-medium block">
                  {orderStats.anomalyCount > 0 ? '重複 / 品號異常' : '缺貨需補貨'}
                </span>
                <span className={`text-xl font-black font-mono tabular-nums mt-1 block ${
                  orderStats.anomalyCount > 0 || orderStats.shortfall > 0 ? 'text-amber-400' : 'text-emerald-400'
                }`}>
                  {orderStats.anomalyCount > 0 ? orderStats.anomalyCount : orderStats.shortfall}{' '}
                  <span className="text-xs font-normal text-slate-500">筆</span>
                </span>
              </Link>
            </div>

            {/* Compact Urgent Orders Preview List or Quick Create Empty State */}
            {urgentOrdersPreview.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="font-bold flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    優先出貨預覽（前 {urgentOrdersPreview.length} 筆）
                  </span>
                  <Link to="/orders" className="text-indigo-400 hover:text-indigo-300 font-bold flex items-center gap-1">
                    查看全部 <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                <div className="divide-y divide-white/5 border border-white/10 rounded-xl bg-black/25 overflow-hidden">
                  {urgentOrdersPreview.map(order => {
                    const st = getStatusBadgeStyle(order.order_status);
                    const price = getOrderPrice(order);
                    return (
                      <Link
                        key={order.order_id}
                        to="/orders"
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-white/5 transition-colors text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span className="px-1.5 py-0.5 rounded bg-white/5 border border-white/10 text-[10px] font-bold text-slate-300 shrink-0">
                            {order.platform}
                          </span>
                          <span className="font-mono font-bold text-white truncate">{order.order_id}</span>
                          <span className="text-slate-400 truncate hidden sm:inline">· {order.customer_name}</span>
                        </div>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-[11px] font-mono tabular-nums text-slate-400 hidden sm:inline">
                            {order.shipping_deadline || '未設期限'}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${st.color}`}>
                            {st.text}
                          </span>
                          <span className="font-mono font-bold tabular-nums text-indigo-300 min-w-[54px] text-right">
                            {price > 0 ? `$${price.toLocaleString()}` : '-'}
                          </span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="bg-black/25 border border-white/10 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-slate-400">
                  <p className="font-bold text-slate-200">目前尚無待處理網路訂單</p>
                  <p className="mt-0.5">可使用下方快速建單功能手動新增、上傳蝦皮/MOMO 報表或貼上文字解析。</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                  <Link
                    to="/orders?create=manual"
                    className="px-2.5 py-1.5 text-xs font-bold bg-white/5 hover:bg-white/10 text-white border border-white/10 rounded-lg flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5 text-emerald-400" />
                    手動建單
                  </Link>
                  <Link
                    to="/orders?create=excel"
                    className="px-2.5 py-1.5 text-xs font-bold bg-white/5 hover:bg-white/10 text-white border border-white/10 rounded-lg flex items-center gap-1"
                  >
                    <Upload className="w-3.5 h-3.5 text-indigo-400" />
                    Excel / CSV
                  </Link>
                  <Link
                    to="/orders?create=paste"
                    className="px-2.5 py-1.5 text-xs font-bold bg-white/5 hover:bg-white/10 text-white border border-white/10 rounded-lg flex items-center gap-1"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5 text-sky-400" />
                    文字解析
                  </Link>
                </div>
              </div>
            )}

            {/* Primary Entry Buttons */}
            <div className="pt-1 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <Link
                to="/orders"
                className="py-3 px-4 bg-gradient-to-r from-indigo-500 to-indigo-600 hover:from-indigo-400 hover:to-indigo-500 text-slate-950 font-black rounded-xl text-xs sm:text-sm transition-all shadow-lg shadow-indigo-500/20 flex items-center justify-center gap-2 active:scale-[0.99]"
              >
                <Globe className="w-4 h-4" />
                <span>開啟網路訂單看板 ({orderStats.total} 筆)</span>
              </Link>
              <Link
                to="/orders?tab=items_summary"
                className="py-3 px-4 bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black rounded-xl text-xs sm:text-sm transition-all shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2 active:scale-[0.99]"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>全單商品需求彙整 (訂貨表)</span>
              </Link>
            </div>
          </div>
        </div>

        {/* Right Side Column: Quick Actions & Low Stock Alerts */}
        <div className="lg:col-span-4 space-y-6">
          {/* Quick Actions Card */}
          <div className="glass-panel border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
              <span>捷徑與常用操作</span>
              <button
                onClick={handleOpenShortcutModal}
                className="text-[10px] text-sky-400 hover:text-sky-300 flex items-center gap-1 bg-sky-500/10 px-2 py-1 rounded transition-colors cursor-pointer"
              >
                <Settings className="w-3 h-3" />
                自訂
              </button>
            </h3>

            {activeShortcutIds.length > 0 && (
              <div className="grid grid-cols-2 gap-3">
                {activeShortcutIds.slice(0, 4).map(id => {
                  const option = SHORTCUT_OPTIONS.find(o => o.id === id);
                  if (!option) return null;
                  return (
                    <Link
                      key={option.id}
                      to={option.to}
                      className={`flex flex-col items-center justify-center p-3.5 bg-gradient-to-br ${option.colorClass} border rounded-xl transition-all active:scale-95 group`}
                    >
                      <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-2 group-hover:scale-110 transition-transform ${option.iconBgClass}`}>
                        <option.icon className="w-5 h-5" />
                      </div>
                      <span className="text-xs font-bold text-white">{option.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}

            {activeShortcutIds.length > 4 && (
              <div className="grid grid-cols-3 gap-2 pt-1 border-t border-white/5">
                {activeShortcutIds.slice(4).map(id => {
                  const option = SHORTCUT_OPTIONS.find(o => o.id === id);
                  if (!option) return null;
                  return (
                    <Link key={option.id} to={option.to} className="flex items-center gap-1.5 p-2.5 bg-white/5 hover:bg-white/10 border border-white/5 rounded-xl text-[11px] font-medium text-slate-300 justify-center">
                      <option.icon className={`w-3.5 h-3.5 shrink-0 ${option.smallTextClass}`} />
                      <span className="truncate">{option.label}</span>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>

          {/* Low Stock Warning List */}
          <div className="glass-panel border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                <span>補貨警示專區</span>
              </h3>
              <Link to="/products" className="text-[10px] text-slate-400 hover:text-white underline">
                商品列表
              </Link>
            </div>

            {lowStockProducts.length === 0 ? (
              <div className="p-4 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-center text-xs text-emerald-300">
                👍 太棒了！目前沒有存量過低的商品。
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1 custom-scrollbar">
                {lowStockProducts.slice(0, 6).map(p => {
                  const currentQty = productTotalStockMap.get(p.product_id) || 0;
                  return (
                    <div key={p.product_id} className="p-2.5 bg-black/30 border border-amber-500/20 rounded-xl flex items-center justify-between text-xs gap-2">
                      <div className="min-w-0 pr-2 flex-1">
                        <p className="font-bold text-white truncate">{p.name}</p>
                        <p className="text-[10px] text-slate-400 font-mono">ID: {p.product_id}</p>
                        <div className="mt-1">
                          <ProductSpecStockBadges product={p} size="xs" />
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-black text-amber-400 font-mono px-2 py-0.5 bg-amber-500/10 rounded border border-amber-500/30 tabular-nums">
                          剩 {currentQty} {p.unit || '個'}
                        </span>
                        <Link
                          to={`/manage?type=stock_in&pid=${p.product_id}`}
                          className="px-2 py-1 bg-sky-500 text-slate-950 font-extrabold rounded text-[10px] hover:bg-sky-400"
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
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
          <div className="bg-[#0f172a] w-full max-w-md rounded-2xl border border-white/10 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="p-4 border-b border-white/10 flex items-center justify-between bg-white/5">
              <h3 className="font-bold text-white flex items-center gap-2 text-sm">
                <Settings className="w-4 h-4 text-sky-400" />
                自訂首頁捷徑
              </h3>
              <button onClick={() => setIsShortcutModalOpen(false)} className="text-slate-400 hover:text-white transition-colors cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto custom-scrollbar flex-1">
              <p className="text-[11px] text-slate-400 mb-4">
                請選擇並排序您希望顯示在首頁的捷徑。
                <br />
                <span className="text-sky-400">💡 提示：</span> 排序前 4 個將以大按鈕顯示。
              </p>

              <div className="space-y-4">
                {/* Selected */}
                <div>
                  <h4 className="text-[11px] font-bold text-slate-500 mb-2 uppercase tracking-wider">已啟用的捷徑 (依序排列)</h4>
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
                            isLarge ? 'border-sky-500/40 bg-sky-500/10' : 'border-white/10 bg-white/5'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <div className="cursor-grab active:cursor-grabbing text-slate-500 hover:text-slate-300 transition-colors pl-1">
                              <GripVertical className="w-4 h-4" />
                            </div>
                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isLarge ? option.iconBgClass : 'bg-white/10 text-slate-400'}`}>
                              <option.icon className="w-4 h-4" />
                            </div>
                            <span className={`text-sm font-bold ${isLarge ? 'text-white' : 'text-slate-300'}`}>{option.label}</span>
                          </div>

                          <div className="flex items-center gap-2">
                            {isLarge ? (
                              <span className="text-[10px] font-mono text-sky-400 bg-sky-500/10 px-1.5 py-0.5 rounded border border-sky-500/20 mr-1">
                                主按鈕 #{index + 1}
                              </span>
                            ) : (
                              <span className="text-[10px] font-mono text-slate-400 bg-white/5 px-1.5 py-0.5 rounded border border-white/10 mr-1">
                                小按鈕
                              </span>
                            )}
                            <button
                              onClick={(e) => { e.stopPropagation(); toggleShortcut(option.id); }}
                              className="p-1.5 rounded-lg hover:bg-red-500/20 text-slate-400 hover:text-red-400 transition-colors cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Unselected */}
                {SHORTCUT_OPTIONS.filter(o => !editingShortcuts.includes(o.id)).length > 0 && (
                  <div>
                    <h4 className="text-[11px] font-bold text-slate-500 mb-2 uppercase tracking-wider">其他可用功能</h4>
                    <div className="space-y-2">
                      {SHORTCUT_OPTIONS.filter(o => !editingShortcuts.includes(o.id)).map(option => (
                        <div
                          key={option.id}
                          className="flex items-center justify-between p-2.5 rounded-xl border border-white/5 bg-white/5 hover:bg-white/10 cursor-pointer transition-colors"
                          onClick={(e) => {
                            e.preventDefault();
                            toggleShortcut(option.id);
                          }}
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-white/10 text-slate-400">
                              <option.icon className="w-4 h-4" />
                            </div>
                            <span className="text-sm font-bold text-slate-300">{option.label}</span>
                          </div>
                          <div className="pr-2">
                            <PlusCircle className="w-5 h-5 text-slate-500" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
            <div className="p-4 border-t border-white/10 bg-slate-900/80 flex gap-3">
              <button
                onClick={() => setEditingShortcuts(['stock_in', 'stock_out', 'scan', 'adjust', 'transactions', 'reports', 'vendors'])}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-300 bg-white/5 hover:bg-white/10 border border-white/10 transition-colors cursor-pointer"
              >
                恢復預設
              </button>
              <button
                onClick={handleSaveShortcuts}
                className="flex-1 py-2 rounded-xl text-sm font-bold text-slate-900 bg-sky-400 hover:bg-sky-300 transition-colors flex justify-center items-center gap-2 active:scale-95 cursor-pointer"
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
