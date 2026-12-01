import React, { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  useStore,
  createOnOrderLookup,
  getProductStatusInfo,
  isStockOutType,
  normalizeDateToYMD,
  isSpecificationMatch,
  normalizeSpecString
} from '../store/useStore';
import { Stock } from '../lib/db';
import { computeProductSpecBreakdown } from './ProductSpecStockBadges';
import SearchableFilterSelect, { matchesSearchableFilter } from './SearchableFilterSelect';
import {
  Flame,
  Search,
  X,
  FileSpreadsheet,
  Copy,
  Check,
  Download,
  AlertTriangle,
  PlusCircle,
  Truck,
  Building2,
  Package,
  ChevronLeft,
  ChevronRight,
  Layers
} from 'lucide-react';
import { format, subDays } from 'date-fns';

type PeriodKey = '7d' | '30d' | '90d' | 'all';
type SortKey = 'qty_desc' | 'revenue_desc' | 'tx_desc';

interface SpecSaleDetail {
  spec: string;
  soldQty: number;
  remainingQty: number | null;
}

interface HotProductItem {
  key: string;
  product_id: string;
  name: string;
  brand: string;
  category: string;
  barcode: string;
  unit: string;
  vendor_id: string;
  vendor_name: string;
  totalSoldQty: number;
  txCount: number;
  estimatedRevenue: number;
  currentStock: number;
  minStock: number;
  onOrderQty: number;
  isLowStock: boolean;
  isOutOfStock: boolean;
  isPaused: boolean;
  isDiscontinued: boolean;
  specSales: SpecSaleDetail[];
  hasProductRecord: boolean;
}

