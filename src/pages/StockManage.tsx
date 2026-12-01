import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useStore, formatConsistentTxDate, getDominantDateSeparator, getProductSpecifications, isSpecificationMatch, getProductStatusInfo } from '../store/useStore';
import { ArrowLeft, Save, Search, X, Filter, Plus, ScanBarcode, FileText, ShoppingBag, AlertTriangle, RefreshCw } from 'lucide-react';
import OutboundCart from '../components/OutboundCart';
import QuantityInput from '../components/QuantityInput';
import ProductSpecStockBadges from '../components/ProductSpecStockBadges';

export default function StockManage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { enqueueAction, products, showToast, operator, stock, vendors, refreshStock, gasApiUrl } = useStore();
  const [isRefreshing, setIsRefreshing] = useState(false);

  const initialType = (searchParams.get('type') as 'stock_in' | 'stock_out' | 'adjust') || 'stock_in';

  const [type, setType] = useState(initialType);
  const [pid, setPid] = useState(searchParams.get('pid') || '');
  const [quantity, setQuantity] = useState('');
  const [location, setLocation] = useState('倉庫');
  const [floor, setFloor] = useState('1F');
  const [area, setArea] = useState('A區');
  const [costPrice, setCostPrice] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [note, setNote] = useState('');
  const [currentExpiry, setCurrentExpiry] = useState('');
  const [currentSpecification, setCurrentSpecification] = useState('');
  const [isCustomSpecMode, setIsCustomSpecMode] = useState(false);
  const [specFilter, setSpecFilter] = useState('ALL');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [selectedStockId, setSelectedStockId] = useState<string>('');

  // Search Modal State
  const [isSearchModalOpen, setIsSearchModalOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [filterCategory, setFilterCategory] = useState('');
  const [filterBrand, setFilterBrand] = useState('');
  const [filterVendor, setFilterVendor] = useState('');
  const [sortOrder, setSortOrder] = useState('name_asc');

  const brands = useMemo(() => Array.from(new Set(products.map(p => p.brand).filter(Boolean))), [products]);
  const categories = useMemo(() => Array.from(new Set(products.map(p => p.category).filter(Boolean))), [products]);
  const uniqueVendors = useMemo(() => Array.from(new Set(products.map(p => p.vendor_id).filter(Boolean))), [products]);

  const searchResults = useMemo(() => {
    let result = products;

    if (searchTerm.trim()) {
      const term = searchTerm.toLowerCase();
      result = result.filter(p =>
        p.name.toLowerCase().includes(term) ||
        p.product_id.toLowerCase().includes(term) ||
        (p.barcode && p.barcode.toLowerCase().includes(term))
      );
    }

    if (filterCategory) result = result.filter(p => p.category === filterCategory);
    if (filterBrand) result = result.filter(p => p.brand === filterBrand);
    if (filterVendor) result = result.filter(p => p.vendor_id === filterVendor);

    const productTotalStock: Record<string, number> = {};
    stock.forEach(s => {
      productTotalStock[s.product_id] = (productTotalStock[s.product_id] || 0) + s.quantity;
    });

    const sorted = [...result];
    if (sortOrder === 'name_asc') {
      sorted.sort((a, b) => a.name.localeCompare(b.name, 'zh-HK'));
    } else if (sortOrder === 'name_desc') {
      sorted.sort((a, b) => b.name.localeCompare(a.name, 'zh-HK'));
    } else if (sortOrder === 'newest') {
      sorted.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    } else if (sortOrder === 'stock_low') {
      sorted.sort((a, b) => (productTotalStock[a.product_id] || 0) - (productTotalStock[b.product_id] || 0));
    } else if (sortOrder === 'stock_high') {
      sorted.sort((a, b) => (productTotalStock[b.product_id] || 0) - (productTotalStock[a.product_id] || 0));
    }

    return sorted;
  }, [searchTerm, products, filterCategory, filterBrand, filterVendor, sortOrder, stock]);

  const getVendorName = (vid: string) => {
    const v = vendors.find(v => v.vendor_id === vid);
    return v ? v.vendor_name : vid;
  };

  const uniqueLocations = Array.from(new Set(stock.map(s => s.location).filter(Boolean)));
  const uniqueFloors = Array.from(new Set(stock.map(s => s.floor).filter(Boolean)));
  const uniqueAreas = Array.from(new Set(stock.map(s => s.area).filter(Boolean)));

  useEffect(() => {
    const draftStr = sessionStorage.getItem('stock_manage_draft');
    if (draftStr) {
      try {
        const draft = JSON.parse(draftStr);
        if (draft.type) setType(draft.type);
        if (draft.quantity) setQuantity(draft.quantity);
        if (draft.location) setLocation(draft.location);
        if (draft.floor) setFloor(draft.floor);
        if (draft.area) setArea(draft.area);
        if (draft.costPrice) setCostPrice(draft.costPrice);
        if (draft.vendorId) setVendorId(draft.vendorId);
        if (draft.note) setNote(draft.note);
        if (draft.currentExpiry) setCurrentExpiry(draft.currentExpiry);
        if (draft.currentSpecification) setCurrentSpecification(draft.currentSpecification);
        if (draft.selectedStockId) setSelectedStockId(draft.selectedStockId);
        if (draft.pid) setPid(draft.pid);
      } catch (e) {
        console.error("Error restoring stock draft:", e);
      }
      sessionStorage.removeItem('stock_manage_draft');
    }
  }, []);

  useEffect(() => {
    const scannedPid = searchParams.get('pid');
    if (scannedPid) {
      setPid(scannedPid);
    }
  }, [searchParams]);

  const product = useMemo(() => {
    if (!pid) return null;
    const term = pid.trim().toLowerCase();
    return products.find(p => p.product_id.toLowerCase() === term || p.barcode?.toLowerCase() === term) || null;
  }, [pid, products]);

  const getSpecOptions = useMemo(() => {
    if (!product) return [];
    return getProductSpecifications(product.product_id, products, stock);
  }, [product, products, stock]);

  const availableStockEntries = useMemo(() => {
    if (!product) return [];
    const productStocks = stock.filter(s => s.product_id === product.product_id);
    if (specFilter !== 'ALL') {
      return productStocks.filter(s => isSpecificationMatch(s.specification, specFilter));
    }
    return productStocks;
  }, [product, stock, specFilter]);

  useEffect(() => {
    if (availableStockEntries.length > 0) {
      if (!availableStockEntries.find(s => s.stock_id === selectedStockId)) {
        setSelectedStockId(availableStockEntries[0].stock_id);
      }
    } else {
      setSelectedStockId('');
    }
  }, [availableStockEntries, selectedStockId]);

  const selectedStock = availableStockEntries.find(s => s.stock_id === selectedStockId);

  useEffect(() => {
    if (product) {
      if (type === 'stock_in') {
        setCurrentExpiry('');
        const specs = getProductSpecifications(product.product_id, products, stock);
        setCurrentSpecification(specs[0] || '');
        setIsCustomSpecMode(false);
        setCostPrice(product.cost_price?.toString() || '');
        setVendorId(product.vendor_id || '');

        const existingEntries = stock.filter(s => s.product_id === product.product_id);
        if (existingEntries.length > 0) {
          const mainEntry = [...existingEntries].sort((a, b) => b.quantity - a.quantity)[0];
          if (mainEntry) {
            setLocation(mainEntry.location || '倉庫');
            setFloor(mainEntry.floor || '1F');
            setArea(mainEntry.area || 'A區');
          }
        }
      } else if (selectedStock) {
        setCurrentExpiry(selectedStock.expiry_date || '');
        setCurrentSpecification(selectedStock.specification || '');
        setIsCustomSpecMode(false);
        setLocation(selectedStock.location || '倉庫');
        setFloor(selectedStock.floor || '1F');
        setArea(selectedStock.area || 'A區');
        if (type === 'adjust') {
          setQuantity(String(selectedStock.quantity));
        }
      } else if (type === 'adjust') {
        const specs = getProductSpecifications(product.product_id, products, stock);
        setCurrentExpiry('');
        setCurrentSpecification(specFilter !== 'ALL' ? specFilter : (specs[0] || ''));
        setIsCustomSpecMode(false);
        setLocation('倉庫');
        setFloor('1F');
        setArea('A區');
        setQuantity('0');
      }
    }
  }, [product?.product_id, selectedStock?.stock_id, type, specFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pid || quantity === '' || isSubmitting || !product) return;
    setIsSubmitting(true);

    const targetPid = product.product_id;

    const statusInfo = getProductStatusInfo(product);
    if (statusInfo.isPaused) {
      if (statusInfo.isDiscontinued) {
        showToast(`❌ 【${product.name}】為「停產」商品，禁止進行進貨或出貨操作！`);
      } else {
        showToast(`❌ 【${product.name}】目前為「暫時缺貨」狀態${statusInfo.expectedDate ? ` (預計 ${statusInfo.expectedDate} 到貨)` : ''}，禁止進行進貨或出貨操作！`);
      }
      setIsSubmitting(false);
      return;
    }

    if (type === 'adjust' && operator !== 'admin') {
      showToast('❌ 僅管理員（admin）能進行庫存盤點與調整！');
      setIsSubmitting(false);
      return;
    }

    const parsedQty = Number(quantity);
    if (isNaN(parsedQty) || (type !== 'adjust' && parsedQty <= 0) || (type === 'adjust' && parsedQty < 0)) {
      showToast('❌ 請輸入正確的庫存數量！');
      setIsSubmitting(false);
      return;
    }

    if (type === 'adjust' && !selectedStock && parsedQty === 0) {
      showToast('❌ 目前無現有庫存批次，若要建立新庫存請輸入大於 0 的數量！');
      setIsSubmitting(false);
      return;
    }

    const isExpired = (dateStr?: string) => {
      if (!dateStr) return false;
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const exp = new Date(dateStr);
      exp.setHours(0, 0, 0, 0);
      return exp < today;
    };

    if (type === 'stock_out' && isExpired(currentExpiry)) {
      showToast('❌ 此商品已過期，禁止出貨！');
      setIsSubmitting(false);
      return;
    }

    let isNewVendorEntered = Boolean(vendorId.trim() && !vendors.find(v => v.vendor_id === vendorId || v.vendor_name === vendorId));
    let actualVendorId = vendorId;

    const existingVendor = useStore.getState().vendors.find(v => v.vendor_id === vendorId || v.vendor_name === vendorId);
    if (existingVendor) {
      actualVendorId = existingVendor.vendor_id;
    } else if (vendorId.trim()) {
      isNewVendorEntered = true;
      actualVendorId = `V${Date.now().toString().slice(-6)}`;
    }

    if (product && type === 'stock_in') {
      if (!currentExpiry && product.has_expiry) {
        showToast('❌ 此商品需要填寫有效日期！');
        setIsSubmitting(false);
        return;
      }
    }

    const dominantSep = getDominantDateSeparator(useStore.getState().transactions);
    const payload: any = {
      stock_id: type !== 'stock_in' ? selectedStockId : undefined,
      product_id: targetPid,
      quantity: Number(quantity),
      location,
      floor,
      area,
      expiry_date: currentExpiry || '',
      specification: currentSpecification,
      date: formatConsistentTxDate(new Date(), dominantSep),
      operator
    };

    if (type === 'stock_out' && product) {
      const available = selectedStock?.quantity || 0;
      if (Number(quantity) > available) {
        showToast(`❌ 出貨數量大於目前批次庫存量 (${available} ${product.unit})！`);
        setIsSubmitting(false);
        return;
      }
    }

    let actionName: any;

    if (type === 'stock_in') {
      actionName = 'stockIn';
      const unitCost = Number(costPrice) || 0;
      payload.price = unitCost;
      payload.cost_price = unitCost * Number(quantity);
      payload.vendor_id = actualVendorId;

      if (product && targetPid === product.product_id) {
        const updatedProduct = { ...product };
        let needsUpdate = false;

        if (product.cost_price !== Number(costPrice) || product.vendor_id !== actualVendorId) {
          updatedProduct.cost_price = Number(costPrice) || 0;
          updatedProduct.vendor_id = actualVendorId;
          needsUpdate = true;
        }

        if (needsUpdate) {
          await useStore.getState().editProduct(updatedProduct);
        }
      }
    } else if (type === 'stock_out') {
      actionName = 'stockOut';
      const unitCost = product ? (Number(product.cost_price) || 0) : 0;
      payload.price = unitCost;
      payload.cost_price = unitCost * Number(quantity);
    } else {
      actionName = 'adjustStock';
      const prevQty = selectedStock ? Number(selectedStock.quantity) || 0 : 0;
      const delta = parsedQty - prevQty;
      const deltaStr = delta >= 0 ? `+${delta}` : `${delta}`;
      payload.stock_id = selectedStock?.stock_id || undefined;
      payload.name = product.name;
      payload.product_name = product.name;
      payload.delta = delta;
      payload.final_quantity = parsedQty;
      payload.note = `[${deltaStr}=${parsedQty}] ${note.trim() || '盤點校正'}`.trim();
    }

    try {
      await enqueueAction(actionName, payload);
      let successMsg = type === 'stock_in' ? '✅ 進貨成功！(離線緩存中)' : type === 'stock_out' ? '✅ 出貨成功！(離線緩存中)' : '✅ 庫存調整成功！(離線緩存中)';
      if (navigator.onLine) {
        successMsg = successMsg.replace(/(\(離線緩存中\))/g, '');
      }
      showToast(successMsg);

      if (isNewVendorEntered) {
        showToast('⚠️ 偵測到新供應商，請完成資料建立');
        navigate(`/vendors?newVendorName=${encodeURIComponent(vendorId.trim())}`);
      } else {
        navigate('/products');
      }
    } catch (e: any) {
      showToast('❌ 儲存失敗: ' + e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="ds-panel rounded-2xl p-3.5 md:p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="ds-icon-btn ds-btn-ghost"
            aria-label="返回"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-base md:text-lg font-bold text-[var(--text-primary)]">進出貨與庫存作業</h1>
            <p className="text-[11px] md:text-xs text-[var(--text-secondary)]">單筆進貨、購物車批次出貨與盤點校正</p>
          </div>
        </div>
        {gasApiUrl && (
          <button
            type="button"
            onClick={async () => {
              setIsRefreshing(true);
              await refreshStock();
              setIsRefreshing(false);
            }}
            disabled={isRefreshing}
            className="ds-btn ds-btn-secondary"
            title="僅從雲端試算表重新整理庫存資料（極速刷新）"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-sky-600 dark:text-sky-400 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{isRefreshing ? '整理中...' : '重新整理庫存'}</span>
          </button>
        )}
      </div>

      {/* Mode Switcher Bar */}
      <div className="ds-panel rounded-xl p-2 flex items-center gap-2 overflow-x-auto custom-scrollbar">
        <div className="flex items-center gap-1.5 min-w-max">
          {[
            { id: 'stock_in', label: '單筆進貨' },
            { id: 'stock_out', label: '出貨' },
            { id: 'adjust', label: '盤點調整' }
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setType(tab.id as any)}
              className={`ds-btn ${
                type === tab.id
                  ? 'ds-btn-primary'
                  : 'ds-btn-secondary text-[var(--text-secondary)]'
              }`}
            >
              {tab.label}
            </button>
          ))}

          <div className="w-px h-6 bg-[var(--border-hairline)] mx-1" />

          <button
            type="button"
            onClick={() => navigate('/purchases')}
            className="ds-btn bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30"
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>批次採購進貨</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/transactions')}
            className="ds-btn ds-btn-secondary"
          >
            <FileText className="w-3.5 h-3.5 text-[var(--text-muted)]" />
            <span>交易紀錄</span>
          </button>
        </div>
      </div>

      {type === 'stock_out' ? (
        <OutboundCart />
      ) : (
        <form onSubmit={handleSubmit} className="ds-panel rounded-2xl p-4 md:p-5 space-y-4">
          {/* Search Product Trigger */}
          <div>
            <label className="block text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5">
              搜尋商品
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setIsSearchModalOpen(true)}
                className="ds-input flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer hover:border-[var(--border-strong)]"
              >
                <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                {product ? (
                  <span className="text-[var(--text-primary)] font-semibold truncate">
                    {product.name} ({product.product_id})
                  </span>
                ) : (
                  <span className="text-[var(--text-muted)] truncate">點擊搜尋商品、條碼、ID...</span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  sessionStorage.setItem('stock_manage_draft', JSON.stringify({
                    type,
                    quantity,
                    location,
                    floor,
                    area,
                    costPrice,
                    vendorId,
                    note,
                    currentExpiry,
                    currentSpecification,
                    selectedStockId,
                    pid
                  }));
                  navigate(`/scan?returnTo=${encodeURIComponent('/manage?type=' + type)}`);
                }}
                className="ds-icon-btn ds-btn-secondary !w-11 md:!w-10 !h-11 md:!h-9 text-sky-600 dark:text-sky-400"
                title="掃描條碼"
                aria-label="掃描條碼"
              >
                <ScanBarcode className="w-5 h-5" />
              </button>
            </div>

            {product && (
              <div className="mt-2.5 text-xs flex flex-col gap-2 ds-panel-elevated rounded-xl p-3">
                <p className="text-emerald-700 dark:text-emerald-300 font-semibold">
                  已選擇：{product.name} {product.brand ? `(${product.brand})` : ''}
                </p>
                <div>
                  <ProductSpecStockBadges product={product} size="xs" showTotalSummary />
                </div>
                {(() => {
                  const statusInfo = getProductStatusInfo(product);
                  if (!statusInfo.isPaused) return null;
                  return (
                    <div className="flex items-center gap-2 p-2.5 rounded-lg bg-rose-500/12 border border-rose-500/35 text-rose-700 dark:text-rose-300 font-semibold text-xs">
                      <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                      <span>
                        {statusInfo.isDiscontinued
                          ? '【停產商品】此商品無預計進貨日，系統已自動判定為停產，禁止進貨、出貨與盤點！'
                          : `【暫時缺貨】預計進貨日：${statusInfo.expectedDate || '未設定'}，目前禁止進貨、出貨與盤點！`}
                      </span>
                    </div>
                  );
                })()}
                {product?.has_expiry && (
                  <p className="text-amber-700 dark:text-amber-300 font-semibold bg-amber-500/12 border border-amber-500/25 inline-block px-2 py-1 rounded-md w-fit">
                    此商品需要記錄有效日期
                  </p>
                )}
                {type === 'stock_out' && product.cost_price > 0 && (
                  <p className="text-[var(--text-secondary)] font-medium font-mono tabular-nums">
                    預設進價/成本: ${product.cost_price}
                  </p>
                )}
              </div>
            )}
          </div>

          {type === 'adjust' && operator !== 'admin' && (
            <div className="p-3 bg-rose-500/12 border border-rose-500/30 rounded-xl text-xs text-rose-700 dark:text-rose-300 font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>目前為一般操作員權限，僅管理員（admin）可執行庫存盤點與調整。</span>
            </div>
          )}

          {(type === 'stock_out' || type === 'adjust') && (
            <div className="space-y-3">
              {getSpecOptions.length > 0 && (
                <div className="p-3 border border-indigo-500/25 bg-indigo-500/[0.06] rounded-xl">
                  <label className="block text-[11px] font-bold text-indigo-700 dark:text-indigo-300 uppercase tracking-wider mb-1.5">
                    規格篩選 (依規格分流庫存)
                  </label>
                  <select
                    value={specFilter}
                    onChange={(e) => setSpecFilter(e.target.value)}
                    className="ds-input"
                  >
                    <option value="ALL">全部規格批次 (不限規格)</option>
                    {getSpecOptions.map(opt => (
                      <option key={opt} value={opt}>
                        規格: {opt}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {availableStockEntries.length > 0 ? (
                <div className="p-3 border border-sky-500/25 bg-sky-500/[0.06] rounded-xl">
                  <label className="block text-[11px] font-bold text-sky-700 dark:text-sky-300 uppercase tracking-wider mb-1.5">
                    選擇出庫/調整批次
                  </label>
                  <select
                    value={selectedStockId}
                    onChange={(e) => setSelectedStockId(e.target.value)}
                    className="ds-input"
                  >
                    {availableStockEntries.map(s => (
                      <option key={s.stock_id} value={s.stock_id}>
                        {s.location}-{s.floor}-{s.area} {s.specification ? `[${s.specification}]` : ''} {s.expiry_date ? `(效: ${s.expiry_date})` : ''} [量: {s.quantity}]
                      </option>
                    ))}
                  </select>
                </div>
              ) : type === 'adjust' ? (
                <div className="p-3 bg-amber-500/10 border border-amber-500/25 rounded-xl text-xs text-amber-800 dark:text-amber-200 leading-relaxed font-medium">
                  ⚠️ 目前無現有庫存批次；輸入大於 0 的目標數量送出後，將依下方規格與儲位自動建立新庫存批次並同步雲端。
                </div>
              ) : (
                <div className="p-3 bg-rose-500/10 border border-rose-500/25 rounded-xl text-xs text-rose-700 dark:text-rose-300 text-center font-medium">
                  此規格無符合的現有庫存批次
                </div>
              )}
            </div>
          )}

          {(type === 'stock_in' || type === 'adjust') && (
            <div className="p-3 border border-sky-500/25 bg-sky-500/[0.05] rounded-xl">
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-[11px] font-bold text-sky-700 dark:text-sky-300 uppercase tracking-wider">
                  {type === 'adjust' ? '商品規格 (選填/修改)' : '商品規格 (固定選單)'}
                </label>
                {getSpecOptions.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomSpecMode(!isCustomSpecMode);
                      if (isCustomSpecMode) {
                        setCurrentSpecification(getSpecOptions[0] || '');
                      }
                    }}
                    className="text-xs md:text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                  >
                    {isCustomSpecMode ? '切換回規格選單' : '＋ 輸入新規格'}
                  </button>
                )}
              </div>

              {getSpecOptions.length > 0 && !isCustomSpecMode ? (
                <select
                  value={currentSpecification}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') {
                      setIsCustomSpecMode(true);
                      setCurrentSpecification('');
                    } else {
                      setCurrentSpecification(e.target.value);
                    }
                  }}
                  className="ds-input"
                >
                  <option value="">(無特定規格)</option>
                  {getSpecOptions.map(opt => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                  <option value="__custom__">＋ 自訂新規格...</option>
                </select>
              ) : (
                <input
                  type="text"
                  value={currentSpecification}
                  onChange={(e) => setCurrentSpecification(e.target.value)}
                  placeholder="例如：灰 或 紅色"
                  className="ds-input"
                />
              )}
            </div>
          )}

          {(type === 'stock_in' || type === 'adjust') && (product?.has_expiry || type === 'adjust') && (
            <div
              className={`p-3 border rounded-xl ${
                type === 'adjust'
                  ? 'border-sky-500/25 bg-sky-500/[0.05]'
                  : 'border-amber-500/25 bg-amber-500/[0.06]'
              }`}
            >
              <label
                className={`block text-[11px] font-bold uppercase tracking-wider mb-1.5 ${
                  type === 'adjust'
                    ? 'text-sky-700 dark:text-sky-300'
                    : 'text-amber-700 dark:text-amber-300'
                }`}
              >
                有效日期 {type === 'adjust' ? '(選填/修改)' : '(必填)'}
              </label>
              <input
                type="date"
                required={type === 'stock_in' && product?.has_expiry}
                value={currentExpiry}
                onChange={(e) => setCurrentExpiry(e.target.value)}
                className="ds-input font-mono"
              />
              {type === 'stock_in' && (
                <p className="text-[11px] text-amber-700 dark:text-amber-300/80 mt-1.5 flex items-center gap-1.5">
                  <span className="bg-amber-500/15 px-1.5 py-0.5 rounded font-semibold">提示</span>
                  相同商品若輸入不同有效時間，系統會自動分流為新商品批次。
                </p>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5">
              {type === 'adjust' ? '調整後目標庫存數量' : '數量'}
            </label>
            <QuantityInput
              min={type === 'adjust' ? 0 : 1}
              value={quantity}
              onChange={(val) => setQuantity(val)}
            />
            {type === 'adjust' && selectedStock && Number(quantity) === 0 && quantity !== '' && (
              <p className="text-xs text-amber-700 dark:text-amber-300 mt-1.5">
                ⚠️ 目標數量設為 0 時，提交後將從本地與雲端一致移除此歸零批次。
              </p>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2.5 md:gap-3">
            <div className="min-w-0">
              <label className="block text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5">
                儲位
              </label>
              <input
                list="locations"
                type="text"
                required
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="ds-input"
              />
              <datalist id="locations">
                {uniqueLocations.map(l => <option key={l} value={l} />)}
              </datalist>
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5">
                樓層
              </label>
              <input
                list="floors"
                type="text"
                required
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
                className="ds-input"
              />
              <datalist id="floors">
                {uniqueFloors.map(f => <option key={f} value={f} />)}
              </datalist>
            </div>
            <div className="min-w-0">
              <label className="block text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5">
                區域
              </label>
              <input
                list="areas"
                type="text"
                required
                value={area}
                onChange={(e) => setArea(e.target.value)}
                className="ds-input"
              />
              <datalist id="areas">
                {uniqueAreas.map(a => <option key={a} value={a} />)}
              </datalist>
            </div>
          </div>

          {type === 'stock_in' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5">
                  進貨成本
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  className="ds-input font-mono tabular-nums"
                />
              </div>
              <div className="relative">
                <label className="block text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5">
                  供應商
                </label>
                <input
                  list="vendor-list"
                  type="text"
                  value={vendorId}
                  onChange={(e) => setVendorId(e.target.value)}
                  placeholder="選取或輸入新供應商"
                  className="ds-input"
                />
                <datalist id="vendor-list">
                  {useStore.getState().vendors.map(v => (
                    <option key={v.vendor_id} value={v.vendor_name} />
                  ))}
                </datalist>
              </div>
            </div>
          )}

          {type === 'adjust' && (
            <div>
              <label className="block text-[11px] font-bold text-[var(--text-secondary)] uppercase tracking-wider mb-1.5">
                備註 / 原因 (選填)
              </label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="ds-input"
              />
            </div>
          )}

          <div className="pt-2">
            {type === 'adjust' && operator !== 'admin' ? (
              <p className="text-rose-600 dark:text-rose-400 text-sm font-bold text-center">
                僅管理員能進行庫存盤點與調整。
              </p>
            ) : (() => {
              const statusInfo = product ? getProductStatusInfo(product) : null;
              const isBlocked = Boolean(statusInfo?.isPaused);

              return (
                <div className="space-y-2.5">
                  {isBlocked && (
                    <div className="p-3 bg-rose-500/12 border border-rose-500/35 rounded-xl text-center text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center justify-center gap-2">
                      <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                      <span>
                        此商品目前為「{statusInfo?.isDiscontinued ? '停產' : '暫時缺貨'}」狀態，系統已鎖定進出貨與盤點功能
                      </span>
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={isBlocked || isSubmitting}
                    className={`ds-btn w-full min-h-[48px] md:h-11 text-base md:text-sm ${
                      isBlocked ? 'ds-btn-secondary opacity-50' : 'ds-btn-primary'
                    }`}
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {isBlocked
                        ? `【${statusInfo?.isDiscontinued ? '停產' : '暫時缺貨'}】無法${type === 'stock_in' ? '進貨' : type === 'stock_out' ? '出貨' : '調整'}`
                        : `儲存${type === 'stock_in' ? '進貨' : type === 'stock_out' ? '出貨' : '調整'}`}
                    </span>
                  </button>
                </div>
              );
            })()}
          </div>
        </form>
      )}

      {/* Product Search Modal */}
      {isSearchModalOpen && (
        <div className="ds-modal-backdrop">
          <div className="ds-modal-panel max-w-lg">
            <div className="flex justify-between items-center p-4 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)]">
              <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Search className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                搜尋商品
              </h2>
              <button
                type="button"
                onClick={() => setIsSearchModalOpen(false)}
                className="ds-icon-btn ds-btn-ghost"
                aria-label="關閉"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto custom-scrollbar flex-1 pb-safe">
              <div className="space-y-3">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                    <input
                      type="text"
                      autoFocus
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="搜尋商品名稱、條碼、ID..."
                      className="ds-input !pl-9"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFilters(!showFilters)}
                    className={`ds-icon-btn border ${
                      showFilters
                        ? 'ds-btn-primary'
                        : 'ds-btn-secondary'
                    }`}
                    title="篩選條件"
                    aria-label="篩選條件"
                  >
                    <Filter className="w-4 h-4" />
                  </button>
                </div>

                {showFilters && (
                  <div className="grid grid-cols-2 gap-2 p-3 ds-panel-elevated rounded-xl">
                    <select
                      value={filterCategory}
                      onChange={e => setFilterCategory(e.target.value)}
                      className="ds-input"
                    >
                      <option value="">所有分類</option>
                      {categories.map(c => (
                        <option key={c as string} value={c as string}>{c as string}</option>
                      ))}
                    </select>

                    <select
                      value={filterBrand}
                      onChange={e => setFilterBrand(e.target.value)}
                      className="ds-input"
                    >
                      <option value="">所有品牌</option>
                      {brands.map(b => (
                        <option key={b as string} value={b as string}>{b as string}</option>
                      ))}
                    </select>

                    <select
                      value={filterVendor}
                      onChange={e => setFilterVendor(e.target.value)}
                      className="ds-input"
                    >
                      <option value="">所有廠商</option>
                      {uniqueVendors.map(v => (
                        <option key={v as string} value={v as string}>{getVendorName(v as string)}</option>
                      ))}
                    </select>

                    <select
                      value={sortOrder}
                      onChange={e => setSortOrder(e.target.value)}
                      className="ds-input"
                    >
                      <option value="name_asc">排列：A-Z</option>
                      <option value="name_desc">排列：Z-A</option>
                      <option value="newest">排列：最新上架</option>
                      <option value="stock_low">排列：庫存低到高</option>
                      <option value="stock_high">排列：庫存高到低</option>
                    </select>
                  </div>
                )}

                <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1 custom-scrollbar">
                  {searchResults.length === 0 ? (
                    <div className="text-center py-8 text-[var(--text-muted)] text-sm">找不到相關商品</div>
                  ) : (
                    searchResults.map(p => {
                      const statusInfo = getProductStatusInfo(p);
                      return (
                        <button
                          key={p.product_id}
                          type="button"
                          onClick={() => {
                            setPid(p.product_id);
                            setIsSearchModalOpen(false);
                            setSearchTerm('');
                          }}
                          className={`w-full text-left p-3 rounded-xl border transition-all flex items-center justify-between gap-2 ${
                            statusInfo.isPaused
                              ? 'border-rose-500/30 bg-rose-500/[0.06] hover:border-rose-500/50'
                              : 'ds-panel-elevated hover:bg-[var(--bg-surface-hover)] hover:border-sky-500/40'
                          }`}
                        >
                          <div className="min-w-0 flex-1 pr-2">
                            <div className="font-bold text-[var(--text-primary)] text-sm break-words leading-snug flex items-center gap-1.5 flex-wrap">
                              <span>{p.name}</span>
                              {statusInfo.isPaused && (
                                statusInfo.isDiscontinued ? (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 font-bold shrink-0">
                                    停產
                                  </span>
                                ) : (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-bold shrink-0">
                                    暫時缺貨 {statusInfo.expectedDate ? `(${statusInfo.expectedDate})` : ''}
                                  </span>
                                )
                              )}
                            </div>
                            <div className="text-xs text-[var(--text-muted)] font-mono truncate mt-0.5">
                              {p.product_id}
                            </div>
                            <div className="mt-1">
                              <ProductSpecStockBadges product={p} size="xs" />
                            </div>
                          </div>
                          {statusInfo.isPaused ? (
                            <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-rose-500/12 px-2 py-0.5 rounded shrink-0">
                              禁止進出貨
                            </span>
                          ) : (
                            <Plus className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
