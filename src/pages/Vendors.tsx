import React, { useState, useEffect } from 'react';
import { useStore, resolveVendorThreshold } from '../store/useStore';
import { Users, Plus, Phone, User, Building2, Pencil, Trash2, X, Truck } from 'lucide-react';
import { Vendor } from '../lib/db';
import { useSearchParams } from 'react-router-dom';

export default function Vendors() {
  const { vendors, vendorFreeShippingThresholds, addVendor, editVendor, deleteVendor, showToast } = useStore();
  const [searchParams] = useSearchParams();
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  
  // Form State
  const [vendorName, setVendorName] = useState('');
  const [contact, setContact] = useState('');
  const [phone, setPhone] = useState('');
  const [freeShippingThreshold, setFreeShippingThreshold] = useState('');

  useEffect(() => {
    const newName = searchParams.get('newVendorName');
    if (newName) {
      setVendorName(newName);
      setShowForm(true);
    }
  }, [searchParams]);

  const openForm = (vendor?: Vendor) => {
    if (vendor) {
      setEditingId(vendor.vendor_id);
      setVendorName(vendor.vendor_name);
      setContact(vendor.contact || '');
      setPhone(vendor.phone || '');
      const resolved = resolveVendorThreshold(vendor, vendorFreeShippingThresholds);
      setFreeShippingThreshold(resolved ? String(resolved) : '');
    } else {
      setEditingId(null);
      setVendorName('');
      setContact('');
      setPhone('');
      setFreeShippingThreshold('');
    }
    setShowForm(true);
  };

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendorName) return;

    const parsedThreshold = Number(freeShippingThreshold);
    const validThreshold = Number.isFinite(parsedThreshold) && parsedThreshold > 0 ? Math.round(parsedThreshold) : undefined;

    if (editingId) {
      await editVendor({
        vendor_id: editingId,
        vendor_name: vendorName,
        contact,
        phone,
        free_shipping_threshold: validThreshold
      });
      showToast('✅ 供應商已更新！');
    } else {
      const tempId = searchParams.get('tempId');
      await addVendor({
        vendor_id: tempId || `V${Date.now().toString().slice(-6)}`,
        vendor_name: vendorName,
        contact,
        phone,
        free_shipping_threshold: validThreshold
      });
      showToast('✅ 新供應商已新增！');
    }
    closeForm();
  };

  const executeDelete = async (vendorId: string) => {
    try {
      await deleteVendor(vendorId);
      showToast('✅ 供應商已刪除！');
      setConfirmDeleteId(null);
    } catch (e: any) {
      showToast('❌ 刪除失敗: ' + e.message);
    }
  };

  return (
    <div className="p-4 md:p-6 space-y-5 pb-24 md:pb-8 max-w-6xl mx-auto h-full flex flex-col">
      <header className="flex items-center justify-between gap-3 pt-1">
        <div>
          <h1 className="text-xl md:text-2xl font-bold tracking-tight text-[var(--text-primary)]">供應商管理</h1>
          <p className="text-xs md:text-sm text-[var(--text-secondary)]">Vendors Directory</p>
        </div>
        {!showForm && (
          <button
            onClick={() => openForm()}
            className="ds-btn ds-btn-primary"
          >
            <Plus className="w-4 h-4" />
            <span>新增供應商</span>
          </button>
        )}
      </header>

      {showForm && (
        <form onSubmit={handleSubmit} className="ds-panel p-4 md:p-5 rounded-2xl space-y-4 border-sky-500/30 animate-in fade-in slide-in-from-top-4">
          <div className="flex justify-between items-center pb-2 border-b border-[var(--border-hairline)]">
            <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Building2 className="w-5 h-5 text-sky-600 dark:text-sky-400" />
              <span>{editingId ? '編輯供應商' : '新增供應商資料'}</span>
            </h2>
            <button
              type="button"
              onClick={closeForm}
              className="ds-icon-btn text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--text-primary)]"
              aria-label="關閉表單"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div>
            <label className="block font-semibold text-[var(--text-secondary)] text-xs mb-1.5">供應商名稱 *</label>
            <input
              type="text"
              required
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              placeholder="例如：聯強國際"
              className="ds-input"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] text-xs mb-1.5">聯絡人</label>
              <input
                type="text"
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder="例如：王先生"
                className="ds-input"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] text-xs mb-1.5">電話</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="例如：02-2345-6789"
                className="ds-input"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--text-secondary)] text-xs mb-1.5">
                免運門檻金額 (選填)
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-[var(--text-muted)] font-mono">$</span>
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={freeShippingThreshold}
                  onChange={(e) => setFreeShippingThreshold(e.target.value)}
                  placeholder="例如：3000"
                  className="ds-input pl-7 font-mono tabular-nums"
                />
              </div>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={closeForm} className="ds-btn ds-btn-secondary">
              取消
            </button>
            <button type="submit" className="ds-btn ds-btn-primary">
              {editingId ? '儲存修改' : '確認新增'}
            </button>
          </div>
        </form>
      )}

      <div className="flex-1 overflow-y-auto space-y-3 md:grid md:grid-cols-2 lg:grid-cols-3 md:gap-4 md:space-y-0 md:auto-rows-max">
        {vendors.length === 0 ? (
          <div className="md:col-span-2 lg:col-span-3 h-44 flex flex-col items-center justify-center text-[var(--text-secondary)] ds-panel rounded-2xl border-dashed">
            <Building2 className="w-8 h-8 mb-2 opacity-60 text-sky-600 dark:text-sky-400" />
            <p className="text-sm font-medium">尚未建立任何供應商</p>
          </div>
        ) : (
          vendors.map(v => {
            const threshold = resolveVendorThreshold(v, vendorFreeShippingThresholds);
            return (
              <div key={v.vendor_id} className="ds-panel p-4 rounded-xl flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 transition-colors hover:border-[var(--border-strong)]">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-bold text-[var(--text-primary)] break-words">{v.vendor_name}</h3>
                    {threshold ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono font-semibold tabular-nums">
                        <Truck className="w-3 h-3 shrink-0" />
                        免運門檻 ${threshold.toLocaleString()}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2 text-[var(--text-secondary)] text-xs">
                    {v.contact && (
                      <span className="flex items-center">
                        <User className="w-3 h-3 mr-1 shrink-0 text-[var(--text-muted)]" />
                        {v.contact}
                      </span>
                    )}
                    {v.phone && (
                      <span className="flex items-center font-mono tabular-nums">
                        <Phone className="w-3 h-3 mr-1 shrink-0 text-[var(--text-muted)]" />
                        {v.phone}
                      </span>
                    )}
                    {!v.contact && !v.phone && (
                      <span className="text-[var(--text-muted)]">未填寫聯絡資訊</span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {confirmDeleteId === v.vendor_id ? (
                    <div className="flex flex-wrap items-center gap-1.5 animate-in fade-in slide-in-from-right-2">
                      <span className="text-xs font-semibold text-rose-600 dark:text-rose-400 mr-0.5">確定刪除？</span>
                      <button
                        onClick={() => executeDelete(v.vendor_id)}
                        className="ds-btn min-h-[36px] md:min-h-[30px] md:h-[30px] px-2.5 text-xs bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-700 dark:text-rose-300"
                      >
                        確認
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(null)}
                        className="ds-btn ds-btn-secondary min-h-[36px] md:min-h-[30px] md:h-[30px] px-2.5 text-xs"
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <>
                      <button
                        onClick={() => openForm(v)}
                        className="ds-icon-btn ds-panel-elevated text-sky-600 dark:text-sky-400 hover:bg-[var(--bg-surface-hover)]"
                        title="編輯供應商"
                        aria-label="編輯供應商"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setConfirmDeleteId(v.vendor_id)}
                        className="ds-icon-btn ds-panel-elevated text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 hover:border-rose-500/30"
                        title="刪除供應商"
                        aria-label="刪除供應商"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
