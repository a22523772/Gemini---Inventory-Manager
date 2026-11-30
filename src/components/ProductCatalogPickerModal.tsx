import React, { useState, useMemo, useEffect } from 'react';
import { Product, Vendor } from '../lib/db';
import {
  useStore,
  getOnOrderStockQty,
  parseSpecifications,
  getProductStatusInfo,
  isSpecificationMatch,
  getTxTimestamp,
  resolveVendorThreshold
} from '../store/useStore';
import {
  Search, X, Plus, Minus, Check, Package,
  Filter, AlertCircle, Truck, Tag, AlertTriangle,
  Flame, ChevronDown, ChevronUp, Pencil
} from 'lucide-react';
import ProductSpecStockBadges from './ProductSpecStockBadges';

interface ProductCatalogPickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  vendors: Vendor[];
  stockMap: Map<string, number>;
  vendorMap: Map<string, string>;
  selectedItems: Array<{
    product_id: string;
    ordered_quantity: number;
    name?: string;
    product_name?: string;
    specification?: string;
    cost_price: number;
  }>;
  onAddProduct: (p: Product, qty?: number, specification?: string) => void;
  onUpdateQuantity: (productId: string, delta: number, specification?: string) => void;
  onAddCustomItem?: () => void;
  defaultVendorName?: string;
  selectedVendorId?: string;
  selectedVendorName?: string;
  currentOrderTotal?: number;
  vendorFreeShippingThresholds?: Record<string, number>;
  onUpdateVendorThreshold?: (vendorKey: string, threshold: number | undefined, vendorNameFallback?: string) => Promise<void> | void;
}

