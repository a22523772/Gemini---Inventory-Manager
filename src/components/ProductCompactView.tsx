import React, { useState, useMemo, useEffect } from 'react';
import { useStore, createOnOrderLookup, getProductStatusInfo } from '../store/useStore';
import { Stock } from '../lib/db';
import {
  Search,
  Copy,
  Check,
  Building2,
  Package,
  AlertTriangle,
  FileSpreadsheet,
  PauseCircle,
  PlayCircle,
  Sliders,
  Layers,
  Pencil,
  X,
  Truck,
  Calendar,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { Link } from 'react-router-dom';
import ProductSpecStockBadges from './ProductSpecStockBadges';
import SearchableFilterSelect, { matchesSearchableFilter, isKeywordFilter, extractFilterKeyword } from './SearchableFilterSelect';

interface ProductCompactViewProps {
  onOpenAdjustModal: (group: any, stockEntry?: any) => void;
}

export default function ProductCompactView({ onOpenAdjustModal }: ProductCompactViewProps) {
  const {
    products,
    stock,
    vendors,
    purchaseOrders,
    transactions,
    operator,
    toggleOutOfStock,
    showToast
  } = useStore();

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedVendor, setSelectedVendor] = useState('ALL');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [hideOutOfStock, setHideOutOfStock] = useState(false);
  const [sortBy, setSortBy] = useState<'name' | 'stock_asc' | 'stock_desc' | 'cost_desc' | 'replenish_desc'>('stock_asc');
  const [copiedLine, setCopiedLine] = useState(false);
  const [copiedTsv, setCopiedTsv] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(30);

  const vendorMap = useMemo(() => new Map(vendors.map(v => [v.vendor_id, v.vendor_name])), [vendors]);

  const stockMap = useMemo(() => {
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

  const vendorOptions = useMemo(() => {
    const vIds = new Set(products.map(p => p.vendor_id).filter(Boolean));
    vendors.forEach(v => {
      if (v.vendor_id) vIds.add(v.vendor_id);
    });
    return Array.from(vIds).map(vid => ({
      id: vid,
      name: vendorMap.get(vid) || vid
    })).sort((a, b) => a.name.localeCompare(b.name, 'zh-HK'));
  }, [products, vendors, vendorMap]);

  const categoryOptions = useMemo(() => {
    return Array.from(new Set(products.map(p => p.category).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'zh-HK'));
  }, [products]);

  const items = useMemo(() => {
    return products.map(p => {
      const cleanPid = String(p.product_id || '').trim().toLowerCase();
      const stockData = stockMap.get(cleanPid) || { total: 0, entries: [] };
      const currentStock = stockData.total;

      const rawMin = p.min_stock;
      const minStock = (typeof rawMin === 'number' && !isNaN(rawMin))
        ? rawMin
        : (rawMin !== undefined && rawMin !== null && (rawMin as any) !== '' && !isNaN(Number(rawMin)))
          ? Number(rawMin)
          : 5;

      const statusInfo = getProductStatusInfo(p);
      const isOutOfStock = statusInfo.isPaused;
      const isOut = currentStock <= 0;
      const isLow = !isOut && currentStock <= minStock;

      const suggestedOrderQty = (isOut || isLow) && !isOutOfStock
        ? Math.max(minStock * 2 - currentStock, minStock > 0 ? minStock : 10)
        : 0;

      const onOrderQty = onOrderLookup.getQty(p.product_id);
      const activePOsCount = onOrderLookup.getActivePoCount(p.product_id);

      const costPrice = Number(p.cost_price) || 0;
      const totalCostValue = costPrice * currentStock;
      const vendorName = p.vendor_id ? (vendorMap.get(p.vendor_id) || p.vendor_id) : '未指定廠商';

      return {
        product: p,
        product_id: p.product_id,
        name: p.name,
        brand: p.brand || '',
        specification: p.specification || '預設規格',
        barcode: p.barcode || '',
        category: p.category || '',
        unit: p.unit || '個',
        cost_price: costPrice,
        vendor_id: p.vendor_id || '',
        vendor_name: vendorName,
        current_stock: currentStock,
        min_stock: minStock,
        stock_entries: stockData.entries,
        status_info: statusInfo,
        is_paused: statusInfo.isPaused,
        is_discontinued: statusInfo.isDiscontinued,
        expected_restock_date: statusInfo.expectedDate,
        is_out_of_stock: isOutOfStock,
        is_out: isOut,
        is_low: isLow,
        suggested_order_qty: suggestedOrderQty,
        on_order_qty: onOrderQty,
        active_pos_count: activePOsCount,
        total_cost_value: totalCostValue
      };
    });
  }, [products, stockMap, vendorMap, onOrderLookup]);

  const filteredItems = useMemo(() => {
    return items.filter(item => {
      if (!matchesSearchableFilter(selectedVendor, item.vendor_id, item.vendor_name, 'ALL')) return false;
      if (!matchesSearchableFilter(selectedCategory, item.category, item.category, 'ALL')) return false;
      if (hideOutOfStock && item.is_out_of_stock) return false;
      if (onlyLowStock && (item.current_stock > item.min_stock || item.is_out_of_stock)) return false;

      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase().trim();
        const matchName = item.name.toLowerCase().includes(q);
        const matchSpec = item.specification.toLowerCase().includes(q);
        const matchBrand = item.brand.toLowerCase().includes(q);
        const matchBarcode = item.barcode.toLowerCase().includes(q);
        const matchPid = item.product_id.toLowerCase().includes(q);
        const matchVendor = item.vendor_name.toLowerCase().includes(q);
        if (!matchName && !matchSpec && !matchBrand && !matchBarcode && !matchPid && !matchVendor) {
          return false;
        }
      }

      return true;
    }).sort((a, b) => {
      switch (sortBy) {
        case 'name':
          return a.name.localeCompare(b.name, 'zh-HK');
        case 'stock_asc':
          return a.current_stock - b.current_stock;
        case 'stock_desc':
          return b.current_stock - a.current_stock;
        case 'cost_desc':
          return b.cost_price - a.cost_price;
        case 'replenish_desc':
          return b.suggested_order_qty - a.suggested_order_qty;
        default:
          return 0;
      }
    });
  }, [items, selectedVendor, selectedCategory, hideOutOfStock, onlyLowStock, searchTerm, sortBy]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedVendor, selectedCategory, hideOutOfStock, onlyLowStock, sortBy, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredItems.slice(start, start + pageSize);
  }, [filteredItems, safePage, pageSize]);

  const stats = useMemo(() => {
    let totalUnits = 0;
    let totalVal = 0;
    let lowCount = 0;
    let outCount = 0;
    let outOfStockStatusCount = 0;

    filteredItems.forEach(i => {
      totalUnits += i.current_stock;
      totalVal += i.total_cost_value;
      if (i.is_out_of_stock) outOfStockStatusCount++;
      else if (i.is_out) outCount++;
      else if (i.is_low) lowCount++;
    });

    return {
      itemCount: filteredItems.length,
      totalUnits,
      totalVal,
      lowCount,
      outCount,
      outOfStockStatusCount,
      needReplenishCount: lowCount + outCount
    };
  }, [filteredItems]);

  const copyTsvTable = () => {
    if (filteredItems.length === 0) {
      showToast('⚠️ 目前沒有符合條件的商品');
      return;
    }
    const headers = ['商品編號', '商品名稱', '品牌', '規格', '供應商', '現有庫存', '在途採購量', '單位', '安全水位', '進價成本', '建議訂購量', '狀態'];
    const rows = filteredItems.map(i => [
      i.product_id,
      i.name,
      i.brand,
      i.specification,
      i.vendor_name,
      i.current_stock,
      i.on_order_qty,
      i.unit,
      i.min_stock,
      i.cost_price,
      i.suggested_order_qty,
      i.is_out_of_stock ? '暫時缺貨' : i.is_out ? '缺貨' : i.is_low ? '庫存偏低' : '充裕'
    ]);
    const content = [headers.join('\t'), ...rows.map(r => r.join('\t'))].join('\n');
    navigator.clipboard.writeText(content).then(() => {
      setCopiedTsv(true);
      showToast('📋 已複製表格（TSV格式），可直接貼上至 Excel 或 Google Sheets！');
      setTimeout(() => setCopiedTsv(false), 2000);
    });
  };

  const copyLineOrderFormat = () => {
    if (filteredItems.length === 0) {
      showToast('⚠️ 目前沒有符合條件的商品');
      return;
    }

    const vendorLabel = selectedVendor !== 'ALL'
      ? (isKeywordFilter(selectedVendor) ? `關鍵字:${extractFilterKeyword(selectedVendor)}` : (vendorMap.get(selectedVendor) || selectedVendor))
      : '全部廠商';

    const orderCandidates = filteredItems.filter(i => !i.is_out_of_stock && (onlyLowStock ? true : i.suggested_order_qty > 0 || i.current_stock <= i.min_stock));
    const targetList = orderCandidates.length > 0 ? orderCandidates : filteredItems;

    let text = `【${vendorLabel} 訂貨清單 (${new Date().toLocaleDateString('zh-TW')})】\n`;
    text += `---------------------------------\n`;

    targetList.forEach((item, idx) => {
      const specStr = item.specification ? ` (${item.specification})` : '';
      const orderQty = item.suggested_order_qty > 0 ? item.suggested_order_qty : (item.min_stock > 0 ? item.min_stock : 10);
      const onOrderNote = item.on_order_qty > 0 ? ` [在途採購中: ${item.on_order_qty} ${item.unit}]` : '';
      text += `${idx + 1}. ${item.name}${specStr}\n`;
      text += `   目前庫存: ${item.current_stock} ${item.unit}${onOrderNote} ➔ 欲訂購: ${orderQty} ${item.unit}`;
      if (item.cost_price > 0) {
        text += ` (進價: $${item.cost_price})`;
      }
      text += `\n`;
    });

    text += `---------------------------------\n`;
    text += `共計 ${targetList.length} 項品項，請協助確認排單出貨，謝謝！`;

    navigator.clipboard.writeText(text).then(() => {
      setCopiedLine(true);
      showToast('📲 已複製廠商訂貨清單！格式已美化，可直接貼至 LINE 給廠商。');
      setTimeout(() => setCopiedLine(false), 2000);
    });
  };

  const exportCsv = () => {
    if (filteredItems.length === 0) {
      showToast('⚠️ 目前沒有可匯出的商品資料');
      return;
    }

    const headers = ['商品編號', '商品名稱', '品牌', '規格', '條碼', '供應商', '現有庫存', '在途採購量(未到貨)', '單位', '安全警示庫存', '進價成本', '庫存總成本', '建議訂購量', '是否缺貨'];
    const rows = filteredItems.map(i => [
      `"${i.product_id}"`,
      `"${i.name.replace(/"/g, '""')}"`,
      `"${i.brand.replace(/"/g, '""')}"`,
      `"${i.specification.replace(/"/g, '""')}"`,
      `"${i.barcode}"`,
      `"${i.vendor_name.replace(/"/g, '""')}"`,
      i.current_stock,
      i.on_order_qty,
      `"${i.unit}"`,
      i.min_stock,
      i.cost_price,
      i.total_cost_value,
      i.suggested_order_qty,
      i.is_out_of_stock ? '是(暫時缺貨)' : '否'
    ]);

    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    const vendorSuffix = selectedVendor !== 'ALL'
      ? `_${isKeywordFilter(selectedVendor) ? extractFilterKeyword(selectedVendor) : (vendorMap.get(selectedVendor) || selectedVendor)}`
      : '';
    link.setAttribute('download', `商品庫存簡覽_訂貨明細表${vendorSuffix}_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('✅ 已成功匯出 CSV 訂貨清單！');
  };

  return (
    <div className="space-y-3">
      {/* Top Toolbar */}
      <div className="ds-panel rounded-2xl p-3 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)] tracking-tight flex items-center gap-2 flex-wrap">
              <span>商品庫存簡覽 (廠商訂貨模式)</span>
              <span className="text-xs font-mono font-normal text-[var(--text-muted)]">
                · {filteredItems.length} 款商品
              </span>
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              專為向廠商叫貨訂購打造：清晰掌握全部商品即時庫存，支援一鍵複製 LINE 訂貨清單
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={copyLineOrderFormat}
              className="ds-btn bg-emerald-600 hover:bg-emerald-500 text-white"
              title="將當前清單轉為 LINE 訂貨格式"
            >
              {copiedLine ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedLine ? '已複製訂貨單！' : '複製 LINE 訂貨單'}</span>
            </button>

            <button
              type="button"
              onClick={copyTsvTable}
              className="ds-btn ds-btn-secondary"
              title="複製為 Excel 表格"
            >
              {copiedTsv ? <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> : <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
              <span>複製 Excel 表格</span>
            </button>

            <button
              type="button"
              onClick={exportCsv}
              className="ds-btn ds-btn-secondary"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>匯出 CSV</span>
            </button>
          </div>
        </div>

        {/* Metric Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          <div className="ds-panel-elevated rounded-xl px-3 py-2">
            <span className="text-xs text-[var(--text-muted)] block font-medium">在庫總件數</span>
            <span className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {stats.totalUnits.toLocaleString()} <span className="text-xs font-normal text-[var(--text-muted)]">件</span>
            </span>
          </div>

          <div className="ds-panel-elevated rounded-xl px-3 py-2">
            <span className="text-xs text-[var(--text-muted)] block font-medium">總庫存進價價值</span>
            <span className="text-lg font-bold font-mono tabular-nums text-sky-700 dark:text-sky-400">
              ${stats.totalVal.toLocaleString()}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setOnlyLowStock(!onlyLowStock)}
            className={`text-left border rounded-xl px-3 py-2 cursor-pointer transition-all ${
              onlyLowStock
                ? 'bg-amber-500/15 border-amber-500/45'
                : 'ds-panel-elevated hover:border-amber-500/35'
            }`}
          >
            <div className="flex justify-between items-center gap-1">
              <span className="text-xs text-[var(--text-muted)] font-medium truncate">需補貨品項</span>
              {onlyLowStock && <span className="text-[10px] font-bold bg-amber-500 text-slate-950 px-1.5 rounded">篩選中</span>}
            </div>
            <span className={`text-lg font-bold font-mono tabular-nums ${stats.needReplenishCount > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-[var(--text-muted)]'}`}>
              {stats.needReplenishCount} <span className="text-xs font-normal text-[var(--text-muted)]">款 (缺 {stats.outCount})</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => setHideOutOfStock(!hideOutOfStock)}
            className={`text-left border rounded-xl px-3 py-2 cursor-pointer transition-all ${
              hideOutOfStock
                ? 'bg-amber-500/15 border-amber-500/45'
                : 'ds-panel-elevated hover:border-amber-500/35'
            }`}
          >
            <div className="flex justify-between items-center gap-1">
              <span className="text-xs text-[var(--text-muted)] font-medium truncate">暫時缺貨 (待補)</span>
              {hideOutOfStock && <span className="text-[10px] font-bold bg-amber-500 text-slate-950 px-1.5 rounded">已隱藏</span>}
            </div>
            <span className="text-lg font-bold font-mono tabular-nums text-amber-700 dark:text-amber-300">
              {stats.outOfStockStatusCount} <span className="text-xs font-normal text-[var(--text-muted)]">款</span>
            </span>
          </button>
        </div>

        {/* Filter Controls */}
        <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center justify-between pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <SearchableFilterSelect
              options={vendorOptions.map(v => ({
                value: v.id,
                label: v.name,
                hint: v.name !== v.id ? v.id : undefined,
              }))}
              value={selectedVendor}
              onChange={setSelectedVendor}
              allValue="ALL"
              allLabel={`全部供應商 (${products.length})`}
              placeholder="輸入或選擇供應商..."
              prefixLabel="供應商:"
              icon={<Building2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />}
              accentColor="sky"
              className="w-full sm:w-[240px]"
              inputClassName="font-semibold"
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
                className="w-full sm:w-[190px]"
                inputClassName="font-semibold"
              />
            )}

            <button
              type="button"
              onClick={() => setOnlyLowStock(!onlyLowStock)}
              className={`ds-btn ${
                onlyLowStock
                  ? 'bg-amber-500/15 border border-amber-500/45 text-amber-700 dark:text-amber-300'
                  : 'ds-btn-secondary'
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>僅看需補貨</span>
            </button>

            <button
              type="button"
              onClick={() => setHideOutOfStock(!hideOutOfStock)}
              className={`ds-btn ${
                hideOutOfStock
                  ? 'bg-amber-500/15 border border-amber-500/45 text-amber-700 dark:text-amber-300'
                  : 'ds-btn-secondary'
              }`}
            >
              <PauseCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>隱藏缺貨</span>
            </button>
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
            <div className="relative flex-1 min-w-[180px] md:w-64">
              <Search className="w-4 h-4 md:w-3.5 md:h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
              <input
                type="text"
                placeholder="搜尋商品、規格、品牌、條碼..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="ds-input !pl-9 !pr-8"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="ds-input w-full sm:w-auto cursor-pointer shrink-0"
            >
              <option value="stock_asc">庫存：少 ➔ 多 (優先叫貨)</option>
              <option value="stock_desc">庫存：多 ➔ 少</option>
              <option value="replenish_desc">建議補貨量：高 ➔ 低</option>
              <option value="cost_desc">進價成本：高 ➔ 低</option>
              <option value="name">商品名稱排序</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="space-y-3 pb-24 md:pb-6">
        {filteredItems.length === 0 ? (
          <div className="ds-panel text-center py-20 rounded-2xl space-y-3">
            <Package className="w-12 h-12 text-[var(--text-muted)] mx-auto" />
            <p className="text-sm font-bold text-[var(--text-secondary)]">沒有找到符合條件的商品</p>
            {(selectedVendor !== 'ALL' || selectedCategory !== 'ALL' || onlyLowStock || hideOutOfStock || searchTerm) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedVendor('ALL');
                  setSelectedCategory('ALL');
                  setOnlyLowStock(false);
                  setHideOutOfStock(false);
                  setSearchTerm('');
                }}
                className="ds-btn ds-btn-secondary text-sky-700 dark:text-sky-300"
              >
                重設所有篩選條件
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Card View */}
            <div className="md:hidden space-y-3">
              {paginatedItems.map((item, idx) => {
                const globalIndex = (safePage - 1) * pageSize + idx + 1;
                const isOutOfStock = item.is_out_of_stock;
                const isOut = item.is_out;
                const isLow = item.is_low;

                let stockBadgeColor = 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
                let stockText = `${item.current_stock} ${item.unit}`;

                if (isOutOfStock) {
                  stockBadgeColor = 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30';
                } else if (isOut) {
                  stockBadgeColor = 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40 font-bold';
                  stockText = `缺貨 (0 ${item.unit})`;
                } else if (isLow) {
                  stockBadgeColor = 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 font-bold';
                  stockText = `偏低 (${item.current_stock} ${item.unit})`;
                }

                return (
                  <div
                    key={`mobile-${item.product_id}`}
                    className={`ds-panel rounded-2xl p-3.5 space-y-3 ${
                      isOutOfStock
                        ? 'opacity-80 border-amber-500/35'
                        : isOut
                        ? 'border-rose-500/40'
                        : isLow
                        ? 'border-amber-500/35'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-mono font-bold text-[var(--text-muted)]">#{globalIndex}</span>
                          <span className="font-bold text-[var(--text-primary)] text-sm break-words leading-snug">{item.name}</span>
                          {item.brand && (
                            <span className="text-[11px] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] px-1.5 py-0.5 rounded border border-[var(--border-hairline)] font-medium">
                              {item.brand}
                            </span>
                          )}
                          {item.is_paused && (
                            item.is_discontinued ? (
                              <span className="text-[11px] px-2 py-0.5 rounded-md bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30 font-bold">
                                停產
                              </span>
                            ) : (
                              <span className="text-[11px] px-2 py-0.5 rounded-md bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-bold inline-flex items-center gap-1">
                                <Calendar className="w-3 h-3" />
                                <span>暫時缺貨 {item.expected_restock_date ? `(預計 ${item.expected_restock_date})` : ''}</span>
                              </span>
                            )
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] font-mono">
                          <span>ID: {item.product_id}</span>
                          {item.barcode && <span>· 條碼: {item.barcode}</span>}
                          {item.category && <span className="text-indigo-700 dark:text-indigo-300">· {item.category}</span>}
                        </div>
                        <div className="flex items-center gap-1 text-xs text-[var(--text-secondary)]">
                          <Building2 className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                          <span className="truncate">{item.vendor_name}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenAdjustModal({ product: item.product, stockEntries: item.stock_entries })}
                        className={`inline-flex items-center gap-1 px-2.5 min-h-[38px] rounded-xl text-xs border font-mono tabular-nums shrink-0 cursor-pointer ${stockBadgeColor} ${operator !== 'admin' || item.is_paused ? 'opacity-60' : ''}`}
                      >
                        <span className="font-bold">{stockText}</span>
                        <Pencil className="w-3 h-3 opacity-60" />
                      </button>
                    </div>

                    <div>
                      <ProductSpecStockBadges product={item.product} stockEntries={item.stock_entries} size="xs" />
                    </div>

                    <div className="grid grid-cols-3 gap-2 ds-panel-elevated rounded-xl p-2.5 text-xs">
                      <div className="min-w-0">
                        <span className="block text-[11px] text-[var(--text-muted)]">安全水位</span>
                        <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">{item.min_stock} {item.unit}</span>
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[11px] text-[var(--text-muted)]">進價成本</span>
                        <span className="font-mono font-bold text-[var(--text-primary)] tabular-nums">${item.cost_price.toLocaleString()}</span>
                      </div>
                      <div className="min-w-0">
                        <span className="block text-[11px] text-[var(--text-muted)]">建議叫貨量</span>
                        {item.is_paused ? (
                          <span className={`text-[11px] font-bold ${item.is_discontinued ? 'text-rose-700 dark:text-rose-300' : 'text-amber-700 dark:text-amber-300'}`}>
                            {item.is_discontinued ? '停產禁採' : '缺貨禁採'}
                          </span>
                        ) : item.suggested_order_qty > 0 ? (
                          <span className="font-mono font-bold text-sky-700 dark:text-sky-300 tabular-nums">+ {item.suggested_order_qty} {item.unit}</span>
                        ) : (
                          <span className="text-xs text-[var(--text-muted)]">庫存充足</span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleOutOfStock(item.product_id)}
                          className={`inline-flex items-center gap-1 px-2.5 min-h-[38px] rounded-xl text-xs font-bold border cursor-pointer ${
                            item.is_discontinued
                              ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/35'
                              : item.is_paused
                                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/35'
                                : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                          }`}
                        >
                          {item.is_discontinued ? (
                            <span>已停產</span>
                          ) : item.is_paused ? (
                            <>
                              <PauseCircle className="w-3.5 h-3.5" />
                              <span>暫時缺貨</span>
                            </>
                          ) : (
                            <>
                              <PlayCircle className="w-3.5 h-3.5" />
                              <span>正常供應</span>
                            </>
                          )}
                        </button>

                        {item.on_order_qty > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-1 bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/35 rounded-lg font-mono tabular-nums text-xs font-bold">
                            <Truck className="w-3 h-3 shrink-0" />
                            <span>在途 {item.on_order_qty} {item.unit}</span>
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenAdjustModal({ product: item.product, stockEntries: item.stock_entries })}
                          className={`ds-btn ds-btn-secondary text-sky-700 dark:text-sky-300 ${operator !== 'admin' || item.is_paused ? 'opacity-45' : ''}`}
                        >
                          <Sliders className="w-3.5 h-3.5" />
                          <span>盤點</span>
                        </button>
                        <Link
                          to={`/add-product?editId=${encodeURIComponent(item.product_id)}`}
                          className="ds-icon-btn ds-btn-secondary"
                          title="編輯商品完整資料"
                        >
                          <Pencil className="w-4 h-4" />
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table View */}
            <div className="hidden md:block ds-panel rounded-2xl overflow-x-auto custom-scrollbar">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-[var(--bg-surface-elevated)] border-b border-[var(--border-hairline)] text-[var(--text-secondary)] font-bold">
                    <th className="p-3 text-center w-12">#</th>
                    <th className="p-3 min-w-[200px]">商品名稱 / 品牌</th>
                    <th className="p-3 min-w-[120px]">規格 / 型號</th>
                    <th className="p-3 min-w-[110px]">供應商</th>
                    <th className="p-3 text-right min-w-[120px]">現有總庫存</th>
                    <th className="p-3 text-right min-w-[90px]">安全水位</th>
                    <th className="p-3 text-right min-w-[100px]">進價成本</th>
                    <th className="p-3 text-center min-w-[120px]">建議叫貨量</th>
                    <th className="p-3 text-center min-w-[120px]">在途採購量</th>
                    <th className="p-3 text-center min-w-[120px]">狀態標記</th>
                    <th className="p-3 text-center min-w-[110px]">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {paginatedItems.map((item, idx) => {
                    const globalIndex = (safePage - 1) * pageSize + idx + 1;
                    const isOutOfStock = item.is_out_of_stock;
                    const isOut = item.is_out;
                    const isLow = item.is_low;

                    let stockBadgeColor = 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
                    let stockText = `${item.current_stock} ${item.unit}`;

                    if (isOutOfStock) {
                      stockBadgeColor = 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30';
                    } else if (isOut) {
                      stockBadgeColor = 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35 font-bold';
                      stockText = `缺貨 (0 ${item.unit})`;
                    } else if (isLow) {
                      stockBadgeColor = 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35 font-bold';
                      stockText = `偏低 (${item.current_stock} ${item.unit})`;
                    }

                    return (
                      <tr
                        key={item.product_id}
                        className={`hover:bg-[var(--bg-surface-hover)] transition-colors ${
                          isOutOfStock ? 'opacity-70' :
                          isOut ? 'bg-rose-500/[0.04]' :
                          isLow ? 'bg-amber-500/[0.03]' : ''
                        }`}
                      >
                        <td className="p-3 text-center font-mono tabular-nums text-[var(--text-muted)] font-semibold">
                          {globalIndex}
                        </td>

                        <td className="p-3">
                          <div className="space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-[var(--text-primary)] text-sm">
                                {item.name}
                              </span>
                              {item.brand && (
                                <span className="text-[11px] bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] px-1.5 py-0.5 rounded border border-[var(--border-hairline)] font-medium">
                                  {item.brand}
                                </span>
                              )}
                              {item.is_paused && (
                                item.is_discontinued ? (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30 font-bold shrink-0">
                                    停產
                                  </span>
                                ) : (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-bold shrink-0 inline-flex items-center gap-1">
                                    <Calendar className="w-2.5 h-2.5" />
                                    <span>暫時缺貨 {item.expected_restock_date ? `(預計 ${item.expected_restock_date})` : ''}</span>
                                  </span>
                                )
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)] font-mono">
                              <span>ID: {item.product_id}</span>
                              {item.barcode && <span>· 條碼: {item.barcode}</span>}
                              {item.category && (
                                <span className="text-indigo-700 dark:text-indigo-300">
                                  · {item.category}
                                </span>
                              )}
                            </div>
                          </div>
                        </td>

                        <td className="p-3">
                          <ProductSpecStockBadges product={item.product} stockEntries={item.stock_entries} size="xs" />
                        </td>

                        <td className="p-3">
                          <span className="text-[var(--text-secondary)] font-medium flex items-center gap-1">
                            <Building2 className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                            <span className="truncate max-w-[180px]" title={item.vendor_name}>
                              {item.vendor_name}
                            </span>
                          </span>
                        </td>

                        <td className="p-3 text-right font-mono tabular-nums">
                          <button
                            type="button"
                            onClick={() => onOpenAdjustModal({ product: item.product, stockEntries: item.stock_entries })}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs border font-mono transition-colors cursor-pointer ${stockBadgeColor} ${operator !== 'admin' || item.is_paused ? 'opacity-60' : ''}`}
                            title={operator !== 'admin' ? '僅管理員（admin）可調整庫存' : item.is_paused ? '商品暫停供應中' : '點擊直接快速調整庫存'}
                          >
                            <span className="font-bold">{stockText}</span>
                            <Pencil className="w-3 h-3 opacity-60 ml-0.5" />
                          </button>
                        </td>

                        <td className="p-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                          {item.min_stock} {item.unit}
                        </td>

                        <td className="p-3 text-right font-mono tabular-nums font-bold text-[var(--text-primary)]">
                          ${item.cost_price.toLocaleString()}
                        </td>

                        <td className="p-3 text-center">
                          {item.is_paused ? (
                            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md inline-block ${
                              item.is_discontinued
                                ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                                : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                            }`}>
                              {item.is_discontinued ? '停產禁採' : '缺貨禁採'}
                            </span>
                          ) : item.suggested_order_qty > 0 ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/30 rounded-md font-mono tabular-nums text-xs font-bold">
                              + {item.suggested_order_qty} {item.unit}
                            </span>
                          ) : (
                            <span className="text-[11px] text-[var(--text-muted)] font-mono">
                              庫存充足
                            </span>
                          )}
                        </td>

                        <td className="p-3 text-center">
                          {item.on_order_qty > 0 ? (
                            <div className="inline-flex flex-col items-center gap-0.5">
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-md font-mono tabular-nums text-xs font-bold">
                                <Truck className="w-3 h-3 shrink-0" />
                                <span>{item.on_order_qty} {item.unit}</span>
                              </span>
                              {item.active_pos_count > 0 && (
                                <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                  ({item.active_pos_count} 筆採購單)
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-[var(--text-muted)] font-mono">0</span>
                          )}
                        </td>

                        <td className="p-3 text-center">
                          <div className="flex flex-col items-center gap-1">
                            <button
                              type="button"
                              onClick={() => toggleOutOfStock(item.product_id)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer whitespace-nowrap ${
                                item.is_discontinued
                                  ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/35'
                                  : item.is_paused
                                    ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/35'
                                    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                              }`}
                              title={item.is_paused ? '點擊恢復正常供應' : '點擊標記為暫時缺貨'}
                            >
                              {item.is_discontinued ? (
                                <span>已停產</span>
                              ) : item.is_paused ? (
                                <>
                                  <PauseCircle className="w-3.5 h-3.5" />
                                  <span>暫時缺貨</span>
                                </>
                              ) : (
                                <>
                                  <PlayCircle className="w-3.5 h-3.5" />
                                  <span>正常供應</span>
                                </>
                              )}
                            </button>
                            {item.is_paused && item.expected_restock_date && (
                              <span className="text-[10px] text-amber-700 dark:text-amber-300 font-mono flex items-center gap-0.5">
                                <Calendar className="w-2.5 h-2.5" />
                                <span>{item.expected_restock_date}</span>
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onOpenAdjustModal({ product: item.product, stockEntries: item.stock_entries })}
                              className={`ds-btn ds-btn-secondary !h-8 !min-h-[32px] !px-2.5 text-sky-700 dark:text-sky-300 ${operator !== 'admin' || item.is_paused ? 'opacity-45' : ''}`}
                              title={operator !== 'admin' ? '僅管理員（admin）可調整庫存' : item.is_paused ? '商品暫停供應中' : '快速盤點庫存'}
                            >
                              <Sliders className="w-3 h-3" />
                              <span>盤點</span>
                            </button>

                            <Link
                              to={`/add-product?editId=${encodeURIComponent(item.product_id)}`}
                              className="ds-icon-btn ds-btn-secondary !h-8 !w-8 !min-h-[32px] !min-w-[32px]"
                              title="編輯商品完整資料"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </Link>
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
