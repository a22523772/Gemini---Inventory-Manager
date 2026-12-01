import React, { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useStore, createOnOrderLookup, getProductStatusInfo } from '../store/useStore';
import { Stock } from '../lib/db';
import {
  Search,
  Copy,
  Check,
  PlusCircle,
  AlertTriangle,
  TrendingUp,
  PauseCircle,
  PlayCircle,
  Truck,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { subDays } from 'date-fns';
import { computeProductSpecBreakdown } from './ProductSpecStockBadges';
import SearchableFilterSelect, { matchesSearchableFilter } from './SearchableFilterSelect';

export default function ReplenishmentOverview() {
  const { products, stock, transactions, vendors, purchaseOrders, toggleDiscontinued, showToast } = useStore();
  const [searchTerm, setSearchTerm] = useState('');
  const [filterVendor, setFilterVendor] = useState('');
  const [hideDiscontinued, setHideDiscontinued] = useState(false);
  const [onlyNeedReplenish, setOnlyNeedReplenish] = useState(false);
  const [copied, setCopied] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(30);

  const vendorMap = useMemo(() => {
    const map = new Map<string, string>();
    vendors.forEach(v => map.set(v.vendor_id, v.vendor_name || v.name || v.vendor_id));
    return map;
  }, [vendors]);

  const vendorList = useMemo(() => {
    const map = new Map<string, string>();
    vendors.forEach(v => {
      if (v.vendor_id) map.set(v.vendor_id, v.vendor_name || v.name || v.vendor_id);
    });
    products.forEach(p => {
      if (p.vendor_id && !map.has(p.vendor_id)) {
        map.set(p.vendor_id, vendorMap.get(p.vendor_id) || p.vendor_id);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'zh-HK'));
  }, [vendors, products, vendorMap]);

  const stockByPidMap = useMemo(() => {
    const map = new Map<string, { total: number; entries: Stock[] }>();
    stock.forEach(s => {
      const pid = String(s.product_id || '').trim().toLowerCase();
      if (!pid) return;
      let entry = map.get(pid);
      if (!entry) {
        entry = { total: 0, entries: [] };
        map.set(pid, entry);
      }
      entry.total += Number(s.quantity) || 0;
      entry.entries.push(s);
    });
    return map;
  }, [stock]);

  const onOrderLookup = useMemo(
    () => createOnOrderLookup(purchaseOrders, transactions),
    [purchaseOrders, transactions]
  );

  const salesStats = useMemo(() => {
    const thirtyDaysAgo = subDays(new Date(), 30).getTime();
    const sixtyDaysAgo = subDays(new Date(), 60).getTime();

    const stats = new Map<string, {
      totalSold: number;
      sold30d: number;
      sold60d: number;
      txCount: number;
      lastSoldDate?: string;
    }>();

    transactions.forEach(t => {
      const isOutbound = t.type === 'stock_out' || (t.type && t.type.startsWith('stock_out ')) || t.online_order_id || (t.platform && t.platform.trim() !== '');
      if (!isOutbound && t.type !== 'adjust') return;
      if (t.type === 'stock_in') return;

      const pid = String(t.product_id || '').trim().toLowerCase();
      if (!pid) return;

      const qty = Math.abs(Number(t.quantity) || 0);
      const stat = stats.get(pid) || { totalSold: 0, sold30d: 0, sold60d: 0, txCount: 0 };

      stat.totalSold += qty;
      stat.txCount += 1;

      if (t.date) {
        let dStr = String(t.date);
        if (!dStr.includes('T')) dStr = dStr.replace(/-/g, '/');
        const tTime = new Date(dStr).getTime();
        if (!isNaN(tTime)) {
          if (tTime >= thirtyDaysAgo) {
            stat.sold30d += qty;
          }
          if (tTime >= sixtyDaysAgo) {
            stat.sold60d += qty;
          }
        }
      }

      stats.set(pid, stat);
    });

    return stats;
  }, [transactions]);

  const rankedItems = useMemo(() => {
    const activeProducts = products.filter(p => !p.is_out_of_stock && !p.is_discontinued && p.status !== '暫時缺貨' && p.status !== '暫時停產' && p.status !== 'out_of_stock' && p.status !== 'discontinued');

    const items = activeProducts.map(p => {
      const cleanPid = String(p.product_id || '').trim().toLowerCase();
      const stockData = stockByPidMap.get(cleanPid) || { total: 0, entries: [] };
      const currentStock = stockData.total;
      const stat = salesStats.get(cleanPid) || { totalSold: 0, sold30d: 0, sold60d: 0, txCount: 0 };
      const statusInfo = getProductStatusInfo(p);

      const rawMin = p.min_stock;
      const alertThreshold = (typeof rawMin === 'number' && !isNaN(rawMin))
        ? rawMin
        : (rawMin !== undefined && rawMin !== null && (rawMin as any) !== '' && !isNaN(Number(rawMin)))
          ? Number(rawMin)
          : 5;

      const isOutOfStock = currentStock <= 0;
      const isLowStock = currentStock <= alertThreshold;

      let score = 0;
      if (isOutOfStock) {
        score = 10000 + (stat.sold30d * 50) + (stat.totalSold * 10) + (stat.txCount * 5);
      } else if (isLowStock) {
        const gap = alertThreshold - currentStock;
        score = 5000 + (gap * 100) + (stat.sold30d * 30) + (stat.totalSold * 5);
      } else {
        score = (stat.sold30d * 10) + stat.totalSold - (currentStock * 0.5);
      }

      const rankScore = score;

      let urgencyLevel: 'critical' | 'warning' | 'normal' = 'normal';
      if (isOutOfStock && (stat.totalSold > 0 || stat.sold30d > 0)) {
        urgencyLevel = 'critical';
      } else if (isLowStock) {
        urgencyLevel = 'warning';
      }

      const rawBreakdown = computeProductSpecBreakdown(p, stockData.entries);
      const isDefaultSingleSpec =
        rawBreakdown.length === 1 &&
        ['單一規格', '單一', '預設', '', 'default', 'single'].includes((rawBreakdown[0].spec || '').trim().toLowerCase());

      const specDetails = rawBreakdown.map(sb => {
        const targetSpec = isDefaultSingleSpec
          ? (p.specification || '')
          : sb.spec === '其他/未歸類'
            ? '__UNSPECIFIED__'
            : sb.spec;
        const specOnOrder = onOrderLookup.getQty(p.product_id, targetSpec);
        return {
          spec: sb.spec,
          quantity: sb.quantity,
          onOrderQty: specOnOrder,
          isOutOfStock: sb.isOutOfStock
        };
      });

      const onOrderQty = onOrderLookup.getQty(p.product_id);

      return {
        product: p,
        currentStock,
        onOrderQty,
        specDetails,
        isDefaultSingleSpec,
        isDiscontinued: statusInfo.isDiscontinued,
        costPrice: Number(p.cost_price) || 0,
        sold30d: stat.sold30d,
        totalSold: stat.totalSold,
        txCount: stat.txCount,
        alertThreshold,
        isOutOfStock,
        isLowStock,
        urgencyLevel,
        score,
        rankScore
      };
    });

    return items.sort((a, b) => b.rankScore - a.rankScore);
  }, [products, stockByPidMap, salesStats, onOrderLookup]);

  const filteredItems = useMemo(() => {
    return rankedItems.filter(item => {
      const p = item.product;

      if (searchTerm) {
        const q = searchTerm.toLowerCase();
        const matches =
          p.name.toLowerCase().includes(q) ||
          (p.specification && p.specification.toLowerCase().includes(q)) ||
          p.product_id.toLowerCase().includes(q) ||
          (p.barcode && String(p.barcode).toLowerCase().includes(q));
        if (!matches) return false;
      }

      if (!matchesSearchableFilter(filterVendor, p.vendor_id, vendorMap.get(p.vendor_id) || p.vendor_id)) return false;

      if (hideDiscontinued && item.isDiscontinued) return false;

      const hasSpecOutOfStock = item.specDetails.some(sd => sd.quantity <= 0);
      if (onlyNeedReplenish && !item.isOutOfStock && !item.isLowStock && !hasSpecOutOfStock && item.sold30d === 0) return false;

      return true;
    });
  }, [rankedItems, searchTerm, filterVendor, hideDiscontinued, onlyNeedReplenish, vendorMap]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterVendor, hideDiscontinued, onlyNeedReplenish, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  const handleCopyList = () => {
    if (filteredItems.length === 0) {
      showToast('⚠️ 目前清單無商品可複製');
      return;
    }

    const lines = [
      ['建議排名', '商品名稱', '規格', '目前庫存 (含各規格明細)', '在途採購量', '進價', '供應商', '30天銷量', '備註'].join('\t')
    ];

    filteredItems.forEach((item, idx) => {
      const p = item.product;
      const vendorName = vendorMap.get(p.vendor_id) || p.vendor_id || '未指定';
      const statusNote = item.isOutOfStock
        ? '【缺貨急需補貨】'
        : item.isLowStock
          ? '【低於警示量】'
          : '正常';

      const specSummary = !item.isDefaultSingleSpec && item.specDetails.length > 0
        ? ` (${item.specDetails.map(sd => `${sd.spec}:現存${sd.quantity}${sd.onOrderQty > 0 ? `/在途+${sd.onOrderQty}` : ''}`).join(', ')})`
        : '';

      lines.push([
        `#${idx + 1}`,
        p.name,
        p.specification || '無',
        `${item.currentStock} ${p.unit || ''}${specSummary}`,
        `${item.onOrderQty || 0} ${p.unit || ''}`,
        `$${item.costPrice}`,
        vendorName,
        `${item.sold30d}`,
        statusNote
      ].join('\t'));
    });

    const textToCopy = lines.join('\n');
    navigator.clipboard.writeText(textToCopy).then(() => {
      setCopied(true);
      showToast(`📋 已複製 ${filteredItems.length} 筆補貨商品清單（可直接貼入試算表或通訊軟體）！`);
      setTimeout(() => setCopied(false), 2500);
    }).catch(() => {
      showToast('❌ 複製失敗，請手動選取');
    });
  };

  return (
    <div className="space-y-3">
      {/* Control Bar */}
      <div className="p-3 sm:p-4 ds-panel rounded-2xl space-y-3">
        <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] flex items-center gap-2 flex-wrap">
              <TrendingUp className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>補貨概覽與建議排名</span>
              <span className="text-xs font-normal text-[var(--text-muted)] font-mono tabular-nums">
                · 共 {filteredItems.length} 項
              </span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              依據歷史與近 30 天出貨交易紀錄計算補貨急迫度，展開顯示各規格現存與在途採購量。
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyList}
              className="ds-btn bg-emerald-600 hover:bg-emerald-500 text-white w-full sm:w-auto"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copied ? '已複製！' : '複製補貨清單'}</span>
            </button>
          </div>
        </div>

        {/* Search and Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 gap-2">
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="搜尋商品名稱、規格或條碼..."
              className="ds-input !pl-9"
            />
          </div>

          <SearchableFilterSelect
            options={vendorList.map(v => ({
              value: v.id,
              label: v.name,
              hint: v.name !== v.id ? v.id : undefined,
            }))}
            value={filterVendor}
            onChange={setFilterVendor}
            allValue=""
            allLabel="所有供應商 (補貨對象)"
            placeholder="所有供應商（可輸入搜尋）"
            accentColor="emerald"
            className="w-full"
          />

          <div className="flex items-center gap-2">
            <label className="flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3 bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] rounded-xl md:rounded-lg text-xs text-[var(--text-secondary)] cursor-pointer hover:bg-[var(--bg-surface-hover)] transition-all flex-1 select-none">
              <input
                type="checkbox"
                checked={hideDiscontinued}
                onChange={(e) => setHideDiscontinued(e.target.checked)}
                className="w-4 h-4 rounded accent-emerald-600"
              />
              <span className="truncate">隱藏停產</span>
            </label>

            <label className="flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3 bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] rounded-xl md:rounded-lg text-xs text-[var(--text-secondary)] cursor-pointer hover:bg-[var(--bg-surface-hover)] transition-all flex-1 select-none">
              <input
                type="checkbox"
                checked={onlyNeedReplenish}
                onChange={(e) => setOnlyNeedReplenish(e.target.checked)}
                className="w-4 h-4 rounded accent-emerald-600"
              />
              <span className="truncate">僅需補貨</span>
            </label>
          </div>
        </div>
      </div>

      {/* Content Area */}
      <div className="space-y-3 pb-24 md:pb-6">
        {filteredItems.length === 0 ? (
          <div className="ds-panel rounded-2xl flex flex-col items-center justify-center py-16 text-[var(--text-muted)]">
            <AlertTriangle className="w-10 h-10 mb-2 opacity-50 text-amber-600 dark:text-amber-400" />
            <p className="text-sm font-medium">沒有符合條件的補貨商品</p>
          </div>
        ) : (
          <>
            {/* Mobile Card List (< md) */}
            <div className="md:hidden space-y-3">
              {paginatedItems.map((item, index) => {
                const p = item.product;
                const rank = (safePage - 1) * pageSize + index + 1;
                const isTop3 = rank <= 3;
                const isTop10 = rank <= 10;

                return (
                  <div
                    key={p.product_id}
                    className={`ds-panel rounded-2xl p-3.5 space-y-3 ${
                      item.isDiscontinued
                        ? 'border-amber-500/35'
                        : item.isOutOfStock
                          ? 'border-rose-500/40'
                          : item.isLowStock
                            ? 'border-amber-500/35'
                            : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold font-mono shrink-0 mt-0.5 ${
                          isTop3
                            ? 'bg-amber-400 text-slate-950'
                            : isTop10
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30'
                              : 'bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] border border-[var(--border-hairline)]'
                        }`}>
                          {rank}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-[var(--text-primary)] text-sm break-words leading-snug">
                            {p.name}
                          </div>
                          <div className="text-xs font-mono text-[var(--text-muted)] mt-0.5 break-all">
                            {p.barcode ? `條碼: ${p.barcode}` : `ID: ${p.product_id}`}
                            {p.vendor_id && ` · 廠商: ${vendorMap.get(p.vendor_id) || p.vendor_id}`}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0">
                        {item.isDiscontinued ? (
                          <span className="inline-flex items-center px-2 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/35 rounded-md text-xs font-bold">
                            暫時停產
                          </span>
                        ) : item.isOutOfStock ? (
                          <span className="inline-flex items-center px-2 py-0.5 bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/35 rounded-md text-xs font-bold">
                            缺貨
                          </span>
                        ) : item.isLowStock ? (
                          <span className="inline-flex items-center px-2 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/35 rounded-md text-xs font-bold">
                            庫存偏低
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 rounded-md text-xs font-bold">
                            正常供應
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="ds-panel-elevated rounded-xl p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs flex-wrap">
                        <div className="flex items-center gap-2">
                          <span className="text-[var(--text-muted)]">總庫存:</span>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg font-bold font-mono tabular-nums border ${
                            item.isOutOfStock
                              ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/35'
                              : item.isLowStock
                                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/35'
                                : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                          }`}>
                            {item.currentStock} {p.unit || '個'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 font-mono tabular-nums">
                          <span className="text-[var(--text-muted)]">總在途:</span>
                          {(item.onOrderQty || 0) > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/35 rounded-md font-bold">
                              <Truck className="w-3 h-3" />
                              +{item.onOrderQty}
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">0</span>
                          )}
                        </div>
                      </div>

                      {!item.isDefaultSingleSpec && item.specDetails.length > 0 && (
                        <div className="pt-2 border-t border-[var(--border-hairline)] space-y-1.5">
                          <span className="text-[11px] font-bold text-[var(--text-muted)] block">
                            各規格個別庫存與在途：
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {item.specDetails.map((sd, sIdx) => (
                              <div
                                key={`${sd.spec}_${sIdx}`}
                                className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border text-xs ${
                                  sd.quantity <= 0
                                    ? 'bg-rose-500/8 border-rose-500/30'
                                    : sd.quantity <= item.alertThreshold
                                      ? 'bg-amber-500/8 border-amber-500/30'
                                      : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
                                }`}
                              >
                                <span className="font-bold text-[var(--text-primary)] break-all">{sd.spec}</span>
                                <span className={`font-mono tabular-nums font-bold ${
                                  sd.quantity <= 0 ? 'text-rose-700 dark:text-rose-300' : sd.quantity <= item.alertThreshold ? 'text-amber-700 dark:text-amber-300' : 'text-sky-700 dark:text-sky-300'
                                }`}>
                                  現存 {sd.quantity}
                                </span>
                                <span className="text-[var(--text-muted)]">/</span>
                                <span className={`font-mono tabular-nums font-bold ${
                                  sd.onOrderQty > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-[var(--text-muted)]'
                                }`}>
                                  在途 {sd.onOrderQty > 0 ? `+${sd.onOrderQty}` : '0'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                      <div className="flex items-center gap-3 font-mono tabular-nums flex-wrap">
                        <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                          {item.costPrice > 0 ? `進價 $${item.costPrice}` : '未設進價'}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          30天: <strong className="text-sky-700 dark:text-sky-400">{item.sold30d}</strong> / 總: <strong className="text-[var(--text-primary)]">{item.totalSold}</strong>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <Link
                          to={`/manage?type=stock_in&pid=${p.product_id}`}
                          className="ds-btn ds-btn-secondary text-sky-700 dark:text-sky-300"
                        >
                          <PlusCircle className="w-3.5 h-3.5" />
                          <span>進貨</span>
                        </Link>
                        <button
                          type="button"
                          onClick={() => toggleDiscontinued(p.product_id)}
                          className={`ds-icon-btn border ${
                            item.isDiscontinued
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              : 'ds-btn-secondary hover:text-amber-600 dark:hover:text-amber-300'
                          }`}
                          title={item.isDiscontinued ? '恢復正常供應' : '標記為暫時停產'}
                        >
                          {item.isDiscontinued ? (
                            <PlayCircle className="w-4 h-4" />
                          ) : (
                            <PauseCircle className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Data Table (>= md) */}
            <div className="hidden md:block ds-panel rounded-2xl overflow-x-auto custom-scrollbar">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)] font-bold text-[11px]">
                    <th className="py-3 px-4 w-20 text-center whitespace-nowrap">建議排名</th>
                    <th className="py-3 px-4 min-w-[200px]">商品名稱</th>
                    <th className="py-3 px-4 whitespace-nowrap">規格</th>
                    <th className="py-3 px-4 whitespace-nowrap">目前庫存 &amp; 各規格數量</th>
                    <th className="py-3 px-4 text-center whitespace-nowrap">總在途採購</th>
                    <th className="py-3 px-4 text-right whitespace-nowrap">進價 (成本)</th>
                    <th className="py-3 px-4 text-center whitespace-nowrap">狀態</th>
                    <th className="py-3 px-4 text-center whitespace-nowrap">近30天銷量 / 總銷量</th>
                    <th className="py-3 px-4 text-center whitespace-nowrap">快速操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] font-medium">
                  {paginatedItems.map((item, index) => {
                    const p = item.product;
                    const rank = (safePage - 1) * pageSize + index + 1;
                      const isTop3 = rank <= 3;
                      const isTop10 = rank <= 10;

                      return (
                        <tr
                          key={p.product_id}
                          className={`hover:bg-[var(--bg-surface-hover)] transition-colors ${
                            item.isDiscontinued
                              ? 'bg-amber-500/[0.04]'
                              : item.isOutOfStock
                                ? 'bg-rose-500/[0.04]'
                                : item.isLowStock
                                  ? 'bg-amber-500/[0.03]'
                                  : ''
                          }`}
                        >
                          <td className="py-3 px-4 text-center align-top">
                            <div className="flex items-center justify-center pt-0.5">
                              <span className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold font-mono tabular-nums ${
                                isTop3
                                  ? 'bg-amber-400 text-slate-950'
                                  : isTop10
                                    ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30'
                                    : 'bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] border border-[var(--border-hairline)]'
                              }`}>
                                {rank}
                              </span>
                            </div>
                          </td>

                          <td className="py-3 px-4 align-top">
                            <div className="font-bold text-[var(--text-primary)] text-sm flex items-center gap-1.5 flex-wrap">
                              <span>{p.name}</span>
                              {p.brand && (
                                <span className="text-[11px] font-normal px-1.5 py-0.5 bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] rounded text-[var(--text-secondary)]">
                                  {p.brand}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                              {p.barcode ? `條碼: ${p.barcode}` : `ID: ${p.product_id}`}
                              {p.vendor_id && ` · 廠商: ${vendorMap.get(p.vendor_id) || p.vendor_id}`}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-[var(--text-secondary)] align-top">
                            {p.specification ? (
                              <span className="inline-block px-2 py-0.5 bg-[var(--bg-surface-elevated)] rounded-md text-xs font-mono text-sky-700 dark:text-sky-300 border border-[var(--border-hairline)]">
                                {p.specification}
                              </span>
                            ) : (
                              <span className="text-[var(--text-muted)]">-</span>
                            )}
                          </td>

                          <td className="py-3 px-4 align-top whitespace-nowrap">
                            <div className="flex flex-col items-start gap-1.5">
                              <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg font-bold font-mono tabular-nums text-xs border shrink-0 whitespace-nowrap ${
                                item.isOutOfStock
                                  ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/35'
                                  : item.isLowStock
                                    ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/35'
                                    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                              }`}>
                                {item.isDefaultSingleSpec ? '' : '總計 '}
                                {item.currentStock} {p.unit || '個'}
                              </span>

                              {!item.isDefaultSingleSpec && item.specDetails.length > 0 && (
                                <div className="flex flex-col items-start gap-1">
                                  {item.specDetails.map((sd, sIdx) => (
                                    <span
                                      key={`${sd.spec}_${sIdx}`}
                                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] whitespace-nowrap ${
                                        sd.quantity <= 0
                                          ? 'bg-rose-500/8 border-rose-500/30'
                                          : sd.quantity <= item.alertThreshold
                                            ? 'bg-amber-500/8 border-amber-500/30'
                                            : 'bg-[var(--bg-surface-elevated)] border-[var(--border-hairline)]'
                                      }`}
                                      title={`${sd.spec}｜現存 ${sd.quantity} / 在途採購 ${sd.onOrderQty}`}
                                    >
                                      <span className="font-semibold text-[var(--text-primary)]">{sd.spec}</span>
                                      <span className="text-[var(--text-muted)]">:</span>
                                      <span className={`font-mono tabular-nums font-bold ${
                                        sd.quantity <= 0 ? 'text-rose-700 dark:text-rose-300' : sd.quantity <= item.alertThreshold ? 'text-amber-700 dark:text-amber-300' : 'text-sky-700 dark:text-sky-300'
                                      }`}>
                                        現存 {sd.quantity}
                                      </span>
                                      {sd.onOrderQty > 0 ? (
                                        <span className="font-mono tabular-nums font-bold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-1 rounded">
                                          在途 +{sd.onOrderQty}
                                        </span>
                                      ) : (
                                        <span className="font-mono tabular-nums text-[var(--text-muted)] text-[10px]">
                                          在途 0
                                        </span>
                                      )}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </td>

                          <td className="py-3 px-4 text-center align-top whitespace-nowrap">
                            {(item.onOrderQty || 0) > 0 ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/35 rounded-md font-mono tabular-nums text-xs font-bold whitespace-nowrap">
                                <Truck className="w-3 h-3 shrink-0" />
                                <span>{item.onOrderQty} {p.unit || '個'}</span>
                              </span>
                            ) : (
                              <span className="text-[var(--text-muted)] font-mono text-xs tabular-nums">0</span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 text-sm align-top whitespace-nowrap">
                            {item.costPrice > 0 ? (
                              `$${item.costPrice}`
                            ) : (
                              <span className="text-[var(--text-muted)] text-xs font-normal">未設定</span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-center align-top whitespace-nowrap">
                            {item.isDiscontinued ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/35 rounded-md text-[11px] font-bold whitespace-nowrap">
                                <PauseCircle className="w-3.5 h-3.5" />
                                暫時停產
                              </span>
                            ) : item.isOutOfStock ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/35 rounded-md text-[11px] font-bold whitespace-nowrap">
                                缺貨
                              </span>
                            ) : item.isLowStock ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/35 rounded-md text-[11px] font-bold whitespace-nowrap">
                                庫存偏低
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 rounded-md text-[11px] font-bold whitespace-nowrap">
                                正常供應
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-center align-top whitespace-nowrap">
                            <div className="font-mono tabular-nums text-xs text-[var(--text-primary)]">
                              30天: <span className="font-bold text-sky-700 dark:text-sky-400">{item.sold30d}</span>
                              <span className="text-[var(--text-muted)] mx-1">/</span>
                              總計: <span className="text-[var(--text-secondary)]">{item.totalSold}</span>
                            </div>
                            <div className="text-[10px] text-[var(--text-muted)] mt-0.5">
                              出貨 {item.txCount} 次
                            </div>
                          </td>

                          <td className="py-3 px-4 text-center align-top whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1.5">
                              <Link
                                to={`/manage?type=stock_in&pid=${p.product_id}`}
                                className="ds-btn ds-btn-secondary !h-8 !min-h-[32px] !px-2.5 text-sky-700 dark:text-sky-300"
                                title="為此商品進行進貨"
                              >
                                <PlusCircle className="w-3.5 h-3.5" />
                                <span>進貨</span>
                              </Link>

                              <button
                                type="button"
                                onClick={() => toggleDiscontinued(p.product_id)}
                                className={`ds-icon-btn !h-8 !w-8 !min-h-[32px] !min-w-[32px] border ${
                                  item.isDiscontinued
                                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                    : 'ds-btn-secondary hover:text-amber-600 dark:hover:text-amber-300'
                                }`}
                                title={item.isDiscontinued ? '點擊恢復正常供應' : '點擊標記為暫時停產（廠商生產中）'}
                              >
                                {item.isDiscontinued ? (
                                  <PlayCircle className="w-3.5 h-3.5" />
                                ) : (
                                  <PauseCircle className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>

            {/* Pagination Bar */}
            <div className="ds-panel rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                <span className="font-mono tabular-nums">
                  顯示第 {((safePage - 1) * pageSize + 1).toLocaleString()}–{Math.min(safePage * pageSize, filteredItems.length).toLocaleString()} 筆 / 共 {filteredItems.length.toLocaleString()} 筆
                </span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="ds-input !w-auto !h-8 md:!h-7 !py-0 !px-2 !text-xs cursor-pointer"
                  aria-label="每頁顯示筆數"
                >
                  <option value={30}>30 筆 / 頁</option>
                  <option value={50}>50 筆 / 頁</option>
                  <option value={100}>100 筆 / 頁</option>
                </select>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                    className="ds-btn ds-btn-secondary !h-9 md:!h-7 !min-h-[36px] md:!min-h-[28px] !px-2.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>上一頁</span>
                  </button>
                  <span className="px-2 font-mono tabular-nums font-semibold text-[var(--text-primary)]">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                    className="ds-btn ds-btn-secondary !h-9 md:!h-7 !min-h-[36px] md:!min-h-[28px] !px-2.5 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <span>下一頁</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