export default function ProductCatalogPickerModal({
  isOpen,
  onClose,
  products,
  vendors,
  stockMap,
  vendorMap,
  selectedItems,
  onAddProduct,
  onUpdateQuantity,
  onAddCustomItem,
  defaultVendorName,
  selectedVendorId,
  selectedVendorName,
  currentOrderTotal,
  vendorFreeShippingThresholds: propThresholds,
  onUpdateVendorThreshold
}: ProductCatalogPickerModalProps) {
  const {
    purchaseOrders,
    stock,
    transactions,
    vendorFreeShippingThresholds: storeThresholds,
    setVendorFreeShippingThreshold,
    showToast
  } = useStore();

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedVendorFilter, setSelectedVendorFilter] = useState<string>(defaultVendorName || 'ALL');
  const [hotSalesWindowDays, setHotSalesWindowDays] = useState<30 | 90>(30);
  const [hotOnlyCurrentVendor, setHotOnlyCurrentVendor] = useState<boolean>(false);
  const [showHotSection, setShowHotSection] = useState<boolean>(true);
  const [isEditingThreshold, setIsEditingThreshold] = useState<boolean>(false);
  const [thresholdInput, setThresholdInput] = useState<string>('');

  const thresholdsMap = propThresholds || storeThresholds;

  // Sync vendor filter when modal opens
  useEffect(() => {
    if (isOpen) {
      const initialVendor = defaultVendorName || selectedVendorName || 'ALL';
      setSelectedVendorFilter(initialVendor || 'ALL');
      setIsEditingThreshold(false);
    }
  }, [isOpen, defaultVendorName, selectedVendorName]);

  // Active vendor for threshold & hot-seller prioritization
  const activeVendorContext = useMemo(() => {
    const candidateName =
      selectedVendorFilter !== 'ALL'
        ? selectedVendorFilter
        : (selectedVendorName || defaultVendorName || '').trim();
    const candidateId = selectedVendorFilter !== 'ALL' ? '' : (selectedVendorId || '').trim();

    const matchedVendor = vendors.find(v => {
      const vid = String(v.vendor_id || '').trim().toLowerCase();
      const vname = String(v.vendor_name || v.name || '').trim().toLowerCase();
      return (
        (candidateId && vid === candidateId.toLowerCase()) ||
        (candidateName && (vname === candidateName.toLowerCase() || vid === candidateName.toLowerCase()))
      );
    });

    const resolvedName = matchedVendor
      ? (matchedVendor.vendor_name || matchedVendor.name || matchedVendor.vendor_id)
      : candidateName;
    const resolvedId = matchedVendor ? matchedVendor.vendor_id : candidateId || candidateName;
    const threshold = resolvedName || resolvedId
      ? resolveVendorThreshold(matchedVendor || resolvedId || resolvedName, thresholdsMap, vendors)
      : undefined;

    return {
      hasVendor: Boolean(resolvedName || resolvedId),
      vendorId: resolvedId,
      vendorName: resolvedName || resolvedId,
      matchedVendor,
      threshold
    };
  }, [selectedVendorFilter, selectedVendorName, defaultVendorName, selectedVendorId, vendors, thresholdsMap]);

  // Compute live PO total
  const liveOrderTotal = useMemo(() => {
    if (typeof currentOrderTotal === 'number' && !isNaN(currentOrderTotal)) {
      return currentOrderTotal;
    }
    return selectedItems.reduce(
      (sum, it) => sum + (Number(it.ordered_quantity) || 0) * (Number(it.cost_price) || 0),
      0
    );
  }, [currentOrderTotal, selectedItems]);

  // Helper to check if product belongs to active vendor
  const isProductOfActiveVendor = useMemo(() => {
    if (!activeVendorContext.hasVendor) return () => false;
    const targetId = activeVendorContext.vendorId.toLowerCase();
    const targetName = activeVendorContext.vendorName.toLowerCase();
    return (p: Product) => {
      const pVid = String(p.vendor_id || '').trim().toLowerCase();
      const pVname = String(vendorMap.get(p.vendor_id) || (p as any).vendor_name || '').trim().toLowerCase();
      return Boolean(
        (targetId && pVid === targetId) ||
        (targetName && (pVname === targetName || pVid === targetName || (pVname && pVname.includes(targetName)) || (pVname && targetName.includes(pVname))))
      );
    };
  }, [activeVendorContext, vendorMap]);

  // Aggregate outbound sales for 30d or 90d hot sellers (prioritizing active vendor)
  const hotSellerProducts = useMemo(() => {
    const now = Date.now();
    const cutoff = now - hotSalesWindowDays * 24 * 60 * 60 * 1000;
    const salesByPid = new Map<string, number>();
    const salesByName = new Map<string, number>();

    (transactions || []).forEach(t => {
      const tType = String(t.type || '').trim().toLowerCase();
      const isOutbound =
        tType === 'stock_out' ||
        tType.startsWith('stock_out') ||
        (tType !== 'stock_in' && tType !== 'adjust' && (Boolean(t.online_order_id) || Boolean(t.platform)));
      if (!isOutbound) return;

      const ts = getTxTimestamp(t.date);
      if (!ts || ts < cutoff) return;

      const qty = Math.abs(Number(t.quantity) || 0);
      if (qty <= 0) return;

      const pid = String(t.product_id || '').trim().toLowerCase();
      const pname = String(t.product_name || t.name || '').trim().toLowerCase();
      if (pid) salesByPid.set(pid, (salesByPid.get(pid) || 0) + qty);
      if (pname) salesByName.set(pname, (salesByName.get(pname) || 0) + qty);
    });

    const ranked = products
      .filter(p => !getProductStatusInfo(p).isPaused)
      .map(p => {
        const pidKey = String(p.product_id || '').trim().toLowerCase();
        const nameKey = String(p.name || '').trim().toLowerCase();
        const soldQty = (pidKey ? salesByPid.get(pidKey) || 0 : 0) || (nameKey ? salesByName.get(nameKey) || 0 : 0);
        const sameVendor = isProductOfActiveVendor(p);
        return {
          product: p,
          soldQty,
          sameVendor
        };
      })
      .filter(entry => {
        if (entry.soldQty <= 0) return false;
        if (hotOnlyCurrentVendor && activeVendorContext.hasVendor && !entry.sameVendor) return false;
        return true;
      })
      .sort((a, b) => {
        if (activeVendorContext.hasVendor && a.sameVendor !== b.sameVendor) {
          return a.sameVendor ? -1 : 1;
        }
        return b.soldQty - a.soldQty;
      });

    return ranked.slice(0, 10);
  }, [products, transactions, hotSalesWindowDays, hotOnlyCurrentVendor, activeVendorContext.hasVendor, isProductOfActiveVendor]);

  // Extract all categories
  const categories = useMemo(() => {
    const set = new Set<string>();
    products.forEach(p => {
      if (p.category && p.category.trim()) {
        set.add(p.category.trim());
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
  }, [products]);

  // Filter products
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const pName = (p.name || '').toLowerCase();
      const pId = (p.product_id || '').toLowerCase();
      const pSpec = (p.specification || '').toLowerCase();
      const pBarcode = (p.barcode || '').toLowerCase();
      const pCategory = (p.category || '').toLowerCase();
      const pVendorId = (p.vendor_id || '').toLowerCase();
      const pVendorName = (vendorMap.get(p.vendor_id) || '').toLowerCase();

      if (selectedCategory !== 'ALL' && (p.category || '').trim() !== selectedCategory) {
        return false;
      }

      if (selectedVendorFilter !== 'ALL') {
        const vFilterLower = selectedVendorFilter.toLowerCase();
        const matchesVendor =
          pVendorId === vFilterLower ||
          pVendorName === vFilterLower ||
          (pVendorName && pVendorName.includes(vFilterLower)) ||
          (pVendorName && vFilterLower.includes(pVendorName));
        if (!matchesVendor) return false;
      }

      if (searchTerm.trim()) {
        const term = searchTerm.trim().toLowerCase();
        const matches =
          pName.includes(term) ||
          pId.includes(term) ||
          pSpec.includes(term) ||
          pBarcode.includes(term) ||
          pCategory.includes(term) ||
          pVendorName.includes(term);
        if (!matches) return false;
      }

      return true;
    });
  }, [products, searchTerm, selectedCategory, selectedVendorFilter, vendorMap]);

  if (!isOpen) return null;

  const totalSelectedCount = selectedItems.reduce((acc, it) => acc + (it.ordered_quantity || 1), 0);
  const totalSelectedKinds = selectedItems.length;

  const thresholdValue = activeVendorContext.threshold;
  const thresholdRemaining = thresholdValue ? Math.max(0, thresholdValue - liveOrderTotal) : 0;
  const thresholdProgress = thresholdValue ? Math.min(100, Math.round((liveOrderTotal / thresholdValue) * 100)) : 0;
  const isThresholdMet = Boolean(thresholdValue && liveOrderTotal >= thresholdValue);

  const handleSaveThresholdInline = async () => {
    if (!activeVendorContext.hasVendor) return;
    const parsed = Number(thresholdInput);
    const nextVal = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : undefined;
    const updater = onUpdateVendorThreshold || setVendorFreeShippingThreshold;
    await updater(activeVendorContext.vendorId || activeVendorContext.vendorName, nextVal, activeVendorContext.vendorName);
    setIsEditingThreshold(false);
    showToast(
      nextVal
        ? `✅ 已設定「${activeVendorContext.vendorName}」免運門檻 $${nextVal.toLocaleString()}`
        : `ℹ️ 已清除「${activeVendorContext.vendorName}」免運門檻設定`
    );
  };

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[110] flex items-center justify-center p-2 sm:p-5 animate-in fade-in duration-150">
      <div className="w-full max-w-6xl 2xl:max-w-7xl bg-slate-900 border border-white/15 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-slate-950/90 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-indigo-500/15 text-indigo-400 border border-indigo-500/30 rounded-xl">
              <Package className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white flex items-center gap-2 flex-wrap">
                <span>挑選商品加入採購清單</span>
                <span className="text-xs px-2 py-0.5 bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 rounded font-mono tabular-nums">
                  系統建檔共 {products.length} 項
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                可依品名、類別或供應商篩選，並可利用熱賣商品推薦快速湊足廠商免運門檻
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 rounded-xl border border-white/10 transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Free-Shipping Threshold Live Bar */}
        {activeVendorContext.hasVendor && (
          <div className="px-4 py-2.5 bg-slate-950/75 border-b border-white/10 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="inline-flex items-center gap-1.5 font-bold text-white">
                  <Truck className="w-4 h-4 text-sky-400 shrink-0" />
                  <span>{activeVendorContext.vendorName}</span>
                </span>
                <span className="text-slate-400 font-mono tabular-nums">
                  目前採購：<strong className="text-white">${liveOrderTotal.toLocaleString()}</strong>
                </span>
                {thresholdValue ? (
                  <>
                    <span className="text-slate-500">/</span>
                    <span className="text-slate-300 font-mono tabular-nums">
                      免運門檻 <strong>${thresholdValue.toLocaleString()}</strong>
                    </span>
                    {isThresholdMet ? (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-bold font-mono tabular-nums">
                        已達免運門檻
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 text-amber-300 font-bold font-mono tabular-nums">
                        還差 ${thresholdRemaining.toLocaleString()} 達免運
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-slate-400">尚未設定免運門檻</span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isEditingThreshold ? (
                  <div className="flex items-center gap-1.5">
                    <div className="relative">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 font-mono">$</span>
                      <input
                        type="number"
                        min="0"
                        step="100"
                        autoFocus
                        value={thresholdInput}
                        onChange={(e) => setThresholdInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveThresholdInline();
                          }
                        }}
                        placeholder="輸入金額 (0清除)"
                        className="w-32 bg-slate-900 border border-indigo-400 rounded-lg pl-5 pr-2 py-1 text-xs font-mono tabular-nums text-white focus:outline-none"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveThresholdInline}
                      className="px-2.5 py-1 bg-indigo-500 hover:bg-indigo-400 text-slate-950 font-bold rounded-lg text-xs"
                    >
                      儲存
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditingThreshold(false)}
                      className="px-2 py-1 bg-white/5 hover:bg-white/10 text-slate-300 rounded-lg text-xs"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setThresholdInput(thresholdValue ? String(thresholdValue) : '');
                      setIsEditingThreshold(true);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Pencil className="w-3 h-3 text-sky-400" />
                    <span>{thresholdValue ? '調整門檻' : '設定免運門檻'}</span>
                  </button>
                )}
              </div>
            </div>

            {thresholdValue ? (
              <div className="mt-2 h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${isThresholdMet ? 'bg-emerald-400' : 'bg-amber-400'}`}
                  style={{ width: `${thresholdProgress}%` }}
                />
              </div>
            ) : null}
          </div>
        )}

        {/* Filter Controls Bar */}
        <div className="p-4 bg-slate-950/60 border-b border-white/10 space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            {/* Search Input */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                autoFocus
                placeholder="搜尋商品品名、貨號編號、條碼、規格、類別..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-9 py-2.5 bg-white/5 border border-white/15 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:bg-white/10 transition-all"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Vendor Filter */}
            <div className="sm:w-56 shrink-0">
              <select
                value={selectedVendorFilter}
                onChange={(e) => setSelectedVendorFilter(e.target.value)}
                className="w-full bg-slate-900 border border-white/15 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="ALL">全部供應商 ({products.length})</option>
                {vendors.map(v => (
                  <option key={v.vendor_id} value={v.vendor_name || v.name || v.vendor_id}>
                    {v.vendor_name || v.name || v.vendor_id}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Category Filter Strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar text-xs">
            <span className="text-[11px] text-slate-400 shrink-0 mr-1 flex items-center gap-1">
              <Filter className="w-3 h-3" /> 類別：
            </span>
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold shrink-0 transition-all ${
                selectedCategory === 'ALL'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-white/5 text-slate-300 hover:bg-white/10 border border-white/5'
              }`}
            >
              全部 ({products.length})
            </button>
            {categories.map(cat => {
              const count = products.filter(p => (p.category || '').trim() === cat).length;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium shrink-0 transition-all ${
                    selectedCategory === cat
                      ? 'bg-indigo-600 text-white shadow-sm font-bold'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10 border border-white/5'
                  }`}
                >
                  {cat} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content: Hot Sellers + Product Catalog */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar min-h-[300px]">
          {/* Hot Sellers Recommendation Section */}
          <div className="bg-slate-950/60 border border-amber-500/25 rounded-xl p-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Flame className="w-4 h-4 text-amber-400 shrink-0" />
                <span className="text-xs font-black text-white">熱賣商品推薦（方便加購湊免運）</span>
                <span className="text-[11px] text-slate-400">
                  {activeVendorContext.hasVendor
                    ? `優先排序「${activeVendorContext.vendorName}」熱賣品`
                    : '依近期出貨總銷量排序'}
                </span>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <div className="inline-flex rounded-lg border border-white/10 bg-slate-900 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setHotSalesWindowDays(30)}
                    className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                      hotSalesWindowDays === 30 ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    近 30 天
                  </button>
                  <button
                    type="button"
                    onClick={() => setHotSalesWindowDays(90)}
                    className={`px-2.5 py-1 rounded-md font-bold transition-colors ${
                      hotSalesWindowDays === 90 ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    近 90 天
                  </button>
                </div>

                {activeVendorContext.hasVendor && (
                  <button
                    type="button"
                    onClick={() => setHotOnlyCurrentVendor(prev => !prev)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                      hotOnlyCurrentVendor
                        ? 'bg-indigo-500/20 border-indigo-400 text-indigo-200'
                        : 'bg-white/5 border-white/10 text-slate-300 hover:text-white'
                    }`}
                  >
                    {hotOnlyCurrentVendor ? '僅看本廠商熱賣' : '優先本廠商 / 含全館'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowHotSection(prev => !prev)}
                  className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white border border-white/10"
                  title={showHotSection ? '收合熱賣推薦' : '展開熱賣推薦'}
                >
                  {showHotSection ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>

            {showHotSection && (
              hotSellerProducts.length === 0 ? (
                <div className="py-4 px-3 text-center text-xs text-slate-400 bg-slate-900/50 rounded-lg border border-white/5">
                  近 {hotSalesWindowDays} 天尚無符合條件的出貨銷量紀錄
                  {hotOnlyCurrentVendor ? '（可切換為「優先本廠商 / 含全館」查看全部熱賣商品）' : ''}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                  {hotSellerProducts.map(({ product: hp, soldQty, sameVendor }) => {
                    const subSpecs = parseSpecifications(hp.specification);
                    const hasMultipleSpecs = subSpecs.length > 1;
                    const addedQty = selectedItems
                      .filter(it => it.product_id === hp.product_id)
                      .reduce((sum, it) => sum + (Number(it.ordered_quantity) || 0), 0);
                    const inStock = stockMap.get(hp.product_id) || 0;
                    const hpVendorName = vendorMap.get(hp.vendor_id) || (hp as any).vendor_name || '';

                    return (
                      <div
                        key={`hot-${hp.product_id}`}
                        className={`p-2.5 rounded-xl border flex flex-col justify-between gap-2 ${
                          addedQty > 0
                            ? 'bg-indigo-950/35 border-indigo-400/50'
                            : 'bg-slate-900/80 border-white/10'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="font-bold text-xs text-white truncate" title={hp.name}>
                              {hp.name}
                            </p>
                            <div className="flex items-center gap-1.5 flex-wrap mt-0.5 text-[10px] text-slate-400 font-mono tabular-nums">
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold">
                                近{hotSalesWindowDays}天售 {soldQty}
                              </span>
                              {sameVendor && (
                                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 font-semibold">
                                  同廠商
                                </span>
                              )}
                              {!sameVendor && hpVendorName && (
                                <span className="truncate max-w-[90px]">{hpVendorName}</span>
                              )}
                            </div>
                          </div>
                          <div className="text-right shrink-0 font-mono tabular-nums">
                            <span className="block text-xs font-bold text-amber-300">${hp.cost_price || 0}</span>
                            <span className="text-[10px] text-sky-300">現存 {inStock}</span>
                          </div>
                        </div>

                        {hasMultipleSpecs ? (
                          <div className="flex items-center gap-1 flex-wrap pt-1 border-t border-white/5">
                            {subSpecs.slice(0, 4).map(spec => {
                              const sQty = selectedItems
                                .filter(
                                  it =>
                                    it.product_id === hp.product_id &&
                                    (it.specification || '').trim().toLowerCase() === spec.trim().toLowerCase()
                                )
                                .reduce((s, it) => s + (Number(it.ordered_quantity) || 0), 0);
                              return (
                                <button
                                  key={spec}
                                  type="button"
                                  onClick={() => onAddProduct(hp, 1, spec)}
                                  className={`px-2 py-1 rounded text-[10px] font-bold border transition-colors ${
                                    sQty > 0
                                      ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                                      : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-200'
                                  }`}
                                >
                                  + {spec} {sQty > 0 ? `(${sQty})` : ''}
                                </button>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                            <span className="text-[10px] text-slate-400 truncate">
                              {hp.specification || hp.product_id}
                            </span>
                            {addedQty > 0 ? (
                              <div className="flex items-center gap-1 bg-slate-950 border border-indigo-500/40 rounded-lg p-0.5">
                                <button
                                  type="button"
                                  onClick={() => onUpdateQuantity(hp.product_id, -1, hp.specification)}
                                  className="p-1 hover:bg-white/10 text-slate-300 hover:text-white rounded"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="px-1.5 font-mono font-bold text-xs text-indigo-300 tabular-nums">
                                  {addedQty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onUpdateQuantity(hp.product_id, 1, hp.specification)}
                                  className="p-1 hover:bg-white/10 text-indigo-300 hover:text-white rounded"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onAddProduct(hp, 1, hp.specification)}
                                className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[11px] flex items-center gap-1 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>加購</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )
            )}
          </div>

          {/* Standard Product Catalog Grid */}
          {filteredProducts.length === 0 ? (
            <div className="text-center py-12 px-4 space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto text-slate-400">
                <AlertCircle className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-slate-300">找不到符合條件的建檔商品</p>
                <p className="text-xs text-slate-500">
                  {searchTerm ? `搜尋「${searchTerm}」無結果` : '目前此篩選條件下沒有商品'}
                </p>
              </div>
              {onAddCustomItem && (
                <button
                  type="button"
                  onClick={() => {
                    onAddCustomItem();
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold shadow-lg shadow-indigo-600/20"
                >
                  <Plus className="w-4 h-4" />
                  <span>直接新增自訂採購品項 (非建檔商品)</span>
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {filteredProducts.map(p => {
                const statusInfo = getProductStatusInfo(p);
                const isBlocked = statusInfo.isPaused;
                const subSpecs = parseSpecifications(p.specification);
                const hasMultipleSpecs = subSpecs.length > 1;
                const totalProductQty = selectedItems
                  .filter(it => it.product_id === p.product_id)
                  .reduce((sum, it) => sum + (Number(it.ordered_quantity) || 0), 0);
                const inStock = stockMap.get(p.product_id) || 0;
                const onOrderQty = getOnOrderStockQty(purchaseOrders, p.product_id, undefined, transactions);
                const vName = vendorMap.get(p.vendor_id) || (p as any).vendor_name || '';

                return (
                  <div
                    key={p.product_id}
                    className={`p-3 rounded-xl border transition-all flex flex-col justify-between gap-2.5 ${
                      isBlocked
                        ? 'bg-rose-950/20 border-rose-500/30 opacity-75'
                        : totalProductQty > 0
                        ? 'bg-indigo-950/30 border-indigo-500/50 shadow-sm shadow-indigo-500/10'
                        : 'bg-white/5 hover:bg-white/[0.08] border-white/10'
                    }`}
                  >
                    {/* Top row: Title and info */}
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-bold text-xs text-white line-clamp-2 leading-relaxed flex items-center gap-1.5">
                          {p.name}
                        </span>
                        {isBlocked ? (
                          <span className="shrink-0 text-[10px] px-2 py-0.5 bg-rose-500/20 text-rose-300 border border-rose-500/30 rounded font-bold flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 text-rose-400" />
                            {statusInfo.isDiscontinued ? '停產' : `缺貨 (${statusInfo.expectedDate || '未定'})`}
                          </span>
                        ) : totalProductQty > 0 ? (
                          <span className="shrink-0 text-[10px] px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 rounded font-bold font-mono tabular-nums">
                            已挑選 x{totalProductQty}
                          </span>
                        ) : null}
                      </div>

                      {/* Specs & Tags */}
                      <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-400">
                        <span className="font-mono text-slate-500 text-[10px]">{p.product_id}</span>
                        {p.specification && (
                          <span className="bg-white/5 px-1.5 py-0.5 rounded text-slate-300 border border-white/5">
                            {p.specification}
                          </span>
                        )}
                        {p.category && (
                          <span className="text-slate-400">
                            • {p.category}
                          </span>
                        )}
                        {vName && (
                          <span className="text-slate-400">
                            • 廠商: {vName}
                          </span>
                        )}
                      </div>
                      <div className="pt-1">
                        <ProductSpecStockBadges product={p} size="xs" />
                      </div>
                    </div>

                    {/* Stock, On-Order & Cost info */}
                    <div className="flex items-center justify-between pt-2 border-t border-white/5 text-xs flex-wrap gap-2">
                      <div className="flex items-center gap-2.5 flex-wrap font-mono tabular-nums">
                        <span className="text-[11px] text-slate-400">
                          現存: <strong className="text-sky-300">{inStock}</strong>
                        </span>
                        {onOrderQty > 0 ? (
                          <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded font-bold">
                            <Truck className="w-3 h-3 text-amber-400" />
                            <span>在途: {onOrderQty}</span>
                          </span>
                        ) : (
                          <span className="text-[11px] text-slate-500">
                            在途: 0
                          </span>
                        )}
                        <span className="text-[11px] text-slate-400">
                          進價: <strong className="text-amber-300">${p.cost_price || 0}</strong>
                        </span>
                      </div>

                      {!hasMultipleSpecs && (
                        <div>
                          {isBlocked ? (
                            <span className="text-xs px-2.5 py-1 bg-rose-950/40 text-rose-400 border border-rose-500/30 rounded-lg font-bold">
                              禁止採購
                            </span>
                          ) : totalProductQty > 0 ? (
                            <div className="flex items-center gap-1.5 bg-slate-900 border border-indigo-500/40 rounded-lg p-0.5">
                              <button
                                type="button"
                                onClick={() => onUpdateQuantity(p.product_id, -1, p.specification)}
                                className="p-1 hover:bg-white/10 text-slate-300 hover:text-white rounded transition-colors"
                                title="減少 1"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span className="px-2 font-mono font-bold text-xs text-indigo-300 tabular-nums">
                                {totalProductQty}
                              </span>
                              <button
                                type="button"
                                onClick={() => onUpdateQuantity(p.product_id, 1, p.specification)}
                                className="p-1 hover:bg-white/10 text-indigo-300 hover:text-white rounded transition-colors"
                                title="增加 1"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onAddProduct(p, 1, p.specification)}
                              className="flex items-center gap-1 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold shadow-sm transition-all cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>加入清單</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Multi-specification sub-grid */}
                    {hasMultipleSpecs && (
                      <div className="space-y-1.5 pt-2 border-t border-white/5 bg-white/[0.02] -mx-3 -mb-3 p-3 rounded-b-xl">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-400 flex items-center gap-1 font-medium">
                            <Tag className="w-3 h-3 text-indigo-400" />
                            <span>多規格選購 ({subSpecs.length} 款)：</span>
                          </span>
                          {!isBlocked && (
                            <button
                              type="button"
                              onClick={() => {
                                subSpecs.forEach(spec => {
                                  onAddProduct(p, 1, spec);
                                });
                              }}
                              className="text-[10px] text-indigo-400 hover:text-indigo-300 font-bold px-1.5 py-0.5 rounded hover:bg-white/5 transition-colors"
                            >
                              + 全規格各一
                            </button>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {subSpecs.map(spec => {
                            const specQty = selectedItems
                              .filter(it => it.product_id === p.product_id && (it.specification || '').trim().toLowerCase() === spec.trim().toLowerCase())
                              .reduce((sum, it) => sum + (Number(it.ordered_quantity) || 0), 0);

                            const currentSpecStock = (stock || []).filter(s =>
                              String(s.product_id || '').toLowerCase() === String(p.product_id).toLowerCase() &&
                              isSpecificationMatch(s.specification, spec)
                            ).reduce((acc, s) => acc + (Number(s.quantity) || 0), 0);

                            return (
                              <div key={spec} className="flex items-center justify-between bg-white/[0.04] border border-white/5 rounded-lg px-2 py-1 gap-1">
                                <div className="flex items-center gap-1.5 min-w-0 flex-1 mr-1">
                                  <span className="text-xs text-slate-200 font-medium break-words max-w-[140px]" title={spec}>
                                    {spec}
                                  </span>
                                  <span className={`text-[10px] font-mono px-1 rounded tabular-nums ${currentSpecStock > 0 ? 'text-sky-300 bg-sky-500/10 border border-sky-500/20' : 'text-slate-500 bg-white/5 border border-white/5'}`} title={`現有庫存: ${currentSpecStock}`}>
                                    {currentSpecStock}
                                  </span>
                                </div>
                                {isBlocked ? (
                                  <span className="text-[10px] text-rose-400 font-bold">不可採購</span>
                                ) : specQty > 0 ? (
                                  <div className="flex items-center gap-1 bg-slate-900 border border-indigo-500/40 rounded p-0.5">
                                    <button
                                      type="button"
                                      onClick={() => onUpdateQuantity(p.product_id, -1, spec)}
                                      className="p-0.5 hover:bg-white/10 text-slate-300 hover:text-white rounded"
                                    >
                                      <Minus className="w-3 h-3" />
                                    </button>
                                    <span className="px-1 font-mono font-bold text-[11px] text-indigo-300 tabular-nums">
                                      {specQty}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => onUpdateQuantity(p.product_id, 1, spec)}
                                      className="p-0.5 hover:bg-white/10 text-indigo-300 hover:text-white rounded"
                                    >
                                      <Plus className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onAddProduct(p, 1, spec)}
                                    className="text-[10px] px-2 py-0.5 bg-indigo-600/80 hover:bg-indigo-600 text-white rounded font-bold transition-colors"
                                  >
                                    + 選購
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Summary & Confirmation */}
        <div className="p-4 bg-slate-950 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-3 text-xs text-slate-300 flex-wrap font-mono tabular-nums">
            {onAddCustomItem && (
              <button
                type="button"
                onClick={() => {
                  onAddCustomItem();
                  onClose();
                }}
                className="text-xs text-indigo-400 hover:text-indigo-300 underline cursor-pointer flex items-center gap-1 font-sans"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>手動新增未建檔自訂品項</span>
              </button>
            )}
            <span className="text-slate-600">|</span>
            <span className="font-sans">
              已挑選：<strong className="text-indigo-300 font-mono font-bold">{totalSelectedKinds}</strong> 種品項（共 <strong className="text-indigo-300 font-mono font-bold">{totalSelectedCount}</strong> 件）
            </span>
            <span className="text-slate-600">•</span>
            <span>
              金額：<strong className="text-amber-300 font-bold">${liveOrderTotal.toLocaleString()}</strong>
              {thresholdValue ? (
                <span className={`ml-2 ${isThresholdMet ? 'text-emerald-300' : 'text-amber-300'}`}>
                  ({isThresholdMet ? '已達免運' : `差 $${thresholdRemaining.toLocaleString()} 免運`})
                </span>
              ) : null}
            </span>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-initial px-6 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white font-extrabold rounded-xl text-xs shadow-lg shadow-indigo-600/20 transition-all cursor-pointer flex items-center justify-center gap-1.5 min-h-[40px]"
            >
              <Check className="w-4 h-4" />
              <span>挑選完成 ({totalSelectedKinds} 項)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
