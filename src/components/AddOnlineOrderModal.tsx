import React, { useState, useEffect, useMemo, useRef } from 'react';
import * as XLSX from 'xlsx';
import { format, addDays } from 'date-fns';
import {
  X,
  Plus,
  Trash2,
  Upload,
  FileSpreadsheet,
  Clipboard,
  Sparkles,
  AlertTriangle,
  Check,
  Search,
  ChevronDown,
  ChevronUp,
  Layers,
  RefreshCw,
  Edit3
} from 'lucide-react';
import { OnlineOrder, Product, PurchaseOrder, Stock, Transaction } from '../lib/db';
import { getProductSpecifications, parseSpecifications } from '../store/useStore';
import {
  COMMON_PLATFORMS,
  COMMON_SHIPPING_METHODS,
  DraftOnlineOrder,
  DraftOrderItem,
  ExcelOrderColumnMapping,
  OrderPresetFormat,
  buildDraftOrdersFromSheetRows,
  detectExcelPresetAndMapping,
  generateAutoOrderId,
  generateOrderTempId,
  getItemInventoryStatus,
  parseOrderTextBlocks
} from '../lib/onlineOrderHelpers';

export type AddOrderTabMode = 'manual' | 'excel' | 'paste';

interface AddOnlineOrderModalProps {
  isOpen: boolean;
  initialTab?: AddOrderTabMode;
  onClose: () => void;
  products: Product[];
  stock: Stock[];
  purchaseOrders: PurchaseOrder[];
  transactions: Transaction[];
  existingOrders: OnlineOrder[];
  onSaveOrders: (
    orders: Array<{
      order_id: string;
      platform: string;
      customer_name: string;
      shipping_deadline?: string;
      order_status?: string;
      created_at?: string;
      shipping_method?: string;
      price?: number;
      items: Array<{
        product_id: string;
        product_name: string;
        specification?: string;
        quantity: number;
        price?: number;
      }>;
    }>,
    options?: { overwrite?: boolean }
  ) => Promise<{ success: boolean; savedCount: number; skippedCount: number }>;
  showToast: (msg: string) => void;
}

