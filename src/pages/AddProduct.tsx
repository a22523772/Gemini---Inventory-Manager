import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams, useParams } from 'react-router-dom';
import { useStore } from '../store/useStore';
import { ArrowLeft, Save, ScanBarcode, PackagePlus, Pencil, Calendar, AlertTriangle, X } from 'lucide-react';

export default function AddProduct() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { id: routeParamId } = useParams();
  const { addProduct, editProduct, products, vendors, showToast } = useStore();

  const editId = searchParams.get('editId') || routeParamId || null;
  const existingProduct = editId ? products.find(p => p.product_id === editId) : null;

  // Extract unique categories and brands for datalists
  const { uniqueCategories, uniqueBrands } = useMemo(() => {
    const cats = new Set<string>();
    const brds = new Set<string>();
    products.forEach(p => {
      if (p.category) cats.add(p.category);
      if (p.brand) brds.add(p.brand);
    });
    return { uniqueCategories: Array.from(cats), uniqueBrands: Array.from(brds) };
  }, [products]);

  // Form state
  const [productId, setProductId] = useState('');
  const [barcode, setBarcode] = useState(searchParams.get('pid') || '');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [brand, setBrand] = useState('');
  const [specification, setSpecification] = useState('');
  const [unit, setUnit] = useState('個');
  const [costPrice, setCostPrice] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [hasExpiry, setHasExpiry] = useState(false);
  const [productStatus, setProductStatus] = useState<'normal' | 'out_of_stock'>('normal');
  const [expectedRestockDate, setExpectedRestockDate] = useState('');
  const [minStock, setMinStock] = useState('');
  const [expiryDate, setExpiryDate] = useState('');

  useEffect(() => {
    const draftStr = sessionStorage.getItem('add_product_draft');
    if (draftStr) {
      try {
        const draft = JSON.parse(draftStr);
        setProductId(draft.productId || '');
        setBarcode(draft.barcode || '');
        setName(draft.name || '');
        setCategory(draft.category || '');
        setBrand(draft.brand || '');
        setSpecification(draft.specification || '');
        setUnit(draft.unit || '個');
        setCostPrice(draft.costPrice || '');
        setVendorId(draft.vendorId || '');
        setHasExpiry(draft.hasExpiry || false);
        const isDraftOut = draft.productStatus === 'out_of_stock' || draft.productStatus === 'discontinued' || draft.isDiscontinued || draft.isOutOfStock;
        setProductStatus(isDraftOut ? 'out_of_stock' : 'normal');
        setExpectedRestockDate(draft.expectedRestockDate || '');
        setMinStock(draft.minStock || '');
        if (draft.expiryDate) setExpiryDate(draft.expiryDate);
      } catch (e) {
        console.error("Error restoring product draft:", e);
      }
      sessionStorage.removeItem('add_product_draft');
    } else if (existingProduct) {
      setProductId(existingProduct.product_id);
      setBarcode(existingProduct.barcode || '');
      setName(existingProduct.name);
      setCategory(existingProduct.category || '');
      setBrand(existingProduct.brand || '');

      const sameProducts = products.filter(p => p.product_id === existingProduct.product_id);
      const allSpecs: string[] = [];
      sameProducts.forEach(p => {
        if (p.specification) {
          p.specification.split(/[,\/，\s、]+/).forEach(s => {
            const trimmed = s.trim();
            if (trimmed && !allSpecs.includes(trimmed)) {
              allSpecs.push(trimmed);
            }
          });
        }
      });
      setSpecification(allSpecs.join('、'));

      setUnit(existingProduct.unit || '個');
      setCostPrice(existingProduct.cost_price?.toString() || '');
      setVendorId(existingProduct.vendor_id || '');
      setHasExpiry(existingProduct.has_expiry || false);

      const isOut = existingProduct.is_out_of_stock || existingProduct.is_discontinued || existingProduct.status === 'out_of_stock' || existingProduct.status === 'discontinued' || String(existingProduct.status).includes('缺貨') || String(existingProduct.status).includes('停產');
      setProductStatus(isOut ? 'out_of_stock' : 'normal');
      setExpectedRestockDate(existingProduct.expected_restock_date || '');
      setMinStock(existingProduct.min_stock?.toString() || '');
    }
  }, [existingProduct, products]);

  useEffect(() => {
    const pid = searchParams.get('pid');
    const paramName = searchParams.get('name');
    const paramSpec = searchParams.get('spec');

    if (pid) setBarcode(pid);
    if (paramName) setName(paramName);
    if (paramSpec) setSpecification(paramSpec);
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    let actualVendorId = vendorId;
    const isNewVendor = vendorId.trim() && !vendors.find(v => v.vendor_id === vendorId || v.vendor_name === vendorId);

    if (isNewVendor) {
      actualVendorId = `V${Date.now().toString().slice(-6)}`;
    } else {
      const existingVendor = vendors.find(v => v.vendor_id === vendorId || v.vendor_name === vendorId);
      if (existingVendor) actualVendorId = existingVendor.vendor_id;
    }

    const isOutOfStockVal = productStatus === 'out_of_stock';
    const trimmedRestockDate = isOutOfStockVal ? (expectedRestockDate.trim() || undefined) : undefined;

    const productData = {
      product_id: productId,
      barcode,
      name,
      category,
      brand,
      specification,
      unit,
      cost_price: Number(costPrice) || 0,
      vendor_id: actualVendorId,
      has_expiry: hasExpiry,
      status: isOutOfStockVal ? (trimmedRestockDate ? '暫時缺貨' : '停產') : '正常',
      is_discontinued: isOutOfStockVal && !trimmedRestockDate,
      is_out_of_stock: isOutOfStockVal,
      expected_restock_date: trimmedRestockDate,
      min_stock: minStock !== '' ? Number(minStock) : undefined
    };

    if (existingProduct) {
      await editProduct({ ...existingProduct, ...productData });
      showToast('✅ 商品已更新！');
    } else {
      await addProduct(productData);
      showToast('✅ 新商品已建立！');
    }

    if (isNewVendor) {
      showToast('⚠️ 偵測到新供應商，請完成資料建立');
      navigate(`/vendors?newVendorName=${encodeURIComponent(vendorId.trim())}&tempId=${actualVendorId}`);
    } else {
      navigate('/products', { replace: true });
    }
  };

  return (
    <div className="h-full flex flex-col">
      <header className="ds-panel border-x-0 border-t-0 px-4 py-3 flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/products')}
            className="ds-icon-btn ds-btn-secondary"
            title="返回商品庫存管理"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="text-lg md:text-xl font-bold text-[var(--text-primary)] flex items-center gap-2 truncate">
              {existingProduct ? (
                <Pencil className="w-4 h-4 md:w-5 md:h-5 text-sky-600 dark:text-sky-400 shrink-0" />
              ) : (
                <PackagePlus className="w-4 h-4 md:w-5 md:h-5 text-sky-600 dark:text-sky-400 shrink-0" />
              )}
              <span>{existingProduct ? '編輯商品資料' : '新增商品'}</span>
            </h1>
            <p className="text-xs text-[var(--text-muted)] hidden md:block">
              設定品項基本資料、多規格清單與補貨警示門檻
            </p>
          </div>
        </div>
      </header>

      <form onSubmit={handleSubmit} className="p-4 md:p-6 flex-1 overflow-y-auto space-y-4 pb-24 md:pb-8 max-w-3xl w-full mx-auto">
        {/* 基本識別資料 */}
        <div className="ds-panel p-4 md:p-5 rounded-xl space-y-4">
          <h2 className="text-sm font-bold text-[var(--text-primary)] border-b border-[var(--border-hairline)] pb-2.5">
            基本識別資訊
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                商品 ID（留空將由系統自動編號）
              </label>
              <input
                type="text"
                disabled={!!existingProduct}
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                placeholder="例如：P000001 (選填)"
                className="ds-input font-mono disabled:opacity-50 disabled:cursor-not-allowed"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                條碼
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  placeholder="手動輸入或掃描條碼"
                  className="ds-input flex-1 font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    sessionStorage.setItem('add_product_draft', JSON.stringify({
                      productId,
                      barcode,
                      name,
                      category,
                      brand,
                      specification,
                      unit,
                      costPrice,
                      vendorId,
                      hasExpiry,
                      productStatus,
                      expectedRestockDate,
                      minStock,
                      expiryDate
                    }));
                    navigate(`/scan?returnTo=${encodeURIComponent(`/add-product${existingProduct ? `?editId=${existingProduct.product_id}` : ''}`)}`);
                  }}
                  className="ds-btn ds-btn-secondary px-3 text-sky-600 dark:text-sky-400"
                  title="掃描條碼"
                >
                  <ScanBarcode className="w-5 h-5 md:w-4 md:h-4" />
                  <span className="hidden sm:inline">掃描</span>
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
              商品名稱 *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：陶瓷馬克杯"
              className="ds-input"
            />
          </div>
        </div>

        {/* 規格、成本與供應商 */}
        <div className="ds-panel p-4 md:p-5 rounded-xl space-y-4">
          <h2 className="text-sm font-bold text-[var(--text-primary)] border-b border-[var(--border-hairline)] pb-2.5">
            分類、規格與採購設定
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">分類</label>
              <input
                list="categories-list"
                type="text"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="輸入或選擇分類"
                className="ds-input"
              />
              <datalist id="categories-list">
                {uniqueCategories.map(c => <option key={c} value={c} />)}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">品牌</label>
              <input
                list="brands-list"
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="輸入或選擇品牌"
                className="ds-input"
              />
              <datalist id="brands-list">
                {uniqueBrands.map(b => <option key={b} value={b} />)}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">單位 *</label>
              <input
                type="text"
                required
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                className="ds-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">規格</label>
              <input
                type="text"
                value={specification}
                onChange={(e) => setSpecification(e.target.value)}
                placeholder="例如：紅色, 藍色, 黑色"
                className="ds-input"
              />
              <p className="mt-1.5 text-xs text-[var(--text-muted)] leading-relaxed">
                可輸入多個規格，請用 <strong>全/半形逗號</strong>、<strong>斜線</strong> 或 <strong>頓號</strong> 隔開（例：大號, 中號, 小號）。
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">平均進價 / 成本</label>
              <input
                type="number"
                step="0.01"
                value={costPrice}
                onChange={(e) => setCostPrice(e.target.value)}
                placeholder="0.00"
                className="ds-input font-mono tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-amber-700 dark:text-amber-300 mb-1.5">
                補貨警示數量（留空則預設 5）
              </label>
              <input
                type="number"
                step="1"
                min="0"
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                placeholder="例如：10"
                className="ds-input font-mono tabular-nums border-amber-500/35 focus:border-amber-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">供應商（代號或名稱）</label>
            <input
              list="vendor-list"
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              placeholder="輸入或選擇供應商"
              className="ds-input"
            />
            <datalist id="vendor-list">
              {vendors.map(v => (
                <option key={v.vendor_id} value={v.vendor_id}>
                  {v.vendor_name}
                </option>
              ))}
            </datalist>
          </div>

          <div className="pt-2 space-y-4">
            <label htmlFor="has_expiry" className="flex items-center gap-3 p-3 rounded-xl ds-panel-elevated cursor-pointer select-none">
              <input
                type="checkbox"
                id="has_expiry"
                checked={hasExpiry}
                onChange={(e) => setHasExpiry(e.target.checked)}
                className="w-5 h-5 md:w-4 md:h-4 rounded accent-sky-600 dark:accent-sky-400 cursor-pointer shrink-0"
              />
              <span className="text-sm font-semibold text-[var(--text-primary)]">
                此商品包含有效期限（例如：生鮮食品、藥品、消耗品）
              </span>
            </label>

            {/* 供應與生產狀態選擇 */}
            <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2.5">
              <label className="block text-xs font-semibold text-[var(--text-secondary)]">
                商品供應與生產狀態
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setProductStatus('normal')}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    productStatus === 'normal'
                      ? 'border-emerald-500/50 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : 'ds-panel-elevated text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <span>🟢</span>
                    <span>正常供應</span>
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1 leading-snug">
                    納入常規庫存進出貨與補貨警示管理
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setProductStatus('out_of_stock')}
                  className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                    productStatus === 'out_of_stock'
                      ? 'border-amber-500/50 bg-amber-500/12 text-amber-700 dark:text-amber-300'
                      : 'ds-panel-elevated text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <span>🟡</span>
                    <span>暫時缺貨 / 停產</span>
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1 leading-snug">
                    阻擋進貨、出貨與採購；填寫預計日為暫時缺貨，未填視為停產
                  </div>
                </button>
              </div>

              {productStatus === 'out_of_stock' && (
                <div className="mt-2.5 p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 shrink-0" />
                      <span>預計進貨日（選填）</span>
                    </label>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-md border ${
                        expectedRestockDate
                          ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                          : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                      }`}
                    >
                      {expectedRestockDate ? `🟡 暫時缺貨（預計 ${expectedRestockDate}）` : '🔴 停產商品（未填預計日）'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-[180px]">
                      <input
                        type="date"
                        value={expectedRestockDate}
                        onChange={(e) => setExpectedRestockDate(e.target.value)}
                        className="ds-input font-mono border-amber-500/35 focus:border-amber-500"
                      />
                    </div>
                    {expectedRestockDate && (
                      <button
                        type="button"
                        onClick={() => setExpectedRestockDate('')}
                        className="ds-btn ds-btn-secondary text-rose-600 dark:text-rose-300"
                        title="清空日期以設為停產"
                      >
                        <X className="w-4 h-4" />
                        <span>清除（設為停產）</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap text-xs text-[var(--text-muted)]">
                    <span>快速填入：</span>
                    {[
                      { label: '+3 天', days: 3 },
                      { label: '+7 天（一週）', days: 7 },
                      { label: '+14 天（兩週）', days: 14 },
                      { label: '+30 天（一個月）', days: 30 }
                    ].map(btn => (
                      <button
                        key={btn.label}
                        type="button"
                        onClick={() => {
                          const d = new Date();
                          d.setDate(d.getDate() + btn.days);
                          const yyyy = d.getFullYear();
                          const mm = String(d.getMonth() + 1).padStart(2, '0');
                          const dd = String(d.getDate()).padStart(2, '0');
                          setExpectedRestockDate(`${yyyy}-${mm}-${dd}`);
                        }}
                        className="px-2.5 py-1.5 md:py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/25 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        {btn.label}
                      </button>
                    ))}
                  </div>

                  <div className="text-xs text-[var(--text-secondary)] leading-relaxed ds-panel p-3 rounded-lg flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      <strong>業務規則提示：</strong>
                      {expectedRestockDate ? (
                        <>已指定預計進貨日，系統會標示為「<strong>🟡 暫時缺貨</strong>」。商品將<strong>全面禁止出貨、進貨與採購</strong>，直到狀態調回正常供應。</>
                      ) : (
                        <>未填寫預計進貨日，系統將直接判定為「<strong>🔴 停產</strong>」。商品同樣<strong>全面禁止出貨、進貨與採購</strong>，並在全系統列表標記停產標籤。</>
                      )}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="pt-1">
          <button
            type="submit"
            className="ds-btn ds-btn-primary w-full py-3.5 md:py-2.5 text-base md:text-sm font-bold"
          >
            <Save className="w-5 h-5 md:w-4 md:h-4" />
            <span>{existingProduct ? '儲存變更' : '建立商品'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