export default function HotProductsReport() {
  const { products, stock, transactions, vendors, purchaseOrders, showToast } = useStore();

  const [period, setPeriod] = useState<PeriodKey>('30d');
  const [selectedPlatform, setSelectedPlatform] = useState<string>('ALL');
  const [selectedVendor, setSelectedVendor] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('qty_desc');
  const [onlyLowOrOut, setOnlyLowOrOut] = useState(false);
  const [hideDiscontinued, setHideDiscontinued] = useState(false);
  const [copiedTsv, setCopiedTsv] = useState(false);
  const [expandedSpecKeys, setExpandedSpecKeys] = useState<Record<string, boolean>>({});

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(30);

  const vendorMap = useMemo(() => {
    const map = new Map<string, string>();
    vendors.forEach(v => map.set(v.vendor_id, v.vendor_name || v.name || v.vendor_id));
    return map;
  }, [vendors]);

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

  const platformOptions = useMemo(() => {
    const set = new Set<string>();
    let hasManual = false;
    transactions.forEach(t => {
      if (!isStockOutType(t.type)) return;
      const plat = String(t.platform || '').trim();
      if (plat) {
        set.add(plat);
      } else {
        hasManual = true;
      }
    });
    return {
      platforms: Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-HK')),
      hasManual
    };
  }, [transactions]);

  const vendorOptions = useMemo(() => {
    const vIds = new Set(products.map(p => p.vendor_id).filter(Boolean));
    vendors.forEach(v => {
      if (v.vendor_id) vIds.add(v.vendor_id);
    });
    return Array.from(vIds)
      .map(vid => ({
        value: vid,
        label: vendorMap.get(vid) || vid,
        hint: vendorMap.get(vid) && vendorMap.get(vid) !== vid ? vid : undefined
      }))
      .sort((a, b) => a.label.localeCompare(b.label, 'zh-HK'));
  }, [products, vendors, vendorMap]);

  const categoryOptions = useMemo(() => {
    return Array.from(new Set(products.map(p => (p.category || '').trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'zh-HK'));
  }, [products]);

  const hotProducts = useMemo<HotProductItem[]>(() => {
    const productByIdMap = new Map<string, any>();
    const productByNameMap = new Map<string, any>();
    products.forEach(p => {
      const cleanPid = String(p.product_id || '').trim().toLowerCase();
      if (cleanPid) productByIdMap.set(cleanPid, p);
      const cleanName = String(p.name || '').trim().toLowerCase();
      if (cleanName && !productByNameMap.has(cleanName)) {
        productByNameMap.set(cleanName, p);
      }
    });

    const cutoffYmd =
      period === '7d'
        ? format(subDays(new Date(), 7), 'yyyy-MM-dd')
        : period === '30d'
          ? format(subDays(new Date(), 30), 'yyyy-MM-dd')
          : period === '90d'
            ? format(subDays(new Date(), 90), 'yyyy-MM-dd')
            : '';

    type AggAccumulator = {
      key: string;
      product: any | null;
      fallbackId: string;
      fallbackName: string;
      totalSoldQty: number;
      txCount: number;
      estimatedRevenue: number;
      specCounts: Map<string, number>;
    };

    const aggMap = new Map<string, AggAccumulator>();
    const specBreakdownCache = new Map<string, ReturnType<typeof computeProductSpecBreakdown>>();

    const getProdBreakdown = (prod: any) => {
      const cleanPid = String(prod.product_id || '').trim().toLowerCase();
      let cached = specBreakdownCache.get(cleanPid);
      if (!cached) {
        const entries = stockByPidMap.get(cleanPid)?.entries || [];
        cached = computeProductSpecBreakdown(prod, entries);
        specBreakdownCache.set(cleanPid, cached);
      }
      return cached;
    };

    transactions.forEach(t => {
      if (!isStockOutType(t.type)) return;

      if (cutoffYmd) {
        const txYMD = normalizeDateToYMD(t.date);
        if (!txYMD || txYMD < cutoffYmd) return;
      }

      const rawPlatform = String(t.platform || '').trim();
      if (selectedPlatform === '__MANUAL__') {
        if (rawPlatform) return;
      } else if (selectedPlatform !== 'ALL') {
        if (rawPlatform !== selectedPlatform) return;
      }

      const qty = Math.abs(Number(t.quantity) || 0);
      if (qty <= 0) return;

      const cleanTxPid = String(t.product_id || '').trim().toLowerCase();
      const txRawName = String(t.product_name || t.name || '').trim();
      const cleanTxName = txRawName.toLowerCase();

      const prod =
        (cleanTxPid ? productByIdMap.get(cleanTxPid) : undefined) ||
        (cleanTxName ? productByNameMap.get(cleanTxName) : undefined) ||
        null;

      const groupKey = prod
        ? `pid:${String(prod.product_id || '').trim().toLowerCase()}`
        : cleanTxPid
          ? `pid:${cleanTxPid}`
          : cleanTxName
            ? `name:${cleanTxName}`
            : '';
      if (!groupKey) return;

      const unitCost = prod ? Number(prod.cost_price) || 0 : 0;
      let txAmount = 0;
      if (t.online_order_id || (t.type && t.type.startsWith('stock_out ') && t.type !== 'stock_out')) {
        txAmount = Number(t.price) || Number(t.cost_price) || unitCost * qty;
      } else {
        const hasTotalCost =
          Number(t.cost_price) > 0 &&
          Number(t.price) > 0 &&
          Math.abs(Number(t.cost_price) - Number(t.price) * qty) < 0.01;
        const unitOrVal = Number(t.price) || Number(t.cost_price) || unitCost;
        txAmount = hasTotalCost ? Number(t.cost_price) : unitOrVal * qty;
      }

      let acc = aggMap.get(groupKey);
      if (!acc) {
        acc = {
          key: groupKey,
          product: prod,
          fallbackId: String(t.product_id || ''),
          fallbackName: txRawName || String(t.product_id || '未知商品'),
          totalSoldQty: 0,
          txCount: 0,
          estimatedRevenue: 0,
          specCounts: new Map<string, number>()
        };
        aggMap.set(groupKey, acc);
      }

      acc.totalSoldQty += qty;
      acc.txCount += 1;
      acc.estimatedRevenue += txAmount;

      // Resolve canonical specification label for this transaction
      const rawTxSpec = String(t.specification || '').trim();
      let specLabel = rawTxSpec;
      if (prod) {
        const breakdown = getProdBreakdown(prod);
        if (rawTxSpec) {
          const normRaw = normalizeSpecString(rawTxSpec);
          const exactMatch = breakdown.find(b => normalizeSpecString(b.spec) === normRaw);
          if (exactMatch) {
            specLabel = exactMatch.spec;
          } else {
            const fuzzyMatch = breakdown.find(b => isSpecificationMatch(rawTxSpec, b.spec));
            if (fuzzyMatch) specLabel = fuzzyMatch.spec;
          }
        } else if (breakdown.length === 1) {
          specLabel = breakdown[0].spec || '單一規格';
        } else {
          specLabel = '未指定規格';
        }
      } else if (!specLabel) {
        specLabel = '單一/未指定';
      }

      acc.specCounts.set(specLabel, (acc.specCounts.get(specLabel) || 0) + qty);
    });

    const results: HotProductItem[] = [];
    aggMap.forEach(acc => {
      const p = acc.product;
      const pid = p ? p.product_id : acc.fallbackId;
      const cleanPid = String(pid || '').trim().toLowerCase();
      const stockInfo = cleanPid ? stockByPidMap.get(cleanPid) : undefined;
      const currentStock = stockInfo ? stockInfo.total : 0;

      const rawMin = p?.min_stock;
      const minStock =
        typeof rawMin === 'number' && !isNaN(rawMin)
          ? rawMin
          : rawMin !== undefined && rawMin !== null && (rawMin as any) !== '' && !isNaN(Number(rawMin))
            ? Number(rawMin)
            : 5;

      const statusInfo = p ? getProductStatusInfo(p) : { isPaused: false, isDiscontinued: false };
      const breakdown = p ? getProdBreakdown(p) : [];
      const remainingBySpecNorm = new Map<string, number>();
      breakdown.forEach(b => {
        remainingBySpecNorm.set(normalizeSpecString(b.spec), b.quantity);
        remainingBySpecNorm.set(b.spec, b.quantity);
      });

      const specSales: SpecSaleDetail[] = Array.from(acc.specCounts.entries())
        .map(([spec, soldQty]) => {
          const matchedRem =
            remainingBySpecNorm.get(spec) ??
            remainingBySpecNorm.get(normalizeSpecString(spec)) ??
            null;
          return {
            spec,
            soldQty,
            remainingQty: matchedRem
          };
        })
        .sort((a, b) => b.soldQty - a.soldQty);

      const vendorId = p?.vendor_id || '';
      const vendorName = vendorId ? (vendorMap.get(vendorId) || vendorId) : '未指定供應商';

      results.push({
        key: acc.key,
        product_id: pid,
        name: p ? p.name : acc.fallbackName,
        brand: p?.brand || '',
        category: (p?.category || '').trim(),
        barcode: p?.barcode ? String(p.barcode) : '',
        unit: p?.unit || '個',
        vendor_id: vendorId,
        vendor_name: vendorName,
        totalSoldQty: acc.totalSoldQty,
        txCount: acc.txCount,
        estimatedRevenue: Math.round(acc.estimatedRevenue),
        currentStock,
        minStock,
        onOrderQty: pid ? onOrderLookup.getQty(pid) : 0,
        isOutOfStock: currentStock <= 0,
        isLowStock: currentStock > 0 && currentStock <= minStock,
        isPaused: Boolean(statusInfo.isPaused),
        isDiscontinued: Boolean(statusInfo.isDiscontinued),
        specSales,
        hasProductRecord: Boolean(p)
      });
    });

    return results;
  }, [products, transactions, stockByPidMap, onOrderLookup, vendorMap, period, selectedPlatform]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return hotProducts
      .filter(item => {
        if (!matchesSearchableFilter(selectedVendor, item.vendor_id, item.vendor_name, 'ALL')) return false;
        if (selectedCategory !== 'ALL' && item.category !== selectedCategory) return false;
        if (hideDiscontinued && item.isDiscontinued) return false;
        if (onlyLowOrOut && !item.isOutOfStock && !item.isLowStock) return false;

        if (q) {
          const matchBasic =
            item.name.toLowerCase().includes(q) ||
            item.product_id.toLowerCase().includes(q) ||
            item.barcode.toLowerCase().includes(q) ||
            item.brand.toLowerCase().includes(q) ||
            item.vendor_name.toLowerCase().includes(q);
          const matchSpec = item.specSales.some(s => s.spec.toLowerCase().includes(q));
          if (!matchBasic && !matchSpec) return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'revenue_desc') {
          return b.estimatedRevenue - a.estimatedRevenue || b.totalSoldQty - a.totalSoldQty;
        }
        if (sortBy === 'tx_desc') {
          return b.txCount - a.txCount || b.totalSoldQty - a.totalSoldQty;
        }
        return b.totalSoldQty - a.totalSoldQty || b.estimatedRevenue - a.estimatedRevenue;
      });
  }, [hotProducts, selectedVendor, selectedCategory, hideDiscontinued, onlyLowOrOut, searchTerm, sortBy]);

  useEffect(() => {
    setCurrentPage(1);
  }, [period, selectedPlatform, selectedVendor, selectedCategory, hideDiscontinued, onlyLowOrOut, searchTerm, sortBy, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  const summary = useMemo(() => {
    let totalSold = 0;
    let totalRevenue = 0;
    let lowOrOutCount = 0;

    filteredItems.forEach(it => {
      totalSold += it.totalSoldQty;
      totalRevenue += it.estimatedRevenue;
      if (it.isOutOfStock || it.isLowStock) lowOrOutCount++;
    });

    return {
      productCount: filteredItems.length,
      totalSold,
      totalRevenue,
      lowOrOutCount
    };
  }, [filteredItems]);

  const formatSpecBreakdownText = (specSales: SpecSaleDetail[]) =>
    specSales.map(s => `${s.spec} ×${s.soldQty}`).join(' / ');

  const copyTsv = () => {
    if (filteredItems.length === 0) {
      showToast('⚠️ 目前沒有符合條件的熱賣商品資料');
      return;
    }
    const headers = [
      '熱賣排名',
      '商品編號',
      '商品名稱',
      '品牌',
      '分類',
      '總銷量',
      '各規格銷量明細',
      '出貨次數',
      '估算銷售額',
      '目前總庫存',
      '在途採購量',
      '供應商'
    ];
    const rows = filteredItems.map((it, idx) => [
      `#${idx + 1}`,
      it.product_id,
      it.name,
      it.brand,
      it.category,
      it.totalSoldQty,
      formatSpecBreakdownText(it.specSales),
      it.txCount,
      it.estimatedRevenue,
      it.currentStock,
      it.onOrderQty,
      it.vendor_name
    ]);
    const content = [headers.join('\t'), ...rows.map(r => r.join('\t'))].join('\n');
    navigator.clipboard.writeText(content).then(() => {
      setCopiedTsv(true);
      showToast(`📋 已複製 ${filteredItems.length} 筆熱賣商品明細表（Excel / TSV 格式）`);
      setTimeout(() => setCopiedTsv(false), 2000);
    });
  };

  const exportCsv = () => {
    if (filteredItems.length === 0) {
      showToast('⚠️ 目前沒有可匯出的熱賣商品資料');
      return;
    }
    const safeCsvText = (val: unknown) => {
      const s = String(val ?? '');
      const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const headers = [
      '熱賣排名',
      '商品編號',
      '商品名稱',
      '品牌',
      '分類',
      '總銷量',
      '各規格銷量明細',
      '出貨次數',
      '估算銷售額',
      '目前總庫存',
      '在途採購量',
      '供應商'
    ];
    const rows = filteredItems.map((it, idx) => [
      idx + 1,
      safeCsvText(it.product_id),
      safeCsvText(it.name),
      safeCsvText(it.brand),
      safeCsvText(it.category),
      it.totalSoldQty,
      safeCsvText(formatSpecBreakdownText(it.specSales)),
      it.txCount,
      it.estimatedRevenue,
      it.currentStock,
      it.onOrderQty,
      safeCsvText(it.vendor_name)
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `熱賣商品銷售與規格排行_${period}_${format(new Date(), 'yyyyMMdd_HHmm')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('✅ 已匯出熱賣商品報表 CSV！');
  };

  const renderSpecBadges = (item: HotProductItem) => {
    const maxVisible = 6;
    const isExpanded = Boolean(expandedSpecKeys[item.key]);
    const visibleSpecs = isExpanded ? item.specSales : item.specSales.slice(0, maxVisible);
    const hiddenCount = item.specSales.length - maxVisible;

    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {visibleSpecs.map((sd, sIdx) => {
          const isLowSpec = sd.remainingQty !== null && sd.remainingQty <= 0;
          return (
            <span
              key={`${sd.spec}_${sIdx}`}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] ${
                isLowSpec
                  ? 'bg-rose-500/8 border-rose-500/30 text-[var(--text-primary)]'
                  : 'bg-[var(--bg-surface-elevated)] border-[var(--border-hairline)] text-[var(--text-primary)]'
              }`}
              title={
                sd.remainingQty !== null
                  ? `${sd.spec}：賣出 ${sd.soldQty} ${item.unit}，目前餘 ${sd.remainingQty} ${item.unit}`
                  : `${sd.spec}：賣出 ${sd.soldQty} ${item.unit}`
              }
            >
              <span className="font-semibold">{sd.spec}</span>
              <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                ×{sd.soldQty}
              </span>
              {sd.remainingQty !== null && (
                <span
                  className={`font-mono tabular-nums text-[10px] ${
                    sd.remainingQty <= 0
                      ? 'text-rose-600 dark:text-rose-400 font-bold'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  ({sd.remainingQty <= 0 ? '缺貨' : `餘${sd.remainingQty}`})
                </span>
              )}
            </span>
          );
        })}

        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() =>
              setExpandedSpecKeys(prev => ({ ...prev, [item.key]: !prev[item.key] }))
            }
            className="text-[11px] font-bold text-sky-700 dark:text-sky-300 hover:underline px-1.5 py-0.5 cursor-pointer"
          >
            {isExpanded ? '收起規格' : `+ 展開其餘 ${hiddenCount} 規格`}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Header & Controls Card */}
      <div className="ds-panel rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] flex items-center gap-2 flex-wrap">
              <Flame className="w-5 h-5 text-orange-500 shrink-0" />
              <span>熱賣商品排行榜 (含各規格銷量明細)</span>
              <span className="text-xs font-mono font-normal text-[var(--text-muted)] tabular-nums">
                · {filteredItems.length} 款有出貨紀錄
              </span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              以商品為主體彙整出貨銷量、估算銷售額，同步拆解各規格熱銷數量與目前剩餘庫存。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={copyTsv}
              className="ds-btn ds-btn-secondary"
              title="複製為 Excel 表格（含各規格銷量）"
            >
              {copiedTsv ? (
                <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Copy className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              )}
              <span>{copiedTsv ? '已複製表格！' : '複製 Excel'}</span>
            </button>

            <button
              type="button"
              onClick={exportCsv}
              className="ds-btn ds-btn-secondary"
            >
              <Download className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              <span>匯出 CSV</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          <div className="ds-panel-elevated rounded-xl px-3 py-2">
            <span className="text-xs text-[var(--text-muted)] block font-medium">累積銷售總件數</span>
            <span className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {summary.totalSold.toLocaleString()} <span className="text-xs font-normal text-[var(--text-muted)]">件</span>
            </span>
          </div>

          <div className="ds-panel-elevated rounded-xl px-3 py-2">
            <span className="text-xs text-[var(--text-muted)] block font-medium">熱賣商品款數</span>
            <span className="text-lg font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400">
              {summary.productCount.toLocaleString()} <span className="text-xs font-normal text-[var(--text-muted)]">款</span>
            </span>
          </div>

          <div className="ds-panel-elevated rounded-xl px-3 py-2">
            <span className="text-xs text-[var(--text-muted)] block font-medium">估算銷售總額</span>
            <span className="text-lg font-bold font-mono tabular-nums text-[var(--text-primary)]">
              ${summary.totalRevenue.toLocaleString()}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setOnlyLowOrOut(!onlyLowOrOut)}
            className={`text-left border rounded-xl px-3 py-2 cursor-pointer transition-all ${
              onlyLowOrOut
                ? 'bg-rose-500/15 border-rose-500/45'
                : 'ds-panel-elevated hover:border-amber-500/35'
            }`}
          >
            <div className="flex justify-between items-center gap-1">
              <span className="text-xs text-[var(--text-muted)] font-medium truncate">低庫存/缺貨熱賣</span>
              {onlyLowOrOut && (
                <span className="text-[10px] font-bold bg-rose-500 text-white px-1.5 rounded">篩選中</span>
              )}
            </div>
            <span className={`text-lg font-bold font-mono tabular-nums ${summary.lowOrOutCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--text-muted)]'}`}>
              {summary.lowOrOutCount} <span className="text-xs font-normal text-[var(--text-muted)]">款</span>
            </span>
          </button>
        </div>

        {/* Period Tabs + Search + Filters */}
        <div className="flex flex-col gap-2.5 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Period Segmented Buttons */}
            <div className="inline-flex p-1 bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] rounded-xl gap-1">
              {(
                [
                  { id: '7d', label: '近 7 天' },
                  { id: '30d', label: '近 30 天' },
                  { id: '90d', label: '近 90 天' },
                  { id: 'all', label: '全部期間' }
                ] as Array<{ id: PeriodKey; label: string }>
              ).map(opt => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriod(opt.id)}
                  className={`min-h-[36px] md:min-h-[28px] px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                    period === opt.id
                      ? 'bg-sky-600 dark:bg-sky-400 text-white dark:text-slate-950 shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 flex-1 justify-end min-w-[220px]">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search className="w-4 h-4 md:w-3.5 md:h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="搜尋品名、貨號、條碼、規格..."
                  className="ds-input !pl-9 !pr-8"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                className="ds-input !w-auto cursor-pointer shrink-0"
                aria-label="熱賣排序方式"
              >
                <option value="qty_desc">排序：總銷量 高 ➔ 低</option>
                <option value="revenue_desc">排序：估算銷售額 高 ➔ 低</option>
                <option value="tx_desc">排序：出貨次數 多 ➔ 少</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedPlatform}
              onChange={(e) => setSelectedPlatform(e.target.value)}
              className="ds-input w-full sm:w-auto cursor-pointer"
              aria-label="出貨來源篩選"
            >
              <option value="ALL">所有出貨來源 / 平台</option>
              {platformOptions.hasManual && <option value="__MANUAL__">一般 / 手動出貨</option>}
              {platformOptions.platforms.map(plat => (
                <option key={plat} value={plat}>
                  {plat}
                </option>
              ))}
            </select>

            <SearchableFilterSelect
              options={vendorOptions}
              value={selectedVendor}
              onChange={setSelectedVendor}
              allValue="ALL"
              allLabel="所有供應商"
              placeholder="輸入或選擇供應商..."
              prefixLabel="廠商:"
              icon={<Building2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />}
              accentColor="sky"
              className="w-full sm:w-[220px]"
            />

            {categoryOptions.length > 0 && (
              <SearchableFilterSelect
                options={categoryOptions.map(c => ({ value: c, label: c }))}
                value={selectedCategory}
                onChange={setSelectedCategory}
                allValue="ALL"
                allLabel="全部分類"
                placeholder="輸入或選擇分類..."
                prefixLabel="分類:"
                icon={<Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />}
                accentColor="indigo"
                className="w-full sm:w-[180px]"
              />
            )}

            <label className="flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3 bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] rounded-xl md:rounded-lg text-xs text-[var(--text-secondary)] cursor-pointer hover:bg-[var(--bg-surface-hover)] select-none">
              <input
                type="checkbox"
                checked={onlyLowOrOut}
                onChange={(e) => setOnlyLowOrOut(e.target.checked)}
                className="w-4 h-4 md:w-3.5 md:h-3.5 rounded accent-rose-600"
              />
              <span>僅看低庫存/缺貨</span>
            </label>

            <label className="flex items-center gap-1.5 min-h-[44px] md:min-h-[36px] px-3 bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] rounded-xl md:rounded-lg text-xs text-[var(--text-secondary)] cursor-pointer hover:bg-[var(--bg-surface-hover)] select-none">
              <input
                type="checkbox"
                checked={hideDiscontinued}
                onChange={(e) => setHideDiscontinued(e.target.checked)}
                className="w-4 h-4 md:w-3.5 md:h-3.5 rounded accent-sky-600"
              />
              <span>隱藏停產</span>
            </label>
          </div>
        </div>
      </div>

      {/* Results Area */}
      {filteredItems.length === 0 ? (
        <div className="ds-panel rounded-2xl py-16 px-4 text-center space-y-2.5 text-[var(--text-muted)]">
          <Package className="w-10 h-10 mx-auto opacity-45" />
          <p className="text-sm font-bold text-[var(--text-primary)]">此時段或篩選條件下沒有出貨銷售紀錄</p>
          <p className="text-xs">可切換較長期間（如近 90 天或全部期間）或重設篩選條件檢視。</p>
        </div>
      ) : (
        <>
          {/* Mobile Cards (< md) */}
          <div className="md:hidden space-y-3">
            {paginatedItems.map((item, idx) => {
              const rank = (safePage - 1) * pageSize + idx + 1;
              const isTop3 = rank <= 3;
              const isTop10 = rank <= 10;

              return (
                <div
                  key={`m-${item.key}`}
                  className={`ds-panel rounded-2xl p-3.5 space-y-3 ${
                    item.isOutOfStock
                      ? 'border-rose-500/40'
                      : item.isLowStock
                        ? 'border-amber-500/35'
                        : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span
                        className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold font-mono shrink-0 mt-0.5 ${
                          isTop3
                            ? 'bg-amber-400 text-slate-950'
                            : isTop10
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30'
                              : 'bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] border border-[var(--border-hairline)]'
                        }`}
                      >
                        {rank}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-sm text-[var(--text-primary)] break-words leading-snug">
                          {item.name}
                        </div>
                        <div className="text-xs text-[var(--text-muted)] mt-0.5 flex flex-wrap gap-x-2">
                          {item.product_id && <span className="font-mono">{item.product_id}</span>}
                          {item.brand && <span>· {item.brand}</span>}
                          <span>· {item.vendor_name}</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-base font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {item.totalSoldQty.toLocaleString()} {item.unit}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                        {item.txCount} 次出貨
                      </div>
                    </div>
                  </div>

                  {/* Spec Sales Breakdown */}
                  <div className="ds-panel-elevated rounded-xl p-2.5 space-y-1.5">
                    <span className="text-[11px] font-bold text-[var(--text-muted)] block">
                      各規格銷售數量與現存明細：
                    </span>
                    {renderSpecBadges(item)}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 text-xs flex-wrap">
                    <div className="flex items-center gap-3 font-mono tabular-nums flex-wrap">
                      <span className="text-[var(--text-secondary)]">
                        銷售額 <strong className="text-[var(--text-primary)]">${item.estimatedRevenue.toLocaleString()}</strong>
                      </span>
                      <span
                        className={`font-bold ${
                          item.isOutOfStock
                            ? 'text-rose-600 dark:text-rose-400'
                            : item.isLowStock
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-sky-700 dark:text-sky-300'
                        }`}
                      >
                        存 {item.currentStock}
                      </span>
                      {item.onOrderQty > 0 && (
                        <span className="text-amber-700 dark:text-amber-300 font-bold inline-flex items-center gap-0.5">
                          <Truck className="w-3 h-3" /> +{item.onOrderQty}
                        </span>
                      )}
                    </div>

                    {item.hasProductRecord && item.product_id && (
                      <Link
                        to={`/manage?type=stock_in&pid=${encodeURIComponent(item.product_id)}`}
                        className="ds-btn ds-btn-secondary text-sky-700 dark:text-sky-300"
                      >
                        <PlusCircle className="w-3.5 h-3.5" />
                        <span>去補貨</span>
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* PC Horizontal Table (>= md) */}
          <div className="hidden md:block ds-panel rounded-2xl overflow-x-auto custom-scrollbar">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)] font-bold text-[11px]">
                  <th className="py-3 px-3 w-14 text-center whitespace-nowrap">排名</th>
                  <th className="py-3 px-3 min-w-[210px]">商品名稱 / 貨號 / 廠商</th>
                  <th className="py-3 px-3 min-w-[260px]">各規格賣出數量明細 (餘量)</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">總銷量 / 出貨次</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">估算銷售額</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">目前庫存 / 在途</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {paginatedItems.map((item, idx) => {
                  const rank = (safePage - 1) * pageSize + idx + 1;
                  const isTop3 = rank <= 3;
                  const isTop10 = rank <= 10;

                  return (
                    <tr
                      key={`pc-${item.key}`}
                      className={`hover:bg-[var(--bg-surface-hover)] transition-colors align-top ${
                        item.isOutOfStock
                          ? 'bg-rose-500/[0.03]'
                          : item.isLowStock
                            ? 'bg-amber-500/[0.025]'
                            : ''
                      }`}
                    >
                      <td className="py-3 px-3 text-center">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-full text-xs font-bold font-mono tabular-nums ${
                            isTop3
                              ? 'bg-amber-400 text-slate-950'
                              : isTop10
                                ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/30'
                                : 'bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] border border-[var(--border-hairline)]'
                          }`}
                        >
                          {rank}
                        </span>
                      </td>

                      <td className="py-3 px-3 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-sm text-[var(--text-primary)] leading-snug">
                            {item.name}
                          </span>
                          {item.brand && (
                            <span className="text-[11px] font-medium px-1.5 py-0.5 ds-panel-elevated rounded text-[var(--text-secondary)]">
                              {item.brand}
                            </span>
                          )}
                          {item.isPaused && (
                            <span className="text-[10px] font-bold px-1.5 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded">
                              {item.isDiscontinued ? '停產' : '暫缺'}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap items-center gap-1.5">
                          {item.product_id && <span className="font-mono">{item.product_id}</span>}
                          {item.category && <span className="text-indigo-700 dark:text-indigo-300">· {item.category}</span>}
                          <span>· {item.vendor_name}</span>
                        </div>
                      </td>

                      <td className="py-3 px-3">
                        {renderSpecBadges(item)}
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                        <div className="text-sm font-black text-emerald-700 dark:text-emerald-400">
                          {item.totalSoldQty.toLocaleString()} {item.unit}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">
                          {item.txCount} 次出貨
                        </div>
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums font-bold text-[var(--text-primary)]">
                        ${item.estimatedRevenue.toLocaleString()}
                      </td>

                      <td className="py-3 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                        <div>
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-bold ${
                              item.isOutOfStock
                                ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/35'
                                : item.isLowStock
                                  ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/35'
                                  : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                            }`}
                          >
                            {item.isOutOfStock && <AlertTriangle className="w-3 h-3" />}
                            <span>{item.currentStock} {item.unit}</span>
                          </span>
                        </div>
                        {item.onOrderQty > 0 && (
                          <div className="text-[11px] text-amber-700 dark:text-amber-300 font-bold mt-1 inline-flex items-center gap-0.5">
                            <Truck className="w-3 h-3" />
                            <span>在途 +{item.onOrderQty}</span>
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {item.hasProductRecord && item.product_id ? (
                          <Link
                            to={`/manage?type=stock_in&pid=${encodeURIComponent(item.product_id)}`}
                            className="ds-btn ds-btn-secondary !h-8 !min-h-[32px] !px-2.5 text-sky-700 dark:text-sky-300"
                            title="前往進貨補貨"
                          >
                            <PlusCircle className="w-3.5 h-3.5" />
                            <span>去補貨</span>
                          </Link>
                        ) : (
                          <span className="text-[11px] text-[var(--text-muted)]">—</span>
                        )}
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
  );
}
