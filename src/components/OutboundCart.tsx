import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  useStore,
  isSpecificationMatch,
  getProductStatusInfo,
  parseSpecifications,
  formatConsistentTxDate,
  getDominantDateSeparator
} from '../store/useStore';
import { Stock } from '../lib/db';
import {
  Save,
  Plus,
  Minus,
  Trash2,
  Search,
  X,
  ScanBarcode,
  ShoppingCart,
  Filter,
  AlertTriangle,
  Package,
  Tag,
  MapPin,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal
} from 'lucide-react';
import QuantityInput from './QuantityInput';
import ProductSpecStockBadges, { computeProductSpecBreakdown } from './ProductSpecStockBadges';

interface CartItem {
  id: string;
  product: any;
  stockEntry: any;
  quantity: number;
}

export default function OutboundCart() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { products, stock, vendors, transactions, enqueueAction, operator, showToast } = useStore();

  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem('outbound_cart');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [showFilters, setShowFilters] = useState(false);
  const [filterBrand, setFilterBrand] = useState('');
  const [filterVendor, setFilterVendor] = useState('');
  const [sortOrder, setSortOrder] = useState<'stock_high' | 'name_asc' | 'name_desc' | 'newest' | 'stock_low'>('stock_high');
  const [onlyInStock, setOnlyInStock] = useState<boolean>(true);

  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(30);

  const [mobileView, setMobileView] = useState<'catalog' | 'cart'>('catalog');
  const [isCartDrawerOpen, setIsCartDrawerOpen] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem('outbound_cart', JSON.stringify(cart));
    } catch (e) {
      console.error('Error saving cart to localStorage:', e);
    }
  }, [cart]);

  useEffect(() => {
    if (!isCartDrawerOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsCartDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isCartDrawerOpen]);

  useEffect(() => {
    if (products.length === 0 || stock.length === 0) return;

    setCart(prevCart => {
      let updated = false;
      const reconciled = prevCart
        .map(item => {
          const freshProd = products.find(p => p.product_id === item.product.product_id);
          const freshST = stock.find(s => s.stock_id === item.stockEntry.stock_id);

          if (!freshST || Number(freshST.quantity) <= 0) {
            updated = true;
            return null;
          }

          const newQty = Math.min(item.quantity, Number(freshST.quantity));
          const productChanged = freshProd && JSON.stringify(freshProd) !== JSON.stringify(item.product);
          const stockChanged = freshST && JSON.stringify(freshST) !== JSON.stringify(item.stockEntry);
          const qtyChanged = newQty !== item.quantity;

          if (productChanged || stockChanged || qtyChanged) {
            updated = true;
            return {
              ...item,
              product: freshProd || item.product,
              stockEntry: freshST,
              quantity: newQty
            };
          }
          return item;
        })
        .filter((item): item is CartItem => item !== null && item.quantity > 0);

      if (updated || reconciled.length !== prevCart.length) {
        return reconciled;
      }
      return prevCart;
    });
  }, [products, stock]);

  const isExpired = (dateStr?: string) => {
    if (!dateStr) return false;
    const exp = new Date(dateStr);
    if (isNaN(exp.getTime())) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    exp.setHours(0, 0, 0, 0);
    return exp < today;
  };

  const vendorMap = useMemo(() => {
    const map = new Map<string, string>();
    vendors.forEach(v => map.set(v.vendor_id, v.vendor_name || v.name || v.vendor_id));
    return map;
  }, [vendors]);

  const { allStockByPidMap, validStockByPidMap, totalStockMap, validStockMap } = useMemo(() => {
    const allByPid = new Map<string, Stock[]>();
    const validByPid = new Map<string, Stock[]>();
    const totalMap = new Map<string, number>();
    const validMap = new Map<string, number>();

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    stock.forEach(s => {
      const cleanPid = String(s.product_id || '').trim().toLowerCase();
      if (!cleanPid) return;
      const qty = Number(s.quantity) || 0;

      let allList = allByPid.get(cleanPid);
      if (!allList) {
        allList = [];
        allByPid.set(cleanPid, allList);
      }
      allList.push(s);
      totalMap.set(cleanPid, (totalMap.get(cleanPid) || 0) + qty);

      let expired = false;
      if (s.expiry_date) {
        const exp = new Date(s.expiry_date);
        if (!isNaN(exp.getTime())) {
          exp.setHours(0, 0, 0, 0);
          if (exp < today) expired = true;
        }
      }

      if (!expired && qty > 0) {
        let validList = validByPid.get(cleanPid);
        if (!validList) {
          validList = [];
          validByPid.set(cleanPid, validList);
        }
        validList.push(s);
        validMap.set(cleanPid, (validMap.get(cleanPid) || 0) + qty);
      }
    });

    return {
      allStockByPidMap: allByPid,
      validStockByPidMap: validByPid,
      totalStockMap: totalMap,
      validStockMap: validMap
    };
  }, [stock]);

  const { categories, categoryCounts } = useMemo(() => {
    const counts = new Map<string, number>();
    products.forEach(p => {
      const cat = (p.category || '').trim();
      if (cat) {
        counts.set(cat, (counts.get(cat) || 0) + 1);
      }
    });
    const list = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, 'zh-Hant'));
    return { categories: list, categoryCounts: counts };
  }, [products]);

  const brands = useMemo(() => Array.from(new Set(products.map(p => p.brand).filter(Boolean))), [products]);
  const uniqueVendors = useMemo(() => Array.from(new Set(products.map(p => p.vendor_id).filter(Boolean))), [products]);

  const cartQtyByStockId = useMemo(() => {
    const map = new Map<string, number>();
    cart.forEach(item => {
      const sid = item.stockEntry?.stock_id;
      if (sid) {
        map.set(sid, (map.get(sid) || 0) + Number(item.quantity || 0));
      }
    });
    return map;
  }, [cart]);

  const cartByPidMap = useMemo(() => {
    const map = new Map<string, CartItem[]>();
    cart.forEach(item => {
      const cleanPid = String(item.product?.product_id || '').trim().toLowerCase();
      if (!cleanPid) return;
      let list = map.get(cleanPid);
      if (!list) {
        list = [];
        map.set(cleanPid, list);
      }
      list.push(item);
    });
    return map;
  }, [cart]);

  const getMatchingStockBatches = (product: any, spec?: string) => {
    const cleanPid = String(product.product_id || '').trim().toLowerCase();
    const allProdBatches = validStockByPidMap.get(cleanPid) || [];

    const trimmedSpec = (spec || '').trim();
    const isDefaultSpec =
      !trimmedSpec ||
      ['單一規格', '單一', '預設', 'default', 'single'].includes(trimmedSpec.toLowerCase());

    let matched = allProdBatches;
    if (!isDefaultSpec) {
      if (trimmedSpec === '其他/未歸類') {
        const declaredSpecs = parseSpecifications(product.specification);
        matched = allProdBatches.filter(s => {
          const sSpec = String(s.specification || '').trim();
          if (!sSpec) return true;
          return !declaredSpecs.some(ds => isSpecificationMatch(sSpec, ds));
        });
      } else {
        matched = allProdBatches.filter(s => isSpecificationMatch(s.specification, trimmedSpec));
        if (matched.length === 0) {
          const unspecified = allProdBatches.filter(
            s => !s.specification || ['-', '無', '預設', '單一規格', '標準'].includes(String(s.specification).trim())
          );
          if (unspecified.length === allProdBatches.length) {
            matched = unspecified;
          }
        }
      }
    }

    return [...matched].sort((a, b) => {
      const hasExpA = Boolean(a.expiry_date && String(a.expiry_date).trim());
      const hasExpB = Boolean(b.expiry_date && String(b.expiry_date).trim());
      if (hasExpA && hasExpB) {
        const cmp = String(a.expiry_date).localeCompare(String(b.expiry_date));
        if (cmp !== 0) return cmp;
      } else if (hasExpA !== hasExpB) {
        return hasExpA ? -1 : 1;
      }
      return (Number(b.quantity) || 0) - (Number(a.quantity) || 0);
    });
  };

  const getAvailableQtyForSpec = (product: any, spec?: string) => {
    const batches = getMatchingStockBatches(product, spec);
    return batches.reduce((sum, b) => sum + Number(b.quantity || 0), 0);
  };

  const getInCartQty = (productId: string, spec?: string) => {
    const cleanPid = String(productId || '').trim().toLowerCase();
    const items = cartByPidMap.get(cleanPid) || [];
    if (items.length === 0) return 0;
    return items
      .filter(it => {
        if (!spec) return true;
        const itSpec = it.stockEntry ? (it.stockEntry.specification || '') : (it.product?.specification || '');
        if (spec === '其他/未歸類') return !String(itSpec).trim();
        return isSpecificationMatch(itSpec, spec);
      })
      .reduce((sum, it) => sum + Number(it.quantity || 0), 0);
  };

  const handleAddSpecToCart = (product: any, spec?: string) => {
    const statusInfo = getProductStatusInfo(product);
    if (statusInfo.isPaused) {
      if (statusInfo.isDiscontinued) {
        showToast(`❌ 【${product.name}】為「停產」商品，禁止出貨！`);
      } else {
        showToast(
          `❌ 【${product.name}】目前為「暫時缺貨」狀態${statusInfo.expectedDate ? ` (預計 ${statusInfo.expectedDate} 到貨)` : ''}，禁止出貨！`
        );
      }
      return;
    }

    const batches = getMatchingStockBatches(product, spec);
    if (batches.length === 0) {
      const cleanPid = String(product.product_id || '').trim().toLowerCase();
      const prodAllStocks = allStockByPidMap.get(cleanPid) || [];
      const hasExpiredOnly = prodAllStocks.some(
        s =>
          Number(s.quantity) > 0 &&
          isExpired(s.expiry_date) &&
          (!spec || isSpecificationMatch(s.specification, spec))
      );
      if (hasExpiredOnly) {
        showToast(`⚠️ 【${product.name}】${spec ? `(${spec}) ` : ''}現存批次已過期，禁止出貨！`);
      } else {
        showToast(`⚠️ 【${product.name}】${spec ? `(${spec}) ` : ''}目前無可用庫存！`);
      }
      return;
    }

    const availableBatch = batches.find(b => {
      const inCartForBatch = cartQtyByStockId.get(b.stock_id) || 0;
      return Number(b.quantity) - inCartForBatch > 0;
    });

    if (!availableBatch) {
      showToast(`⚠️ 【${product.name}】${spec ? `(${spec}) ` : ''}已達所有可用庫存上限！`);
      return;
    }

    setCart(prev => {
      const existingIdx = prev.findIndex(it => it.stockEntry.stock_id === availableBatch.stock_id);
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: next[existingIdx].quantity + 1
        };
        return next;
      }
      return [
        ...prev,
        {
          id: `${availableBatch.stock_id}_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          product,
          stockEntry: availableBatch,
          quantity: 1
        }
      ];
    });

    showToast(`✅ 已加入出貨：${product.name}${spec && spec !== '單一規格' ? ` (${spec})` : ''}`);
  };

  const handleAdjustProductSpecQty = (product: any, delta: number, spec?: string) => {
    if (delta > 0) {
      handleAddSpecToCart(product, spec);
      return;
    }

    const cleanPid = String(product.product_id || '').trim().toLowerCase();
    setCart(prev => {
      for (let i = prev.length - 1; i >= 0; i--) {
        const it = prev[i];
        if (String(it.product.product_id || '').trim().toLowerCase() !== cleanPid) continue;
        if (spec && spec !== '單一規格') {
          const itSpec = it.stockEntry ? (it.stockEntry.specification || '') : (it.product?.specification || '');
          const matched =
            spec === '其他/未歸類'
              ? !String(itSpec).trim()
              : isSpecificationMatch(itSpec, spec);
          if (!matched) continue;
        }

        if (it.quantity <= 1) {
          return prev.filter((_, idx) => idx !== i);
        }
        const next = [...prev];
        next[i] = { ...it, quantity: it.quantity - 1 };
        return next;
      }
      return prev;
    });
  };

  useEffect(() => {
    const pid = searchParams.get('pid');
    if (!pid || products.length === 0) return;

    const term = pid.trim().toLowerCase();
    const p = products.find(
      prod =>
        String(prod.product_id || '').toLowerCase() === term ||
        (prod.barcode && String(prod.barcode).toLowerCase() === term)
    );

    if (p) {
      const cleanPid = String(p.product_id || '').trim().toLowerCase();
      const prodStocks = allStockByPidMap.get(cleanPid) || [];
      const breakdown = computeProductSpecBreakdown(p, prodStocks);
      const isMulti = breakdown.length > 1;
      if (isMulti) {
        setOnlyInStock(false);
        setSearchTerm(p.name);
        setMobileView('catalog');
        showToast(`🔍 已定位多規格商品【${p.name}】，請點選欲出貨的規格！`);
      } else {
        handleAddSpecToCart(p);
      }
      setSearchParams(
        prev => {
          prev.delete('pid');
          return prev;
        },
        { replace: true }
      );
    } else {
      showToast(`❌ 找不到商品: ${pid}`);
    }
  }, [searchParams, products, allStockByPidMap]);

  const catalogProducts = useMemo(() => {
    const result = products.filter(p => {
      if (selectedCategory !== 'ALL' && (p.category || '').trim() !== selectedCategory) return false;
      if (filterBrand && p.brand !== filterBrand) return false;
      if (filterVendor && p.vendor_id !== filterVendor) return false;

      const cleanPid = String(p.product_id || '').trim().toLowerCase();
      if (onlyInStock && !searchTerm.trim()) {
        const validQty = validStockMap.get(cleanPid) || 0;
        const statusInfo = getProductStatusInfo(p);
        if (validQty <= 0 || statusInfo.isPaused) return false;
      } else if (onlyInStock && searchTerm.trim()) {
        const validQty = validStockMap.get(cleanPid) || 0;
        if (validQty <= 0) return false;
      }

      if (searchTerm.trim()) {
        const term = searchTerm.trim().toLowerCase();
        const vName = (vendorMap.get(p.vendor_id) || '').toLowerCase();
        const matches =
          (p.name || '').toLowerCase().includes(term) ||
          (p.product_id || '').toLowerCase().includes(term) ||
          (p.specification && p.specification.toLowerCase().includes(term)) ||
          (p.barcode && String(p.barcode).toLowerCase().includes(term)) ||
          (p.category && p.category.toLowerCase().includes(term)) ||
          vName.includes(term);
        if (!matches) return false;
      }

      return true;
    });

    const sorted = [...result];
    if (sortOrder === 'name_asc') {
      sorted.sort((a, b) => a.name.localeCompare(b.name, 'zh-HK'));
    } else if (sortOrder === 'name_desc') {
      sorted.sort((a, b) => b.name.localeCompare(a.name, 'zh-HK'));
    } else if (sortOrder === 'newest') {
      sorted.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    } else if (sortOrder === 'stock_low') {
      sorted.sort((a, b) => {
        const qa = validStockMap.get(String(a.product_id || '').trim().toLowerCase()) || 0;
        const qb = validStockMap.get(String(b.product_id || '').trim().toLowerCase()) || 0;
        return qa - qb;
      });
    } else if (sortOrder === 'stock_high') {
      sorted.sort((a, b) => {
        const qa = validStockMap.get(String(a.product_id || '').trim().toLowerCase()) || 0;
        const qb = validStockMap.get(String(b.product_id || '').trim().toLowerCase()) || 0;
        return qb - qa;
      });
    }
    return sorted;
  }, [
    products,
    selectedCategory,
    filterBrand,
    filterVendor,
    onlyInStock,
    searchTerm,
    sortOrder,
    validStockMap,
    vendorMap
  ]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, selectedCategory, filterBrand, filterVendor, onlyInStock, sortOrder, pageSize]);

  const totalPages = Math.max(1, Math.ceil(catalogProducts.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedCatalogProducts = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return catalogProducts.slice(start, start + pageSize);
  }, [catalogProducts, safePage, pageSize]);

  const handleRemoveFromCart = (id: string) => {
    setCart(prev => prev.filter(item => item.id !== id));
  };

  const updateCartItemQuantity = (id: string, newQty: number) => {
    setCart(prev =>
      prev.map(item => {
        if (item.id !== id) return item;
        if (isNaN(newQty) || newQty <= 0) return item;
        const otherQtySameBatch = prev
          .filter(o => o.id !== id && o.stockEntry.stock_id === item.stockEntry.stock_id)
          .reduce((sum, o) => sum + Number(o.quantity || 0), 0);
        const maxAvailable = Math.max(0, Number(item.stockEntry.quantity || 0) - otherQtySameBatch);
        if (newQty > maxAvailable) {
          showToast(`❌ 此儲位批次最多僅剩 ${maxAvailable} 件可出貨`);
          return { ...item, quantity: Math.max(1, maxAvailable) };
        }
        return { ...item, quantity: newQty };
      })
    );
  };

  const changeCartItemBatch = (cartItemId: string, newStockId: string) => {
    const newBatch = stock.find(s => s.stock_id === newStockId);
    if (!newBatch) return;
    if (isExpired(newBatch.expiry_date)) {
      showToast('❌ 該批次已過期，無法選用！');
      return;
    }

    setCart(prev => {
      const target = prev.find(it => it.id === cartItemId);
      if (!target) return prev;

      const existingSameBatch = prev.find(it => it.id !== cartItemId && it.stockEntry.stock_id === newStockId);
      if (existingSameBatch) {
        const combinedQty = Math.min(Number(newBatch.quantity || 0), existingSameBatch.quantity + target.quantity);
        return prev
          .filter(it => it.id !== cartItemId)
          .map(it =>
            it.id === existingSameBatch.id
              ? { ...it, stockEntry: newBatch, quantity: combinedQty }
              : it
          );
      }

      const clampedQty = Math.min(target.quantity, Math.max(1, Number(newBatch.quantity || 1)));
      return prev.map(it =>
        it.id === cartItemId ? { ...it, stockEntry: newBatch, quantity: clampedQty } : it
      );
    });
  };

  const handleSubmit = async () => {
    if (cart.length === 0 || isSubmitting) return;

    for (const item of cart) {
      const statusInfo = getProductStatusInfo(item.product);
      if (statusInfo.isPaused) {
        showToast(
          `❌ 商品【${item.product.name}】目前為「${statusInfo.isDiscontinued ? '停產' : '暫時缺貨'}」狀態，禁止出貨！請先移除。`
        );
        return;
      }
      if (isExpired(item.stockEntry.expiry_date)) {
        showToast(`❌ 商品【${item.product.name}】所選批次已過期，禁止出貨！`);
        return;
      }
      if (item.quantity > Number(item.stockEntry.quantity || 0)) {
        showToast(`❌ 【${item.product.name}】出貨數量超過批次剩餘庫存 (${item.stockEntry.quantity})！`);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const batchTxId = `TX_${Date.now()}`;
      const dominantSep = getDominantDateSeparator(transactions);
      const txDate = formatConsistentTxDate(new Date(), dominantSep);

      for (let i = 0; i < cart.length; i++) {
        const item = cart[i];
        const payload = {
          id: `${batchTxId}_${item.stockEntry.stock_id || item.product.product_id}_${i}_${Math.random().toString(36).substring(2, 6)}`,
          transaction_id: batchTxId,
          batch_id: batchTxId,
          batch_tx_id: batchTxId,
          stock_id: item.stockEntry.stock_id,
          product_id: item.product.product_id,
          quantity: item.quantity,
          price: item.product.price || item.product.cost_price || 0,
          location: item.stockEntry.location,
          floor: item.stockEntry.floor,
          area: item.stockEntry.area,
          expiry_date: item.stockEntry.expiry_date || '',
          specification: item.stockEntry.specification || '',
          date: txDate,
          note: `[批次出貨 ${batchTxId}]`,
          operator
        };
        await enqueueAction('stockOut', payload);
      }

      showToast('✅ 全部出貨成功！');
      setCart([]);
      setIsCartDrawerOpen(false);
      navigate('/products');
    } catch (e: any) {
      showToast('❌ 出貨失敗: ' + e.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const totalCost = cart.reduce((sum, item) => sum + (Number(item.product.cost_price) || 0) * item.quantity, 0);
  const totalPieces = cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0);

  const renderCartItemsList = (isDrawer: boolean) => {
    if (cart.length === 0) {
      return (
        <div className="py-12 px-4 flex flex-col items-center justify-center text-center space-y-3 text-[var(--text-muted)]">
          <div className="w-14 h-14 bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] rounded-2xl flex items-center justify-center">
            <ShoppingCart className="w-7 h-7 opacity-40 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="space-y-1">
            <p className="font-bold text-sm text-[var(--text-primary)]">出貨清單目前是空的</p>
            <p className="text-xs text-[var(--text-muted)]">
              在商品目錄點選「+ 加入出貨」或掃描條碼即可新增
            </p>
          </div>
          {!isDrawer && (
            <button
              type="button"
              onClick={() => setMobileView('catalog')}
              className="md:hidden ds-btn ds-btn-secondary text-sky-700 dark:text-sky-300"
            >
              返回挑選商品
            </button>
          )}
        </div>
      );
    }

    return cart.map(item => {
      const cleanPid = String(item.product.product_id || '').trim().toLowerCase();
      const specLabel = item.stockEntry?.specification || item.product?.specification || '';
      const validBatchesForProd = validStockByPidMap.get(cleanPid) || [];
      const otherCartQtySameBatch = cart
        .filter(o => o.id !== item.id && o.stockEntry.stock_id === item.stockEntry.stock_id)
        .reduce((sum, o) => sum + Number(o.quantity || 0), 0);
      const maxAllowedQty = Math.max(1, Number(item.stockEntry.quantity || 0) - otherCartQtySameBatch);
      const unitCost = Number(item.product.cost_price) || 0;

      return (
        <div key={item.id} className="ds-panel-elevated rounded-xl p-3 space-y-2.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-1">
              <h4 className="text-[var(--text-primary)] font-bold text-sm md:text-xs break-words leading-snug">
                {item.product.name}
              </h4>
              <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                <span className="font-mono text-[var(--text-muted)]">{item.product.product_id}</span>
                {specLabel && (
                  <span className="px-1.5 py-0.5 rounded bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 font-semibold">
                    規格: {specLabel}
                  </span>
                )}
                <span className="font-mono tabular-nums text-amber-700 dark:text-amber-300">
                  單價 ${unitCost.toLocaleString()}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => handleRemoveFromCart(item.id)}
              className="ds-icon-btn text-[var(--text-muted)] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10"
              title="移出清單"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div>
            <label className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 mb-1">
              <MapPin className="w-3 h-3 text-sky-600 dark:text-sky-400" />
              <span>出庫儲位批次 (餘 {item.stockEntry.quantity} 件)</span>
            </label>
            {validBatchesForProd.length > 0 ? (
              <select
                value={item.stockEntry.stock_id}
                onChange={(e) => changeCartItemBatch(item.id, e.target.value)}
                className="ds-input cursor-pointer"
              >
                {validBatchesForProd.map(s => (
                  <option key={s.stock_id} value={s.stock_id}>
                    {s.location}-{s.floor}-{s.area}
                    {s.specification ? ` [${s.specification}]` : ''}
                    {` · 餘 ${s.quantity}`}
                    {s.expiry_date ? ` (效期 ${s.expiry_date})` : ''}
                  </option>
                ))}
              </select>
            ) : (
              <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg px-2.5 py-2">
                {item.stockEntry.location}-{item.stockEntry.floor}-{item.stockEntry.area} (無可用替代批次)
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-hairline)]">
            <div className="text-xs font-bold text-[var(--text-secondary)] font-mono tabular-nums">
              成本小計:{' '}
              <span className="text-sky-700 dark:text-sky-400">
                ${(unitCost * item.quantity).toLocaleString()}
              </span>
            </div>
            <div className="w-36 md:w-32 shrink-0">
              <QuantityInput
                min={1}
                max={maxAllowedQty}
                value={item.quantity}
                onChange={(val) => updateCartItemQuantity(item.id, Number(val))}
              />
            </div>
          </div>
        </div>
      );
    });
  };

  return (
    <div className="space-y-3 pt-1">
      {/* Mobile Sub-View Toggle Bar (< md) */}
      <div className="md:hidden">
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl">
          <button
            type="button"
            onClick={() => setMobileView('catalog')}
            className={`min-h-[44px] px-3 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              mobileView === 'catalog'
                ? 'bg-sky-600 dark:bg-sky-400 text-white dark:text-slate-950'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Package className="w-4 h-4" />
            <span>商品目錄挑選</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileView('cart')}
            className={`min-h-[44px] px-3 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
              mobileView === 'cart'
                ? 'bg-sky-600 dark:bg-sky-400 text-white dark:text-slate-950'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <ShoppingCart className="w-4 h-4" />
            <span>待出貨清單</span>
            {cart.length > 0 && (
              <span className={`px-1.5 py-0.5 rounded-md text-[11px] font-mono tabular-nums font-bold ${
                mobileView === 'cart'
                  ? 'bg-black/20 text-current'
                  : 'bg-sky-600 dark:bg-sky-400 text-white dark:text-slate-950'
              }`}>
                {totalPieces}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* PC Sticky Top Outbound Summary Bar (>= md, Option A) */}
      <div className="hidden md:block sticky top-0 z-20">
        <div
          className={`ds-panel rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 transition-colors shadow-sm ${
            cart.length > 0 ? 'border-sky-500/45 bg-[var(--bg-surface)]/95 backdrop-blur-md' : ''
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                cart.length > 0
                  ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30'
                  : 'bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] border-[var(--border-hairline)]'
              }`}
            >
              <ShoppingCart className="w-4 h-4" />
            </div>

            <div className="min-w-0">
              {cart.length > 0 ? (
                <div className="flex items-center gap-2.5 flex-wrap text-xs">
                  <span className="font-bold text-[var(--text-primary)] text-sm">
                    待出貨：<span className="font-mono tabular-nums text-sky-700 dark:text-sky-300">{cart.length}</span> 筆批次 /{' '}
                    <span className="font-mono tabular-nums text-sky-700 dark:text-sky-300">{totalPieces}</span> 件
                  </span>
                  <span className="text-[var(--border-strong)]">|</span>
                  <span className="text-[var(--text-secondary)] font-mono tabular-nums">
                    總進價成本 <strong className="text-[var(--text-primary)] text-sm">${totalCost.toLocaleString()}</strong>
                  </span>
                </div>
              ) : (
                <div className="text-xs text-[var(--text-muted)]">
                  <strong className="text-[var(--text-secondary)]">待出貨清單目前為空</strong>
                  <span className="ml-2">於下方列表點選「+ 加入」或按「掃碼」即可累計待出貨品項</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="ds-btn ds-btn-ghost !h-8 !min-h-[32px] !px-2.5 text-xs text-rose-700 dark:text-rose-400 hover:bg-rose-500/10"
              >
                清空
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsCartDrawerOpen(true)}
              className={`ds-btn ds-btn-secondary !h-8 !min-h-[32px] !px-3 text-xs ${
                cart.length > 0 ? 'border-sky-500/35 text-sky-700 dark:text-sky-300' : ''
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>檢視明細 / 改儲位 ({cart.length})</span>
            </button>

            <button
              type="button"
              onClick={handleSubmit}
              disabled={cart.length === 0 || isSubmitting}
              className="ds-btn ds-btn-primary !h-8 !min-h-[32px] !px-3.5 text-xs disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                  <span>出貨處理中...</span>
                </>
              ) : (
                <>
                  <Save className="w-3.5 h-3.5" />
                  <span>確認批次出貨 ({totalPieces} 件)</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Catalog Section (Always visible on >= md; toggled on < md) */}
      <div className={`space-y-3 ${mobileView === 'cart' ? 'hidden md:block' : 'block'}`}>
        {/* Search + Scan + Filters Bar */}
        <div className="ds-panel rounded-2xl p-3 sm:p-4 space-y-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="搜尋品名、貨號、條碼、規格..."
                className="ds-input !pl-10 !pr-9"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              className={`ds-btn ${
                showFilters || filterBrand || filterVendor
                  ? 'ds-btn-primary'
                  : 'ds-btn-secondary'
              }`}
              title="展開進階篩選與排序"
            >
              <Filter className="w-4 h-4" />
              <span className="hidden sm:inline">篩選</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/scan?returnTo=/manage?type=stock_out')}
              className="ds-btn ds-btn-secondary text-sky-700 dark:text-sky-300"
              title="開啟相機掃描條碼快速加入"
            >
              <ScanBarcode className="w-4 h-4" />
              <span className="hidden sm:inline">掃碼</span>
            </button>
          </div>

          {showFilters && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[var(--border-hairline)]">
              <select
                value={filterVendor}
                onChange={e => setFilterVendor(e.target.value)}
                className="ds-input cursor-pointer"
              >
                <option value="">所有供應商</option>
                {uniqueVendors.map(v => (
                  <option key={v as string} value={v as string}>
                    {vendorMap.get(v as string) || (v as string)}
                  </option>
                ))}
              </select>

              <select
                value={filterBrand}
                onChange={e => setFilterBrand(e.target.value)}
                className="ds-input cursor-pointer"
              >
                <option value="">所有品牌</option>
                {brands.map(b => (
                  <option key={b as string} value={b as string}>
                    {b as string}
                  </option>
                ))}
              </select>

              <select
                value={sortOrder}
                onChange={e => setSortOrder(e.target.value as any)}
                className="ds-input cursor-pointer"
              >
                <option value="stock_high">排序：庫存高 ➔ 低</option>
                <option value="stock_low">排序：庫存低 ➔ 高</option>
                <option value="name_asc">排序：品名 A ➔ Z</option>
                <option value="name_desc">排序：品名 Z ➔ A</option>
                <option value="newest">排序：最新建檔</option>
              </select>
            </div>
          )}

          {/* Category Tabs + In-Stock Toggle */}
          <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar text-xs flex-1 min-w-0">
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`min-h-[36px] md:min-h-[28px] px-3 py-1 rounded-lg text-xs font-bold shrink-0 transition-all cursor-pointer whitespace-nowrap ${
                  selectedCategory === 'ALL'
                    ? 'bg-sky-600 dark:bg-sky-400 text-white dark:text-slate-950'
                    : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)]'
                }`}
              >
                全部 ({products.length})
              </button>
              {categories.map(cat => (
                <button
                  type="button"
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`min-h-[36px] md:min-h-[28px] px-3 py-1 rounded-lg text-xs font-medium shrink-0 transition-all cursor-pointer whitespace-nowrap ${
                    selectedCategory === cat
                      ? 'bg-sky-600 dark:bg-sky-400 text-white dark:text-slate-950 font-bold'
                      : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)]'
                  }`}
                >
                  {cat} ({categoryCounts.get(cat) || 0})
                </button>
              ))}
            </div>

            <label className="flex items-center gap-2 min-h-[36px] md:min-h-[28px] px-2.5 py-1 rounded-lg bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] cursor-pointer select-none shrink-0">
              <input
                type="checkbox"
                checked={onlyInStock}
                onChange={(e) => setOnlyInStock(e.target.checked)}
                className="w-4 h-4 md:w-3.5 md:h-3.5 accent-sky-600 rounded"
              />
              <span>僅顯示有可用庫存</span>
            </label>
          </div>
        </div>

        {/* Product Directory List */}
        <div className={cart.length > 0 ? 'pb-28 md:pb-6 space-y-3' : 'pb-20 md:pb-6 space-y-3'}>
          {catalogProducts.length === 0 ? (
            <div className="ds-panel rounded-2xl p-10 text-center space-y-3">
              <Package className="w-10 h-10 text-[var(--text-muted)] mx-auto" />
              <p className="text-sm font-bold text-[var(--text-primary)]">找不到符合條件的可出貨商品</p>
              {onlyInStock && (
                <button
                  type="button"
                  onClick={() => setOnlyInStock(false)}
                  className="ds-btn ds-btn-secondary text-sky-700 dark:text-sky-300"
                >
                  顯示全部商品（含無庫存／已停產）
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Mobile Cards (< md) */}
              <div className="md:hidden space-y-2.5">
                {paginatedCatalogProducts.map(p => {
                  const cleanPid = String(p.product_id || '').trim().toLowerCase();
                  const statusInfo = getProductStatusInfo(p);
                  const isBlocked = statusInfo.isPaused;
                  const prodAllStocks = allStockByPidMap.get(cleanPid) || [];
                  const breakdown = computeProductSpecBreakdown(p, prodAllStocks);
                  const isDefaultSingle =
                    breakdown.length === 1 &&
                    ['單一規格', '單一', '預設', '', 'default', 'single'].includes(
                      (breakdown[0].spec || '').trim().toLowerCase()
                    );
                  const hasMultipleSpecs = breakdown.length > 1;
                  const totalValid = validStockMap.get(cleanPid) || 0;
                  const totalAll = totalStockMap.get(cleanPid) || 0;
                  const totalInCart = getInCartQty(p.product_id);
                  const vName = vendorMap.get(p.vendor_id) || '';

                  return (
                    <div
                      key={`m-${p.product_id}`}
                      className={`p-3 rounded-xl border transition-all flex flex-col justify-between gap-2.5 ${
                        isBlocked
                          ? 'bg-rose-500/5 border-rose-500/30 opacity-75'
                          : totalInCart > 0
                            ? 'bg-sky-500/8 border-sky-500/45'
                            : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-sm text-[var(--text-primary)] break-words leading-snug">
                            {p.name}
                          </span>
                          {isBlocked ? (
                            <span className="shrink-0 text-[11px] px-2 py-0.5 bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30 rounded-md font-bold flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3" />
                              {statusInfo.isDiscontinued ? '停產' : `缺貨 (${statusInfo.expectedDate || '未定'})`}
                            </span>
                          ) : totalInCart > 0 ? (
                            <span className="shrink-0 text-[11px] px-2 py-0.5 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 rounded-md font-bold font-mono tabular-nums">
                              待出貨 x{totalInCart}
                            </span>
                          ) : null}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap text-xs text-[var(--text-muted)]">
                          <span className="font-mono text-[11px]">{p.product_id}</span>
                          {p.specification && !hasMultipleSpecs && (
                            <span className="bg-[var(--bg-surface-elevated)] px-1.5 py-0.5 rounded text-[var(--text-secondary)] border border-[var(--border-hairline)]">
                              {p.specification}
                            </span>
                          )}
                          {p.category && <span>· {p.category}</span>}
                          {vName && <span>· {vName}</span>}
                        </div>

                        {!hasMultipleSpecs && (
                          <div className="pt-0.5">
                            <ProductSpecStockBadges product={p} stockEntries={prodAllStocks} size="xs" />
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-[var(--border-hairline)] text-xs flex-wrap gap-2">
                        <div className="flex items-center gap-2.5 flex-wrap font-mono tabular-nums">
                          <span className="text-xs text-[var(--text-muted)]">
                            可出貨:{' '}
                            <strong className={totalValid > 0 ? 'text-sky-700 dark:text-sky-300' : 'text-rose-700 dark:text-rose-400'}>
                              {totalValid}
                            </strong>
                            {totalAll > totalValid && (
                              <span className="text-[11px] text-rose-700 dark:text-rose-400 ml-1">
                                (含過期 {totalAll - totalValid})
                              </span>
                            )}
                          </span>
                          <span className="text-xs text-[var(--text-muted)]">
                            進價: <strong className="text-amber-700 dark:text-amber-300">${p.cost_price || 0}</strong>
                          </span>
                        </div>

                        {!hasMultipleSpecs && (
                          <div>
                            {isBlocked ? (
                              <span className="text-xs px-2.5 py-1 bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/30 rounded-lg font-bold">
                                禁止出貨
                              </span>
                            ) : totalValid <= 0 ? (
                              <span className="text-xs px-2.5 py-1 bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] border border-[var(--border-hairline)] rounded-lg font-semibold">
                                無可用庫存
                              </span>
                            ) : totalInCart > 0 ? (
                              <div className="flex items-center gap-1 bg-[var(--bg-surface-elevated)] border border-sky-500/40 rounded-xl p-0.5">
                                <button
                                  type="button"
                                  onClick={() => handleAdjustProductSpecQty(p, -1, isDefaultSingle ? undefined : breakdown[0]?.spec)}
                                  className="min-w-[38px] min-h-[38px] flex items-center justify-center hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] rounded-lg transition-colors cursor-pointer"
                                  title="減少 1"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <span className="px-2 font-mono tabular-nums font-bold text-xs text-sky-700 dark:text-sky-300">
                                  {totalInCart}
                                </span>
                                <button
                                  type="button"
                                  disabled={totalInCart >= totalValid}
                                  onClick={() => handleAdjustProductSpecQty(p, 1, isDefaultSingle ? undefined : breakdown[0]?.spec)}
                                  className="min-w-[38px] min-h-[38px] flex items-center justify-center hover:bg-[var(--bg-surface-hover)] text-sky-700 dark:text-sky-300 rounded-lg transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                  title="增加 1"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleAddSpecToCart(p, isDefaultSingle ? undefined : breakdown[0]?.spec)}
                                className="ds-btn ds-btn-primary"
                              >
                                <Plus className="w-4 h-4" />
                                <span>加入出貨</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      {hasMultipleSpecs && (
                        <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] -mx-3 -mb-3 p-3 rounded-b-xl">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[var(--text-muted)] flex items-center gap-1 font-medium">
                              <Tag className="w-3 h-3 text-sky-600 dark:text-sky-400" />
                              <span>選擇出貨規格 ({breakdown.length} 款)：</span>
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                            {breakdown.map((sb, sIdx) => {
                              const specAvailable = getAvailableQtyForSpec(p, sb.spec);
                              const specInCart = getInCartQty(p.product_id, sb.spec);

                              return (
                                <div
                                  key={`${sb.spec}_${sIdx}`}
                                  className={`flex items-center justify-between border rounded-lg px-2.5 py-1.5 gap-1.5 ${
                                    specInCart > 0
                                      ? 'bg-sky-500/10 border-sky-500/40'
                                      : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
                                  }`}
                                >
                                  <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                    <span className="text-xs text-[var(--text-primary)] font-medium break-words leading-tight">
                                      {sb.spec}
                                    </span>
                                    <span
                                      className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0 ${
                                        specAvailable > 0
                                          ? 'text-sky-700 dark:text-sky-300 bg-sky-500/10 border border-sky-500/20 font-bold'
                                          : 'text-[var(--text-muted)] bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)]'
                                      }`}
                                      title={`可出貨未過期庫存: ${specAvailable}`}
                                    >
                                      {specAvailable}
                                    </span>
                                  </div>

                                  {isBlocked ? (
                                    <span className="text-[11px] text-rose-700 dark:text-rose-400 font-bold shrink-0">禁出</span>
                                  ) : specAvailable <= 0 ? (
                                    <span className="text-[11px] text-[var(--text-muted)] shrink-0">無庫存</span>
                                  ) : specInCart > 0 ? (
                                    <div className="flex items-center gap-1 bg-[var(--bg-surface-elevated)] border border-sky-500/40 rounded-md p-0.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => handleAdjustProductSpecQty(p, -1, sb.spec)}
                                        className="min-w-[34px] min-h-[34px] flex items-center justify-center hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] rounded cursor-pointer"
                                      >
                                        <Minus className="w-3 h-3" />
                                      </button>
                                      <span className="px-1 font-mono tabular-nums font-bold text-xs text-sky-700 dark:text-sky-300">
                                        {specInCart}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={specInCart >= specAvailable}
                                        onClick={() => handleAdjustProductSpecQty(p, 1, sb.spec)}
                                        className="min-w-[34px] min-h-[34px] flex items-center justify-center hover:bg-[var(--bg-surface-hover)] text-sky-700 dark:text-sky-300 rounded cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                      >
                                        <Plus className="w-3 h-3" />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => handleAddSpecToCart(p, sb.spec)}
                                      className="min-h-[34px] text-xs px-2.5 py-1 bg-sky-600 dark:bg-sky-400 hover:opacity-90 text-white dark:text-slate-950 rounded-md font-bold transition-colors shrink-0 cursor-pointer"
                                    >
                                      + 加入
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

              {/* PC Horizontal Strip Table (>= md) */}
              <div className="hidden md:block ds-panel rounded-2xl overflow-x-auto custom-scrollbar">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)] font-bold">
                      <th className="py-3 px-4 min-w-[230px]">商品名稱 / 貨號 / 分類 / 廠商</th>
                      <th className="py-3 px-3 min-w-[280px]">規格與出貨數量挑選</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">可出庫存 / 進價</th>
                      <th className="py-3 px-4 text-right whitespace-nowrap min-w-[140px]">快速操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {paginatedCatalogProducts.map(p => {
                      const cleanPid = String(p.product_id || '').trim().toLowerCase();
                      const statusInfo = getProductStatusInfo(p);
                      const isBlocked = statusInfo.isPaused;
                      const prodAllStocks = allStockByPidMap.get(cleanPid) || [];
                      const breakdown = computeProductSpecBreakdown(p, prodAllStocks);
                      const isDefaultSingle =
                        breakdown.length === 1 &&
                        ['單一規格', '單一', '預設', '', 'default', 'single'].includes(
                          (breakdown[0].spec || '').trim().toLowerCase()
                        );
                      const hasMultipleSpecs = breakdown.length > 1;
                      const totalValid = validStockMap.get(cleanPid) || 0;
                      const totalAll = totalStockMap.get(cleanPid) || 0;
                      const totalInCart = getInCartQty(p.product_id);
                      const vName = vendorMap.get(p.vendor_id) || '';

                      return (
                        <tr
                          key={`pc-${p.product_id}`}
                          className={`transition-colors align-middle ${
                            isBlocked
                              ? 'bg-rose-500/[0.03] opacity-75'
                              : totalInCart > 0
                                ? 'bg-sky-500/[0.06] hover:bg-sky-500/[0.09]'
                                : 'hover:bg-[var(--bg-surface-hover)]'
                          }`}
                        >
                          {/* Col 1: Product Identity */}
                          <td className="py-2.5 px-4 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-sm text-[var(--text-primary)] leading-snug">
                                {p.name}
                              </span>
                              {p.brand && (
                                <span className="text-[11px] font-medium px-1.5 py-0.5 ds-panel-elevated rounded text-[var(--text-secondary)]">
                                  {p.brand}
                                </span>
                              )}
                              {isBlocked ? (
                                <span className="text-[10px] px-1.5 py-0.5 bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30 rounded font-bold inline-flex items-center gap-1">
                                  <AlertTriangle className="w-2.5 h-2.5" />
                                  {statusInfo.isDiscontinued ? '停產' : `缺貨${statusInfo.expectedDate ? ` (${statusInfo.expectedDate})` : ''}`}
                                </span>
                              ) : totalInCart > 0 ? (
                                <span className="text-[10px] px-1.5 py-0.5 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 rounded font-bold font-mono tabular-nums">
                                  待出貨 ×{totalInCart}
                                </span>
                              ) : null}
                            </div>

                            <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-[var(--text-muted)]">
                              <span className="font-mono">{p.product_id}</span>
                              {p.barcode && <span className="font-mono">· {p.barcode}</span>}
                              {p.category && <span className="text-indigo-700 dark:text-indigo-300">· {p.category}</span>}
                              {vName && <span>· {vName}</span>}
                            </div>
                          </td>

                          {/* Col 2: Specs & Inline Picking */}
                          <td className="py-2.5 px-3">
                            {!hasMultipleSpecs ? (
                              <div className="flex items-center gap-2 flex-wrap">
                                {p.specification && (
                                  <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-[var(--bg-surface-elevated)] border border-[var(--border-hairline)] text-[var(--text-secondary)]">
                                    {p.specification}
                                  </span>
                                )}
                                <ProductSpecStockBadges product={p} stockEntries={prodAllStocks} size="xs" />
                              </div>
                            ) : (
                              <div className="flex flex-wrap gap-1.5">
                                {breakdown.map((sb, sIdx) => {
                                  const specAvailable = getAvailableQtyForSpec(p, sb.spec);
                                  const specInCart = getInCartQty(p.product_id, sb.spec);

                                  return (
                                    <div
                                      key={`${sb.spec}_${sIdx}`}
                                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] ${
                                        specInCart > 0
                                          ? 'bg-sky-500/12 border-sky-500/45'
                                          : 'bg-[var(--bg-surface-elevated)] border-[var(--border-hairline)]'
                                      }`}
                                    >
                                      <span className="font-semibold text-[var(--text-primary)]">{sb.spec}</span>
                                      <span
                                        className={`font-mono tabular-nums ${
                                          specAvailable > 0
                                            ? 'text-sky-700 dark:text-sky-300 font-bold'
                                            : 'text-[var(--text-muted)]'
                                        }`}
                                      >
                                        存 {specAvailable}
                                      </span>

                                      {isBlocked ? (
                                        <span className="text-[10px] text-rose-700 dark:text-rose-400 font-bold">禁出</span>
                                      ) : specAvailable <= 0 ? (
                                        <span className="text-[10px] text-[var(--text-muted)]">缺</span>
                                      ) : specInCart > 0 ? (
                                        <div className="flex items-center gap-0.5 bg-[var(--bg-surface)] border border-sky-500/40 rounded px-0.5 ml-0.5">
                                          <button
                                            type="button"
                                            onClick={() => handleAdjustProductSpecQty(p, -1, sb.spec)}
                                            className="w-5 h-5 flex items-center justify-center hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] rounded cursor-pointer"
                                            title="減少 1"
                                          >
                                            <Minus className="w-2.5 h-2.5" />
                                          </button>
                                          <span className="px-1 font-mono tabular-nums font-bold text-sky-700 dark:text-sky-300">
                                            {specInCart}
                                          </span>
                                          <button
                                            type="button"
                                            disabled={specInCart >= specAvailable}
                                            onClick={() => handleAdjustProductSpecQty(p, 1, sb.spec)}
                                            className="w-5 h-5 flex items-center justify-center hover:bg-[var(--bg-surface-hover)] text-sky-700 dark:text-sky-300 rounded cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                            title="增加 1"
                                          >
                                            <Plus className="w-2.5 h-2.5" />
                                          </button>
                                        </div>
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => handleAddSpecToCart(p, sb.spec)}
                                          className="ml-0.5 px-1.5 py-0.5 bg-sky-600 dark:bg-sky-400 hover:opacity-90 text-white dark:text-slate-950 rounded text-[10px] font-bold cursor-pointer"
                                        >
                                          + 加入
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </td>

                          {/* Col 3: Available Stock / Cost */}
                          <td className="py-2.5 px-3 text-right whitespace-nowrap font-mono tabular-nums">
                            <div className="text-xs font-bold">
                              <span className={totalValid > 0 ? 'text-sky-700 dark:text-sky-300' : 'text-rose-700 dark:text-rose-400'}>
                                可出 {totalValid} {p.unit || '個'}
                              </span>
                            </div>
                            {totalAll > totalValid && (
                              <div className="text-[10px] text-rose-700 dark:text-rose-400">
                                含過期 {totalAll - totalValid}
                              </div>
                            )}
                            <div className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold mt-0.5">
                              進價 ${(Number(p.cost_price) || 0).toLocaleString()}
                            </div>
                          </td>

                          {/* Col 4: Quick Actions */}
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            {!hasMultipleSpecs ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {isBlocked ? (
                                  <span className="text-[11px] px-2.5 py-1 bg-rose-500/10 text-rose-700 dark:text-rose-400 border border-rose-500/30 rounded-lg font-bold">
                                    禁止出貨
                                  </span>
                                ) : totalValid <= 0 ? (
                                  <span className="text-[11px] px-2.5 py-1 bg-[var(--bg-surface-elevated)] text-[var(--text-muted)] border border-[var(--border-hairline)] rounded-lg font-semibold">
                                    無可用庫存
                                  </span>
                                ) : totalInCart > 0 ? (
                                  <>
                                    <div className="flex items-center gap-1 bg-[var(--bg-surface-elevated)] border border-sky-500/40 rounded-lg p-0.5">
                                      <button
                                        type="button"
                                        onClick={() => handleAdjustProductSpecQty(p, -1, isDefaultSingle ? undefined : breakdown[0]?.spec)}
                                        className="w-7 h-7 flex items-center justify-center hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] rounded transition-colors cursor-pointer"
                                        title="減少 1"
                                      >
                                        <Minus className="w-3.5 h-3.5" />
                                      </button>
                                      <span className="px-2 font-mono tabular-nums font-bold text-xs text-sky-700 dark:text-sky-300">
                                        {totalInCart}
                                      </span>
                                      <button
                                        type="button"
                                        disabled={totalInCart >= totalValid}
                                        onClick={() => handleAdjustProductSpecQty(p, 1, isDefaultSingle ? undefined : breakdown[0]?.spec)}
                                        className="w-7 h-7 flex items-center justify-center hover:bg-[var(--bg-surface-hover)] text-sky-700 dark:text-sky-300 rounded transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                                        title="增加 1"
                                      >
                                        <Plus className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => setIsCartDrawerOpen(true)}
                                      className="ds-btn ds-btn-secondary !h-8 !min-h-[32px] !px-2 text-[11px]"
                                      title="打開待出貨抽屜切換儲位"
                                    >
                                      儲位
                                    </button>
                                  </>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => handleAddSpecToCart(p, isDefaultSingle ? undefined : breakdown[0]?.spec)}
                                    className="ds-btn ds-btn-primary !h-8 !min-h-[32px] !px-3 text-xs"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>加入出貨</span>
                                  </button>
                                )}
                              </div>
                            ) : totalInCart > 0 ? (
                              <button
                                type="button"
                                onClick={() => setIsCartDrawerOpen(true)}
                                className="ds-btn ds-btn-secondary !h-8 !min-h-[32px] !px-2.5 text-xs border-sky-500/35 text-sky-700 dark:text-sky-300"
                              >
                                <MapPin className="w-3.5 h-3.5" />
                                <span>改儲位 ({totalInCart})</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-[var(--text-muted)]">
                                點選左側規格加入
                              </span>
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
                    顯示第 {((safePage - 1) * pageSize + 1).toLocaleString()}–{Math.min(safePage * pageSize, catalogProducts.length).toLocaleString()} 筆 / 共 {catalogProducts.length.toLocaleString()} 筆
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

      {/* Mobile Fullscreen/Tab Cart View (< md) */}
      <div className={`md:hidden pb-24 ${mobileView === 'cart' ? 'block' : 'hidden'}`}>
        <div className="ds-panel rounded-2xl overflow-hidden flex flex-col">
          <div className="p-4 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25 rounded-lg flex items-center justify-center shrink-0">
                <ShoppingCart className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <span>待出貨清單</span>
                  <span className="text-xs px-2 py-0.5 rounded-md bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25 font-mono tabular-nums">
                    {cart.length} 筆 / {totalPieces} 件
                  </span>
                </h3>
                <p className="text-[11px] text-[var(--text-muted)] truncate">
                  自動 FIFO 配對批次，可於下方切換儲位
                </p>
              </div>
            </div>

            {cart.length > 0 && (
              <button
                type="button"
                onClick={() => setCart([])}
                className="ds-btn ds-btn-ghost text-rose-700 dark:text-rose-400 hover:bg-rose-500/10"
              >
                清空
              </button>
            )}
          </div>

          <div className="p-3 space-y-2.5 min-h-[220px]">
            {renderCartItemsList(false)}
          </div>

          {cart.length > 0 && (
            <div className="p-4 bg-[var(--bg-surface-elevated)] border-t border-[var(--border-hairline)] space-y-3 shrink-0">
              <div className="flex items-end justify-between gap-2">
                <div className="text-xs text-[var(--text-secondary)]">
                  共 <strong className="text-[var(--text-primary)] font-mono tabular-nums">{cart.length}</strong> 筆批次 /{' '}
                  <strong className="text-sky-700 dark:text-sky-300 font-mono tabular-nums">{totalPieces}</strong> 件
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-[var(--text-muted)] block">總進價成本</span>
                  <span className="text-xl font-bold text-sky-700 dark:text-sky-400 font-mono tabular-nums">
                    ${totalCost.toLocaleString()}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="ds-btn ds-btn-primary w-full !h-12 !text-sm"
              >
                {isSubmitting ? (
                  <>
                    <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                    <span>批次出貨處理中...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>確認批次出貨 ({totalPieces} 件)</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Floating Checkout Summary Bar (< md) */}
      {cart.length > 0 && mobileView === 'catalog' && (
        <div className="fixed bottom-[68px] left-3 right-3 z-40 md:hidden">
          <div className="ds-panel border-sky-500/40 rounded-2xl p-3 shadow-[var(--shadow-modal)] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-700 dark:text-sky-300 shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-[var(--text-primary)] font-mono tabular-nums">
                  已選 {cart.length} 筆 · {totalPieces} 件
                </div>
                <div className="text-xs text-sky-700 dark:text-sky-300 font-mono tabular-nums truncate">
                  總進價成本 ${totalCost.toLocaleString()}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setMobileView('cart')}
              className="ds-btn ds-btn-primary shrink-0"
            >
              <span>檢視並出貨</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* PC Right Slide-Over Cart Drawer (>= md) */}
      {isCartDrawerOpen && (
        <div className="hidden md:flex fixed inset-0 z-50 justify-end">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
            onClick={() => setIsCartDrawerOpen(false)}
          />
          <div className="relative z-10 w-full max-w-[480px] h-full bg-[var(--bg-surface)] border-l border-[var(--border-hairline)] shadow-2xl flex flex-col">
            {/* Drawer Header */}
            <div className="p-4 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25 rounded-lg flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                    <span>待出貨清單明細</span>
                    <span className="text-xs px-2 py-0.5 rounded-md bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25 font-mono tabular-nums">
                      {cart.length} 筆 / {totalPieces} 件
                    </span>
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    可調整數量、切換出庫儲位或批次效期
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    className="ds-btn ds-btn-ghost !h-8 !min-h-[32px] !px-2.5 text-xs text-rose-700 dark:text-rose-400 hover:bg-rose-500/10"
                  >
                    清空
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsCartDrawerOpen(false)}
                  className="ds-icon-btn ds-btn-secondary !h-8 !w-8 !min-h-[32px] !min-w-[32px]"
                  aria-label="關閉待出貨清單抽屜"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Drawer Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-2.5 custom-scrollbar">
              {renderCartItemsList(true)}
            </div>

            {/* Drawer Footer */}
            {cart.length > 0 && (
              <div className="p-4 bg-[var(--bg-surface-elevated)] border-t border-[var(--border-hairline)] space-y-3 shrink-0">
                <div className="flex items-end justify-between gap-2">
                  <div className="text-xs text-[var(--text-secondary)]">
                    共 <strong className="text-[var(--text-primary)] font-mono tabular-nums">{cart.length}</strong> 筆批次 /{' '}
                    <strong className="text-sky-700 dark:text-sky-300 font-mono tabular-nums">{totalPieces}</strong> 件
                  </div>
                  <div className="text-right">
                    <span className="text-[11px] text-[var(--text-muted)] block">總進價成本</span>
                    <span className="text-xl font-bold text-sky-700 dark:text-sky-400 font-mono tabular-nums">
                      ${totalCost.toLocaleString()}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleSubmit}
                  disabled={isSubmitting}
                  className="ds-btn ds-btn-primary w-full !h-10 !text-sm"
                >
                  {isSubmitting ? (
                    <>
                      <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                      <span>批次出貨處理中...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>確認批次出貨 ({totalPieces} 件)</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