const SearchableProductPicker: React.FC<{
  products: Product[];
  selectedProductId: string;
  placeholder?: string;
  onSelect: (product: Product | null) => void;
}> = ({ products, selectedProductId, placeholder = '搜尋品名 / 編號 / 條碼...', onSelect }) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const selectedProduct = useMemo(
    () => products.find(p => p.product_id === selectedProductId),
    [products, selectedProductId]
  );

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const filteredProducts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 60);
    return products
      .filter(
        p =>
          p.name.toLowerCase().includes(q) ||
          p.product_id.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q)) ||
          (p.brand && p.brand.toLowerCase().includes(q))
      )
      .slice(0, 60);
  }, [products, query]);

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        type="button"
        onClick={() => setOpen(prev => !prev)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-slate-950 border border-white/15 hover:border-indigo-500/50 rounded-lg text-left text-xs text-white transition-colors min-h-[38px]"
      >
        <span className="truncate">
          {selectedProduct ? (
            <>
              <span className="font-mono text-indigo-300 mr-1.5">[{selectedProduct.product_id}]</span>
              <span className="font-semibold">{selectedProduct.name}</span>
            </>
          ) : (
            <span className="text-slate-400">{placeholder}</span>
          )}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
      </button>

      {open && (
        <div className="absolute z-40 mt-1 w-full min-w-[260px] bg-slate-900 border border-indigo-500/40 rounded-xl shadow-2xl overflow-hidden">
          <div className="p-2 border-b border-white/10 bg-slate-950/70">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="輸入關鍵字篩選商品..."
                className="w-full pl-8 pr-7 py-1.5 bg-slate-900 border border-white/15 rounded-lg text-xs text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-white/5 custom-scrollbar">
            <button
              type="button"
              onClick={() => {
                onSelect(null);
                setOpen(false);
                setQuery('');
              }}
              className="w-full px-3 py-2 text-left text-xs text-amber-300 hover:bg-white/5 flex items-center justify-between"
            >
              <span>自行輸入非系統商品</span>
              {!selectedProductId && <Check className="w-3.5 h-3.5" />}
            </button>
            {filteredProducts.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-slate-500">找不到符合的系統商品</div>
            ) : (
              filteredProducts.map(p => (
                <button
                  key={p.product_id}
                  type="button"
                  onClick={() => {
                    onSelect(p);
                    setOpen(false);
                    setQuery('');
                  }}
                  className={`w-full px-3 py-2 text-left text-xs hover:bg-indigo-500/15 transition-colors flex items-center justify-between gap-2 ${
                    p.product_id === selectedProductId ? 'bg-indigo-500/20 text-white' : 'text-slate-200'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{p.name}</p>
                    <p className="text-[10px] font-mono text-slate-400 truncate">
                      {p.product_id}
                      {p.specification ? ` · 規格: ${p.specification}` : ''}
                    </p>
                  </div>
                  {p.product_id === selectedProductId && (
                    <Check className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                  )}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default function AddOnlineOrderModal({
  isOpen,
  initialTab = 'manual',
  onClose,
  products,
  stock,
  purchaseOrders,
  transactions,
  existingOrders,
  onSaveOrders,
  showToast
}: AddOnlineOrderModalProps) {
  const [activeTab, setActiveTab] = useState<AddOrderTabMode>(initialTab);
  const [isSaving, setIsSaving] = useState(false);

  // Set of existing pending order IDs and historically shipped order IDs
  const existingOrderIdSet = useMemo(
    () =>
      new Set(
        (existingOrders || [])
          .filter(o => o.status !== '已刪除' && o.order_status !== '已刪除')
          .map(o => String(o.order_id || '').trim().toLowerCase())
      ),
    [existingOrders]
  );

  const shippedOrderIdSet = useMemo(
    () =>
      new Set(
        (transactions || [])
          .map(t => String(t.online_order_id || '').trim().toLowerCase())
          .filter(Boolean)
      ),
    [transactions]
  );

  // ==========================================
  // TAB 1: Manual Order Creation State
  // ==========================================
  const [manualOrderId, setManualOrderId] = useState('');
  const [manualPlatform, setManualPlatform] = useState('蝦皮購物');
  const [manualCustomPlatform, setManualCustomPlatform] = useState('');
  const [manualCustomer, setManualCustomer] = useState('');
  const [manualDeadline, setManualDeadline] = useState(() => format(addDays(new Date(), 2), 'yyyy-MM-dd'));
  const [manualShipping, setManualShipping] = useState('蝦皮店到店');
  const [manualOrderStatus, setManualOrderStatus] = useState('AUTO');
  const [manualTotalPrice, setManualTotalPrice] = useState<string>('');
  const [manualOverwriteDup, setManualOverwriteDup] = useState(true);
  const [manualItems, setManualItems] = useState<DraftOrderItem[]>([
    {
      temp_id: generateOrderTempId(),
      product_id: '',
      product_name: '',
      specification: '',
      quantity: 1,
      price: 0,
      is_matched: false
    }
  ]);

  // ==========================================
  // TAB 2: Excel / CSV Import State
  // ==========================================
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [workbook, setWorkbook] = useState<XLSX.WorkBook | null>(null);
  const [sheetNames, setSheetNames] = useState<string[]>([]);
  const [selectedSheet, setSelectedSheet] = useState('');
  const [rawRows, setRawRows] = useState<any[][]>([]);
  const [excelPreset, setExcelPreset] = useState<OrderPresetFormat>('auto');
  const [showColumnMapper, setShowColumnMapper] = useState(false);
  const [colMapping, setColMapping] = useState<ExcelOrderColumnMapping>({
    startRowIndex: 1,
    orderIdCol: -1,
    platformCol: -1,
    customerCol: -1,
    deadlineCol: -1,
    shippingCol: -1,
    statusCol: -1,
    createdAtCol: -1,
    skuCol: -1,
    nameCol: -1,
    specCol: -1,
    qtyCol: -1,
    priceCol: -1,
    detailCol: -1
  });
  const [excelDraftOrders, setExcelDraftOrders] = useState<DraftOnlineOrder[]>([]);
  const [excelOverwriteDup, setExcelOverwriteDup] = useState(false);

  // ==========================================
  // TAB 3: Paste Detail Text Parsing State
  // ==========================================
  const [pasteText, setPasteText] = useState('');
  const [pasteDefaultPlatform, setPasteDefaultPlatform] = useState('蝦皮購物');
  const [pasteDefaultDeadline, setPasteDefaultDeadline] = useState(() =>
    format(addDays(new Date(), 2), 'yyyy-MM-dd')
  );
  const [pasteDefaultShipping, setPasteDefaultShipping] = useState('7-ELEVEN');
  const [pasteDraftOrders, setPasteDraftOrders] = useState<DraftOnlineOrder[]>([]);
  const [pasteOverwriteDup, setPasteOverwriteDup] = useState(false);

  // Reset / sync tab when reopened
  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      if (!manualOrderId) {
        setManualOrderId(generateAutoOrderId(1));
      }
    }
  }, [isOpen, initialTab]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isSaving, onClose]);

  const headerOptions = useMemo(() => {
    const headerRowIdx = Math.max(0, colMapping.startRowIndex - 1);
    const row = rawRows[headerRowIdx] || rawRows[0] || [];
    return row.map((cell, idx) => ({
      idx,
      label: `欄 ${String.fromCharCode(65 + (idx % 26))} (${String(cell || '空白').slice(0, 18)})`
    }));
  }, [rawRows, colMapping.startRowIndex]);

  if (!isOpen) return null;

  // Helpers for Manual Tab
  const effectiveManualPlatform =
    manualPlatform === '__CUSTOM__' ? manualCustomPlatform.trim() || '官網自訂' : manualPlatform;

  const isManualOrderIdDup =
    Boolean(manualOrderId.trim()) && existingOrderIdSet.has(manualOrderId.trim().toLowerCase());
  const isManualOrderIdShipped =
    Boolean(manualOrderId.trim()) && shippedOrderIdSet.has(manualOrderId.trim().toLowerCase());

  const handleManualSelectProduct = (idx: number, prod: Product | null) => {
    setManualItems(prev =>
      prev.map((it, i) => {
        if (i !== idx) return it;
        if (!prod) {
          return {
            ...it,
            product_id: '',
            is_matched: false,
            matched_product: undefined
          };
        }
        const specs = parseSpecifications(prod.specification);
        return {
          ...it,
          product_id: prod.product_id,
          product_name: prod.name,
          specification: specs.length === 1 ? specs[0] : it.specification || '',
          is_matched: true,
          matched_product: prod
        };
      })
    );
  };

  const handleSaveManualOrder = async () => {
    const oid = manualOrderId.trim();
    if (!oid) {
      showToast('⚠️ 請輸入訂單編號');
      return;
    }
    const validItems = manualItems.filter(it => it.product_name.trim() || it.product_id.trim());
    if (validItems.length === 0) {
      showToast('⚠️ 請至少填寫一項訂購商品');
      return;
    }
    if (isManualOrderIdDup && !manualOverwriteDup) {
      showToast('⚠️ 此訂單編號已存在，請更換單號或勾選「覆寫既有訂單」');
      return;
    }

    setIsSaving(true);
    try {
      const priceVal = Number(manualTotalPrice) || 0;
      const res = await onSaveOrders(
        [
          {
            order_id: oid,
            platform: effectiveManualPlatform,
            customer_name: manualCustomer.trim() || '顧客',
            shipping_deadline: manualDeadline.trim(),
            order_status: manualOrderStatus === 'AUTO' ? '' : manualOrderStatus,
            shipping_method: manualShipping.trim(),
            price: priceVal,
            items: validItems.map(it => ({
              product_id: it.product_id.trim(),
              product_name: it.product_name.trim() || it.product_id.trim(),
              specification: it.specification.trim(),
              quantity: Math.max(1, Number(it.quantity) || 1),
              price: it.price || priceVal
            }))
          }
        ],
        { overwrite: manualOverwriteDup }
      );
      if (res.success && res.savedCount > 0) {
        // Reset manual form for next entry
        setManualOrderId(generateAutoOrderId(1));
        setManualCustomer('');
        setManualTotalPrice('');
        setManualItems([
          {
            temp_id: generateOrderTempId(),
            product_id: '',
            product_name: '',
            specification: '',
            quantity: 1,
            price: 0,
            is_matched: false
          }
        ]);
        onClose();
      }
    } finally {
      setIsSaving(false);
    }
  };

  // Helpers for Excel / CSV Tab
  const loadSheetIntoPreview = (wb: XLSX.WorkBook, sheetName: string, presetOverride?: OrderPresetFormat) => {
    const ws = wb.Sheets[sheetName];
    if (!ws) return;
    const rows: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    setSelectedSheet(sheetName);
    setRawRows(rows);
    const activePreset = presetOverride || excelPreset;
    const detected = detectExcelPresetAndMapping(rows, activePreset);
    setColMapping(detected);
    const drafts = buildDraftOrdersFromSheetRows(
      rows,
      detected,
      activePreset,
      {
        platform: activePreset === 'momo' ? 'MOMO購物網' : '蝦皮購物',
        deadline: format(addDays(new Date(), 2), 'yyyy-MM-dd'),
        shippingMethod: ''
      },
      products,
      stock
    );
    setExcelDraftOrders(drafts);
  };

  const handleFileSelected = async (file: File) => {
    if (!file) return;
    setUploadedFileName(file.name);
    try {
      const buffer = await file.arrayBuffer();
      let wb: XLSX.WorkBook;
      if (file.name.toLowerCase().endsWith('.csv')) {
        // Try UTF-8 first; fallback to Big5 for Traditional Chinese e-commerce exports (Shopee/MOMO)
        const bytes = new Uint8Array(buffer);
        let text = '';
        try {
          text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        } catch {
          text = new TextDecoder('big5').decode(bytes);
        }
        wb = XLSX.read(text, { type: 'string' });
      } else {
        wb = XLSX.read(buffer, { type: 'array' });
      }

      const names = wb.SheetNames || [];
      if (names.length === 0) {
        showToast('❌ 檔案中找不到任何工作表');
        return;
      }

      // Auto-guess preset from file name or header keywords
      let nextPreset: OrderPresetFormat = excelPreset;
      const fname = file.name.toLowerCase();
      if (fname.includes('shopee') || fname.includes('蝦皮')) nextPreset = 'shopee';
      else if (fname.includes('momo')) nextPreset = 'momo';
      setExcelPreset(nextPreset);

      setWorkbook(wb);
      setSheetNames(names);
      loadSheetIntoPreview(wb, names[0], nextPreset);
    } catch (err: any) {
      showToast(`❌ 檔案讀取失敗：${err?.message || '請確認為有效 Excel / CSV 檔'}`);
    }
  };

  const handlePresetChange = (nextPreset: OrderPresetFormat) => {
    setExcelPreset(nextPreset);
    if (rawRows.length > 0) {
      const detected = detectExcelPresetAndMapping(rawRows, nextPreset);
      setColMapping(detected);
      const drafts = buildDraftOrdersFromSheetRows(
        rawRows,
        detected,
        nextPreset,
        {
          platform: nextPreset === 'momo' ? 'MOMO購物網' : '蝦皮購物',
          deadline: format(addDays(new Date(), 2), 'yyyy-MM-dd'),
          shippingMethod: ''
        },
        products,
        stock
      );
      setExcelDraftOrders(drafts);
    }
  };

  const updateExcelColMapping = (patch: Partial<ExcelOrderColumnMapping>) => {
    const next = { ...colMapping, ...patch };
    setColMapping(next);
    if (rawRows.length > 0) {
      const drafts = buildDraftOrdersFromSheetRows(
        rawRows,
        next,
        excelPreset,
        {
          platform: excelPreset === 'momo' ? 'MOMO購物網' : '蝦皮購物',
          deadline: format(addDays(new Date(), 2), 'yyyy-MM-dd'),
          shippingMethod: ''
        },
        products,
        stock
      );
      setExcelDraftOrders(drafts);
    }
  };

  const handleSaveBatchDrafts = async (
    drafts: DraftOnlineOrder[],
    overwrite: boolean,
    onDoneReset: () => void
  ) => {
    const selected = drafts.filter(d => d.selected !== false && d.order_id.trim() && d.items.length > 0);
    if (selected.length === 0) {
      showToast('⚠️ 請至少勾選一筆有效訂單');
      return;
    }

    setIsSaving(true);
    try {
      const res = await onSaveOrders(
        selected.map(d => ({
          order_id: d.order_id.trim(),
          platform: d.platform.trim() || '蝦皮購物',
          customer_name: d.customer_name.trim() || '顧客',
          shipping_deadline: d.shipping_deadline.trim(),
          order_status: d.order_status.trim(),
          shipping_method: d.shipping_method.trim(),
          price: Number(d.price) || 0,
          items: d.items.map(it => ({
            product_id: it.product_id.trim(),
            product_name: it.product_name.trim() || it.product_id.trim(),
            specification: it.specification.trim(),
            quantity: Math.max(1, Number(it.quantity) || 1),
            price: it.price || d.price || 0
          }))
        })),
        { overwrite }
      );
      if (res.success && res.savedCount > 0) {
        onDoneReset();
        onClose();
      }
    } finally {
      setIsSaving(false);
    }
  };

  // Helper to update item inside any DraftOnlineOrder list (Excel or Paste preview)
  const updateDraftListOrder = (
    setter: React.Dispatch<React.SetStateAction<DraftOnlineOrder[]>>,
    orderTempId: string,
    patch: Partial<DraftOnlineOrder>
  ) => {
    setter(prev => prev.map(o => (o.temp_id === orderTempId ? { ...o, ...patch } : o)));
  };

  const updateDraftListItem = (
    setter: React.Dispatch<React.SetStateAction<DraftOnlineOrder[]>>,
    orderTempId: string,
    itemTempId: string,
    patch: Partial<DraftOrderItem>
  ) => {
    setter(prev =>
      prev.map(o =>
        o.temp_id !== orderTempId
          ? o
          : {
              ...o,
              items: o.items.map(it => (it.temp_id === itemTempId ? { ...it, ...patch } : it))
            }
      )
    );
  };

  const removeDraftListItem = (
    setter: React.Dispatch<React.SetStateAction<DraftOnlineOrder[]>>,
    orderTempId: string,
    itemTempId: string
  ) => {
    setter(prev =>
      prev
        .map(o =>
          o.temp_id !== orderTempId
            ? o
            : { ...o, items: o.items.filter(it => it.temp_id !== itemTempId) }
        )
        .filter(o => o.items.length > 0)
    );
  };

  // Helpers for Paste Text Tab
  const handleParseText = () => {
    if (!pasteText.trim()) {
      showToast('⚠️ 請先貼上訂單或明細文字');
      return;
    }
    const parsed = parseOrderTextBlocks(
      pasteText,
      {
        platform: pasteDefaultPlatform,
        deadline: pasteDefaultDeadline,
        shippingMethod: pasteDefaultShipping
      },
      products,
      stock
    );
    if (parsed.length === 0) {
      showToast('⚠️ 無法從貼上的文字辨識出商品明細，請檢查格式');
      return;
    }
    setPasteDraftOrders(parsed);
    showToast(`✨ 已拆解 ${parsed.length} 筆訂單（共 ${parsed.reduce((a, b) => a + b.items.length, 0)} 項商品），請確認預覽後匯入`);
  };

  const renderDraftPreviewList = (
    drafts: DraftOnlineOrder[],
    setter: React.Dispatch<React.SetStateAction<DraftOnlineOrder[]>>
  ) => {
    const selectedCount = drafts.filter(d => d.selected !== false).length;
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10 text-xs">
          <div className="flex items-center gap-3">
            <span className="font-bold text-white">
              解析結果預覽：<span className="font-mono tabular-nums text-indigo-300">{drafts.length}</span> 筆訂單
            </span>
            <button
              type="button"
              onClick={() => {
                const allSel = drafts.every(d => d.selected !== false);
                setter(prev => prev.map(d => ({ ...d, selected: !allSel })));
              }}
              className="text-indigo-400 hover:text-indigo-300 font-semibold underline"
            >
              {drafts.every(d => d.selected !== false) ? '取消全選' : '全選'}
            </button>
          </div>
          <span className="text-[11px] text-slate-400 font-mono tabular-nums">
            已勾選 {selectedCount} 筆待建立
          </span>
        </div>

        <div className="space-y-3 max-h-[42vh] overflow-y-auto pr-1 custom-scrollbar">
          {drafts.map(ord => {
            const isDupPending = existingOrderIdSet.has(ord.order_id.trim().toLowerCase());
            const isDupShipped = shippedOrderIdSet.has(ord.order_id.trim().toLowerCase());
            const isSelected = ord.selected !== false;

            return (
              <div
                key={ord.temp_id}
                className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                  isSelected
                    ? 'bg-slate-900/90 border-white/15'
                    : 'bg-slate-950/60 border-white/5 opacity-60'
                }`}
              >
                {/* Order header editable row */}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={e => updateDraftListOrder(setter, ord.temp_id, { selected: e.target.checked })}
                    className="w-4 h-4 accent-indigo-500 rounded cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    value={ord.order_id}
                    onChange={e => updateDraftListOrder(setter, ord.temp_id, { order_id: e.target.value })}
                    className="w-44 px-2.5 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-xs font-mono font-bold text-white focus:border-indigo-400 outline-none"
                    placeholder="訂單編號"
                  />
                  <input
                    type="text"
                    value={ord.platform}
                    onChange={e => updateDraftListOrder(setter, ord.temp_id, { platform: e.target.value })}
                    className="w-28 px-2.5 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-xs text-slate-200 focus:border-indigo-400 outline-none"
                    placeholder="來源平台"
                  />
                  <input
                    type="text"
                    value={ord.customer_name}
                    onChange={e => updateDraftListOrder(setter, ord.temp_id, { customer_name: e.target.value })}
                    className="w-28 px-2.5 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-xs text-slate-200 focus:border-indigo-400 outline-none"
                    placeholder="買家"
                  />
                  <input
                    type="date"
                    value={/^\d{4}-\d{2}-\d{2}$/.test(ord.shipping_deadline) ? ord.shipping_deadline : ''}
                    onChange={e =>
                      updateDraftListOrder(setter, ord.temp_id, { shipping_deadline: e.target.value })
                    }
                    className="px-2 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-xs font-mono text-amber-300 focus:border-indigo-400 outline-none"
                    title="最晚出貨期限"
                  />
                  <input
                    type="text"
                    value={ord.shipping_method}
                    onChange={e => updateDraftListOrder(setter, ord.temp_id, { shipping_method: e.target.value })}
                    className="w-28 px-2.5 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-xs text-teal-300 focus:border-indigo-400 outline-none"
                    placeholder="物流方式"
                  />
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] text-slate-400">$</span>
                    <input
                      type="number"
                      min={0}
                      value={ord.price || ''}
                      onChange={e =>
                        updateDraftListOrder(setter, ord.temp_id, { price: Number(e.target.value) || 0 })
                      }
                      className="w-20 px-2 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-xs font-mono text-indigo-300 focus:border-indigo-400 outline-none"
                      placeholder="金額"
                    />
                  </div>
                  {(isDupPending || isDupShipped) && (
                    <span className="px-2 py-0.5 text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/35 rounded">
                      {isDupPending ? '看板已有同單號' : '歷史已出貨同單號'}
                    </span>
                  )}
                </div>

                {/* Items editable rows */}
                <div className="space-y-2 pl-6">
                  {ord.items.map(it => {
                    const specOpts = getProductSpecifications(it.product_id || it.product_name, products, stock);
                    return (
                      <div
                        key={it.temp_id}
                        className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center bg-slate-950/70 border border-white/10 rounded-lg p-2 text-xs"
                      >
                        <div className="sm:col-span-5">
                          <SearchableProductPicker
                            products={products}
                            selectedProductId={it.product_id}
                            placeholder={it.product_name || '選擇或搜尋系統商品...'}
                            onSelect={prod => {
                              if (prod) {
                                const specs = parseSpecifications(prod.specification);
                                updateDraftListItem(setter, ord.temp_id, it.temp_id, {
                                  product_id: prod.product_id,
                                  product_name: prod.name,
                                  specification: specs.length === 1 ? specs[0] : it.specification,
                                  is_matched: true,
                                  matched_product: prod
                                });
                              } else {
                                updateDraftListItem(setter, ord.temp_id, it.temp_id, {
                                  product_id: '',
                                  is_matched: false,
                                  matched_product: undefined
                                });
                              }
                            }}
                          />
                          {!it.is_matched && (
                            <input
                              type="text"
                              value={it.product_name}
                              onChange={e =>
                                updateDraftListItem(setter, ord.temp_id, it.temp_id, {
                                  product_name: e.target.value
                                })
                              }
                              className="mt-1 w-full px-2.5 py-1 bg-slate-900 border border-amber-500/30 rounded text-[11px] text-amber-200 focus:outline-none"
                              placeholder="非系統品名（可直接修改）"
                            />
                          )}
                        </div>

                        <div className="sm:col-span-3">
                          {specOpts.length > 0 ? (
                            <select
                              value={it.specification}
                              onChange={e =>
                                updateDraftListItem(setter, ord.temp_id, it.temp_id, {
                                  specification: e.target.value
                                })
                              }
                              className="w-full px-2 py-2 bg-slate-900 border border-white/15 rounded-lg text-xs text-white outline-none focus:border-indigo-400"
                            >
                              <option value="">(未指定規格)</option>
                              {specOpts.map(sp => (
                                <option key={sp} value={sp}>
                                  {sp}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type="text"
                              value={it.specification}
                              onChange={e =>
                                updateDraftListItem(setter, ord.temp_id, it.temp_id, {
                                  specification: e.target.value
                                })
                              }
                              placeholder="規格 (選填)"
                              className="w-full px-2.5 py-2 bg-slate-900 border border-white/15 rounded-lg text-xs text-white outline-none focus:border-indigo-400"
                            />
                          )}
                        </div>

                        <div className="sm:col-span-2 flex items-center gap-1">
                          <span className="text-[11px] text-slate-400 shrink-0">數量</span>
                          <input
                            type="number"
                            min={1}
                            value={it.quantity}
                            onChange={e =>
                              updateDraftListItem(setter, ord.temp_id, it.temp_id, {
                                quantity: Math.max(1, parseInt(e.target.value, 10) || 1)
                              })
                            }
                            className="w-full px-2 py-2 bg-slate-900 border border-white/15 rounded-lg text-xs font-mono text-white text-center outline-none focus:border-indigo-400"
                          />
                        </div>

                        <div className="sm:col-span-2 flex items-center justify-between sm:justify-end gap-2">
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded border font-medium ${
                              it.is_matched
                                ? 'bg-sky-500/10 text-sky-300 border-sky-500/25'
                                : 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                            }`}
                          >
                            {it.is_matched ? '已比對' : '未建檔'}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeDraftListItem(setter, ord.temp_id, it.temp_id)}
                            className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors"
                            title="移除此品項列"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-in fade-in duration-150">
      <div className="w-full max-w-5xl bg-[#0c1324] border border-white/15 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-white/10 bg-slate-900/90 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400">
              <Plus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">新增網路訂單</h2>
              <p className="text-xs text-slate-400 hidden sm:block">
                支援手動逐筆建立、上傳蝦皮/MOMO Excel 與 CSV、或貼上文字智慧拆解匯入
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg transition-colors min-h-[40px] min-w-[40px] flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher Tabs */}
        <div className="px-4 sm:px-6 pt-3 pb-0 border-b border-white/10 bg-slate-900/50 flex items-center gap-1 overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('manual')}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 shrink-0 ${
              activeTab === 'manual'
                ? 'border-indigo-400 text-white bg-indigo-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>手動建立訂單</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('excel')}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 shrink-0 ${
              activeTab === 'excel'
                ? 'border-indigo-400 text-white bg-indigo-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>上傳電商 Excel / CSV</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('paste')}
            className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors flex items-center gap-2 shrink-0 ${
              activeTab === 'paste'
                ? 'border-indigo-400 text-white bg-indigo-500/10'
                : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
            }`}
          >
            <Clipboard className="w-3.5 h-3.5" />
            <span>貼上明細文字解析</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="p-4 sm:p-6 overflow-y-auto flex-1 space-y-5 custom-scrollbar">
          {/* ========================================== */}
          {/* TAB 1: Manual Order Creation               */}
          {/* ========================================== */}
          {activeTab === 'manual' && (
            <div className="space-y-5">
              {/* Order Header Grid */}
              <div className="bg-slate-900/70 border border-white/10 rounded-xl p-4 space-y-4">
                <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">訂單基本資料</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      訂單編號 <span className="text-rose-400">*</span>
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={manualOrderId}
                        onChange={e => setManualOrderId(e.target.value)}
                        placeholder="例：241130ABC1234"
                        className="flex-1 min-w-0 px-3 py-2 bg-slate-950 border border-white/15 rounded-lg font-mono font-bold text-white focus:outline-none focus:border-indigo-400"
                      />
                      <button
                        type="button"
                        onClick={() => setManualOrderId(generateAutoOrderId(1))}
                        className="px-2.5 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-[11px] text-slate-300 shrink-0"
                        title="重新產生本地單號"
                      >
                        自動單號
                      </button>
                    </div>
                    {(isManualOrderIdDup || isManualOrderIdShipped) && (
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-md px-2 py-1">
                        <span>{isManualOrderIdDup ? '看板已有相同單號' : '歷史出貨已有此單號'}</span>
                        {isManualOrderIdDup && (
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={manualOverwriteDup}
                              onChange={e => setManualOverwriteDup(e.target.checked)}
                              className="accent-amber-400"
                            />
                            <span>覆寫更新</span>
                          </label>
                        )}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">來源平台</label>
                    <select
                      value={manualPlatform}
                      onChange={e => setManualPlatform(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-950 border border-white/15 rounded-lg text-white focus:outline-none focus:border-indigo-400"
                    >
                      {COMMON_PLATFORMS.map(p => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                      <option value="__CUSTOM__">自訂平台名稱...</option>
                    </select>
                    {manualPlatform === '__CUSTOM__' && (
                      <input
                        type="text"
                        value={manualCustomPlatform}
                        onChange={e => setManualCustomPlatform(e.target.value)}
                        placeholder="輸入自訂平台..."
                        className="mt-1.5 w-full px-3 py-1.5 bg-slate-950 border border-indigo-500/40 rounded-lg text-white focus:outline-none"
                      />
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">買家 / 收件人</label>
                    <input
                      type="text"
                      value={manualCustomer}
                      onChange={e => setManualCustomer(e.target.value)}
                      placeholder="買家帳號或收件人姓名"
                      className="w-full px-3 py-2 bg-slate-950 border border-white/15 rounded-lg text-white focus:outline-none focus:border-indigo-400"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">最晚出貨期限</label>
                    <div className="flex gap-1.5">
                      <input
                        type="date"
                        value={manualDeadline}
                        onChange={e => setManualDeadline(e.target.value)}
                        className="flex-1 min-w-0 px-3 py-2 bg-slate-950 border border-white/15 rounded-lg font-mono text-amber-300 focus:outline-none focus:border-indigo-400"
                      />
                      <button
                        type="button"
                        onClick={() => setManualDeadline(format(new Date(), 'yyyy-MM-dd'))}
                        className="px-2 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-[11px] text-slate-300"
                      >
                        今天
                      </button>
                      <button
                        type="button"
                        onClick={() => setManualDeadline(format(addDays(new Date(), 2), 'yyyy-MM-dd'))}
                        className="px-2 py-1.5 bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg text-[11px] text-slate-300"
                      >
                        +2天
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">物流方式</label>
                    <input
                      list="manual-shipping-list"
                      value={manualShipping}
                      onChange={e => setManualShipping(e.target.value)}
                      placeholder="選擇或輸入物流..."
                      className="w-full px-3 py-2 bg-slate-950 border border-white/15 rounded-lg text-teal-300 focus:outline-none focus:border-indigo-400"
                    />
                    <datalist id="manual-shipping-list">
                      {COMMON_SHIPPING_METHODS.map(m => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">訂單狀態</label>
                      <select
                        value={manualOrderStatus}
                        onChange={e => setManualOrderStatus(e.target.value)}
                        className="w-full px-2.5 py-2 bg-slate-950 border border-white/15 rounded-lg text-white focus:outline-none focus:border-indigo-400"
                      >
                        <option value="AUTO">自動依期限判斷</option>
                        <option value="待出貨">待出貨</option>
                        <option value="處理中">處理中</option>
                        <option value="已包裝">已包裝</option>
                        <option value="暫緩出貨">暫緩出貨</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">訂單成交金額</label>
                      <input
                        type="number"
                        min={0}
                        value={manualTotalPrice}
                        onChange={e => setManualTotalPrice(e.target.value)}
                        placeholder="0"
                        className="w-full px-2.5 py-2 bg-slate-950 border border-white/15 rounded-lg font-mono text-indigo-300 focus:outline-none focus:border-indigo-400"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Order Items Editor */}
              <div className="bg-slate-900/70 border border-white/10 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    訂購商品明細 ({manualItems.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setManualItems(prev => [
                        ...prev,
                        {
                          temp_id: generateOrderTempId(),
                          product_id: '',
                          product_name: '',
                          specification: '',
                          quantity: 1,
                          price: 0,
                          is_matched: false
                        }
                      ])
                    }
                    className="px-3 py-1.5 bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-300 rounded-lg text-xs font-bold flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>加入一筆商品</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {manualItems.map((it, idx) => {
                    const specOpts = getProductSpecifications(it.product_id || it.product_name, products, stock);
                    const inv =
                      it.product_id || it.product_name
                        ? getItemInventoryStatus(
                            {
                              product_id: it.product_id,
                              product_name: it.product_name,
                              specification: it.specification,
                              quantity: it.quantity
                            },
                            products,
                            stock,
                            purchaseOrders,
                            transactions
                          )
                        : null;

                    return (
                      <div
                        key={it.temp_id}
                        className="bg-slate-950/70 border border-white/10 rounded-xl p-3 space-y-2 text-xs"
                      >
                        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start">
                          <div className="md:col-span-5 space-y-1.5">
                            <label className="text-[10px] text-slate-400 block">
                              系統商品搜尋 #{idx + 1}
                            </label>
                            <SearchableProductPicker
                              products={products}
                              selectedProductId={it.product_id}
                              onSelect={prod => handleManualSelectProduct(idx, prod)}
                            />
                            {!it.is_matched && (
                              <input
                                type="text"
                                value={it.product_name}
                                onChange={e =>
                                  setManualItems(prev =>
                                    prev.map((row, i) =>
                                      i === idx ? { ...row, product_name: e.target.value } : row
                                    )
                                  )
                                }
                                placeholder="或直接輸入非系統商品名稱..."
                                className="w-full px-3 py-1.5 bg-slate-900 border border-amber-500/30 rounded-lg text-xs text-amber-200 placeholder-slate-500 focus:outline-none"
                              />
                            )}
                          </div>

                          <div className="md:col-span-3">
                            <label className="text-[10px] text-slate-400 block mb-1.5">規格</label>
                            {specOpts.length > 0 ? (
                              <select
                                value={it.specification}
                                onChange={e =>
                                  setManualItems(prev =>
                                    prev.map((row, i) =>
                                      i === idx ? { ...row, specification: e.target.value } : row
                                    )
                                  )
                                }
                                className="w-full px-2.5 py-2 bg-slate-900 border border-white/15 rounded-lg text-xs text-white outline-none focus:border-indigo-400 min-h-[38px]"
                              >
                                <option value="">(未指定規格)</option>
                                {specOpts.map(sp => (
                                  <option key={sp} value={sp}>
                                    {sp}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type="text"
                                value={it.specification}
                                onChange={e =>
                                  setManualItems(prev =>
                                    prev.map((row, i) =>
                                      i === idx ? { ...row, specification: e.target.value } : row
                                    )
                                  )
                                }
                                placeholder="規格 (選填)"
                                className="w-full px-3 py-2 bg-slate-900 border border-white/15 rounded-lg text-xs text-white outline-none focus:border-indigo-400 min-h-[38px]"
                              />
                            )}
                          </div>

                          <div className="md:col-span-2">
                            <label className="text-[10px] text-slate-400 block mb-1.5">數量</label>
                            <input
                              type="number"
                              min={1}
                              value={it.quantity}
                              onChange={e =>
                                setManualItems(prev =>
                                  prev.map((row, i) =>
                                    i === idx
                                      ? { ...row, quantity: Math.max(1, parseInt(e.target.value, 10) || 1) }
                                      : row
                                  )
                                )
                              }
                              className="w-full px-3 py-2 bg-slate-900 border border-white/15 rounded-lg text-xs font-mono text-white text-center outline-none focus:border-indigo-400 min-h-[38px]"
                            />
                          </div>

                          <div className="md:col-span-2 flex items-end justify-between md:justify-end gap-2 md:pt-5">
                            {inv && inv.product && (
                              <div className="text-right font-mono tabular-nums text-[11px]">
                                <span
                                  className={
                                    inv.validStock >= it.quantity ? 'text-emerald-400' : 'text-rose-400 font-bold'
                                  }
                                >
                                  現貨 {inv.validStock}
                                </span>
                                {inv.onOrderQty > 0 && (
                                  <span className="block text-[10px] text-amber-300">
                                    在途 +{inv.onOrderQty}
                                  </span>
                                )}
                              </div>
                            )}
                            {manualItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setManualItems(prev => prev.filter((_, i) => i !== idx))
                                }
                                className="p-2 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-lg border border-white/5 transition-colors"
                                title="刪除此商品列"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ========================================== */}
          {/* TAB 2: Excel / CSV Upload                  */}
          {/* ========================================== */}
          {activeTab === 'excel' && (
            <div className="space-y-4">
              {/* Preset Selector & File Upload Bar */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5 bg-slate-900/70 border border-white/10 rounded-xl p-3.5 space-y-2.5">
                  <span className="text-[11px] font-bold text-slate-300 block">
                    1. 選擇電商報表格式預設（可切換重新對應）
                  </span>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    {[
                      { id: 'auto', label: '智慧自動偵測' },
                      { id: 'shopee', label: '蝦皮賣家匯出' },
                      { id: 'momo', label: 'MOMO 供應商匯出' },
                      { id: 'standard', label: '通用 / 試算表格式' }
                    ].map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handlePresetChange(opt.id as OrderPresetFormat)}
                        className={`px-3 py-2 rounded-lg border font-semibold text-left transition-colors ${
                          excelPreset === opt.id
                            ? 'bg-indigo-500/20 border-indigo-400 text-white'
                            : 'bg-slate-950/70 border-white/10 text-slate-400 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div
                  onDragOver={e => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={e => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) handleFileSelected(file);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`lg:col-span-7 border-2 border-dashed rounded-xl p-4 flex flex-col items-center justify-center text-center cursor-pointer transition-colors min-h-[120px] ${
                    isDragging
                      ? 'border-indigo-400 bg-indigo-500/10'
                      : 'border-white/15 hover:border-indigo-400/60 bg-slate-900/40'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={e => {
                      const f = e.target.files?.[0];
                      if (f) handleFileSelected(f);
                      e.target.value = '';
                    }}
                  />
                  <Upload className="w-6 h-6 text-indigo-400 mb-1.5" />
                  {uploadedFileName ? (
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-white">{uploadedFileName}</p>
                      <p className="text-[11px] text-emerald-400">
                        已載入 {rawRows.length} 列 · 點擊或拖曳可更換檔案
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-0.5">
                      <p className="text-xs font-bold text-slate-200">
                        點擊選擇或拖曳電商訂單 Excel (.xlsx/.xls) / CSV 至此
                      </p>
                      <p className="text-[11px] text-slate-400">
                        自動相容 UTF-8 與 Big5 編碼，同訂單編號多品項將自動合併
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Sheet & Manual Column Mapping Controls */}
              {rawRows.length > 0 && (
                <div className="bg-slate-900/70 border border-white/10 rounded-xl p-3.5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3 flex-wrap">
                      {sheetNames.length > 1 && workbook && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-slate-400">工作表:</span>
                          <select
                            value={selectedSheet}
                            onChange={e => loadSheetIntoPreview(workbook, e.target.value)}
                            className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1 text-white"
                          >
                            {sheetNames.map(s => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowColumnMapper(prev => !prev)}
                        className="px-3 py-1.5 bg-white/5 hover:bg-white/10 border border-white/15 rounded-lg font-semibold text-indigo-300 flex items-center gap-1.5"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>手動調整欄位對應</span>
                        {showColumnMapper ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    <label className="flex items-center gap-2 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={excelOverwriteDup}
                        onChange={e => setExcelOverwriteDup(e.target.checked)}
                        className="accent-indigo-500"
                      />
                      <span>遇到相同訂單編號時覆寫更新（未勾選則略過重複）</span>
                    </label>
                  </div>

                  {showColumnMapper && (
                    <div className="pt-3 border-t border-white/10 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
                      <div>
                        <label className="block text-[10px] text-slate-400 mb-1">資料起始列 (1起算)</label>
                        <input
                          type="number"
                          min={1}
                          value={colMapping.startRowIndex + 1}
                          onChange={e =>
                            updateExcelColMapping({
                              startRowIndex: Math.max(0, (parseInt(e.target.value, 10) || 2) - 1)
                            })
                          }
                          className="w-full px-2 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-white font-mono"
                        />
                      </div>
                      {(
                        [
                          { key: 'orderIdCol', label: '訂單編號' },
                          { key: 'platformCol', label: '來源平台' },
                          { key: 'customerCol', label: '買家 / 收件人' },
                          { key: 'deadlineCol', label: '最晚出貨期限' },
                          { key: 'shippingCol', label: '物流方式' },
                          { key: 'skuCol', label: '商品編號 / SKU' },
                          { key: 'nameCol', label: '商品名稱' },
                          { key: 'specCol', label: '商品規格' },
                          { key: 'qtyCol', label: '購買數量' },
                          { key: 'priceCol', label: '訂單 / 商品金額' },
                          { key: 'detailCol', label: '出貨明細整欄' }
                        ] as const
                      ).map(field => (
                        <div key={field.key}>
                          <label className="block text-[10px] text-slate-400 mb-1">{field.label}</label>
                          <select
                            value={colMapping[field.key]}
                            onChange={e =>
                              updateExcelColMapping({ [field.key]: parseInt(e.target.value, 10) })
                            }
                            className="w-full px-2 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-white text-[11px]"
                          >
                            <option value={-1}>(未對應)</option>
                            {headerOptions.map(opt => (
                              <option key={opt.idx} value={opt.idx}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {excelDraftOrders.length > 0 ? (
                renderDraftPreviewList(excelDraftOrders, setExcelDraftOrders)
              ) : uploadedFileName ? (
                <div className="p-6 text-center bg-slate-900/50 border border-amber-500/30 rounded-xl text-xs text-amber-300 space-y-1">
                  <AlertTriangle className="w-6 h-6 mx-auto text-amber-400" />
                  <p className="font-bold">目前對應設定未解析出任何訂單品項</p>
                  <p className="text-slate-400">請點擊上方「手動調整欄位對應」指定商品名稱與數量欄位</p>
                </div>
              ) : null}
            </div>
          )}

          {/* ========================================== */}
          {/* TAB 3: Paste Detail Text Parsing           */}
          {/* ========================================== */}
          {activeTab === 'paste' && (
            <div className="space-y-4">
              {/* Batch Default Values Bar */}
              <div className="bg-slate-900/70 border border-white/10 rounded-xl p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-300">
                    預設補齊資訊（當貼上文字未包含平台、期限或物流時自動套用）
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setPasteText(
                          `訂單編號：241130SP001\n平台：蝦皮購物\n買家：王小明\n最晚出貨期限：${format(
                            addDays(new Date(), 2),
                            'yyyy-MM-dd'
                          )}\n物流：7-ELEVEN\n金額：1280\nJUMP將門 T3 觸控式防水手套 【M】 *2\n經典安全帽防雨罩 【黑色】 x1\n---\n訂單編號：241130MM002\n平台：MOMO購物網\n買家：陳雅婷\n物流：宅配\nKOLIN歌林 烤麵包機 KT-SD2373 【摩卡灰】 1個`
                        )
                      }
                      className="px-2.5 py-1 bg-white/5 hover:bg-white/10 border border-white/10 rounded text-[11px] text-indigo-300"
                    >
                      填入多筆訂單範例
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">預設來源平台</label>
                    <select
                      value={pasteDefaultPlatform}
                      onChange={e => setPasteDefaultPlatform(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-white"
                    >
                      {COMMON_PLATFORMS.map(p => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">預設最晚出貨期限</label>
                    <input
                      type="date"
                      value={pasteDefaultDeadline}
                      onChange={e => setPasteDefaultDeadline(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-white/15 rounded-lg font-mono text-amber-300"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-400 mb-1">預設物流方式</label>
                    <input
                      list="paste-shipping-list"
                      value={pasteDefaultShipping}
                      onChange={e => setPasteDefaultShipping(e.target.value)}
                      className="w-full px-2.5 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-teal-300"
                    />
                    <datalist id="paste-shipping-list">
                      {COMMON_SHIPPING_METHODS.map(m => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </div>
                </div>
              </div>

              {/* Paste Text Area */}
              <div className="space-y-2">
                <textarea
                  rows={6}
                  value={pasteText}
                  onChange={e => setPasteText(e.target.value)}
                  placeholder={`請在此貼上單筆或多筆訂單明細文字（亦支援從 Excel 直接複製含表頭的多列儲存格貼上）...\n\n多筆訂單可用「---」或「訂單編號：...」自動分段`}
                  className="w-full p-3.5 bg-slate-950 border border-white/15 rounded-xl text-xs font-mono text-white placeholder-slate-500 focus:outline-none focus:border-indigo-400 leading-relaxed"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pasteOverwriteDup}
                      onChange={e => setPasteOverwriteDup(e.target.checked)}
                      className="accent-indigo-500"
                    />
                    <span>遇到相同訂單編號時覆寫更新</span>
                  </label>
                  <div className="flex items-center gap-2">
                    {pasteText && (
                      <button
                        type="button"
                        onClick={() => {
                          setPasteText('');
                          setPasteDraftOrders([]);
                        }}
                        className="px-3 py-2 text-xs text-slate-400 hover:text-white bg-white/5 rounded-lg"
                      >
                        清空文字
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleParseText}
                      className="px-4 py-2 bg-indigo-500 hover:bg-indigo-400 text-slate-950 font-extrabold text-xs rounded-lg flex items-center gap-1.5 transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>解析明細文字</span>
                    </button>
                  </div>
                </div>
              </div>

              {pasteDraftOrders.length > 0 && renderDraftPreviewList(pasteDraftOrders, setPasteDraftOrders)}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-white/10 bg-slate-900/90 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 border border-white/10 rounded-lg min-h-[40px]"
          >
            取消
          </button>

          {activeTab === 'manual' && (
            <button
              type="button"
              disabled={isSaving}
              onClick={handleSaveManualOrder}
              className="px-5 py-2 bg-indigo-500 hover:bg-indigo-400 text-slate-950 font-black text-xs rounded-lg flex items-center gap-2 transition-colors disabled:opacity-50 min-h-[40px]"
            >
              {isSaving ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>儲存建單中...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>確認建立網路訂單</span>
                </>
              )}
            </button>
          )}

          {activeTab === 'excel' && (
            <button
              type="button"
              disabled={isSaving || excelDraftOrders.filter(d => d.selected !== false).length === 0}
              onClick={() =>
                handleSaveBatchDrafts(excelDraftOrders, excelOverwriteDup, () => {
                  setUploadedFileName('');
                  setRawRows([]);
                  setExcelDraftOrders([]);
                })
              }
              className="px-5 py-2 bg-indigo-500 hover:bg-indigo-400 text-slate-950 font-black text-xs rounded-lg flex items-center gap-2 transition-colors disabled:opacity-50 min-h-[40px]"
            >
              {isSaving ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>批次匯入中...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>
                    匯入已勾選訂單 ({excelDraftOrders.filter(d => d.selected !== false).length} 筆)
                  </span>
                </>
              )}
            </button>
          )}

          {activeTab === 'paste' && (
            <button
              type="button"
              disabled={isSaving || pasteDraftOrders.filter(d => d.selected !== false).length === 0}
              onClick={() =>
                handleSaveBatchDrafts(pasteDraftOrders, pasteOverwriteDup, () => {
                  setPasteText('');
                  setPasteDraftOrders([]);
                })
              }
              className="px-5 py-2 bg-indigo-500 hover:bg-indigo-400 text-slate-950 font-black text-xs rounded-lg flex items-center gap-2 transition-colors disabled:opacity-50 min-h-[40px]"
            >
              {isSaving ? (
                <>
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>批次建立中...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4" />
                  <span>
                    建立已勾選訂單 ({pasteDraftOrders.filter(d => d.selected !== false).length} 筆)
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
