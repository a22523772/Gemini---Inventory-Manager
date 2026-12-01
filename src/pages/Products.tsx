import React, { useState, useMemo, useEffect } from 'react';
import { useStore, getProductStatusInfo, ProductStatusInfo, getProductSpecifications, formatConsistentTxDate } from '../store/useStore';
import { Search, ScanBarcode, PackageOpen, Pencil, Trash2, MoreHorizontal, Filter, AlertCircle, Clock, ArrowUpDown, SlidersHorizontal, X, PauseCircle, PlayCircle, Layers, TableProperties, TrendingUp, ClipboardList, Ban, Calendar, RefreshCw, ChevronDown, ChevronUp, Plus, Minus, Building2 } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { differenceInDays } from 'date-fns';
import QuantityInput from '../components/QuantityInput';
import ReplenishmentOverview from '../components/ReplenishmentOverview';
import ProductCompactView from '../components/ProductCompactView';
import ProductSpecStockBadges from '../components/ProductSpecStockBadges';
import SearchableFilterSelect, { matchesSearchableFilter, FilterSelectOption } from '../components/SearchableFilterSelect';

type SortType = 'name_asc' | 'name_desc' | 'newest' | 'stock_low' | 'stock_high';

export default function Products() {
  const { products, stock, deleteProduct, showToast, vendors, operator, lowStockAlertEnabled, expiryThreshold, productsPageState, setProductsPageState, toggleDiscontinued, toggleOutOfStock, setProductAvailability, refreshProducts } = useStore();
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchParams] = useSearchParams();
  const [activeTab, setActiveTab] = useState<'list' | 'compact' | 'replenishment'>(
    (productsPageState.activeTab as any) || 
    (searchParams.get('tab') === 'compact' ? 'compact' : searchParams.get('tab') === 'replenish' ? 'replenishment' : 'list')
  );
  const [searchTerm, setSearchTerm] = useState(productsPageState.searchTerm || searchParams.get('pid') || '');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showFilters, setShowFilters] = useState(productsPageState.showFilters);
  const [filterBrand, setFilterBrand] = useState(productsPageState.filterBrand);
  const [filterCategory, setFilterCategory] = useState(productsPageState.filterCategory);
  const [filterVendor, setFilterVendor] = useState(productsPageState.filterVendor);
  const [filterDiscontinued, setFilterDiscontinued] = useState<'all' | 'active' | 'out_of_stock' | 'discontinued' | 'paused'>(
    (productsPageState.filterDiscontinued as any) || 'all'
  );
  const [sortOrder, setSortOrder] = useState<SortType>((productsPageState.sortOrder as SortType) || 'name_asc');
  const navigate = useNavigate();

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(24);

  // Adjust stock modal state
  const [adjustGroup, setAdjustGroup] = useState<any | null>(null);
  const [selectedStockId, setSelectedStockId] = useState<string>('');
  const [targetQty, setTargetQty] = useState<string>('0');
  const [adjustNote, setAdjustNote] = useState<string>('盤點校正');
  const [adjustSpec, setAdjustSpec] = useState<string>('');
  const [adjustLocation, setAdjustLocation] = useState<string>('倉庫');
  const [adjustFloor, setAdjustFloor] = useState<string>('1F');
  const [adjustArea, setAdjustArea] = useState<string>('A區');
  const [adjustExpiry, setAdjustExpiry] = useState<string>('');
  const [isSubmittingAdjust, setIsSubmittingAdjust] = useState<boolean>(false);

  const openAdjustModal = (group: any, stockEntry?: any) => {
    if (operator !== 'admin') {
      showToast('❌ 僅管理員（admin）能進行庫存盤點與調整！');
      return;
    }
    const statusInfo = getProductStatusInfo(group.product);
    if (statusInfo.isPaused) {
      showToast(`❌ 【${group.product.name}】目前為「${statusInfo.isDiscontinued ? '停產' : '暫時缺貨'}」狀態，禁止進行庫存調整操作！`);
      return;
    }

    setAdjustGroup(group);
    const chosen = stockEntry || (group.stockEntries && group.stockEntries.length > 0 ? group.stockEntries[0] : null);
    if (chosen) {
      setSelectedStockId(chosen.stock_id);
      setTargetQty(String(chosen.quantity));
      setAdjustSpec(chosen.specification || '');
      setAdjustLocation(chosen.location || '倉庫');
      setAdjustFloor(chosen.floor || '1F');
      setAdjustArea(chosen.area || 'A區');
      setAdjustExpiry(chosen.expiry_date || '');
    } else {
      const specs = getProductSpecifications(group.product.product_id, products, stock);
      setSelectedStockId('');
      setTargetQty('0');
      setAdjustSpec(specs[0] || '');
      setAdjustLocation('倉庫');
      setAdjustFloor('1F');
      setAdjustArea('A區');
      setAdjustExpiry('');
    }
    setAdjustNote('盤點校正');
  };

  const handleStockEntryChange = (stockId: string) => {
    setSelectedStockId(stockId);
    if (adjustGroup) {
      const entry = adjustGroup.stockEntries.find((s: any) => s.stock_id === stockId);
      if (entry) {
        setTargetQty(String(entry.quantity));
        setAdjustSpec(entry.specification || '');
        setAdjustLocation(entry.location || '倉庫');
        setAdjustFloor(entry.floor || '1F');
        setAdjustArea(entry.area || 'A區');
        setAdjustExpiry(entry.expiry_date || '');
      }
    }
  };

  const handleConfirmAdjust = async () => {
    if (!adjustGroup || isSubmittingAdjust) return;
    if (operator !== 'admin') {
      showToast('❌ 僅管理員（admin）能進行庫存盤點與調整！');
      return;
    }
    const p = adjustGroup.product;
    const statusInfo = getProductStatusInfo(p);
    if (statusInfo.isPaused) {
      showToast(`❌ 【${p.name}】為「${statusInfo.isDiscontinued ? '停產' : '暫時缺貨'}」狀態，禁止調整庫存！`);
      return;
    }

    const parsedQty = Number(targetQty);
    if (isNaN(parsedQty) || parsedQty < 0) {
      showToast('❌ 請輸入有效的庫存數量（不可為負數）！');
      return;
    }

    const currentEntry = (adjustGroup.stockEntries || []).find((s: any) => s.stock_id === selectedStockId) || (adjustGroup.stockEntries || [])[0];
    if (!currentEntry && parsedQty === 0) {
      showToast('❌ 此商品目前無庫存批次，若要建立新庫存請輸入大於 0 的數量！');
      return;
    }

    setIsSubmittingAdjust(true);
    try {
      const prevQty = currentEntry ? Number(currentEntry.quantity) || 0 : 0;
      const delta = parsedQty - prevQty;
      const deltaStr = delta >= 0 ? `+${delta}` : `${delta}`;
      const changeNote = `[${deltaStr}=${parsedQty}] ${adjustNote.trim() || '盤點校正'}`.trim();

      const payload = {
        stock_id: currentEntry?.stock_id || undefined,
        product_id: p.product_id,
        name: p.name,
        product_name: p.name,
        quantity: parsedQty,
        delta: delta,
        final_quantity: parsedQty,
        location: (currentEntry ? currentEntry.location : adjustLocation).trim() || '倉庫',
        floor: (currentEntry ? currentEntry.floor : adjustFloor).trim() || '1F',
        area: (currentEntry ? currentEntry.area : adjustArea).trim() || 'A區',
        expiry_date: (currentEntry ? currentEntry.expiry_date : adjustExpiry) || '',
        specification: (currentEntry ? currentEntry.specification : adjustSpec) || '',
        date: formatConsistentTxDate(new Date()),
        note: changeNote,
        operator: useStore.getState().operator
      };

      await useStore.getState().enqueueAction('adjustStock', payload);
      let successMsg = '✅ 庫存已成功調整！(離線緩存中)';
      if (navigator.onLine) {
        successMsg = '✅ 庫存已成功調整！';
      }
      showToast(successMsg);
      setAdjustGroup(null);
    } catch (err: any) {
      showToast('❌ 調整失敗: ' + (err.message || '未知錯誤'));
    } finally {
      setIsSubmittingAdjust(false);
    }
  };

  const now = new Date();

  useEffect(() => {
    const pid = searchParams.get('pid');
    if (pid) {
      setSearchTerm(pid);
    }
    const tabParam = searchParams.get('tab');
    if (tabParam === 'replenish') {
      setActiveTab('replenishment');
    }
  }, [searchParams]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterBrand, filterCategory, filterVendor, filterDiscontinued, sortOrder, pageSize]);

  useEffect(() => {
    setProductsPageState({
      activeTab,
      searchTerm,
      filterBrand,
      filterCategory,
      filterVendor,
      filterDiscontinued,
      sortOrder,
      showFilters
    });
  }, [activeTab, searchTerm, filterBrand, filterCategory, filterVendor, filterDiscontinued, sortOrder, showFilters, setProductsPageState]);

  // Extract unique brands and categories for dropdowns
  const brands = useMemo(() => Array.from(new Set(products.map(p => p.brand).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'zh-HK')), [products]);
  const categories = useMemo(() => Array.from(new Set(products.map(p => p.category).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'zh-HK')), [products]);
  const uniqueVendors = useMemo(() => Array.from(new Set(products.map(p => p.vendor_id).filter(Boolean))), [products]);

  // Vendor map for O(1) vendor name lookup
  const vendorMap = useMemo(() => new Map(vendors.map(v => [v.vendor_id, v.vendor_name])), [vendors]);

  // Helper func to get vendor name
  const getVendorName = (vid: string) => {
     return vendorMap.get(vid) || vid;
  };

  const categoryFilterOptions: FilterSelectOption[] = useMemo(
    () => categories.map(c => ({ value: c, label: c })),
    [categories]
  );

  const brandFilterOptions: FilterSelectOption[] = useMemo(
    () => brands.map(b => ({ value: b, label: b })),
    [brands]
  );

  const vendorFilterOptions: FilterSelectOption[] = useMemo(
    () =>
      uniqueVendors
        .map(v => {
          const name = vendorMap.get(v) || v;
          return {
            value: v,
            label: name,
            hint: name !== v ? v : undefined,
          };
        })
        .sort((a, b) => a.label.localeCompare(b.label, 'zh-HK')),
    [uniqueVendors, vendorMap]
  );

  // Grouping the products by product_id with O(1) map lookup
  const groupedProducts = useMemo(() => {
     const groups: Record<string, { 
       product: any, 
       stockEntries: any[], 
       totalStock: number, 
       totalCostValue: number,
       isExpired: boolean,
       isExpiringSoon: boolean 
     }> = {};
     
     // 1. Identify primary products
     products.forEach(p => {
        const key = p.product_id;
        if (!groups[key]) {
            groups[key] = { 
              product: { ...p }, 
              stockEntries: [], 
              totalStock: 0, 
              totalCostValue: 0,
              isExpired: false,
              isExpiringSoon: false
            };
        }
        if (p.specification) {
            const existingProd = groups[key].product;
            const specs = [existingProd.specification, p.specification]
                .flatMap(spec => spec ? spec.split(/[,\/，\s、]+/).map(s => s.trim()).filter(Boolean) : []);
            const uniqSpecs = Array.from(new Set(specs));
            existingProd.specification = uniqSpecs.join('、');
        }
     });

     // 2. Map stock entries using productMap O(1) lookup
     const productMap = new Map(products.map(prod => [prod.product_id, prod]));

     stock.forEach(s => {
        const p = productMap.get(s.product_id);
        if (p) {
            const key = p.product_id;
            if (groups[key]) {
               groups[key].stockEntries.push(s);
               groups[key].totalStock += s.quantity;
               if (p.cost_price && s.quantity > 0) {
                   groups[key].totalCostValue += p.cost_price * s.quantity;
               }

               // Check expiry per entry
               if (s.expiry_date && s.quantity > 0) {
                  const exp = new Date(s.expiry_date);
                  const diff = differenceInDays(exp, now);
                  if (diff < 0) groups[key].isExpired = true;
                  else if (diff <= expiryThreshold) groups[key].isExpiringSoon = true;
               }
            }
        }
     });

     // Filter groups by search/filters
     const filtered = Object.values(groups).filter(g => {
        const p = g.product;
        // Search
        if (searchTerm) {
            const q = searchTerm.toLowerCase();
            const matchesSearch = p.name.toLowerCase().includes(q) || 
                                 (p.barcode && String(p.barcode).includes(q)) || 
                                 (p.specification && p.specification.toLowerCase().includes(q)) ||
                                 p.product_id.toLowerCase().includes(q);
            if (!matchesSearch) return false;
        }
        // Filters (supports both exact selection and typed keyword matching)
        if (!matchesSearchableFilter(filterBrand, p.brand, p.brand)) return false;
        if (!matchesSearchableFilter(filterCategory, p.category, p.category)) return false;
        if (!matchesSearchableFilter(filterVendor, p.vendor_id, getVendorName(p.vendor_id))) return false;
        
        const statusInfo = getProductStatusInfo(p);
        if (filterDiscontinued === 'active' && statusInfo.isPaused) return false;
        if (filterDiscontinued === 'out_of_stock' && statusInfo.status !== 'out_of_stock') return false;
        if (filterDiscontinued === 'discontinued' && statusInfo.status !== 'discontinued') return false;
        if (filterDiscontinued === 'paused' && !statusInfo.isPaused) return false;
        
        return true;
     });

     // Apply Sorting
     return filtered.sort((a, b) => {
        switch (sortOrder) {
          case 'name_asc':
            return a.product.name.localeCompare(b.product.name, 'zh-HK');
          case 'name_desc':
            return b.product.name.localeCompare(a.product.name, 'zh-HK');
          case 'newest':
            return new Date(b.product.created_at || 0).getTime() - new Date(a.product.created_at || 0).getTime();
          case 'stock_low':
            return a.totalStock - b.totalStock;
          case 'stock_high':
            return b.totalStock - a.totalStock;
          default:
            return 0;
        }
     });
  }, [products, stock, expiryThreshold, searchTerm, filterBrand, filterCategory, filterVendor, filterDiscontinued, sortOrder]);

  const totalPages = Math.ceil(groupedProducts.length / pageSize) || 1;
  const paginatedProducts = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return groupedProducts.slice(start, start + pageSize);
  }, [groupedProducts, currentPage, pageSize]);

  const executeDelete = async (pid: string) => {
    try {
      await deleteProduct(pid);
      showToast('✅ 商品已刪除！');
      setConfirmDeleteId(null);
      setExpandedId(null);
    } catch (e: any) {
      showToast('❌ 刪除失敗: ' + e.message);
    }
  };

  return (
    <div className="space-y-3">
      {/* Top Navigation Tabs */}
      <div className="flex items-center border-b border-[var(--border-hairline)] gap-1 overflow-x-auto custom-scrollbar">
        <button
          onClick={() => setActiveTab('list')}
          className={`min-h-[44px] md:min-h-[40px] px-3.5 font-bold text-xs sm:text-sm flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'list'
              ? 'border-sky-600 dark:border-sky-400 text-sky-700 dark:text-sky-300'
              : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Layers className="w-4 h-4 shrink-0" />
          <span>商品庫存列表 ({products.length})</span>
        </button>

        <button
          onClick={() => setActiveTab('compact')}
          className={`min-h-[44px] md:min-h-[40px] px-3.5 font-bold text-xs sm:text-sm flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'compact'
              ? 'border-sky-600 dark:border-sky-400 text-sky-700 dark:text-sky-300'
              : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <ClipboardList className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
          <span>商品庫存簡覽（廠商訂貨模式）</span>
          <span className="px-1.5 py-0.5 bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/25 text-[10px] rounded-md font-semibold">
            叫貨推薦
          </span>
        </button>

        <button
          onClick={() => setActiveTab('replenishment')}
          className={`min-h-[44px] md:min-h-[40px] px-3.5 font-bold text-xs sm:text-sm flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            activeTab === 'replenishment'
              ? 'border-emerald-600 dark:border-emerald-400 text-emerald-700 dark:text-emerald-300'
              : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <TableProperties className="w-4 h-4 shrink-0" />
          <span>補貨分析與建議</span>
        </button>
      </div>

      {activeTab === 'compact' ? (
        <ProductCompactView onOpenAdjustModal={openAdjustModal} />
      ) : activeTab === 'replenishment' ? (
        <ReplenishmentOverview />
      ) : (
        <div className="space-y-3">
          <div className="ds-panel rounded-2xl p-3.5 md:p-4">
            <div className="flex flex-col lg:flex-row justify-between lg:items-center gap-3 mb-3">
              <div className="flex items-center gap-2.5">
                <h1 className="text-lg md:text-xl font-bold tracking-tight text-[var(--text-primary)] shrink-0 whitespace-nowrap flex items-center gap-2">
                  <span>商品庫存管理</span>
                  <span className="text-xs font-mono tabular-nums font-semibold text-[var(--text-muted)]">
                    ({groupedProducts.length})
                  </span>
                </h1>
              </div>

              <div className="flex items-center gap-2 w-full lg:w-auto flex-wrap justify-start lg:justify-end">
                {/* Status segmented selector */}
                <div className="ds-panel-elevated flex rounded-xl md:rounded-lg p-1 gap-1 overflow-x-auto max-w-full">
                  <button
                    onClick={() => setFilterDiscontinued('all')}
                    className={`min-h-[36px] md:min-h-[28px] px-2.5 rounded-lg md:rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      filterDiscontinued === 'all'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-sm border border-[var(--border-hairline)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    全部
                  </button>
                  <button
                    onClick={() => setFilterDiscontinued('active')}
                    className={`min-h-[36px] md:min-h-[28px] px-2.5 rounded-lg md:rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      filterDiscontinued === 'active'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    🟢 正常供應
                  </button>
                  <button
                    onClick={() => setFilterDiscontinued('out_of_stock')}
                    className={`min-h-[36px] md:min-h-[28px] px-2.5 rounded-lg md:rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      filterDiscontinued === 'out_of_stock'
                        ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    🟡 暫時缺貨
                  </button>
                  <button
                    onClick={() => setFilterDiscontinued('discontinued')}
                    className={`min-h-[36px] md:min-h-[28px] px-2.5 rounded-lg md:rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      filterDiscontinued === 'discontinued'
                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    🔴 停產
                  </button>
                </div>

                <div className="relative">
                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value as SortType)}
                    className="ds-input w-auto min-w-[132px] appearance-none pl-8 pr-7 font-semibold cursor-pointer"
                  >
                    <option value="name_asc">名稱 A-Z</option>
                    <option value="name_desc">名稱 Z-A</option>
                    <option value="newest">最新建立</option>
                    <option value="stock_low">庫存: 低 → 高</option>
                    <option value="stock_high">庫存: 高 → 低</option>
                  </select>
                  <ArrowUpDown className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    setIsRefreshing(true);
                    await refreshProducts();
                    setIsRefreshing(false);
                  }}
                  disabled={isRefreshing}
                  className="ds-btn ds-btn-secondary"
                  title="僅從雲端試算表重新整理商品資料"
                >
                  <RefreshCw className={`w-4 h-4 md:w-3.5 md:h-3.5 text-sky-600 dark:text-sky-400 ${isRefreshing ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">{isRefreshing ? '整理中...' : '重新整理'}</span>
                </button>

                <button
                  onClick={() => setShowFilters(!showFilters)}
                  className={`relative ds-icon-btn border ${
                    showFilters || filterCategory || filterBrand || filterVendor
                      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/35'
                      : 'ds-btn-secondary'
                  }`}
                  title="分類 / 品牌 / 供應商篩選"
                >
                  <Filter className="w-4 h-4" />
                  {(filterCategory || filterBrand || filterVendor) && (
                    <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-sky-500 border-2 border-[var(--bg-surface)]" />
                  )}
                </button>

                <Link to="/add-product" className="ds-btn ds-btn-primary">
                  <span>+ 新增商品</span>
                </Link>
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Search className="h-4 w-4 text-[var(--text-muted)]" />
                </div>
                <input
                  type="text"
                  className="ds-input pl-9 pr-12"
                  placeholder="搜尋商品名稱、ID、規格或條碼..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
                <Link
                  to="/scan?returnTo=/products"
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-sky-600 dark:text-sky-400 hover:opacity-80"
                  title="掃描條碼搜尋"
                >
                  <ScanBarcode className="h-5 w-5 md:h-4 md:w-4" />
                </Link>
              </div>

              {showFilters && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <SearchableFilterSelect
                    options={categoryFilterOptions}
                    value={filterCategory}
                    onChange={setFilterCategory}
                    allValue=""
                    allLabel="所有分類"
                    placeholder="所有分類（可輸入搜尋）"
                    accentColor="indigo"
                    className="ds-panel-elevated rounded-xl md:rounded-lg px-3 py-2 min-h-[44px] md:min-h-[36px]"
                    inputClassName="text-base md:text-sm"
                  />

                  <SearchableFilterSelect
                    options={brandFilterOptions}
                    value={filterBrand}
                    onChange={setFilterBrand}
                    allValue=""
                    allLabel="所有品牌"
                    placeholder="所有品牌（可輸入搜尋）"
                    accentColor="sky"
                    className="ds-panel-elevated rounded-xl md:rounded-lg px-3 py-2 min-h-[44px] md:min-h-[36px]"
                    inputClassName="text-base md:text-sm"
                  />

                  <SearchableFilterSelect
                    options={vendorFilterOptions}
                    value={filterVendor}
                    onChange={setFilterVendor}
                    allValue=""
                    allLabel="所有供應商"
                    placeholder="所有供應商（可輸入搜尋）"
                    accentColor="emerald"
                    className="ds-panel-elevated rounded-xl md:rounded-lg px-3 py-2 min-h-[44px] md:min-h-[36px]"
                    inputClassName="text-base md:text-sm"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Empty / Mobile Card View / Desktop Strip Table */}
          {paginatedProducts.length === 0 ? (
            <div className="ds-panel rounded-xl flex flex-col items-center justify-center text-[var(--text-muted)] py-16">
              <PackageOpen className="w-10 h-10 mb-2.5 opacity-60" />
              <p className="text-sm font-medium text-[var(--text-secondary)]">找不到符合條件的商品</p>
            </div>
          ) : (
            <>
              {/* DESKTOP: High-Density Single-Row Strip Table (similar to OnlineOrders) */}
              <div className="hidden md:block ds-panel rounded-xl overflow-x-auto custom-scrollbar">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)] font-bold">
                      <th className="py-3 px-4 min-w-[260px]">商品名稱 / 品牌 / 狀態</th>
                      <th className="py-3 px-3 min-w-[220px]">規格與各規格庫存</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">總庫存 / 均價</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap">快速操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {paginatedProducts.map(group => {
                      const p = group.product;
                      const groupId = p.product_id;
                      const isGroupExpanded = expandedId === groupId;

                      const rawMin = p.min_stock;
                      const alertThreshold =
                        typeof rawMin === 'number' && !isNaN(rawMin)
                          ? rawMin
                          : rawMin !== undefined && rawMin !== null && (rawMin as any) !== '' && !isNaN(Number(rawMin))
                          ? Number(rawMin)
                          : 5;
                      const isLowStock = lowStockAlertEnabled && group.totalStock <= alertThreshold;
                      const isExpired = group.isExpired;
                      const isExpiringSoon = group.isExpiringSoon;
                      const statusInfo = getProductStatusInfo(p);
                      const vName = p.vendor_id ? getVendorName(p.vendor_id) : '';

                      return (
                        <React.Fragment key={`pc-${groupId}`}>
                          <tr
                            className={`hover:bg-[var(--bg-surface-hover)] transition-colors align-top ${
                              statusInfo.isPaused
                                ? 'bg-amber-500/[0.03]'
                                : isExpired
                                ? 'bg-rose-500/[0.04]'
                                : isExpiringSoon
                                ? 'bg-orange-500/[0.03]'
                                : isLowStock
                                ? 'bg-amber-500/[0.02]'
                                : ''
                            }`}
                          >
                            {/* Col 1: Product Identity & Alerts */}
                            <td className="py-3 px-4 space-y-1.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-[var(--text-primary)] text-sm leading-snug">
                                  {p.name}
                                </span>
                                {p.brand && (
                                  <span className="text-[11px] font-medium px-1.5 py-0.5 ds-panel-elevated rounded text-[var(--text-secondary)]">
                                    {p.brand}
                                  </span>
                                )}
                                {statusInfo.isPaused &&
                                  (statusInfo.isDiscontinued ? (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 bg-rose-500/12 text-rose-700 dark:text-rose-300 rounded border border-rose-500/25 inline-flex items-center gap-1">
                                      <Ban className="w-3 h-3 shrink-0" />
                                      <span>停產</span>
                                    </span>
                                  ) : (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 rounded border border-amber-500/25 inline-flex items-center gap-1">
                                      <Calendar className="w-3 h-3 shrink-0" />
                                      <span>暫時缺貨{statusInfo.expectedDate ? ` (${statusInfo.expectedDate})` : ''}</span>
                                    </span>
                                  ))}
                                {isExpired && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 bg-rose-500/12 text-rose-700 dark:text-rose-300 rounded border border-rose-500/25 inline-flex items-center gap-1">
                                    <AlertCircle className="w-3 h-3" /> 已過期
                                  </span>
                                )}
                                {isExpiringSoon && !isExpired && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 bg-orange-500/12 text-orange-700 dark:text-orange-300 rounded border border-orange-500/25 inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3" /> 即將到期
                                  </span>
                                )}
                                {isLowStock && !statusInfo.isPaused && (
                                  <span className="text-[10px] font-bold px-1.5 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 rounded border border-amber-500/25">
                                    補貨警示
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-2 flex-wrap text-[11px] text-[var(--text-muted)] font-mono">
                                <span>{p.barcode ? `條碼: ${p.barcode}` : p.product_id}</span>
                                {p.category && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-sans text-[var(--text-secondary)]">{p.category}</span>
                                  </>
                                )}
                                {vName && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-sans text-[var(--text-secondary)] inline-flex items-center gap-1">
                                      <Building2 className="w-3 h-3 text-[var(--text-muted)]" />
                                      {vName}
                                    </span>
                                  </>
                                )}
                              </div>
                            </td>

                            {/* Col 2: Specifications & Spec Stock Breakdown */}
                            <td className="py-3 px-3 space-y-1.5">
                              {p.specification && (
                                <div className="text-[11px] text-sky-700 dark:text-sky-300 font-medium">
                                  {p.specification}
                                </div>
                              )}
                              <ProductSpecStockBadges product={p} stockEntries={group.stockEntries} maxDisplay={5} size="xs" />
                              {!p.specification && group.stockEntries.length === 0 && (
                                <span className="text-[11px] text-[var(--text-muted)]">單一規格</span>
                              )}
                            </td>

                            {/* Col 3: Total Stock & Avg Cost */}
                            <td className="py-3 px-3 text-right whitespace-nowrap space-y-1">
                              <div
                                className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-bold font-mono tabular-nums border ${
                                  isExpired
                                    ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30'
                                    : isExpiringSoon
                                    ? 'bg-orange-500/12 text-orange-700 dark:text-orange-300 border-orange-500/30'
                                    : isLowStock
                                    ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                    : 'ds-panel-elevated text-sky-700 dark:text-sky-300'
                                }`}
                              >
                                {group.totalStock} {p.unit}
                              </div>
                              <div className="text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                                {group.totalStock > 0 && group.totalCostValue > 0 ? (
                                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                    均價 ${(group.totalCostValue / group.totalStock).toFixed(1)}
                                  </span>
                                ) : Number(p.cost_price) > 0 ? (
                                  <span>進價 ${Number(p.cost_price).toLocaleString()}</span>
                                ) : (
                                  <span>水位 {alertThreshold}</span>
                                )}
                              </div>
                            </td>

                            {/* Col 4: Quick Actions */}
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <Link
                                  to={`/manage?type=stock_in&pid=${p.product_id}`}
                                  className="ds-btn ds-btn-secondary !h-8 !min-h-[32px] !px-2.5"
                                  title="快速進貨"
                                >
                                  <Plus className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                                  <span>進貨</span>
                                </Link>
                                <Link
                                  to={`/manage?type=stock_out&pid=${p.product_id}`}
                                  className="ds-btn ds-btn-secondary !h-8 !min-h-[32px] !px-2.5"
                                  title="快速出貨"
                                >
                                  <Minus className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                                  <span>出貨</span>
                                </Link>
                                <button
                                  type="button"
                                  onClick={() => openAdjustModal(group)}
                                  className={`ds-btn !h-8 !min-h-[32px] !px-2.5 bg-amber-500/12 hover:bg-amber-500/20 border border-amber-500/30 text-amber-700 dark:text-amber-300 ${
                                    operator !== 'admin' || statusInfo.isPaused ? 'opacity-45' : ''
                                  }`}
                                  title={operator !== 'admin' ? '僅限管理員（admin）調整庫存' : statusInfo.isPaused ? '商品暫停供應中' : '調整庫存'}
                                >
                                  <SlidersHorizontal className="w-3.5 h-3.5" />
                                  <span>調整</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setExpandedId(isGroupExpanded ? null : groupId)}
                                  className={`ds-btn !h-8 !min-h-[32px] !px-2.5 ${
                                    isGroupExpanded
                                      ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border border-sky-500/35'
                                      : 'ds-btn-secondary'
                                  }`}
                                >
                                  <span>詳情</span>
                                  {isGroupExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                </button>
                              </div>
                            </td>
                          </tr>

                          {/* Expandable Detail Drawer Row */}
                          {isGroupExpanded && (
                            <tr className="bg-[var(--bg-surface-elevated)]/65">
                              <td colSpan={4} className="px-4 py-3.5 space-y-3 border-t border-[var(--border-hairline)]">
                                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--border-hairline)]">
                                  <div className="flex items-center gap-4 text-xs text-[var(--text-secondary)]">
                                    <span>商品編號: <strong className="font-mono text-[var(--text-primary)]">{p.product_id}</strong></span>
                                    <span>安全水位: <strong className="font-mono tabular-nums text-[var(--text-primary)]">{alertThreshold} {p.unit}</strong></span>
                                    <span>分類: <strong className="text-[var(--text-primary)]">{p.category || '未分類'}</strong></span>
                                  </div>

                                  <div className="flex items-center gap-2">
                                    <select
                                      value={statusInfo.status}
                                      onChange={(e) => setProductAvailability(p.product_id, e.target.value as any)}
                                      className={`ds-input !w-auto !h-8 !text-xs font-semibold cursor-pointer ${
                                        statusInfo.isDiscontinued
                                          ? 'border-rose-500/35 text-rose-700 dark:text-rose-300'
                                          : statusInfo.isPaused
                                          ? 'border-amber-500/35 text-amber-700 dark:text-amber-300'
                                          : 'border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                                      }`}
                                    >
                                      <option value="normal">🟢 正常供應</option>
                                      <option value="out_of_stock">🟡 暫時缺貨</option>
                                      <option value="discontinued">🔴 停產</option>
                                    </select>
                                    <button
                                      type="button"
                                      onClick={() => navigate(`/add-product?editId=${p.product_id}`)}
                                      className="ds-btn ds-btn-secondary !h-8 !min-h-[32px] text-sky-600 dark:text-sky-400"
                                      title="編輯商品"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                      <span>編輯商品</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(p.product_id)}
                                      className="ds-icon-btn ds-btn-secondary !h-8 !w-8 !min-h-[32px] !min-w-[32px] text-rose-600 dark:text-rose-400 hover:bg-rose-500/12"
                                      title="刪除商品"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {confirmDeleteId === p.product_id && (
                                  <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl flex items-center justify-between gap-2">
                                    <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">確認刪除此商品定義？</p>
                                    <div className="flex gap-2">
                                      <button
                                        type="button"
                                        onClick={() => executeDelete(p.product_id)}
                                        className="ds-btn bg-rose-600 hover:bg-rose-700 text-white !h-8 !min-h-[32px] px-3 text-xs"
                                      >
                                        確認刪除
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="ds-btn ds-btn-secondary !h-8 !min-h-[32px] px-3 text-xs"
                                      >
                                        取消
                                      </button>
                                    </div>
                                  </div>
                                )}

                                <div className="space-y-1.5">
                                  <p className="text-[11px] font-semibold text-[var(--text-muted)]">庫存批次儲位明細 ({group.stockEntries.length} 筆)</p>
                                  {group.stockEntries.length === 0 ? (
                                    <p className="text-xs text-[var(--text-muted)] italic">目前無庫存紀錄</p>
                                  ) : (
                                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
                                      {group.stockEntries.map(entry => (
                                        <div key={entry.stock_id} className="ds-panel rounded-lg px-3 py-2 flex items-center justify-between gap-2">
                                          <div className="space-y-0.5 min-w-0">
                                            <div className="flex items-center gap-1.5 flex-wrap">
                                              <span className="text-[11px] font-semibold px-1.5 py-0.5 bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/20 rounded">
                                                {entry.location} - {entry.floor} - {entry.area}
                                              </span>
                                              {entry.specification && (
                                                <span className="text-[11px] font-semibold px-1.5 py-0.5 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20 rounded">
                                                  {entry.specification}
                                                </span>
                                              )}
                                              {entry.expiry_date && (
                                                <span className="text-[11px] font-semibold px-1.5 py-0.5 bg-orange-500/12 text-orange-700 dark:text-orange-300 border border-orange-500/20 rounded">
                                                  效期: {entry.expiry_date}
                                                </span>
                                              )}
                                            </div>
                                            <p className="text-[10px] text-[var(--text-muted)] font-mono">
                                              最後異動: {entry.last_update}
                                            </p>
                                          </div>
                                          <div className="flex items-center gap-2 shrink-0">
                                            <span className="text-xs font-bold font-mono tabular-nums text-[var(--text-primary)]">
                                              {entry.quantity} {p.unit}
                                            </span>
                                            <button
                                              type="button"
                                              onClick={() => openAdjustModal(group, entry)}
                                              className={`ds-btn bg-amber-500/12 hover:bg-amber-500/20 border border-amber-500/30 text-amber-700 dark:text-amber-300 !h-7 !min-h-[28px] !px-2 text-xs ${
                                                operator !== 'admin' || statusInfo.isPaused ? 'opacity-45' : ''
                                              }`}
                                              title={operator !== 'admin' ? '僅限管理員（admin）調整庫存' : statusInfo.isPaused ? '商品暫停供應中' : '調整此批次庫存'}
                                            >
                                              <SlidersHorizontal className="w-3 h-3" />
                                              <span>調整</span>
                                            </button>
                                          </div>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* MOBILE: Touch-Friendly Cards (< md) */}
              <div className="md:hidden space-y-3">
                {paginatedProducts.map(group => {
                  const p = group.product;
                  const groupId = p.product_id;
                  const isGroupExpanded = expandedId === groupId;

                  const rawMin = p.min_stock;
                  const alertThreshold =
                    typeof rawMin === 'number' && !isNaN(rawMin)
                      ? rawMin
                      : rawMin !== undefined && rawMin !== null && (rawMin as any) !== '' && !isNaN(Number(rawMin))
                      ? Number(rawMin)
                      : 5;
                  const isLowStock = lowStockAlertEnabled && group.totalStock <= alertThreshold;
                  const isExpired = group.isExpired;
                  const isExpiringSoon = group.isExpiringSoon;
                  const statusInfo = getProductStatusInfo(p);

                  return (
                    <div
                      key={`mobile-${groupId}`}
                      className={`ds-panel rounded-xl p-4 transition-colors ${
                        statusInfo.isPaused
                          ? 'border-amber-500/40'
                          : isExpired
                          ? 'border-rose-500/45'
                          : isExpiringSoon
                          ? 'border-orange-500/45'
                          : isLowStock
                          ? 'border-amber-500/45'
                          : ''
                      }`}
                    >
                      <div className="flex justify-between items-start gap-2 mb-2">
                        <div className="flex-1 min-w-0 pr-1">
                          <h3 className="font-bold text-[var(--text-primary)] text-sm flex flex-wrap gap-1.5 items-center leading-snug">
                            <span>{p.name}</span>
                            {p.brand && (
                              <span className="text-[11px] font-medium px-1.5 py-0.5 ds-panel-elevated rounded text-[var(--text-secondary)]">
                                {p.brand}
                              </span>
                            )}
                            {p.specification && (
                              <span className="text-[11px] font-medium px-1.5 py-0.5 bg-sky-500/12 border border-sky-500/25 rounded text-sky-700 dark:text-sky-300">
                                {p.specification}
                              </span>
                            )}
                          </h3>

                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {statusInfo.isPaused &&
                              (statusInfo.isDiscontinued ? (
                                <span className="text-[11px] font-semibold px-2 py-0.5 bg-rose-500/12 text-rose-700 dark:text-rose-300 rounded-md flex items-center gap-1 border border-rose-500/25">
                                  <Ban className="w-3 h-3 shrink-0" />
                                  <span>停產（禁止進出貨/採購）</span>
                                </span>
                              ) : (
                                <span className="text-[11px] font-semibold px-2 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 rounded-md flex items-center gap-1 border border-amber-500/25">
                                  <Calendar className="w-3 h-3 shrink-0" />
                                  <span>暫時缺貨 {statusInfo.expectedDate ? `(預計 ${statusInfo.expectedDate})` : ''}</span>
                                </span>
                              ))}
                            {isExpired && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 bg-rose-500/12 text-rose-700 dark:text-rose-300 rounded-md flex items-center gap-1 border border-rose-500/25">
                                <AlertCircle className="w-3 h-3" /> 已過期
                              </span>
                            )}
                            {isExpiringSoon && !isExpired && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 bg-orange-500/12 text-orange-700 dark:text-orange-300 rounded-md flex items-center gap-1 border border-orange-500/25">
                                <Clock className="w-3 h-3" /> 即將到期
                              </span>
                            )}
                            {isLowStock && !statusInfo.isPaused && (
                              <span className="text-[11px] font-semibold px-2 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 rounded-md flex items-center gap-1 border border-amber-500/25">
                                補貨警示
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-[var(--text-muted)] font-mono mt-1.5">
                            {p.barcode ? `條碼: ${p.barcode}` : p.product_id}
                          </p>
                          <div className="mt-2 pt-1.5 border-t border-[var(--border-hairline)]">
                            <ProductSpecStockBadges product={p} stockEntries={group.stockEntries} size="xs" />
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          <div
                            className={`px-2.5 py-1 rounded-lg text-xs font-bold font-mono tabular-nums border flex items-center ${
                              isExpired
                                ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30'
                                : isExpiringSoon
                                ? 'bg-orange-500/12 text-orange-700 dark:text-orange-300 border-orange-500/30'
                                : isLowStock
                                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                : 'ds-panel-elevated text-sky-700 dark:text-sky-300'
                            }`}
                          >
                            庫存: {group.totalStock} {p.unit}
                          </div>
                          {group.totalStock > 0 && group.totalCostValue > 0 && (
                            <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono tabular-nums font-medium">
                              均價 ${(group.totalCostValue / group.totalStock).toFixed(1)} / {p.unit || '個'}
                            </div>
                          )}
                          <button
                            onClick={() => setExpandedId(isGroupExpanded ? null : groupId)}
                            className="min-h-[36px] px-2 -mr-1 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] flex items-center gap-1 text-xs font-medium cursor-pointer transition-colors"
                          >
                            <span>{isGroupExpanded ? '收起詳情' : '管理詳情'}</span>
                            <MoreHorizontal className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {isGroupExpanded && (
                        <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] space-y-3">
                          <div className="ds-panel-elevated flex flex-col sm:flex-row sm:items-center justify-between p-2.5 rounded-lg gap-2">
                            <div className="text-xs">
                              <span className="text-[var(--text-muted)]">分類:</span>
                              <span className="text-[var(--text-primary)] font-semibold ml-1">{p.category || '未分類'}</span>
                            </div>
                            <div className="flex gap-1.5 items-center flex-wrap">
                              <select
                                value={statusInfo.status}
                                onChange={(e) => setProductAvailability(p.product_id, e.target.value as any)}
                                className={`ds-input w-auto h-9 px-2.5 text-xs font-semibold cursor-pointer ${
                                  statusInfo.isDiscontinued
                                    ? 'border-rose-500/35 text-rose-700 dark:text-rose-300'
                                    : statusInfo.isPaused
                                    ? 'border-amber-500/35 text-amber-700 dark:text-amber-300'
                                    : 'border-emerald-500/35 text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                <option value="normal">🟢 正常供應</option>
                                <option value="out_of_stock">🟡 暫時缺貨</option>
                                <option value="discontinued">🔴 停產</option>
                              </select>
                              <button
                                onClick={() => navigate(`/add-product?editId=${p.product_id}`)}
                                className="ds-icon-btn ds-btn-secondary text-sky-600 dark:text-sky-400"
                                title="編輯商品"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => setConfirmDeleteId(p.product_id)}
                                className="ds-icon-btn ds-btn-secondary text-rose-600 dark:text-rose-400 hover:bg-rose-500/12"
                                title="刪除商品"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {confirmDeleteId === p.product_id && (
                            <div className="p-3 bg-rose-500/10 border border-rose-500/30 rounded-xl flex items-center justify-between gap-2">
                              <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">確認刪除此商品定義？</p>
                              <div className="flex gap-2">
                                <button
                                  onClick={() => executeDelete(p.product_id)}
                                  className="ds-btn bg-rose-600 hover:bg-rose-700 text-white min-h-[36px] px-3 text-xs"
                                >
                                  確認刪除
                                </button>
                                <button
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="ds-btn ds-btn-secondary min-h-[36px] px-3 text-xs"
                                >
                                  取消
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="space-y-2">
                            <p className="text-[11px] font-semibold text-[var(--text-muted)] pl-0.5">庫存批次詳情</p>
                            {group.stockEntries.length === 0 ? (
                              <p className="text-xs text-[var(--text-muted)] italic pl-0.5">目前無庫存紀錄</p>
                            ) : (
                              group.stockEntries.map(entry => (
                                <div key={entry.stock_id} className="ds-panel-elevated rounded-lg p-3">
                                  <div className="flex justify-between items-start gap-2">
                                    <div className="space-y-1 min-w-0">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-[11px] font-semibold px-1.5 py-0.5 bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/20 rounded">
                                          {entry.location} - {entry.floor} - {entry.area}
                                        </span>
                                        {entry.specification && (
                                          <span className="text-[11px] font-semibold px-1.5 py-0.5 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/20 rounded">
                                            規格: {entry.specification}
                                          </span>
                                        )}
                                        {entry.expiry_date && (
                                          <span className="text-[11px] font-semibold px-1.5 py-0.5 bg-orange-500/12 text-orange-700 dark:text-orange-300 border border-orange-500/20 rounded">
                                            效期: {entry.expiry_date}
                                          </span>
                                        )}
                                      </div>
                                      <p className="text-[11px] text-[var(--text-muted)] font-mono">
                                        最後異動: {entry.last_update}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <span className="text-sm font-bold font-mono tabular-nums text-[var(--text-primary)]">
                                        {entry.quantity} {p.unit}
                                      </span>
                                      <button
                                        onClick={() => openAdjustModal(group, entry)}
                                        className={`ds-btn bg-amber-500/12 hover:bg-amber-500/20 border border-amber-500/30 text-amber-700 dark:text-amber-300 min-h-[36px] px-2.5 text-xs ${
                                          operator !== 'admin' || statusInfo.isPaused ? 'opacity-45' : ''
                                        }`}
                                        title={operator !== 'admin' ? '僅限管理員（admin）調整庫存' : statusInfo.isPaused ? '商品暫停供應中' : '調整此批次庫存'}
                                      >
                                        <SlidersHorizontal className="w-3.5 h-3.5" />
                                        <span>調整</span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ))
                            )}
                          </div>

                          <div className="flex gap-2 pt-1">
                            <Link
                              to={`/manage?type=stock_in&pid=${p.product_id}`}
                              className="ds-btn ds-btn-primary flex-1 text-center"
                            >
                              進貨在此
                            </Link>
                            <Link
                              to={`/manage?type=stock_out&pid=${p.product_id}`}
                              className="ds-btn ds-btn-secondary flex-1 text-center"
                            >
                              出貨在此
                            </Link>
                            <button
                              onClick={() => openAdjustModal(group)}
                              className={`ds-btn flex-1 bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 ${
                                operator !== 'admin' || statusInfo.isPaused ? 'opacity-45' : ''
                              }`}
                              title={operator !== 'admin' ? '僅限管理員（admin）調整庫存' : statusInfo.isPaused ? '商品暫停供應中' : '調整庫存'}
                            >
                              <SlidersHorizontal className="w-4 h-4" />
                              <span>調整庫存</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {!isGroupExpanded && (
                        <div className="mt-3 flex gap-2">
                          <Link
                            to={`/manage?type=stock_in&pid=${p.product_id}`}
                            className="ds-btn ds-btn-secondary flex-1 text-center"
                          >
                            快速進貨
                          </Link>
                          <Link
                            to={`/manage?type=stock_out&pid=${p.product_id}`}
                            className="ds-btn ds-btn-secondary flex-1 text-center"
                          >
                            快速出貨
                          </Link>
                          <button
                            onClick={() => openAdjustModal(group)}
                            className={`ds-btn bg-amber-500/12 hover:bg-amber-500/20 border border-amber-500/30 text-amber-700 dark:text-amber-300 px-3 shrink-0 ${
                              operator !== 'admin' || statusInfo.isPaused ? 'opacity-45' : ''
                            }`}
                            title={operator !== 'admin' ? '僅限管理員（admin）調整庫存' : statusInfo.isPaused ? '商品暫停供應中' : '調整庫存'}
                          >
                            <SlidersHorizontal className="w-4 h-4" />
                            <span>調整</span>
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* Pagination Footer */}
          {groupedProducts.length > 0 && (
            <div className="ds-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <div className="flex items-center gap-3 flex-wrap">
                <span className="font-mono tabular-nums">
                  共 <span className="text-[var(--text-primary)] font-bold">{groupedProducts.length}</span> 項商品
                  {totalPages > 1 && `（第 ${currentPage} / ${totalPages} 頁）`}
                </span>
                <select
                  value={pageSize}
                  onChange={(e) => setPageSize(Number(e.target.value))}
                  className="ds-input !w-auto !h-8 !text-xs cursor-pointer"
                  aria-label="每頁顯示筆數"
                >
                  <option value={24}>24 筆 / 頁</option>
                  <option value={50}>50 筆 / 頁</option>
                  <option value={100}>100 筆 / 頁</option>
                </select>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentPage(prev => Math.max(prev - 1, 1));
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    disabled={currentPage === 1}
                    className="ds-btn ds-btn-secondary min-h-[38px] md:h-8 px-3"
                  >
                    上一頁
                  </button>
                  <span className="font-mono tabular-nums font-bold text-[var(--text-primary)] px-1">
                    {currentPage}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentPage(prev => Math.min(prev + 1, totalPages));
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    disabled={currentPage === totalPages}
                    className="ds-btn ds-btn-secondary min-h-[38px] md:h-8 px-3"
                  >
                    下一頁
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 快速調整庫存 Modal */}
      {adjustGroup && (
        <div className="ds-modal-backdrop" onClick={() => setAdjustGroup(null)}>
          <div
            className="ds-modal-panel max-w-md border-amber-500/35 p-5 md:p-6 space-y-4 overflow-y-auto text-left"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
              <h2 className="text-base font-bold text-amber-700 dark:text-amber-300 flex items-center gap-2">
                <SlidersHorizontal className="w-5 h-5" />
                <span>調整商品庫存</span>
              </h2>
              <button
                onClick={() => setAdjustGroup(null)}
                className="ds-icon-btn ds-btn-ghost"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Product Summary */}
            <div className="ds-panel-elevated p-3 rounded-xl space-y-1">
              <div className="flex justify-between items-start gap-2">
                <h3 className="font-bold text-[var(--text-primary)] text-sm">{adjustGroup.product.name}</h3>
                <span className="text-xs px-2 py-0.5 bg-amber-500/15 text-amber-700 dark:text-amber-300 font-mono tabular-nums font-bold rounded-md border border-amber-500/30 shrink-0">
                  總庫存: {adjustGroup.totalStock} {adjustGroup.product.unit || '個'}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] font-mono">
                編號: {adjustGroup.product.product_id}
                {adjustGroup.product.brand && ` | 品牌: ${adjustGroup.product.brand}`}
              </p>
            </div>

            {/* Select Stock Batch if multiple exist, or configure new batch when 0 stock */}
            {adjustGroup.stockEntries && adjustGroup.stockEntries.length > 0 ? (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[var(--text-secondary)] block">
                  選擇要調整的庫存批次位置
                </label>
                <select
                  value={selectedStockId}
                  onChange={(e) => handleStockEntryChange(e.target.value)}
                  className="ds-input cursor-pointer"
                >
                  {adjustGroup.stockEntries.map((entry: any) => (
                    <option key={entry.stock_id} value={entry.stock_id}>
                      {entry.location}-{entry.floor}-{entry.area} {entry.specification ? `(${entry.specification})` : ''} {entry.expiry_date ? `[效:${entry.expiry_date}]` : ''} - 現有 {entry.quantity} {adjustGroup.product.unit || '個'}
                    </option>
                  ))}
                </select>
              </div>
            ) : (() => {
              const specOptions = getProductSpecifications(adjustGroup.product.product_id, products, stock);
              return (
                <div className="space-y-3">
                  <div className="p-3 bg-amber-500/10 border border-amber-500/25 rounded-xl text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
                    {Number(targetQty) > 0
                      ? `✅ 提交後將自動於【${adjustLocation || '倉庫'}-${adjustFloor || '1F'}-${adjustArea || 'A區'}】建立新庫存批次並同步雲端。`
                      : '⚠️ 此商品目前無庫存批次紀錄，請輸入大於 0 的目標數量以建立新批次。'}
                  </div>

                  {specOptions.length > 0 && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[var(--text-secondary)] block">規格</label>
                      <select
                        value={adjustSpec}
                        onChange={(e) => setAdjustSpec(e.target.value)}
                        className="ds-input cursor-pointer"
                      >
                        <option value="">（無特定規格）</option>
                        {specOptions.map(sp => (
                          <option key={sp} value={sp}>{sp}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">儲位</label>
                      <input
                        type="text"
                        value={adjustLocation}
                        onChange={(e) => setAdjustLocation(e.target.value)}
                        className="ds-input"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">樓層</label>
                      <input
                        type="text"
                        value={adjustFloor}
                        onChange={(e) => setAdjustFloor(e.target.value)}
                        className="ds-input"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-[var(--text-secondary)] block mb-1">區域</label>
                      <input
                        type="text"
                        value={adjustArea}
                        onChange={(e) => setAdjustArea(e.target.value)}
                        className="ds-input"
                      />
                    </div>
                  </div>

                  {adjustGroup.product.has_expiry && (
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[var(--text-secondary)] block">有效日期（選填）</label>
                      <input
                        type="date"
                        value={adjustExpiry}
                        onChange={(e) => setAdjustExpiry(e.target.value)}
                        className="ds-input font-mono"
                      />
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Target Quantity Input */}
            <div className="space-y-2">
              <div className="flex justify-between items-center text-xs">
                <label className="font-semibold text-[var(--text-secondary)]">調整後目標庫存數量</label>
                {(() => {
                  const selectedEntry = (adjustGroup.stockEntries || []).find((s: any) => s.stock_id === selectedStockId) || (adjustGroup.stockEntries || [])[0];
                  const currentQty = selectedEntry ? selectedEntry.quantity : 0;
                  const diff = Number(targetQty) - currentQty;
                  if (isNaN(diff)) return null;
                  return (
                    <span className={`font-mono tabular-nums font-bold ${diff > 0 ? 'text-emerald-600 dark:text-emerald-400' : diff < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-[var(--text-muted)]'}`}>
                      現有: {currentQty} ➔ 變動: {diff > 0 ? `+${diff}` : diff}
                    </span>
                  );
                })()}
              </div>

              <QuantityInput
                value={targetQty}
                onChange={setTargetQty}
                min={0}
                className="w-full"
              />

              {adjustGroup.stockEntries && adjustGroup.stockEntries.length > 0 && Number(targetQty) === 0 && targetQty !== '' && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  ⚠️ 目標數量設為 0 時，提交後將從本地與雲端一致移除此歸零批次紀錄。
                </p>
              )}

              {/* Quick adjustment buttons */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setTargetQty('0')}
                  className="min-h-[36px] md:min-h-[28px] px-2.5 bg-rose-500/12 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/25 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                >
                  歸零 (0)
                </button>
                {(() => {
                  const selectedEntry = (adjustGroup.stockEntries || []).find((s: any) => s.stock_id === selectedStockId) || (adjustGroup.stockEntries || [])[0];
                  const currentQty = selectedEntry ? selectedEntry.quantity : 0;
                  return (
                    <button
                      type="button"
                      onClick={() => setTargetQty(String(currentQty))}
                      className="ds-btn ds-btn-secondary min-h-[36px] md:h-7 md:min-h-[28px] px-2.5 text-xs"
                    >
                      還原 (現有 {currentQty})
                    </button>
                  );
                })()}
                {[+1, +5, +10, -1, -5].map((delta) => (
                  <button
                    key={delta}
                    type="button"
                    onClick={() => setTargetQty(String(Math.max(0, (Number(targetQty) || 0) + delta)))}
                    className="ds-btn ds-btn-secondary min-h-[36px] md:h-7 md:min-h-[28px] px-2.5 font-mono text-xs text-amber-700 dark:text-amber-300"
                  >
                    {delta > 0 ? `+${delta}` : delta}
                  </button>
                ))}
              </div>
            </div>

            {/* Reason / Note */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-[var(--text-secondary)] block">調整原因與備註</label>
              <div className="flex flex-wrap gap-1.5">
                {['盤點校正', '破損報廢', '盤盈歸庫', '樣品領用', '數據修正'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => setAdjustNote(tag)}
                    className={`min-h-[36px] md:min-h-[28px] px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      adjustNote === tag
                        ? 'bg-amber-600 dark:bg-amber-500 text-white dark:text-slate-950'
                        : 'ds-btn-secondary'
                    }`}
                  >
                    {tag}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={adjustNote}
                onChange={(e) => setAdjustNote(e.target.value)}
                placeholder="輸入調整原因..."
                className="ds-input"
              />
            </div>

            {/* Actions */}
            <div className="pt-2 flex items-center justify-between gap-3 border-t border-[var(--border-hairline)]">
              <Link
                to={`/manage?type=adjust&pid=${adjustGroup.product.product_id}`}
                onClick={() => setAdjustGroup(null)}
                className="text-xs text-amber-700 dark:text-amber-400 hover:underline flex items-center gap-1 font-semibold"
              >
                完整調整頁面 ↗
              </Link>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAdjustGroup(null)}
                  className="ds-btn ds-btn-secondary"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={isSubmittingAdjust}
                  onClick={handleConfirmAdjust}
                  className="ds-btn bg-amber-600 hover:bg-amber-700 dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-slate-950 font-bold"
                >
                  {isSubmittingAdjust ? '處理中...' : '確定調整'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
