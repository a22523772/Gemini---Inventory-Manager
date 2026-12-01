import { useState, useMemo, useEffect } from 'react';
import { 
  useStore, parseToDate, getTxTimestamp, normalizeDateToYMD, formatTxDate, formatAdjustQuantity,
  isStockInType, isStockOutType, isAdjustType, formatConsistentTxDate, getDominantDateSeparator
} from '../store/useStore';
import { 
  PackageOpen, ArrowDownToLine, ArrowUpFromLine, RefreshCcw, Calendar, 
  Search, Filter, X, Eye, Edit, Trash2, 
  ScanBarcode, ArrowLeft, Download, Layers, TrendingUp, TrendingDown,
  List, CheckCircle2, Clock
} from 'lucide-react';
import { format, subDays, startOfMonth } from 'date-fns';
import { useSearchParams, Link } from 'react-router-dom';
import QuantityInput from '../components/QuantityInput';

export { parseToDate, getTxTimestamp, normalizeDateToYMD, formatTxDate };

export default function Transactions() {
  const { 
    transactions, products, vendors, purchaseOrders, transactionsPageState, 
    setTransactionsPageState, deleteTransaction, deleteTransactionGroup, 
    editTransaction, fetchRemoteData, gasApiUrl, isLoading: storeIsLoading,
    refreshTransactions
  } = useStore();
  
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchParams] = useSearchParams();
  const [filterType, setFilterType] = useState(transactionsPageState.filterType || '');
  const [filterPlatform, setFilterPlatform] = useState(transactionsPageState.filterPlatform || '');
  const [searchTerm, setSearchTerm] = useState(transactionsPageState.searchTerm || searchParams.get('pid') || '');
  const [startDate, setStartDate] = useState(transactionsPageState.startDate || '');
  const [endDate, setEndDate] = useState(transactionsPageState.endDate || '');
  const [showFilters, setShowFilters] = useState(transactionsPageState.showFilters || false);
  const [filterLocation, setFilterLocation] = useState(transactionsPageState.filterLocation || '');
  const [filterVendor, setFilterVendor] = useState(transactionsPageState.filterVendor || '');
  const [viewMode, setViewMode] = useState<'detailed' | 'grouped_by_order'>(
    (transactionsPageState as any).viewMode || 'detailed'
  );

  // Detail / Edit / Delete Modal States
  const [selectedTxForView, setSelectedTxForView] = useState<any | null>(null);
  const [selectedTxForEdit, setSelectedTxForEdit] = useState<any | null>(null);
  const [txToDelete, setTxToDelete] = useState<any | null>(null);
  const [groupToDelete, setGroupToDelete] = useState<{ groupId: string; group: any[] } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  const getLinkedPoIdsForTxs = (txList: any[]): string[] => {
    const ids = new Set<string>();
    txList.forEach(tx => {
      if (!tx || !isStockInType(tx.type)) return;
      if (tx.po_id && String(tx.po_id).trim()) {
        ids.add(String(tx.po_id).trim());
        return;
      }
      purchaseOrders.forEach(po => {
        if (
          (tx.transaction_id && (tx.transaction_id === po.po_id || tx.transaction_id.startsWith(po.po_id))) ||
          (tx.batch_id && tx.batch_id === po.po_id) ||
          (tx.note && (tx.note.includes(`[採購單: ${po.po_id}]`) || tx.note.includes(`採購單號: ${po.po_id}`) || tx.note.includes(po.po_id)))
        ) {
          ids.add(po.po_id);
        }
      });
    });
    return Array.from(ids);
  };

  // Edit form states
  const [editQty, setEditQty] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editFloor, setEditFloor] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editSpec, setEditSpec] = useState('');
  const [editCost, setEditCost] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editVendor, setEditVendor] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editOperator, setEditOperator] = useState('');

  useEffect(() => {
    if (selectedTxForEdit) {
      setEditQty(selectedTxForEdit.quantity?.toString() || '');
      setEditLocation(selectedTxForEdit.location || '');
      setEditFloor(selectedTxForEdit.floor || '');
      setEditArea(selectedTxForEdit.area || '');
      setEditSpec(selectedTxForEdit.specification || '');
      setEditCost(selectedTxForEdit.cost_price !== undefined && selectedTxForEdit.cost_price !== null ? selectedTxForEdit.cost_price.toString() : '');
      setEditPrice(selectedTxForEdit.price !== undefined && selectedTxForEdit.price !== null ? selectedTxForEdit.price.toString() : '');
      setEditVendor(selectedTxForEdit.vendor_id || '');
      setEditDate(selectedTxForEdit.date || '');
      setEditNote(selectedTxForEdit.note || '');
      setEditOperator(selectedTxForEdit.operator || '');
    }
  }, [selectedTxForEdit]);

  useEffect(() => {
    const pid = searchParams.get('pid');
    if (pid) {
      setSearchTerm(pid);
    }
  }, [searchParams]);

  useEffect(() => {
    setTransactionsPageState({
      filterType,
      filterPlatform,
      searchTerm,
      startDate,
      endDate,
      filterLocation,
      filterVendor,
      showFilters,
      viewMode
    });
  }, [filterType, filterPlatform, searchTerm, startDate, endDate, filterLocation, filterVendor, showFilters, viewMode, setTransactionsPageState]);
  
  useEffect(() => {
    if (gasApiUrl && !storeIsLoading) {
      fetchRemoteData();
    }
  }, [gasApiUrl]);

  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 30;

  useEffect(() => {
    setCurrentPage(1);
  }, [filterType, filterPlatform, searchTerm, startDate, endDate, filterLocation, filterVendor, viewMode]);

  const productMap = useMemo(() => new Map(products.map(p => [p.product_id, p])), [products]);
  const vendorMap = useMemo(() => new Map(vendors.map(v => [v.vendor_id, v.vendor_name])), [vendors]);

  const locations = useMemo(() => Array.from(new Set(transactions.map(t => t.location).filter(Boolean))), [transactions]);

  const platforms = useMemo(() => {
    const set = new Set<string>();
    transactions.forEach(t => {
      if (t.platform && String(t.platform).trim()) {
        set.add(String(t.platform).trim());
      } else if (t.type && t.type.startsWith('stock_out ') && t.type !== 'stock_out') {
        set.add(t.type.replace(/^stock_out\s*/, '').trim());
      } else if (t.note) {
        const match = t.note.match(/平台:\s*([^\s|]+)/);
        if (match) set.add(match[1].trim());
      }
    });
    return Array.from(set).filter(Boolean);
  }, [transactions]);

  const customTypes = useMemo(() => {
    const set = new Set(transactions.map(t => t.type).filter(Boolean));
    return Array.from(set).filter(t => t !== 'stock_in' && t !== 'stock_out' && t !== 'adjust');
  }, [transactions]);

  const getTxPlatform = (t: any) => {
    if (t.platform && String(t.platform).trim()) {
      return String(t.platform).trim();
    }
    if (t.type && t.type.startsWith('stock_out ')) {
      return t.type.replace(/^stock_out\s*/, '');
    }
    if (t.type && t.type !== 'stock_in' && t.type !== 'stock_out' && t.type !== 'adjust') {
      return t.type;
    }
    if (t.note) {
      const match = t.note.match(/平台:\s*([^\s|]+)/);
      if (match) return match[1];
    }
    return '';
  };

  const getTypeLabel = (type: string) => {
    if (type === 'stock_in') return '進貨';
    if (type === 'stock_out') return '一般出貨';
    if (type === 'adjust') return '盤點調整';
    if (type && type.startsWith('stock_out ')) {
      return `${type.replace(/^stock_out\s*/, '')}出貨`;
    }
    return type;
  };

  const getTxProductName = (t: any) => {
    if (t.product_name && String(t.product_name).trim()) return String(t.product_name).trim();
    const p = productMap.get(t.product_id);
    if (p && p.name) return p.name;
    return t.product_id ? t.product_id : '非系統商品/未命名';
  };

  const getProductCostPrice = (pid: string) => {
    const p = productMap.get(pid);
    return p ? p.cost_price : 0;
  };

  const getProductSpecification = (pid: string) => {
    const p = productMap.get(pid);
    return p ? p.specification : '';
  };

  const getVendorName = (vid?: string) => {
    if (!vid) return '';
    return vendorMap.get(vid) || vid;
  };

  const isForcedTx = (t: any) => {
    if (t.note && (t.note.includes('強行出貨') || t.note.includes('[強行出貨]'))) return true;
    if (!t.product_id) return true;
    if (products.length > 0 && !products.some(p => p.product_id === t.product_id)) return true;
    return false;
  };

  // Filter Transactions with 100% strict date-range and multi-attribute safety
  const filteredTransactions = useMemo(() => {
    return transactions.filter(t => {
      // Type Filter
      if (filterType && t.type !== filterType) return false;

      // Platform Filter
      if (filterPlatform) {
        const p = getTxPlatform(t);
        if (!p || p.toLowerCase() !== filterPlatform.toLowerCase()) return false;
      }

      // Strict Date Range Filter (YYYY-MM-DD comparison)
      if (startDate || endDate) {
        const txYMD = normalizeDateToYMD(t.date);
        // Exclude records that have no valid date format when a date filter is active
        if (!txYMD) return false;

        if (startDate && txYMD < startDate) return false;
        if (endDate && txYMD > endDate) return false;
      }

      // Universal Multi-Field Search
      if (searchTerm) {
        const s = searchTerm.toLowerCase().trim();
        const product = productMap.get(t.product_id);
        const productName = (t.product_name || product?.name || '').toLowerCase();
        const onlineOrderId = String(t.online_order_id || '').toLowerCase();
        const poId = String(t.po_id || '').toLowerCase();
        const platformStr = getTxPlatform(t).toLowerCase();
        const typeStr = (getTypeLabel(t.type) + ' ' + String(t.type || '')).toLowerCase();
        const pid = String(t.product_id || '').toLowerCase();
        const op = String(t.operator || '').toLowerCase();
        const note = String(t.note || '').toLowerCase();
        const txid = String(t.transaction_id || '').toLowerCase();
        const batchId = String(t.batch_id || t.batch_tx_id || '').toLowerCase();
        const spec = String(t.specification || product?.specification || '').toLowerCase();
        const loc = `${t.location || ''} ${t.floor || ''} ${t.area || ''}`.toLowerCase();
        const vendor = (vendorMap.get(t.vendor_id) || t.vendor_id || '').toLowerCase();
        const invoiceNum = String((t as any).invoice_number || '').toLowerCase();

        const matched = productName.includes(s) ||
          pid.includes(s) ||
          onlineOrderId.includes(s) ||
          poId.includes(s) ||
          platformStr.includes(s) ||
          typeStr.includes(s) ||
          op.includes(s) ||
          note.includes(s) ||
          invoiceNum.includes(s) ||
          txid.includes(s) ||
          batchId.includes(s) ||
          spec.includes(s) ||
          loc.includes(s) ||
          vendor.includes(s);

        if (!matched) return false;
      }

      // Location Filter
      if (filterLocation && t.location !== filterLocation) return false;

      // Vendor Filter
      if (filterVendor && t.vendor_id !== filterVendor) return false;

      return true;
    }).sort((a, b) => getTxTimestamp(b.date) - getTxTimestamp(a.date));
  }, [transactions, filterType, filterPlatform, startDate, endDate, searchTerm, filterLocation, filterVendor, productMap, vendorMap]);

  // Helper to extract grouping key for order/batch bundling
  const getTxGroupKey = (t: any): string => {
    // 1. Explicit online_order_id
    if (t.online_order_id && String(t.online_order_id).trim()) {
      return `ORDER_${String(t.online_order_id).trim()}`;
    }
    // 2. Explicit batch_id or batch_tx_id
    if (t.batch_id && String(t.batch_id).trim()) {
      return `BATCH_${String(t.batch_id).trim()}`;
    }
    if (t.batch_tx_id && String(t.batch_tx_id).trim()) {
      return `BATCH_${String(t.batch_tx_id).trim()}`;
    }
    // 3. Structured Note Matching (order number / batch number / invoice number)
    if (t.note) {
      const noteStr = String(t.note);
      const invMatch = noteStr.match(/單據號\s*[:：]\s*([^\s|/]+)/) || 
                       noteStr.match(/\[(?:發票|單據|進貨單)\s*[:：]?\s*([^\]]+)\]/);
      if (invMatch && invMatch[1].trim()) {
        return `INV_${invMatch[1].trim()}_${normalizeDateToYMD(t.date)}`;
      }
      const orderMatch = noteStr.match(/訂單(?:號|編號)?\s*[:：]\s*([^\s|]+)/) || 
                         noteStr.match(/\[(?:訂單|網路訂單)\s*[:：]?\s*([^\]]+)\]/);
      if (orderMatch && orderMatch[1].trim()) {
        return `ORDER_${orderMatch[1].trim()}`;
      }
      const batchMatch = noteStr.match(/\[(?:批次出貨|批次進貨|批次)\s*[:：]?\s*([^\]]+)\]/) || 
                         noteStr.match(/批次(?:號|編號)?\s*[:：]\s*([^\s|]+)/);
      if (batchMatch && batchMatch[1].trim()) {
        return `BATCH_${batchMatch[1].trim()}`;
      }
    }
    // 4. PO ID with date
    if (t.po_id && String(t.po_id).trim()) {
      return `PO_${String(t.po_id).trim()}_${normalizeDateToYMD(t.date)}`;
    }
    // 5. Transaction ID Prefix or Exact Matching
    const txid = String(t.transaction_id || '').trim();
    if (txid) {
      if (txid.startsWith('TX_ORD_')) {
        const match = txid.match(/^TX_ORD_([^_]+)/);
        if (match) return `ORDER_${match[1]}`;
      }
      if (txid.startsWith('TX_IN_') || txid.startsWith('TX_BATCH_') || txid.startsWith('TX_BATCHIN_')) {
        return `BATCH_${txid}`;
      }
      // If transaction_id contains timestamp root like TX_1787543146515 or TX_1787543146515_0
      const tsMatch = txid.match(/^(TX_\d{10,})/);
      if (tsMatch) {
        return `TXID_${tsMatch[1]}`;
      }
      // If transaction_id is in format TX_xxx_yyy or TX_xxx-yyy
      const baseMatch = txid.match(/^([A-Za-z0-9_-]+?)[_\-#](?:\d+|[a-z0-9]{2,8})$/i);
      if (baseMatch) {
        return `TXID_${baseMatch[1]}`;
      }
      // Direct transaction_id
      return `TXID_${txid}`;
    }

    return '';
  };

  // Robust Presentation Grouping (Zero-guesswork, NO fuzzy accidental merging)
  const groupedTransactions = useMemo(() => {
    if (viewMode === 'detailed') {
      // Detailed View: Every single transaction is strictly an independent record!
      return filteredTransactions.map(t => [t]);
    }

    // Grouped by Online Order / Batch View: Combine items that share order ID, batch ID, or transaction ID
    const result: (typeof filteredTransactions)[] = [];
    const groupMap = new Map<string, typeof filteredTransactions>();

    filteredTransactions.forEach(t => {
      const groupKey = getTxGroupKey(t);

      if (groupKey) {
        const existing = groupMap.get(groupKey);
        if (existing) {
          existing.push(t);
        } else {
          const newGroup = [t];
          groupMap.set(groupKey, newGroup);
          result.push(newGroup);
        }
      } else {
        // Individual records without any group identifier are kept independent!
        result.push([t]);
      }
    });

    return result;
  }, [filteredTransactions, viewMode]);

  // Statistics Summary
  const summaryStats = useMemo(() => {
    let totalInQty = 0;
    let totalOutQty = 0;
    let totalInCost = 0;
    let totalOutAmount = 0;

    filteredTransactions.forEach(t => {
      const qty = Number(t.quantity) || 0;
      if (isStockInType(t.type)) {
        totalInQty += qty;
        const hasTotalCost = Number(t.cost_price) > 0 && Number(t.price) > 0 && Math.abs(Number(t.cost_price) - Number(t.price) * qty) < 0.01;
        totalInCost += hasTotalCost ? Number(t.cost_price) : ((Number(t.cost_price) || getProductCostPrice(t.product_id) || 0) * qty);
      } else if (isStockOutType(t.type)) {
        totalOutQty += qty;
        if (t.online_order_id || (t.type && t.type.startsWith('stock_out ') && t.type !== 'stock_out')) {
          totalOutAmount += (Number(t.price) || (Number(t.cost_price) || (getProductCostPrice(t.product_id) * qty)));
        } else {
          const hasTotalCost = Number(t.cost_price) > 0 && Number(t.price) > 0 && Math.abs(Number(t.cost_price) - Number(t.price) * qty) < 0.01;
          const val = Number(t.price) || Number(t.cost_price) || getProductCostPrice(t.product_id) || 0;
          totalOutAmount += hasTotalCost ? Number(t.cost_price) : (val * qty);
        }
      }
    });

    return { totalInQty, totalOutQty, totalInCost, totalOutAmount };
  }, [filteredTransactions, productMap]);

  const totalPages = Math.ceil(groupedTransactions.length / PAGE_SIZE) || 1;
  const paginatedGroupedTransactions = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return groupedTransactions.slice(start, start + PAGE_SIZE);
  }, [groupedTransactions, currentPage]);

  const getIcon = (type: string) => {
    if (isStockInType(type)) return <ArrowDownToLine className="w-5 h-5 text-[var(--color-accent-blue)]" />;
    if (isAdjustType(type)) return <RefreshCcw className="w-5 h-5 text-[var(--color-accent-orange)]" />;
    return <ArrowUpFromLine className="w-5 h-5 text-[#f87171]" />;
  };

  // Export to Excel / CSV
  const handleExportCSV = () => {
    if (filteredTransactions.length === 0) {
      useStore.getState().showToast('⚠️ 目前篩選條件下無任何紀錄可供匯出');
      return;
    }

    const headers = [
      '異動編號',
      '網路訂單編號',
      '出貨平台',
      '異動類型',
      '商品編號(PID)',
      '商品名稱',
      '規格說明',
      '異動數量',
      '進價/成本',
      '售價/金額',
      '供應商',
      '存儲位置(地點-樓層-區域)',
      '異動時間',
      '經辦人員',
      '強行出貨註記',
      '備註說明'
    ];

    const rows = filteredTransactions.map(t => {
      const pName = getTxProductName(t);
      const loc = `${t.location || ''}-${t.floor || ''}-${t.area || ''}`.replace(/^-|-$/g, '');
      const vendorName = getVendorName(t.vendor_id);
      const cost = t.cost_price || getProductCostPrice(t.product_id) || 0;
      const price = t.price || 0;
      const plat = getTxPlatform(t);
      const typeLbl = getTypeLabel(t.type);
      const forced = isForcedTx(t) ? '是' : '否';

      const formattedQty = isAdjustType(t.type)
        ? formatAdjustQuantity(t).display 
        : isStockInType(t.type)
          ? `+${t.quantity}` 
          : `-${t.quantity}`;

      const safeCsvText = (val: unknown, allowSignedNumber = false) => {
        const s = String(val ?? '');
        const isFormulaRisk = /^[=+\-@\t\r]/.test(s) && !(allowSignedNumber && /^[+-]\d+(?:\.\d+)?$/.test(s));
        const neutralized = isFormulaRisk ? `'${s}` : s;
        return `"${neutralized.replace(/"/g, '""')}"`;
      };

      return [
        safeCsvText(t.transaction_id || ''),
        safeCsvText(t.online_order_id || ''),
        safeCsvText(plat || ''),
        safeCsvText(typeLbl || ''),
        safeCsvText(t.product_id || ''),
        safeCsvText(pName || ''),
        safeCsvText(t.specification || ''),
        safeCsvText(formattedQty, true),
        cost,
        price,
        safeCsvText(vendorName || ''),
        safeCsvText(loc || ''),
        safeCsvText(formatTxDate(t.date)),
        safeCsvText(t.operator || ''),
        safeCsvText(forced),
        safeCsvText(t.note || '')
      ].join(',');
    });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `進出貨紀錄_${format(new Date(), 'yyyyMMdd_HHmmss')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    useStore.getState().showToast(`✅ 已成功匯出 ${filteredTransactions.length} 筆進出貨紀錄！`);
  };

  return (
    <div className="h-full flex flex-col">
      {/* Top Header */}
      <div className="ds-panel border-x-0 border-t-0 px-4 md:px-6 pt-4 md:pt-5 pb-4 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto space-y-3">
          <div className="flex flex-wrap justify-between items-center gap-2.5">
            <div className="flex items-center gap-2.5">
              <Link
                to="/manage"
                className="ds-icon-btn ds-panel-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                title="返回進出貨管理"
              >
                <ArrowLeft className="w-4 h-4 md:w-5 md:h-5" />
              </Link>
              <div className="flex items-center gap-2">
                <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                  進出貨紀錄
                </h1>
                <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25 tabular-nums">
                  {filteredTransactions.length} 筆
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* View Mode Toggle */}
              <div className="ds-panel-elevated rounded-xl p-0.5 flex items-center">
                <button
                  onClick={() => setViewMode('detailed')}
                  className={`min-h-[38px] md:min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    viewMode === 'detailed'
                      ? 'bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950 shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="每一筆進出貨獨立顯示（絕不合併）"
                >
                  <List className="w-3.5 h-3.5" />
                  <span>逐筆明細</span>
                </button>
                <button
                  onClick={() => setViewMode('grouped_by_order')}
                  className={`min-h-[38px] md:min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                    viewMode === 'grouped_by_order'
                      ? 'bg-purple-600 text-white dark:bg-purple-500 shadow-sm'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                  title="僅將相同網路訂單號之品項整合展示"
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>依訂單分組</span>
                </button>
              </div>

              {gasApiUrl && (
                <button
                  onClick={async () => {
                    setIsRefreshing(true);
                    await refreshTransactions();
                    setIsRefreshing(false);
                  }}
                  disabled={storeIsLoading || isRefreshing}
                  className="ds-btn bg-sky-500/12 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-500/25"
                  title="僅從雲端試算表重新整理交易紀錄（極速刷新）"
                >
                  <RefreshCcw className={`w-3.5 h-3.5 ${(storeIsLoading || isRefreshing) ? 'animate-spin' : ''}`} />
                  <span className="hidden sm:inline">{isRefreshing ? '整理中...' : '重新整理'}</span>
                </button>
              )}

              <button
                onClick={handleExportCSV}
                className="ds-btn bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
                title="匯出篩選結果為 Excel CSV"
              >
                <Download className="w-4 h-4" />
                <span className="hidden sm:inline">匯出 CSV</span>
              </button>

              <button
                onClick={() => setShowFilters(!showFilters)}
                className={`ds-btn ${
                  showFilters ? 'ds-btn-primary' : 'ds-btn-secondary'
                }`}
              >
                {showFilters ? <X className="w-4 h-4" /> : <Filter className="w-4 h-4" />}
                <span className="hidden sm:inline">{showFilters ? '收合篩選' : '篩選器'}</span>
              </button>
            </div>
          </div>

          {/* Universal Search Bar */}
          <div className="space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                placeholder="搜尋商品名稱、PID、訂單號、平台、規格、人員、地點或備註..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="ds-input pl-10 pr-16"
              />
              {searchTerm ? (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute inset-y-0 right-10 pr-1.5 flex items-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  aria-label="清除搜尋"
                >
                  <X className="w-4 h-4" />
                </button>
              ) : null}
              <Link to="/scan?returnTo=/transactions" className="absolute inset-y-0 right-0 pr-3 flex items-center" title="條碼掃描查找">
                <ScanBarcode className="h-5 w-5 text-sky-600 dark:text-sky-400 hover:scale-105 transition-transform" />
              </Link>
            </div>

            {/* Active Date Tag Indicator if applied */}
            {(startDate || endDate) && (
              <div className="flex items-center gap-2 bg-sky-500/10 border border-sky-500/25 rounded-xl px-3 py-2 text-xs text-sky-800 dark:text-sky-200">
                <Calendar className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span className="font-bold">日期區間:</span>
                <span className="font-mono text-sky-700 dark:text-sky-300 tabular-nums">
                  {startDate || '不限'} ~ {endDate || '不限'}
                </span>
                <button
                  onClick={() => { setStartDate(''); setEndDate(''); }}
                  className="ml-auto px-2 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] rounded-md hover:bg-[var(--bg-surface-hover)] cursor-pointer flex items-center gap-1 text-[11px] font-semibold"
                  title="清除日期範圍"
                >
                  <X className="w-3 h-3" />
                  <span>清除日期限制</span>
                </button>
              </div>
            )}

            {/* Quick Stats Summary Banner */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-0.5">
              <div className="ds-panel-elevated rounded-xl p-2.5 flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <span className="text-[11px] text-[var(--text-muted)] font-semibold block">總進貨量</span>
                  <span className="text-sm sm:text-base font-black text-sky-600 dark:text-sky-400 font-mono tabular-nums break-all block">
                    +{summaryStats.totalInQty} <span className="text-[11px] font-normal text-[var(--text-muted)]">件</span>
                  </span>
                </div>
                <ArrowDownToLine className="w-4 h-4 text-sky-600/60 dark:text-sky-400/60 shrink-0" />
              </div>

              <div className="ds-panel-elevated rounded-xl p-2.5 flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <span className="text-[11px] text-[var(--text-muted)] font-semibold block">總出貨量</span>
                  <span className="text-sm sm:text-base font-black text-rose-600 dark:text-rose-400 font-mono tabular-nums break-all block">
                    -{summaryStats.totalOutQty} <span className="text-[11px] font-normal text-[var(--text-muted)]">件</span>
                  </span>
                </div>
                <ArrowUpFromLine className="w-4 h-4 text-rose-600/60 dark:text-rose-400/60 shrink-0" />
              </div>

              <div className="ds-panel-elevated rounded-xl p-2.5 flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <span className="text-[11px] text-[var(--text-muted)] font-semibold block">進貨總成本</span>
                  <span className="text-sm sm:text-base font-black text-emerald-600 dark:text-emerald-400 font-mono tabular-nums break-all block">
                    ${summaryStats.totalInCost.toLocaleString()}
                  </span>
                </div>
                <TrendingUp className="w-4 h-4 text-emerald-600/60 dark:text-emerald-400/60 shrink-0" />
              </div>

              <div className="ds-panel-elevated rounded-xl p-2.5 flex items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <span className="text-[11px] text-[var(--text-muted)] font-semibold block">出貨總金額</span>
                  <span className="text-sm sm:text-base font-black text-purple-600 dark:text-purple-400 font-mono tabular-nums break-all block">
                    ${summaryStats.totalOutAmount.toLocaleString()}
                  </span>
                </div>
                <TrendingDown className="w-4 h-4 text-purple-600/60 dark:text-purple-400/60 shrink-0" />
              </div>
            </div>

            {/* Expanded Filter Panel */}
            {showFilters && (
              <div className="space-y-3 pt-3 border-t border-[var(--border-hairline)] animate-in fade-in slide-in-from-top-2">
                {/* Date Quick Filters */}
                <div className="flex items-center gap-1.5 pb-1 overflow-x-auto">
                  <span className="text-[11px] text-[var(--text-muted)] font-semibold shrink-0">日期快選:</span>
                  <button
                    type="button"
                    onClick={() => { setStartDate(''); setEndDate(''); }}
                    className={`min-h-[36px] md:min-h-[28px] px-2.5 py-1 rounded-lg text-xs font-bold transition-all border shrink-0 cursor-pointer ${
                      !startDate && !endDate
                        ? 'bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950 border-transparent'
                        : 'ds-panel-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    全部時間
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const todayStr = format(new Date(), 'yyyy-MM-dd');
                      setStartDate(todayStr);
                      setEndDate(todayStr);
                    }}
                    className={`min-h-[36px] md:min-h-[28px] px-2.5 py-1 rounded-lg text-xs font-bold transition-all border shrink-0 cursor-pointer ${
                      startDate === format(new Date(), 'yyyy-MM-dd') && endDate === format(new Date(), 'yyyy-MM-dd')
                        ? 'bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950 border-transparent'
                        : 'ds-panel-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    今日
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate(format(subDays(new Date(), 7), 'yyyy-MM-dd'));
                      setEndDate(format(new Date(), 'yyyy-MM-dd'));
                    }}
                    className={`min-h-[36px] md:min-h-[28px] px-2.5 py-1 rounded-lg text-xs font-bold transition-all border shrink-0 cursor-pointer ${
                      startDate === format(subDays(new Date(), 7), 'yyyy-MM-dd')
                        ? 'bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950 border-transparent'
                        : 'ds-panel-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    近 7 天
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate(format(subDays(new Date(), 30), 'yyyy-MM-dd'));
                      setEndDate(format(new Date(), 'yyyy-MM-dd'));
                    }}
                    className={`min-h-[36px] md:min-h-[28px] px-2.5 py-1 rounded-lg text-xs font-bold transition-all border shrink-0 cursor-pointer ${
                      startDate === format(subDays(new Date(), 30), 'yyyy-MM-dd')
                        ? 'bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950 border-transparent'
                        : 'ds-panel-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    近 30 天
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStartDate(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
                      setEndDate(format(new Date(), 'yyyy-MM-dd'));
                    }}
                    className={`min-h-[36px] md:min-h-[28px] px-2.5 py-1 rounded-lg text-xs font-bold transition-all border shrink-0 cursor-pointer ${
                      startDate === format(startOfMonth(new Date()), 'yyyy-MM-dd')
                        ? 'bg-sky-600 text-white dark:bg-sky-400 dark:text-slate-950 border-transparent'
                        : 'ds-panel-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    本月
                  </button>
                </div>

                {/* Exact Date Inputs */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] px-1">開始日期 (含)</label>
                    <div className="relative">
                      <Calendar className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                      <input
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        className="ds-input pl-9"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] px-1">結束日期 (含)</label>
                    <div className="relative">
                      <Calendar className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                      <input
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        className="ds-input pl-9"
                      />
                    </div>
                  </div>
                </div>

                {/* Multi-category Dropdowns */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] px-1">類型</label>
                    <select
                      value={filterType}
                      onChange={e => setFilterType(e.target.value)}
                      className="ds-input"
                    >
                      <option value="">所有類型</option>
                      <option value="stock_in">進貨</option>
                      <option value="stock_out">一般出貨</option>
                      <option value="adjust">盤點調整</option>
                      {customTypes.map(ct => (
                        <option key={ct} value={ct}>{ct}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] px-1">出貨平台</label>
                    <select
                      value={filterPlatform}
                      onChange={e => setFilterPlatform(e.target.value)}
                      className="ds-input"
                    >
                      <option value="">所有平台</option>
                      {platforms.map(plat => (
                        <option key={plat} value={plat}>{plat}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] px-1">地點</label>
                    <select
                      value={filterLocation}
                      onChange={e => setFilterLocation(e.target.value)}
                      className="ds-input"
                    >
                      <option value="">所有地點</option>
                      {locations.map(loc => (
                        <option key={loc} value={loc}>{loc}</option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)] px-1">供應商</label>
                    <select
                      value={filterVendor}
                      onChange={e => setFilterVendor(e.target.value)}
                      className="ds-input"
                    >
                      <option value="">所有廠商</option>
                      {vendors.map(v => (
                        <option key={v.vendor_id} value={v.vendor_id}>{v.vendor_name}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main List Container */}
      <div className="flex-1 overflow-y-auto p-4 md:p-6 pb-24 md:pb-8 max-w-7xl w-full mx-auto space-y-3 md:grid md:grid-cols-2 xl:grid-cols-3 md:gap-4 md:space-y-0 md:content-start">
        <div className="flex flex-wrap justify-between items-center gap-2 px-0.5 mb-1 md:col-span-2 xl:col-span-3">
          <p className="text-xs text-[var(--text-secondary)] font-medium">
            {transactions.length > 0 && transactions.length !== filteredTransactions.length ? (
              <span>共找到 {transactions.length} 筆總紀錄，目前篩選條件下顯示 <span className="text-sky-600 dark:text-sky-400 font-bold font-mono tabular-nums">{filteredTransactions.length}</span> 筆</span>
            ) : (
              <>系統共載入 <span className="text-sky-600 dark:text-sky-400 font-bold font-mono tabular-nums">{transactions.length}</span> 筆紀錄</>
            )}
          </p>
          {(filterType || filterPlatform || searchTerm || filterLocation || filterVendor || startDate || endDate) && (
            <button
              onClick={() => {
                setFilterType('');
                setFilterPlatform('');
                setSearchTerm('');
                setFilterLocation('');
                setFilterVendor('');
                setStartDate('');
                setEndDate('');
              }}
              className="text-xs text-sky-700 dark:text-sky-300 font-bold flex items-center gap-1 hover:underline cursor-pointer bg-sky-500/12 px-2.5 py-1 rounded-md border border-sky-500/25"
            >
              <X className="w-3.5 h-3.5" />
              清除所有篩選
            </button>
          )}
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-[var(--text-secondary)] py-16 md:col-span-2 xl:col-span-3 ds-panel rounded-2xl">
            <RefreshCcw className="w-12 h-12 mb-3 opacity-45 text-sky-600 dark:text-sky-400" />
            <p className="text-sm font-bold text-[var(--text-primary)]">
              {transactions.length > 0 ? '目前的篩選條件下找不到相符的紀錄' : '尚無進出貨操作紀錄'}
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">您可以調整上方日期、類型或關鍵字篩選條件。</p>
            {transactions.length === 0 && (
              <button
                onClick={() => useStore.getState().fetchRemoteData()}
                className="mt-4 ds-btn bg-sky-500/12 hover:bg-sky-500/20 border border-sky-500/30 text-sky-700 dark:text-sky-300"
              >
                立即從雲端試算表讀取
              </button>
            )}
          </div>
        ) : (
          paginatedGroupedTransactions.map((group, idx) => {
            if (group.length === 1) {
              const t = group[0];
              return (
                <div key={t.id || t.transaction_id || `tx-${idx}`} className="ds-panel rounded-2xl p-4 transition-colors hover:border-[var(--border-strong)]">
                  <div className="flex items-start mb-2 gap-3">
                    <div className="mt-0.5 w-10 h-10 shrink-0 rounded-xl ds-panel-elevated flex items-center justify-center">
                      {getIcon(t.type)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between items-start gap-2">
                        <h3 className="font-bold text-[var(--text-primary)] text-base break-words flex-1 min-w-0 leading-tight">
                          {getTxProductName(t)}
                        </h3>
                        <div className="text-right shrink-0">
                          <span className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums block">
                            {formatTxDate(t.date)}
                          </span>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border inline-block mt-0.5 ${
                            isStockInType(t.type)
                              ? 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25'
                              : isAdjustType(t.type)
                                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25'
                                : 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25'
                          }`}>
                            {getTypeLabel(t.type)}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                        {isForcedTx(t) && (
                          <span className="bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30 px-1.5 py-0.5 rounded-md text-[10px] font-bold flex items-center gap-1">
                            ⚡ 強行出貨
                          </span>
                        )}
                        {getTxPlatform(t) && (
                          <span className="bg-purple-500/12 text-purple-700 dark:text-purple-300 border border-purple-500/25 px-1.5 py-0.5 rounded-md text-[10px] font-bold">
                            平台: {getTxPlatform(t)}
                          </span>
                        )}
                        {t.online_order_id && (
                          <span
                            onClick={() => setSearchTerm(t.online_order_id)}
                            className="bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25 px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono hover:bg-sky-500/20 cursor-pointer transition-colors"
                            title="點擊篩選此訂單的所有品項"
                          >
                            訂單: #{t.online_order_id}
                          </span>
                        )}
                        {t.po_id && (
                          <span
                            onClick={() => setSearchTerm(t.po_id)}
                            className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono hover:bg-emerald-500/20 cursor-pointer transition-colors"
                            title="點擊篩選此採購單的所有進貨明細"
                          >
                            採購單: #{t.po_id}
                          </span>
                        )}
                        <span className="text-[11px] text-[var(--text-secondary)] font-mono ds-panel-elevated px-1.5 py-0.5 rounded-md">
                          PID: {t.product_id || '(非系統商品)'}
                        </span>
                        {(t.specification || getProductSpecification(t.product_id)) && (
                          <span className="ds-panel-elevated px-1.5 py-0.5 rounded-md text-[10px] text-[var(--text-secondary)]">
                            規格: {t.specification || getProductSpecification(t.product_id)}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 mt-3 pt-3 border-t border-[var(--border-hairline)] text-sm">
                    <div>
                      <p className="text-[11px] text-[var(--text-muted)] font-semibold">異動數量</p>
                      {isAdjustType(t.type) ? (
                        <div className="flex items-center gap-1 flex-wrap">
                          <p className="font-mono tabular-nums font-black text-base text-amber-600 dark:text-amber-400">
                            {formatAdjustQuantity(t).display}
                          </p>
                          <span className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-500/10 px-1.5 py-0.5 rounded-md border border-amber-500/25 font-sans font-normal">
                            (變化量=最終)
                          </span>
                        </div>
                      ) : (
                        <p className={`font-mono tabular-nums font-black text-base ${isStockInType(t.type) ? 'text-sky-600 dark:text-sky-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {isStockInType(t.type) ? `+${t.quantity}` : `-${t.quantity}`}
                        </p>
                      )}
                    </div>
                    <div>
                      <p className="text-[11px] text-[var(--text-muted)] font-semibold">
                        {t.online_order_id || (t.type && t.type.startsWith('stock_out ') && t.type !== 'stock_out') ? '訂單總售價' : isStockOutType(t.type) ? '出貨金額' : '進價金額'}
                      </p>
                      <p className="font-mono tabular-nums font-black text-base text-emerald-600 dark:text-emerald-400">
                        ${t.online_order_id ? (Number(t.price) || 0) : (Number(t.cost_price) || Number(t.price) || getProductCostPrice(t.product_id) || 0)}
                      </p>
                      {t.online_order_id && Number(t.cost_price) > 0 && (
                        <p className="text-[10px] text-[var(--text-muted)] font-mono tabular-nums mt-0.5">
                          總進價: ${Number(t.cost_price).toLocaleString()}
                        </p>
                      )}
                    </div>
                    {isStockInType(t.type) && t.vendor_id && (
                      <div className="col-span-2">
                        <p className="text-[11px] text-[var(--text-muted)] font-semibold">供應商</p>
                        <p className="font-medium text-[var(--text-primary)] text-xs">{getVendorName(t.vendor_id)}</p>
                      </div>
                    )}
                    {t.note && (
                      <div className="col-span-2">
                        <p className="text-[11px] text-[var(--text-muted)] font-semibold">備註</p>
                        <p className="font-medium text-[var(--text-primary)] text-xs ds-panel-elevated p-2 rounded-lg mt-0.5 whitespace-pre-wrap">{t.note}</p>
                      </div>
                    )}
                    <div className="col-span-2 flex flex-wrap items-center gap-1.5 text-xs pt-1">
                      <span className="ds-panel-elevated px-2 py-0.5 rounded-md text-[var(--text-secondary)]">{t.location || '倉庫'}</span>
                      <span className="ds-panel-elevated px-2 py-0.5 rounded-md text-[var(--text-secondary)]">{t.floor || '1F'}</span>
                      <span className="ds-panel-elevated px-2 py-0.5 rounded-md text-[var(--text-secondary)]">{t.area || 'A區'}</span>
                      <span className="ds-panel-elevated px-2 py-0.5 rounded-md text-[var(--text-muted)] ml-auto">
                        經辦: {t.operator || 'staff'}
                      </span>
                    </div>

                    <div className="col-span-2 flex justify-end gap-1.5 mt-2 pt-2.5 border-t border-[var(--border-hairline)]">
                      <button
                        onClick={() => setSelectedTxForView(t)}
                        className="ds-btn ds-btn-secondary min-h-[36px] md:min-h-[30px] md:h-[30px] px-2.5 text-xs"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>詳情</span>
                      </button>
                      <button
                        onClick={() => setSelectedTxForEdit(t)}
                        className="ds-btn min-h-[36px] md:min-h-[30px] md:h-[30px] px-2.5 text-xs bg-sky-500/12 hover:bg-sky-500/20 border border-sky-500/25 text-sky-700 dark:text-sky-300"
                      >
                        <Edit className="w-3.5 h-3.5" />
                        <span>編輯</span>
                      </button>
                      <button
                        onClick={() => setTxToDelete(t)}
                        className="ds-btn min-h-[36px] md:min-h-[30px] md:h-[30px] px-2.5 text-xs bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/25 text-rose-700 dark:text-rose-300"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>刪除</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            }

            // Batched Transaction Group (When multiple items share an order ID, batch ID, or transaction ID)
            const first = group[0];
            const isStockIn = group.every(t => isStockInType(t.type));
            const isOnlineOrder = !!(first.online_order_id && String(first.online_order_id).trim());
            const rawTxId = String(first.transaction_id || '').trim();
            const cleanBatchId = first.batch_id || first.batch_tx_id || (rawTxId.startsWith('TX_') ? rawTxId.replace(/_\d+$/, '') : rawTxId);

            // Extract invoice number from note if any
            const invMatch = first.note ? (first.note.match(/單據號\s*[:：]\s*([^\s|/]+)/) || first.note.match(/\[(?:發票|單據|進貨單)\s*[:：]?\s*([^\]]+)\]/)) : null;
            const invNumber = invMatch ? invMatch[1].trim() : '';

            const titleText = isOnlineOrder
              ? `🌐 網路訂單 #${first.online_order_id}`
              : isStockIn
                ? (invNumber ? `📥 單據批次進貨 #${invNumber}` : (first.po_id ? `📥 採購進貨入庫 #${first.po_id}` : (cleanBatchId ? `📥 批次進貨入庫 #${cleanBatchId}` : '📥 批次進貨入庫群組')))
                : cleanBatchId
                  ? `📦 批次出貨 #${cleanBatchId}`
                  : '📦 多品項出貨群組';

            const totalQuantity = group.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
            const totalAmount = group.reduce((sum, item) => {
              if (item.online_order_id || (item.type && item.type.startsWith('stock_out ') && item.type !== 'stock_out')) {
                return sum + (Number(item.price) || 0);
              }
              const hasTotalCost = Number(item.cost_price) > 0 && Number(item.price) > 0 && Math.abs(Number(item.cost_price) - Number(item.price) * Number(item.quantity)) < 0.01;
              const price = Number(item.price) || Number(item.cost_price) || getProductCostPrice(item.product_id) || 0;
              return sum + (hasTotalCost ? Number(item.cost_price) : (price * (Number(item.quantity) || 0)));
            }, 0);

            return (
              <div key={first.online_order_id || cleanBatchId || first.transaction_id || `tx-group-${idx}`} className="ds-panel rounded-2xl p-4 transition-colors hover:border-[var(--border-strong)]">
                <div className="flex items-start mb-2 gap-3">
                  <div className={`mt-0.5 w-10 h-10 shrink-0 rounded-xl border flex items-center justify-center ${
                    isStockIn
                      ? 'bg-sky-500/12 border-sky-500/25 text-sky-600 dark:text-sky-400'
                      : 'bg-purple-500/12 border-purple-500/25 text-purple-600 dark:text-purple-400'
                  }`}>
                    {isStockIn ? <ArrowDownToLine className="w-5 h-5" /> : <Layers className="w-5 h-5" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex justify-between items-start gap-2">
                      <div className="flex-1 min-w-0">
                        <h3 className="font-bold text-[var(--text-primary)] text-base break-words flex items-center gap-2">
                          {titleText}
                        </h3>
                        {first.note && (
                          <p className="text-xs text-sky-700 dark:text-sky-300 font-medium mt-1.5 break-words ds-panel-elevated p-2 rounded-lg">
                            {first.note}
                          </p>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-[11px] text-[var(--text-muted)] font-mono tabular-nums block">
                          {formatTxDate(first.date)}
                        </span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md border inline-block mt-0.5 ${
                          isStockIn
                            ? 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25'
                            : 'bg-purple-500/12 text-purple-700 dark:text-purple-300 border-purple-500/25'
                        }`}>
                          {isStockIn ? '進貨' : '出貨'} {group.length} 款商品
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2 border-t border-[var(--border-hairline)]">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <p className={`text-xs font-mono tabular-nums font-bold ${isStockIn ? 'text-sky-600 dark:text-sky-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {isStockIn ? '總進貨件數: +' : '總出貨件數: -'}{totalQuantity} 件
                        </p>
                        <p className="text-xs text-emerald-600 dark:text-emerald-400 font-mono tabular-nums font-bold">
                          {isStockIn ? '進貨總金額: $' : '出貨總金額: $'}{totalAmount.toLocaleString()}
                        </p>
                      </div>
                      {group.length > 1 && (
                        <button
                          onClick={() => setGroupToDelete({ groupId: first.online_order_id || cleanBatchId || first.transaction_id, group })}
                          className="ds-btn min-h-[34px] md:min-h-[28px] md:h-[28px] px-2.5 bg-rose-500/12 hover:bg-rose-500/20 border border-rose-500/25 text-[11px] font-bold text-rose-700 dark:text-rose-300 ml-auto"
                          title={isStockIn ? "刪除整批進貨紀錄" : "刪除整張訂單紀錄"}
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>{isStockIn ? "刪除整批進貨紀錄" : "刪除整張訂單紀錄"}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mt-3 pt-3 border-t border-[var(--border-hairline)] text-sm space-y-2">
                  <div className="flex flex-col gap-2 text-xs ds-panel-elevated rounded-xl p-2.5">
                    {group.map((t, i) => {
                      const costVal = t.price || t.cost_price || getProductCostPrice(t.product_id) || 0;
                      return (
                        <div key={t.id || t.transaction_id || i} className="flex flex-col border-b border-[var(--border-hairline)] pb-2.5 mb-1 last:border-0 last:mb-0 last:pb-0">
                          <div className="flex justify-between items-start gap-2">
                            <div className="min-w-0 flex-1">
                              <span className="block break-words leading-snug text-[var(--text-primary)] font-bold text-sm">
                                {getTxProductName(t)}
                              </span>
                              <div className="flex flex-wrap items-center gap-1 mt-1 text-[10px] text-[var(--text-secondary)]">
                                {isForcedTx(t) && (
                                  <span className="bg-rose-500/12 text-rose-700 dark:text-rose-300 px-1.5 py-0.5 rounded-md font-bold border border-rose-500/25">
                                    ⚡ 強行出貨
                                  </span>
                                )}
                                {getTxPlatform(t) && (
                                  <span className="bg-purple-500/12 text-purple-700 dark:text-purple-300 px-1.5 py-0.5 rounded-md font-bold border border-purple-500/25">
                                    平台: {getTxPlatform(t)}
                                  </span>
                                )}
                                {t.online_order_id && (
                                  <span
                                    onClick={() => setSearchTerm(t.online_order_id)}
                                    className="bg-sky-500/12 text-sky-700 dark:text-sky-300 border border-sky-500/25 px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono hover:bg-sky-500/20 cursor-pointer transition-colors"
                                  >
                                    訂單: #{t.online_order_id}
                                  </span>
                                )}
                                {t.po_id && (
                                  <span
                                    onClick={() => setSearchTerm(t.po_id)}
                                    className="bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 px-1.5 py-0.5 rounded-md text-[10px] font-bold font-mono hover:bg-emerald-500/20 cursor-pointer transition-colors"
                                  >
                                    採購單: #{t.po_id}
                                  </span>
                                )}
                                <span className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-1.5 py-0.5 rounded-md font-mono">
                                  PID: {t.product_id || '(非系統商品)'}
                                </span>
                                <span className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-1.5 py-0.5 rounded-md font-mono tabular-nums">
                                  金額: <span className="text-emerald-600 dark:text-emerald-400 font-bold">${costVal}</span>
                                </span>
                                {t.specification && (
                                  <span className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] px-1.5 py-0.5 rounded-md max-w-[120px] truncate" title={t.specification}>
                                    規格: {t.specification}
                                  </span>
                                )}
                              </div>
                            </div>
                            <span className={`font-mono tabular-nums font-black shrink-0 text-base ${
                              isAdjustType(t.type)
                                ? 'text-amber-600 dark:text-amber-400'
                                : isStockInType(t.type)
                                  ? 'text-sky-600 dark:text-sky-400'
                                  : 'text-rose-600 dark:text-rose-400'
                            }`}>
                              {isAdjustType(t.type) ? formatAdjustQuantity(t).display : (isStockInType(t.type) ? `+${t.quantity}` : `-${t.quantity}`)}
                            </span>
                          </div>
                          <div className="flex justify-end gap-1.5 mt-2">
                            <button
                              onClick={() => setSelectedTxForView(t)}
                              className="ds-icon-btn min-h-[36px] min-w-[36px] md:min-h-[28px] md:min-w-[28px] md:h-[28px] md:w-[28px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]"
                              title="詳情"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setSelectedTxForEdit(t)}
                              className="ds-icon-btn min-h-[36px] min-w-[36px] md:min-h-[28px] md:min-w-[28px] md:h-[28px] md:w-[28px] bg-sky-500/12 border border-sky-500/25 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20"
                              title="編輯"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setTxToDelete(t)}
                              className="ds-icon-btn min-h-[36px] min-w-[36px] md:min-h-[28px] md:min-w-[28px] md:h-[28px] md:w-[28px] bg-rose-500/12 border border-rose-500/25 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20"
                              title="單獨刪除此品項"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })
        )}

        {/* Pagination Controls */}
        {totalPages > 1 && (
          <div className="flex justify-center items-center gap-3 py-6 md:col-span-2 xl:col-span-3">
            <button
              onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
              disabled={currentPage === 1}
              className="ds-btn ds-btn-secondary"
            >
              上一頁
            </button>
            <span className="text-xs text-[var(--text-secondary)] font-mono tabular-nums font-bold">
              第 {currentPage} / {totalPages} 頁
            </span>
            <button
              onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
              disabled={currentPage === totalPages}
              className="ds-btn ds-btn-secondary"
            >
              下一頁
            </button>
          </div>
        )}
      </div>

      {/* 詳情 Modal */}
      {selectedTxForView && (
        <div className="ds-modal-backdrop animate-in fade-in" onClick={() => setSelectedTxForView(null)}>
          <div className="ds-modal-panel max-w-md p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-center pb-3 border-b border-[var(--border-hairline)]">
              <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                {getIcon(selectedTxForView.type)}
                <span>{getTypeLabel(selectedTxForView.type)} 交易詳情</span>
              </h2>
              <button
                onClick={() => setSelectedTxForView(null)}
                className="ds-icon-btn ds-panel-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                aria-label="關閉詳情"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs overflow-y-auto custom-scrollbar pr-1">
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                <span className="text-[var(--text-muted)]">交易編號</span>
                <span className="col-span-2 text-[var(--text-primary)] font-mono break-all">{selectedTxForView.transaction_id || '-'}</span>
              </div>
              {selectedTxForView.po_id && (
                <div className="grid grid-cols-3 gap-2 py-2 bg-emerald-500/10 p-2.5 rounded-xl border border-emerald-500/25">
                  <span className="text-emerald-700 dark:text-emerald-300 font-bold">關聯採購單</span>
                  <span className="col-span-2 text-emerald-800 dark:text-emerald-200 font-mono font-bold break-all flex items-center justify-between gap-2">
                    <span>#{selectedTxForView.po_id}</span>
                    <Link to="/purchases" className="text-[11px] bg-emerald-500/15 hover:bg-emerald-500/25 px-2 py-0.5 rounded-md text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 transition-colors whitespace-nowrap">
                      查看採購訂單
                    </Link>
                  </span>
                </div>
              )}
              {selectedTxForView.online_order_id && (
                <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                  <span className="text-[var(--text-muted)]">網路訂單號</span>
                  <span className="col-span-2 text-sky-600 dark:text-sky-400 font-mono font-bold break-all">#{selectedTxForView.online_order_id}</span>
                </div>
              )}
              {getTxPlatform(selectedTxForView) && (
                <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                  <span className="text-[var(--text-muted)]">平台通路</span>
                  <span className="col-span-2 text-purple-700 dark:text-purple-300 font-bold">{getTxPlatform(selectedTxForView)}</span>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                <span className="text-[var(--text-muted)]">商品名稱</span>
                <span className="col-span-2 text-[var(--text-primary)] font-bold">{getTxProductName(selectedTxForView)}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                <span className="text-[var(--text-muted)]">商品編號(PID)</span>
                <span className="col-span-2 text-[var(--text-primary)] font-mono">{selectedTxForView.product_id || '(非系統商品)'}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                <span className="text-[var(--text-muted)]">異動數量</span>
                <span className="col-span-2 font-bold font-mono tabular-nums">
                  {isAdjustType(selectedTxForView.type) ? (
                    <span className="text-amber-600 dark:text-amber-400">
                      {formatAdjustQuantity(selectedTxForView).display} <span className="text-xs text-amber-700/80 dark:text-amber-300/80 font-normal font-sans">(變化量=最終數量)</span>
                    </span>
                  ) : (
                    <span className={isStockInType(selectedTxForView.type) ? 'text-sky-600 dark:text-sky-400' : 'text-rose-600 dark:text-rose-400'}>
                      {isStockInType(selectedTxForView.type) ? `+${selectedTxForView.quantity}` : `-${selectedTxForView.quantity}`}
                    </span>
                  )}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                <span className="text-[var(--text-muted)]">
                  {selectedTxForView.online_order_id ? '訂單總售價' : (isStockInType(selectedTxForView.type) || isStockOutType(selectedTxForView.type) ? '單件進價 (單價)' : '金額 / 價格')}
                </span>
                <span className="col-span-2 text-emerald-600 dark:text-emerald-400 font-bold font-mono tabular-nums">
                  ${selectedTxForView.price || 0}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                <span className="text-[var(--text-muted)]">總進價成本</span>
                <span className="col-span-2 text-[var(--text-primary)] font-mono tabular-nums">
                  ${selectedTxForView.cost_price || 0}
                </span>
              </div>
              {selectedTxForView.vendor_id && (
                <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                  <span className="text-[var(--text-muted)]">供應商</span>
                  <span className="col-span-2 text-[var(--text-primary)]">{getVendorName(selectedTxForView.vendor_id)}</span>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                <span className="text-[var(--text-muted)]">批次規格</span>
                <span className="col-span-2 text-[var(--text-primary)]">{selectedTxForView.specification || '無'}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                <span className="text-[var(--text-muted)]">存儲位置</span>
                <span className="col-span-2 text-[var(--text-primary)]">
                  {selectedTxForView.location || '倉庫'} - {selectedTxForView.floor || '1F'} - {selectedTxForView.area || 'A區'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                <span className="text-[var(--text-muted)]">異動時間</span>
                <span className="col-span-2 text-[var(--text-primary)] font-mono tabular-nums">{formatTxDate(selectedTxForView.date)}</span>
              </div>
              <div className="grid grid-cols-3 gap-2 py-1.5 border-b border-[var(--border-hairline)]">
                <span className="text-[var(--text-muted)]">經辦人員</span>
                <span className="col-span-2 text-[var(--text-primary)]">{selectedTxForView.operator || 'staff'}</span>
              </div>
              {selectedTxForView.note && (
                <div className="pt-1.5">
                  <p className="text-[var(--text-muted)] mb-1 font-semibold">備註說明</p>
                  <p className="ds-panel-elevated p-2.5 rounded-xl text-[var(--text-primary)] text-xs whitespace-pre-wrap leading-relaxed">
                    {selectedTxForView.note}
                  </p>
                </div>
              )}
            </div>

            <div className="pt-2 flex justify-end border-t border-[var(--border-hairline)]">
              <button
                onClick={() => setSelectedTxForView(null)}
                className="ds-btn ds-btn-secondary"
              >
                關閉
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 編輯 Modal */}
      {selectedTxForEdit && (
        <div className="ds-modal-backdrop animate-in fade-in" onClick={() => !isSavingEdit && setSelectedTxForEdit(null)}>
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (isSavingEdit) return;
              setIsSavingEdit(true);
              try {
                const dominantSep = getDominantDateSeparator(transactions);
                const fields: any = {
                  quantity: Number(editQty),
                  location: editLocation,
                  floor: editFloor,
                  area: editArea,
                  specification: editSpec,
                  date: formatConsistentTxDate(editDate, dominantSep),
                  note: editNote,
                  operator: editOperator,
                };
                if (editCost !== '') {
                  fields.cost_price = Number(editCost);
                }
                if (editPrice !== '') {
                  fields.price = Number(editPrice);
                }
                if (editVendor) {
                  fields.vendor_id = editVendor;
                }
                await editTransaction(selectedTxForEdit.id || selectedTxForEdit.transaction_id, fields);
                setSelectedTxForEdit(null);
              } finally {
                setIsSavingEdit(false);
              }
            }}
            className="ds-modal-panel max-w-md p-5 space-y-4"
          >
            <div className="flex justify-between items-center pb-3 border-b border-[var(--border-hairline)]">
              <h2 className="text-sm font-bold text-[var(--text-primary)]">
                編輯 {getTypeLabel(selectedTxForEdit.type)} 紀錄
              </h2>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setSelectedTxForEdit(null)}
                className="ds-icon-btn ds-panel-elevated text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
                aria-label="關閉編輯"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs text-[var(--text-primary)] overflow-y-auto custom-scrollbar pr-1">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">商品名稱 (唯讀)</label>
                <div className="p-2.5 ds-panel-elevated rounded-xl text-[var(--text-primary)] font-bold">
                  {getTxProductName(selectedTxForEdit)}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                    {isAdjustType(selectedTxForEdit.type) ? '調整後最終庫存' : '異動數量'}
                  </label>
                  <QuantityInput
                    min={isAdjustType(selectedTxForEdit.type) ? 0 : 1}
                    value={editQty}
                    onChange={(val) => setEditQty(val)}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">規格說明</label>
                  <input
                    type="text"
                    value={editSpec}
                    onChange={(e) => setEditSpec(e.target.value)}
                    placeholder="如: 紅色 / 500ml"
                    className="ds-input"
                  />
                </div>
              </div>

              {isStockInType(selectedTxForEdit.type) ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">進價成本 ($)</label>
                    <input
                      type="number"
                      step="any"
                      value={editCost}
                      onChange={(e) => setEditCost(e.target.value)}
                      className="ds-input font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">供應商</label>
                    <select
                      value={editVendor}
                      onChange={(e) => setEditVendor(e.target.value)}
                      className="ds-input"
                    >
                      <option value="">未指定</option>
                      {vendors.map(v => (
                        <option key={v.vendor_id} value={v.vendor_id}>{v.vendor_name}</option>
                      ))}
                    </select>
                  </div>
                </div>
              ) : (
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">售價/出貨金額 ($)</label>
                  <input
                    type="number"
                    step="any"
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    className="ds-input font-mono tabular-nums"
                  />
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">地點</label>
                  <input
                    type="text"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">樓層</label>
                  <input
                    type="text"
                    value={editFloor}
                    onChange={(e) => setEditFloor(e.target.value)}
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">區域</label>
                  <input
                    type="text"
                    value={editArea}
                    onChange={(e) => setEditArea(e.target.value)}
                    className="ds-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">異動時間</label>
                  <input
                    type="text"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    placeholder="YYYY-MM-DD HH:mm:ss"
                    className="ds-input font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">經辦人員</label>
                  <input
                    type="text"
                    value={editOperator}
                    onChange={(e) => setEditOperator(e.target.value)}
                    className="ds-input"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">備註說明</label>
                <textarea
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  rows={3}
                  className="ds-textarea"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-hairline)]">
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setSelectedTxForEdit(null)}
                className="ds-btn ds-btn-secondary"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={isSavingEdit}
                className="ds-btn ds-btn-primary"
              >
                {isSavingEdit ? '儲存中...' : '儲存變更'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 單筆刪除確認 Modal */}
      {txToDelete && (() => {
        const linkedPoIds = getLinkedPoIdsForTxs([txToDelete]);
        const qtyDisplay = isAdjustType(txToDelete.type)
          ? formatAdjustQuantity(txToDelete).display
          : `${txToDelete.quantity} 件`;
        return (
          <div className="ds-modal-backdrop animate-in fade-in" onClick={() => !isDeleting && setTxToDelete(null)}>
            <div className="ds-modal-panel max-w-md border-rose-500/35 p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
                <Trash2 className="w-5 h-5 shrink-0" />
                <h2 className="text-base font-bold text-[var(--text-primary)]">確認刪除此筆交易紀錄？</h2>
              </div>

              <div className="text-xs text-[var(--text-secondary)] ds-panel-elevated p-3 rounded-xl space-y-1.5">
                <p><span className="text-[var(--text-muted)]">商品名稱：</span><span className="text-[var(--text-primary)] font-bold">{getTxProductName(txToDelete)}</span></p>
                <p><span className="text-[var(--text-muted)]">異動類型：</span><span className="text-[var(--text-primary)]">{getTypeLabel(txToDelete.type)} ({qtyDisplay})</span></p>
                <p><span className="text-[var(--text-muted)]">異動時間：</span><span className="text-[var(--text-primary)] font-mono tabular-nums">{formatTxDate(txToDelete.date)}</span></p>
                {txToDelete.online_order_id && (
                  <p><span className="text-[var(--text-muted)]">網路訂單：</span><span className="text-sky-600 dark:text-sky-300 font-mono">#{txToDelete.online_order_id}</span></p>
                )}
              </div>

              <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed bg-amber-500/10 p-2.5 rounded-xl border border-amber-500/25">
                ⚠️ 提示：刪除此筆紀錄將會自動反向校正目前庫存量（進貨紀錄刪除會扣減庫存，出貨紀錄刪除會回補庫存，盤點調整刪除會反向抵銷異動量）。
              </p>

              {linkedPoIds.length > 0 && (
                <p className="text-[11px] text-sky-800 dark:text-sky-300 leading-relaxed bg-sky-500/10 p-2.5 rounded-xl border border-sky-500/25">
                  📦 連動通知：此進貨紀錄關聯採購單 ({linkedPoIds.join(', ')})，刪除後系統將同步重算採購單已到貨數量與狀態。
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setTxToDelete(null)}
                  className="ds-btn ds-btn-secondary"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={async () => {
                    if (isDeleting) return;
                    setIsDeleting(true);
                    try {
                      await deleteTransaction(txToDelete.id || txToDelete.transaction_id);
                      setTxToDelete(null);
                    } finally {
                      setIsDeleting(false);
                    }
                  }}
                  className="ds-btn bg-rose-600 hover:bg-rose-500 text-white border border-transparent"
                >
                  {isDeleting ? '刪除中...' : '確認刪除'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 整批/整張訂單刪除確認 Modal */}
      {groupToDelete && (() => {
        const linkedPoIds = getLinkedPoIdsForTxs(groupToDelete.group);
        return (
          <div className="ds-modal-backdrop animate-in fade-in" onClick={() => !isDeleting && setGroupToDelete(null)}>
            <div className="ds-modal-panel max-w-md border-rose-500/35 p-5 space-y-4" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center gap-3 text-rose-600 dark:text-rose-400">
                <Trash2 className="w-5 h-5 shrink-0" />
                <h2 className="text-base font-bold text-[var(--text-primary)]">確認刪除整批交易紀錄？</h2>
              </div>

              <div className="text-xs text-[var(--text-secondary)] ds-panel-elevated p-3 rounded-xl space-y-2 max-h-48 overflow-y-auto custom-scrollbar">
                <p className="text-sky-700 dark:text-sky-300 font-bold font-mono">單據/群組編號: #{groupToDelete.groupId}</p>
                <p className="text-[var(--text-muted)]">包含以下 {groupToDelete.group.length} 個品項異動明細：</p>
                <div className="space-y-1 pt-1.5 border-t border-[var(--border-hairline)]">
                  {groupToDelete.group.map((item, idx) => (
                    <div key={idx} className="flex justify-between text-[11px] text-[var(--text-primary)] gap-2">
                      <span className="truncate">{getTxProductName(item)}</span>
                      <span className="font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400 shrink-0">
                        {isAdjustType(item.type) ? formatAdjustQuantity(item).display : `x${item.quantity}`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-relaxed bg-amber-500/10 p-2.5 rounded-xl border border-amber-500/25">
                ⚠️ 提示：刪除整批交易紀錄將會自動反向校正所有品項的對應庫存量。
              </p>

              {linkedPoIds.length > 0 && (
                <p className="text-[11px] text-sky-800 dark:text-sky-300 leading-relaxed bg-sky-500/10 p-2.5 rounded-xl border border-sky-500/25">
                  📦 連動通知：此批進貨紀錄關聯採購單 ({linkedPoIds.join(', ')})，刪除後系統將同步重算採購單已到貨數量與狀態。
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-hairline)]">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setGroupToDelete(null)}
                  className="ds-btn ds-btn-secondary"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={async () => {
                    if (isDeleting) return;
                    setIsDeleting(true);
                    try {
                      const targetIds = groupToDelete.group.map(t => t.id || t.transaction_id).filter(Boolean);
                      await deleteTransactionGroup(targetIds.length > 0 ? targetIds : groupToDelete.groupId);
                      setGroupToDelete(null);
                    } finally {
                      setIsDeleting(false);
                    }
                  }}
                  className="ds-btn bg-rose-600 hover:bg-rose-500 text-white border border-transparent"
                >
                  {isDeleting ? '刪除中...' : '確認刪除整批紀錄'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
