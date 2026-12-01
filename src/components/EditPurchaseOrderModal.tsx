import React, { useState, useEffect, useRef } from 'react';
import { PurchaseOrder, PurchaseOrderItem, Product, Vendor } from '../lib/db';
import { 
  X, Check, Plus, Trash2, Calendar, Building2, 
  AlertCircle, CheckCircle2, Clock, Ban, Sparkles, Package, Copy 
} from 'lucide-react';
import { useStore, parseSpecifications, getResolvedPoItems } from '../store/useStore';
import SearchableProductCombobox from './SearchableProductCombobox';

interface EditPurchaseOrderModalProps {
  po: PurchaseOrder | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (poId: string, updated: Partial<PurchaseOrder>) => Promise<void>;
  products: Product[];
  vendors: Vendor[];
  allKnownVendors: Array<{ vendor_id: string; vendor_name: string }>;
}

export default function EditPurchaseOrderModal({
  po,
  isOpen,
  onClose,
  onSave,
  products,
  allKnownVendors
}: EditPurchaseOrderModalProps) {
  const { transactions } = useStore();
  const [vendorId, setVendorId] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [orderDate, setOrderDate] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  const [status, setStatus] = useState<PurchaseOrder['status']>('pending');
  const [note, setNote] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [items, setItems] = useState<PurchaseOrderItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const initializedKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen || !po) {
      initializedKeyRef.current = null;
      setFormError(null);
      return;
    }

    const initKey = `${po.po_id}__${po.updated_at || ''}`;
    if (initializedKeyRef.current === initKey) {
      return;
    }
    initializedKeyRef.current = initKey;
    setFormError(null);

    setVendorId(po.vendor_id || '');
    setVendorName(po.vendor_name || po.vendor_id || '');
    setOrderDate(po.order_date || '');
    setExpectedDate(po.expected_date || '');
    setStatus(po.status || 'pending');
    setNote(po.note || '');
    setInvoiceNumber(po.invoice_number || '');
    const resolved = getResolvedPoItems(po, transactions || []);
    setItems(resolved.map(it => {
      const cleanPid = String(it.product_id || '').trim().toLowerCase();
      const prod = products.find(p => String(p.product_id || '').trim().toLowerCase() === cleanPid);
      const resolvedName = (it.name || (it as any).product_name || prod?.name || it.product_id || '').trim();
      return {
        ...it,
        name: resolvedName,
        product_name: resolvedName,
        received_quantity: it.effective_received_quantity,
        note: ''
      };
    }));
  }, [isOpen, po, transactions, products]);

  if (!isOpen || !po) return null;

  const totalOrdered = items.reduce((sum, it) => sum + Number(it.ordered_quantity || 0), 0);
  const totalReceived = items.reduce((sum, it) => sum + Number(it.received_quantity || 0), 0);
  const totalCost = items.reduce((sum, it) => sum + (Number(it.ordered_quantity || 0) * Number(it.cost_price || 0)), 0);
  const remainingOnOrder = items.reduce((sum, it) => sum + Math.max(0, Number(it.ordered_quantity || 0) - Number(it.received_quantity || 0)), 0);

  const handleQuickClose = () => {
    setStatus('completed');
  };

  const handleQuickFullReceiveAndClose = () => {
    setItems(prev => prev.map(it => ({
      ...it,
      received_quantity: it.ordered_quantity
    })));
    setStatus('completed');
  };

  const handleQuickReopen = () => {
    setStatus(totalReceived > 0 ? 'partial' : 'pending');
  };

  const handleAddItem = (prod: Product, specification?: string) => {
    // If a specific specification is selected from the combobox
    if (specification) {
      setItems(prev => [
        ...prev,
        {
          item_id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          product_id: prod.product_id,
          product_name: prod.name,
          name: prod.name,
          specification: specification,
          ordered_quantity: 1,
          received_quantity: 0,
          cost_price: prod.cost_price || 0,
          note: ''
        }
      ]);
      return;
    }

    const subSpecs = parseSpecifications(prod.specification);
    if (subSpecs.length > 1) {
      const newItems: PurchaseOrderItem[] = subSpecs.map((spec, sIdx) => ({
        item_id: `item_${Date.now()}_${sIdx}_${Math.random().toString(36).substring(2, 6)}`,
        product_id: prod.product_id,
        product_name: prod.name,
        name: prod.name,
        specification: spec,
        ordered_quantity: 1,
        received_quantity: 0,
        cost_price: prod.cost_price || 0,
        note: ''
      }));
      setItems(prev => [...prev, ...newItems]);
    } else {
      setItems(prev => [
        ...prev,
        {
          item_id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          product_id: prod.product_id,
          product_name: prod.name,
          name: prod.name,
          specification: prod.specification || '',
          ordered_quantity: 1,
          received_quantity: 0,
          cost_price: prod.cost_price || 0,
          note: ''
        }
      ]);
    }
  };

  const handleSubmit = async () => {
    setFormError(null);
    if (items.length === 0) {
      setFormError('採購單至少需要一項商品！');
      return;
    }

    // Check if any product has specifications in system product catalog, but the PO item left specification empty!
    const missingSpecItem = items.find(it => {
      const catalogProd = products.find(p => p.product_id === it.product_id || (p.name && p.name.trim() === (it.name || it.product_name || '').trim()));
      const catalogSpec = (catalogProd?.specification || '').trim();
      const itemSpec = (it.specification || '').trim();
      return catalogSpec && !itemSpec;
    });

    if (missingSpecItem) {
      const catalogProd = products.find(p => p.product_id === missingSpecItem.product_id || (p.name && p.name.trim() === (missingSpecItem.name || missingSpecItem.product_name || '').trim()));
      setFormError(`商品「${missingSpecItem.name || missingSpecItem.product_name}」在系統建檔中有設定規格（${catalogProd?.specification}），請填寫規格後再儲存。`);
      return;
    }

    try {
      setIsSaving(true);
      const cleanItems = items.map(it => {
        const cleanPid = String(it.product_id || '').trim().toLowerCase();
        const catalogProd = products.find(p => String(p.product_id || '').trim().toLowerCase() === cleanPid);
        const resolvedName = (it.name || (it as any).product_name || catalogProd?.name || it.product_id || '').trim();
        return {
          ...it,
          name: resolvedName,
          product_name: resolvedName
        };
      });

      await onSave(po.po_id, {
        vendor_id: vendorId || vendorName,
        vendor_name: vendorName || vendorId,
        order_date: orderDate,
        expected_date: expectedDate,
        status: status,
        note: note,
        invoice_number: invoiceNumber.trim(),
        items: cleanItems
      });
      onClose();
    } catch (err: any) {
      setFormError(`儲存失敗: ${err.message || err}`);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="ds-modal-backdrop">
      <div className="ds-modal-panel max-w-6xl 2xl:max-w-7xl">
        {/* Header */}
        <div className="px-4 py-3.5 md:px-5 md:py-4 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-indigo-500/12 border border-indigo-500/25 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
              <Package className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-[var(--text-primary)] text-base md:text-sm truncate">
                  編輯採購單 #{po.po_id}
                </h3>
                <span className={`text-xs font-semibold ${
                  status === 'completed' ? 'text-emerald-700 dark:text-emerald-400' :
                  status === 'partial' ? 'text-amber-700 dark:text-amber-300' :
                  status === 'cancelled' ? 'text-[var(--text-muted)]' :
                  'text-sky-700 dark:text-sky-400'
                }`}>
                  · {status === 'completed' ? '已結案' :
                   status === 'partial' ? '部分到貨' :
                   status === 'cancelled' ? '已取消' : '待到貨'}
                </span>
              </div>
              <p className="text-xs text-[var(--text-muted)] mt-0.5 truncate">
                修改廠商、品項數量、進貨狀態，或手動結案清除在途庫存
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="ds-icon-btn text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 custom-scrollbar">
          {formError && (
            <div className="bg-rose-500/12 border border-rose-500/30 text-rose-700 dark:text-rose-200 rounded-xl p-3 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <span className="flex-1">{formError}</span>
              <button
                type="button"
                onClick={() => setFormError(null)}
                className="text-rose-600 dark:text-rose-300 hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Quick Action Banner */}
          <div className="bg-indigo-500/8 border border-indigo-500/20 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="text-xs text-indigo-700 dark:text-indigo-300 flex items-center gap-2">
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>
                目前在途未到貨：<strong className="text-sky-700 dark:text-sky-300 font-mono tabular-nums">{status === 'completed' ? '0 (已結案)' : `${remainingOnOrder} 件`}</strong>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {status !== 'completed' ? (
                <>
                  <button
                    type="button"
                    onClick={handleQuickClose}
                    className="ds-btn bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30"
                    title="將採購單標記結案，不再計入剩餘在途"
                  >
                    立即標記結案
                  </button>
                  <button
                    type="button"
                    onClick={handleQuickFullReceiveAndClose}
                    className="ds-btn bg-sky-500/15 hover:bg-sky-500/25 text-sky-700 dark:text-sky-300 border border-sky-500/30"
                    title="將已到貨數量設為訂購數量並結案"
                  >
                    全數到貨並結案
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleQuickReopen}
                  className="ds-btn bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30"
                  title="將已結案的採購單重新轉為待到貨"
                >
                  重新開啟採購單
                </button>
              )}
            </div>
          </div>

          {/* Form Fields: Vendor, Dates, Status */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">採購廠商</label>
              <select
                value={vendorName}
                onChange={(e) => {
                  setVendorName(e.target.value);
                  setVendorId(e.target.value);
                }}
                className="ds-input"
              >
                <option value="">-- 選擇廠商 --</option>
                {allKnownVendors.map(v => (
                  <option key={v.vendor_id || v.vendor_name} value={v.vendor_name}>
                    {v.vendor_name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">預計到貨日</label>
              <input
                type="date"
                value={expectedDate}
                onChange={(e) => setExpectedDate(e.target.value)}
                className="ds-input font-mono"
              />
            </div>

            <div>
              <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">採購單狀態</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as any)}
                className="ds-input font-semibold"
              >
                <option value="pending">待到貨 (未進貨)</option>
                <option value="partial">部分到貨</option>
                <option value="completed">已結案 / 全部到齊</option>
                <option value="cancelled">已取消</option>
              </select>
            </div>
          </div>

          {/* Note and Invoice/Document Number */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-[var(--text-secondary)] block mb-1.5">採購備註</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="例如: 預計分兩批進貨..."
                className="ds-input"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-sky-700 dark:text-sky-400">單據號碼 / 發票號</label>
                <span className="text-[11px] text-[var(--text-muted)]">儲存後同步至關聯交易</span>
              </div>
              <input
                type="text"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder="例如: INV-20260301-01"
                className="ds-input font-mono"
              />
            </div>
          </div>

          {/* Items Section */}
          <div className="space-y-3 pt-3 border-t border-[var(--border-hairline)]">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-[var(--text-primary)]">
                採購商品明細 ({items.length} 款)
              </h4>
            </div>

            <div className="ds-panel-elevated p-3 rounded-xl space-y-2">
              <label className="text-xs font-medium text-[var(--text-secondary)] block">新增商品至此採購單：</label>
              <SearchableProductCombobox
                value=""
                products={products}
                onSelect={handleAddItem}
                onClear={() => {}}
                placeholder="搜尋並加入商品..."
              />
            </div>

            {/* Items Table */}
            <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] font-semibold border-b border-[var(--border-hairline)]">
                    <th className="py-2.5 px-3 min-w-[240px]">商品名稱</th>
                    <th className="py-2.5 px-2 min-w-[140px]">規格</th>
                    <th className="py-2.5 px-2 w-24 text-center">訂購量</th>
                    <th className="py-2.5 px-2 w-24 text-center">已到貨量</th>
                    <th className="py-2.5 px-2 w-24 text-center">單價</th>
                    <th className="py-2.5 px-2 text-right">小計</th>
                    <th className="py-2.5 px-2 w-20 text-center">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {items.map((item, idx) => (
                    <tr key={item.item_id || item.product_id || idx} className="hover:bg-[var(--bg-surface-hover)]">
                      <td className="py-2 px-3 min-w-[240px]">
                        <span className="font-semibold text-[var(--text-primary)] block break-words leading-snug" title={item.name || item.product_name}>
                          {item.name || item.product_name}
                        </span>
                        <span className="font-mono text-[11px] text-[var(--text-muted)] block mt-0.5">
                          {item.product_id}
                        </span>
                      </td>
                      <td className="py-2 px-2 min-w-[140px]">
                        {(() => {
                          const catalogProd = products.find(p => p.product_id === item.product_id || (p.name && p.name.trim() === (item.name || item.product_name || '').trim()));
                          const isSpecRequired = Boolean(catalogProd?.specification && catalogProd.specification.trim());
                          const isMissing = isSpecRequired && !(item.specification || '').trim();

                          return (
                            <div>
                              <input
                                type="text"
                                value={item.specification || ''}
                                placeholder={isSpecRequired ? `必填: ${catalogProd!.specification}` : '規格 (選填)'}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setItems(prev => prev.map((it, i) => i === idx ? { ...it, specification: val } : it));
                                }}
                                className={`w-full h-9 md:h-8 bg-[var(--bg-input)] border rounded-md px-2 text-sm md:text-xs text-[var(--text-primary)] transition-colors focus:outline-none ${
                                  isMissing ? 'border-amber-500 bg-amber-500/10 focus:ring-1 focus:ring-amber-500' : 'border-[var(--border-hairline)] focus:border-sky-500'
                                }`}
                              />
                              {isMissing && (
                                <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold mt-1 flex items-center gap-1">
                                  <AlertCircle className="w-3 h-3 shrink-0" />
                                  <span>此商品建檔有規格，請填寫</span>
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <input
                          type="number"
                          min="1"
                          value={item.ordered_quantity}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 1;
                            setItems(prev => prev.map((it, i) => i === idx ? { ...it, ordered_quantity: val } : it));
                          }}
                          className="w-16 h-9 md:h-8 bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-md px-1.5 text-sm md:text-xs text-center text-[var(--text-primary)] font-mono tabular-nums font-semibold"
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <input
                          type="number"
                          min="0"
                          value={item.received_quantity || 0}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setItems(prev => prev.map((it, i) => i === idx ? { ...it, received_quantity: val } : it));
                          }}
                          className="w-16 h-9 md:h-8 bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-md px-1.5 text-sm md:text-xs text-center text-emerald-600 dark:text-emerald-400 font-mono tabular-nums font-semibold"
                        />
                      </td>
                      <td className="py-2 px-2 text-center">
                        <input
                          type="number"
                          min="0"
                          value={item.cost_price}
                          onChange={(e) => {
                            const val = Number(e.target.value) || 0;
                            setItems(prev => prev.map((it, i) => i === idx ? { ...it, cost_price: val } : it));
                          }}
                          className="w-16 h-9 md:h-8 bg-[var(--bg-input)] border border-[var(--border-hairline)] rounded-md px-1.5 text-sm md:text-xs text-center text-[var(--text-primary)] font-mono tabular-nums"
                        />
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums font-semibold text-amber-600 dark:text-amber-300">
                        ${(item.ordered_quantity * item.cost_price).toLocaleString()}
                      </td>
                      <td className="py-2 px-2 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const copy: PurchaseOrderItem = {
                                ...item,
                                item_id: `item_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                                specification: '',
                                ordered_quantity: 1,
                                received_quantity: 0
                              };
                              const next = [...items];
                              next.splice(idx + 1, 0, copy);
                              setItems(next);
                            }}
                            className="ds-icon-btn text-[var(--text-muted)] hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-[var(--bg-surface-hover)]"
                            title="複製此品項為另一規格"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setItems(prev => prev.filter((_, i) => i !== idx))}
                            className="ds-icon-btn text-[var(--text-muted)] hover:text-rose-600 dark:hover:text-rose-400 hover:bg-[var(--bg-surface-hover)]"
                            title="刪除"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 md:px-5 md:py-3.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-safe">
          <div className="text-xs text-[var(--text-secondary)]">
            預計總金額：<span className="text-sm font-mono tabular-nums font-bold text-amber-600 dark:text-amber-300">${totalCost.toLocaleString()}</span>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="ds-btn ds-btn-secondary flex-1 sm:flex-none"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={isSaving}
              className="ds-btn bg-indigo-600 hover:bg-indigo-500 text-white flex-1 sm:flex-none"
            >
              <Check className="w-4 h-4 md:w-3.5 md:h-3.5" />
              <span>{isSaving ? '儲存中...' : '儲存變更'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
