import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { format } from 'date-fns';
import {
  Globe,
  RefreshCcw,
  Plus,
  Search,
  X,
  ArrowUpDown,
  Truck,
  Clock,
  Edit2,
  Trash2,
  AlertTriangle,
  AlertCircle,
  Sparkles,
  FileSpreadsheet,
  Copy,
  ShoppingBag,
  Layers,
  User,
  Check,
  PlusCircle,
  ChevronDown,
  ChevronUp,
  Flame,
  Building2,
  ArrowRight,
  ShoppingCart
} from 'lucide-react';
import {
  useStore,
  getProductSpecifications,
  getOnOrderStockQty,
  getProductStatusInfo,
  resolveVendorThreshold,
  formatConsistentTxDate,
  getDominantDateSeparator,
  isSpecificationMatch,
  doesProductNameContainSpec,
  parseSpecifications
} from '../store/useStore';
import { normalizePlatformName } from '../lib/platformUtils';
import ProductSpecStockBadges from '../components/ProductSpecStockBadges';
import AddOnlineOrderModal, { AddOrderTabMode } from '../components/AddOnlineOrderModal';
import {
  GroupedOnlineOrder,
  checkItemHealth,
  checkOrderHealth,
  getItemInventoryStatus,
  getOrderPrice,
  getStatusBadgeStyle,
  groupOnlineOrders
} from '../lib/onlineOrderHelpers';

type StatusStripTab = 'ALL' | 'OVERDUE' | 'DUE_SOON' | 'READY' | 'SHORTFALL' | 'ISSUES';

export default function OnlineOrders() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const {
    products,
    stock,
    vendors,
    purchaseOrders,
    transactions,
    isLoading,
    enqueueAction,
    showToast,
    onlineOrders,
    orderFetchSummary,
    clearOrderFetchSummary,
    fetchOnlineOrders,
    saveOnlineOrders,
    updateOnlineOrderStatus,
    deleteOnlineOrder,
    deduplicateOnlineOrders,
    updateOnlineOrderItemSpecification,
    updateOnlineOrderItemProductId,
    fixAllInvalidProductIds,
    vendorFreeShippingThresholds,
    setPendingPurchaseOrderDraft
  } = useStore();

  // Workspace tab: orders vs items_summary
  const [workspaceTab, setWorkspaceTab] = useState<'orders' | 'items_summary'>(() =>
    searchParams.get('tab') === 'items_summary' ? 'items_summary' : 'orders'
  );

  // Add order modal state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalTab, setAddModalTab] = useState<AddOrderTabMode>('manual');

  // Filter & Sort state
  const [statusStrip, setStatusStrip] = useState<StatusStripTab>(() => {
    const f = searchParams.get('filter');
    if (f === 'OVERDUE' || f === 'DUE_SOON' || f === 'READY' || f === 'SHORTFALL' || f === 'ISSUES') {
      return f;
    }
    return 'ALL';
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [platformFilter, setPlatformFilter] = useState('ALL');
  const [shippingFilter, setShippingFilter] = useState('ALL');
  const [sortType, setSortType] = useState<
    'deadline_asc' | 'deadline_desc' | 'status' | 'amount_desc' | 'amount_asc' | 'created_desc' | 'created_asc'
  >('deadline_asc');

  // Summary tab filter state
  const [summarySearchQuery, setSummarySearchQuery] = useState('');
  const [summaryOnlyShortfall, setSummaryOnlyShortfall] = useState(false);
  const [summaryVendorFilter, setSummaryVendorFilter] = useState('ALL');
  const [expandedVendorGroups, setExpandedVendorGroups] = useState<Record<string, boolean>>({});

  // Alert banner collapsible state
  const [showFetchReport, setShowFetchReport] = useState(true);

  // Modals state
  const [selectedOrder, setSelectedOrder] = useState<GroupedOnlineOrder | null>(null);
  const [editingStatusOrder, setEditingStatusOrder] = useState<GroupedOnlineOrder | null>(null);
  const [customStatusInput, setCustomStatusInput] = useState('');
  const [confirmShipOrderModal, setConfirmShipOrderModal] = useState<{
    order: GroupedOnlineOrder;
    errors: string[];
  } | null>(null);
  const [shippingOrderIds, setShippingOrderIds] = useState<Set<string>>(new Set());
  const [confirmDeduplicateModal, setConfirmDeduplicateModal] = useState<{
    orderId?: string;
    count: number;
    affectedOrders?: number;
  } | null>(null);
  const [isDeduplicating, setIsDeduplicating] = useState(false);
  const [confirmDeleteOrderModal, setConfirmDeleteOrderModal] = useState<GroupedOnlineOrder | null>(null);
  const [isDeletingOrder, setIsDeletingOrder] = useState(false);

  // Sync URL action parameters (?tab=..., ?create=..., ?filter=...)
  useEffect(() => {
    const tabParam = searchParams.get('tab');
    const createParam = searchParams.get('create');
    const filterParam = searchParams.get('filter');

    if (tabParam === 'items_summary') {
      setWorkspaceTab('items_summary');
    } else if (tabParam === 'orders') {
      setWorkspaceTab('orders');
    }

    if (
      filterParam === 'OVERDUE' ||
      filterParam === 'DUE_SOON' ||
      filterParam === 'READY' ||
      filterParam === 'SHORTFALL' ||
      filterParam === 'ISSUES' ||
      filterParam === 'ALL'
    ) {
      setStatusStrip(filterParam);
    }

    if (createParam === 'manual' || createParam === 'excel' || createParam === 'paste') {
      setAddModalTab(createParam);
      setIsAddModalOpen(true);
      const next = new URLSearchParams(searchParams);
      next.delete('create');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const productMap = useMemo(() => new Map(products.map(p => [p.product_id, p])), [products]);
  const vendorsMap = useMemo(() => new Map(vendors.map(v => [v.vendor_id, v.vendor_name])), [vendors]);

  const groupedOrders = useMemo(() => groupOnlineOrders(onlineOrders), [onlineOrders]);

  const displayOrders = useMemo(
    () => (onlineOrders || []).filter(o => o.status !== '已刪除' && o.order_status !== '已刪除'),
    [onlineOrders]
  );

  // Duplicate / matching order IDs set
  const duplicateOrderIdsSet = useMemo(() => {
    const set = new Set<string>();
    if (orderFetchSummary?.duplicateOrderIds) {
      orderFetchSummary.duplicateOrderIds.forEach(id => set.add(id));
      return set;
    }

    const shippedItemSet = new Set<string>();
    (transactions || []).forEach(t => {
      const toid = String(t.online_order_id || '').trim().toLowerCase();
      if (!toid) return;
      const pid = String(t.product_id || '').trim().toLowerCase();
      const pname = String(t.product_name || '').trim().toLowerCase();
      const qty = Number(t.quantity) || 0;
      const spec = String(t.specification || '').trim().toLowerCase();
      shippedItemSet.add(`${toid}:::${pid}:::${pname}:::${qty}:::${spec}`);
    });

    for (const grp of groupedOrders) {
      const oid = String(grp.order_id || '').trim().toLowerCase();
      const isShippedItem = grp.items.some((it: any) => {
        const pid = String(it.product_id || '').trim().toLowerCase();
        const pname = String(it.product_name || '').trim().toLowerCase();
        const qty = Number(it.quantity) || 0;
        const spec = String(it.specification || '').trim().toLowerCase();
        return shippedItemSet.has(`${oid}:::${pid}:::${pname}:::${qty}:::${spec}`);
      });

      const seenFp = new Set<string>();
      let hasInternalDup = false;
      for (const it of grp.items) {
        const pid = String(it.product_id || '').trim().toLowerCase();
        const pname = String(it.product_name || '').trim().toLowerCase();
        const qty = Number(it.quantity) || 0;
        const spec = String(it.specification || '').trim().toLowerCase();
        const fp = `${pid}:::${pname}:::${qty}:::${spec}`;
        if (seenFp.has(fp)) hasInternalDup = true;
        else seenFp.add(fp);
      }

      if (isShippedItem || hasInternalDup) {
        set.add(grp.order_id);
      }
    }
    return set;
  }, [orderFetchSummary, transactions, groupedOrders]);

  // Cleanable duplicate rows info
  const cleanableDuplicateInfo = useMemo(() => {
    const seenFp = new Set<string>();
    let duplicateRowCount = 0;
    const affectedOrders = new Set<string>();

    for (const o of displayOrders) {
      const oid = String(o.order_id || '').trim().toLowerCase();
      const pid = String(o.product_id || '').trim().toLowerCase();
      const pname = String(o.product_name || '').trim().toLowerCase();
      const qty = Number(o.quantity) || 0;
      const spec = String(o.specification || '').trim().toLowerCase();
      const fp = `${oid}:::${pid}:::${pname}:::${qty}:::${spec}`;
      if (seenFp.has(fp)) {
        duplicateRowCount++;
        affectedOrders.add(o.order_id);
      } else {
        seenFp.add(fp);
      }
    }

    return {
      duplicateRowCount,
      affectedOrderCount: affectedOrders.size,
      hasCleanable: duplicateRowCount > 0
    };
  }, [displayOrders]);

  const selectedOrderDupDetail = useMemo(() => {
    if (!selectedOrder) return null;
    return orderFetchSummary?.details?.find(d => d.orderId === selectedOrder.order_id) || null;
  }, [selectedOrder, orderFetchSummary]);

  // Precompute order health & metadata map for fast filtering/rendering
  const orderEvalMap = useMemo(() => {
    const map = new Map<
      string,
      {
        allHealthy: boolean;
        hasIssue: boolean;
        hasInvalidSku: boolean;
        isDuplicate: boolean;
        totalCost: number;
        hasAnyCost: boolean;
        hasMissingCost: boolean;
      }
    >();

    for (const order of groupedOrders) {
      const allHealthy = order.items.every(
        it => checkItemHealth(it, products, stock, purchaseOrders, transactions).ok
      );
      const hasInvalidSku = order.items.some(it => Boolean(it.has_invalid_product_id));
      const isDuplicate = duplicateOrderIdsSet.has(order.order_id);

      let totalCost = 0;
      let costedCount = 0;
      order.items.forEach(it => {
        const inv = getItemInventoryStatus(it, products, stock, purchaseOrders, transactions);
        const sysProd = (it.product_id ? productMap.get(it.product_id) : null) || inv.product;
        const unitCost =
          sysProd?.cost_price !== undefined &&
          sysProd?.cost_price !== null &&
          !isNaN(Number(sysProd.cost_price))
            ? Number(sysProd.cost_price)
            : null;
        if (unitCost !== null) {
          totalCost += unitCost * (Number(it.quantity) || 1);
          costedCount++;
        }
      });

      map.set(order.order_id, {
        allHealthy,
        hasIssue: hasInvalidSku || isDuplicate,
        hasInvalidSku,
        isDuplicate,
        totalCost,
        hasAnyCost: costedCount > 0,
        hasMissingCost: costedCount < order.items.length
      });
    }
    return map;
  }, [groupedOrders, products, stock, purchaseOrders, transactions, duplicateOrderIdsSet, productMap]);

  // Tab counts
  const counts = useMemo(() => {
    let overdue = 0;
    let dueSoon = 0;
    let ready = 0;
    let shortfall = 0;
    let issues = 0;
    groupedOrders.forEach(o => {
      if (o.order_status.includes('逾期')) overdue++;
      if (o.order_status.includes('即將到期')) dueSoon++;
      const ev = orderEvalMap.get(o.order_id);
      if (ev?.allHealthy) ready++;
      else shortfall++;
      if (ev?.hasIssue) issues++;
    });
    return {
      all: groupedOrders.length,
      overdue,
      dueSoon,
      ready,
      shortfall,
      issues
    };
  }, [groupedOrders, orderEvalMap]);

  const availablePlatforms = useMemo(() => {
    const set = new Set<string>();
    groupedOrders.forEach(o => {
      if (o.platform) set.add(o.platform);
    });
    return Array.from(set);
  }, [groupedOrders]);

  const availableShippingMethods = useMemo(() => {
    const set = new Set<string>();
    groupedOrders.forEach(o => {
      if (o.shipping_method) set.add(o.shipping_method);
      o.items.forEach(it => {
        if (it.shipping_method) set.add(it.shipping_method);
      });
    });
    return Array.from(set);
  }, [groupedOrders]);

  const filteredAndSortedOrders = useMemo(() => {
    const filtered = groupedOrders.filter(order => {
      const ev = orderEvalMap.get(order.order_id);
      if (statusStrip === 'OVERDUE' && !order.order_status.includes('逾期')) return false;
      if (statusStrip === 'DUE_SOON' && !order.order_status.includes('即將到期')) return false;
      if (statusStrip === 'READY' && !ev?.allHealthy) return false;
      if (statusStrip === 'SHORTFALL' && ev?.allHealthy) return false;
      if (statusStrip === 'ISSUES' && !ev?.hasIssue) return false;

      if (platformFilter !== 'ALL' && order.platform !== platformFilter) return false;

      if (shippingFilter !== 'ALL') {
        const orderMatch = order.shipping_method === shippingFilter;
        const itemMatch = order.items.some(it => it.shipping_method === shippingFilter);
        if (!orderMatch && !itemMatch) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const idMatch = order.order_id.toLowerCase().includes(q);
        const nameMatch = order.customer_name.toLowerCase().includes(q);
        const platMatch = order.platform.toLowerCase().includes(q);
        const shipMatch = order.shipping_method && order.shipping_method.toLowerCase().includes(q);
        const statMatch = order.order_status && order.order_status.toLowerCase().includes(q);
        const itemMatch = order.items.some(
          it =>
            (it.product_name || '').toLowerCase().includes(q) ||
            (it.specification || '').toLowerCase().includes(q) ||
            (it.product_id || '').toLowerCase().includes(q)
        );
        if (!idMatch && !nameMatch && !platMatch && !shipMatch && !statMatch && !itemMatch) {
          return false;
        }
      }

      return true;
    });

    filtered.sort((a, b) => {
      if (sortType === 'deadline_asc') {
        const dA = a.shipping_deadline ? new Date(a.shipping_deadline).getTime() : Infinity;
        const dB = b.shipping_deadline ? new Date(b.shipping_deadline).getTime() : Infinity;
        return (isNaN(dA) ? Infinity : dA) - (isNaN(dB) ? Infinity : dB);
      }
      if (sortType === 'deadline_desc') {
        const dA = a.shipping_deadline ? new Date(a.shipping_deadline).getTime() : 0;
        const dB = b.shipping_deadline ? new Date(b.shipping_deadline).getTime() : 0;
        return (isNaN(dB) ? 0 : dB) - (isNaN(dA) ? 0 : dA);
      }
      if (sortType === 'status') {
        const getRank = (st: string) => {
          if (st.includes('逾期')) return 1;
          if (st.includes('即將到期')) return 2;
          if (st.includes('待出貨')) return 3;
          if (st.includes('處理中')) return 4;
          if (st.includes('已包裝')) return 5;
          if (st.includes('暫緩')) return 6;
          return 7;
        };
        return getRank(a.order_status) - getRank(b.order_status);
      }
      if (sortType === 'amount_desc') return getOrderPrice(b) - getOrderPrice(a);
      if (sortType === 'amount_asc') return getOrderPrice(a) - getOrderPrice(b);
      if (sortType === 'created_desc') return String(b.created_at || '').localeCompare(String(a.created_at || ''));
      if (sortType === 'created_asc') return String(a.created_at || '').localeCompare(String(b.created_at || ''));
      return 0;
    });

    return filtered;
  }, [groupedOrders, orderEvalMap, statusStrip, platformFilter, shippingFilter, searchQuery, sortType]);

  // Consolidated Order Items for Tab 2
  const consolidatedOrderItems = useMemo(() => {
    const itemMap = new Map<
      string,
      {
        product_id: string;
        product_name: string;
        specification: string;
        unit: string;
        vendor_id: string;
        vendor_name: string;
        total_ordered_qty: number;
        current_stock_qty: number;
        shortfall_qty: number;
        cost_price: number;
        selling_price: number;
        orders_count: number;
        order_ids: string[];
        is_non_system: boolean;
        is_paused: boolean;
      }
    >();

    displayOrders.forEach(o => {
      const rawPid = String(o.product_id || '').trim();
      const rawName = String(o.product_name || '').trim();
      const rawSpec = String(o.specification || '').trim();

      const p = rawPid ? productMap.get(rawPid) : undefined;
      const matchedProd =
        p ||
        (rawName
          ? products.find(prod => (prod.name && prod.name === rawName) || (prod.product_id && prod.product_id === rawName))
          : undefined);

      const isSystemProduct = Boolean(matchedProd);
      const resolvedPid = matchedProd ? matchedProd.product_id : rawPid || '非系統商品';
      const resolvedName = matchedProd ? matchedProd.name : rawName || rawPid || '非系統商品 (未命名)';
      const resolvedSpec = rawSpec || (matchedProd ? matchedProd.specification || '' : '');
      const resolvedUnit = matchedProd?.unit || '個';
      const resolvedCostPrice = matchedProd?.cost_price || 0;
      const matchedVendorObj = matchedProd?.vendor_id
        ? vendors.find(
            v =>
              v.vendor_id === matchedProd.vendor_id ||
              (v.vendor_name || v.name || '').toLowerCase() === String(matchedProd.vendor_id).toLowerCase()
          )
        : undefined;
      const resolvedVendorId = matchedVendorObj?.vendor_id || (matchedProd?.vendor_id ? String(matchedProd.vendor_id).trim() : '');
      const resolvedVendor =
        matchedVendorObj?.vendor_name ||
        (matchedProd?.vendor_id ? vendorsMap.get(matchedProd.vendor_id) || matchedProd.vendor_id : '') ||
        (isSystemProduct ? '未指定廠商' : '非系統商品 / 尚未建檔');
      const isPaused = Boolean(matchedProd && getProductStatusInfo(matchedProd).isPaused);

      const productStocks = stock.filter(s => {
        const sPid = String(s.product_id || '').trim().toLowerCase();
        const sName = String((s as any).name || '').trim().toLowerCase();
        return (
          (resolvedPid && sPid === resolvedPid.toLowerCase()) ||
          (resolvedName && sName === resolvedName.toLowerCase())
        );
      });

      const isMultiSpecProduct = parseSpecifications(matchedProd?.specification).length > 1;
      let matchedStocks = productStocks.filter(s => {
        if (resolvedSpec) {
          return isSpecificationMatch(s.specification, resolvedSpec, isMultiSpecProduct ? undefined : resolvedName);
        }
        return true;
      });

      if (matchedStocks.length === 0 && resolvedSpec && productStocks.length > 0 && !isMultiSpecProduct) {
        const unspecifiedStocks = productStocks.filter(
          s => !s.specification || ['-', '無', '預設', '單一規格', '標準'].includes(String(s.specification).trim())
        );
        const nameHasSpec = resolvedName ? doesProductNameContainSpec(resolvedName, resolvedSpec) : false;
        const isSingleSpecProduct = unspecifiedStocks.length === productStocks.length;
        if (unspecifiedStocks.length > 0 && (nameHasSpec || isSingleSpecProduct)) {
          matchedStocks = unspecifiedStocks;
        }
      }

      const currentStock = matchedStocks.reduce((sum, s) => sum + (Number(s.quantity) || 0), 0);
      const key = isSystemProduct
        ? `SYS_${matchedProd!.product_id}___${resolvedSpec}`
        : `NON_SYS_${resolvedName}___${resolvedPid}___${resolvedSpec}`;

      if (!itemMap.has(key)) {
        itemMap.set(key, {
          product_id: resolvedPid,
          product_name: resolvedName,
          specification: resolvedSpec,
          unit: resolvedUnit,
          vendor_id: resolvedVendorId,
          vendor_name: resolvedVendor,
          total_ordered_qty: 0,
          current_stock_qty: currentStock,
          shortfall_qty: 0,
          cost_price: resolvedCostPrice,
          selling_price: Number(o.price) || 0,
          orders_count: 0,
          order_ids: [],
          is_non_system: !isSystemProduct,
          is_paused: isPaused
        });
      }

      const entry = itemMap.get(key)!;
      entry.total_ordered_qty += Number(o.quantity) || 1;
      if (!entry.order_ids.includes(o.order_id)) {
        entry.order_ids.push(o.order_id);
        entry.orders_count += 1;
      }
    });

    return Array.from(itemMap.values()).map(item => {
      const shortfall = Math.max(0, item.total_ordered_qty - item.current_stock_qty);
      const onOrderQty = getOnOrderStockQty(
        purchaseOrders,
        item.product_id || item.product_name,
        item.specification,
        transactions
      );
      const netShortfall = Math.max(0, shortfall - onOrderQty);
      return {
        ...item,
        shortfall_qty: shortfall,
        on_order_qty: onOrderQty,
        net_shortfall_qty: netShortfall
      };
    });
  }, [displayOrders, productMap, products, stock, vendors, vendorsMap, purchaseOrders, transactions]);

  const vendorRestockGroups = useMemo(() => {
    const shortfallItems = consolidatedOrderItems.filter(i => i.shortfall_qty > 0);
    const groupMap = new Map<
      string,
      {
        groupKey: string;
        vendor_id: string;
        vendor_name: string;
        isUnassigned: boolean;
        items: typeof consolidatedOrderItems;
        transferableItems: typeof consolidatedOrderItems;
        coveredByInTransitCount: number;
        pausedCount: number;
        totalNetUnits: number;
        estimatedCost: number;
        freeShippingThreshold?: number;
      }
    >();

    shortfallItems.forEach(item => {
      const isUnassigned =
        item.vendor_name === '未指定廠商' || item.vendor_name === '非系統商品 / 尚未建檔';
      const groupKey = !isUnassigned && item.vendor_id ? `ID:${item.vendor_id}` : `NAME:${item.vendor_name}`;

      if (!groupMap.has(groupKey)) {
        const threshold = !isUnassigned
          ? resolveVendorThreshold(item.vendor_id || item.vendor_name, vendorFreeShippingThresholds, vendors)
          : undefined;
        groupMap.set(groupKey, {
          groupKey,
          vendor_id: isUnassigned ? '' : item.vendor_id,
          vendor_name: item.vendor_name,
          isUnassigned,
          items: [],
          transferableItems: [],
          coveredByInTransitCount: 0,
          pausedCount: 0,
          totalNetUnits: 0,
          estimatedCost: 0,
          freeShippingThreshold: threshold
        });
      }

      const grp = groupMap.get(groupKey)!;
      grp.items.push(item);
      if (item.is_paused) {
        grp.pausedCount += 1;
      } else if (item.net_shortfall_qty <= 0) {
        grp.coveredByInTransitCount += 1;
      } else {
        grp.transferableItems.push(item);
        grp.totalNetUnits += item.net_shortfall_qty;
        grp.estimatedCost += (item.cost_price || 0) * item.net_shortfall_qty;
      }
    });

    return Array.from(groupMap.values()).sort((a, b) => {
      if ((a.transferableItems.length > 0) !== (b.transferableItems.length > 0)) {
        return a.transferableItems.length > 0 ? -1 : 1;
      }
      if (a.isUnassigned !== b.isUnassigned) {
        return a.isUnassigned ? 1 : -1;
      }
      return b.estimatedCost - a.estimatedCost || b.totalNetUnits - a.totalNetUnits;
    });
  }, [consolidatedOrderItems, vendorFreeShippingThresholds, vendors]);

  const handleTransferVendorToPO = (group: (typeof vendorRestockGroups)[number]) => {
    if (group.transferableItems.length === 0) {
      showToast('ℹ️ 此供應商缺貨品項已全數被在途採購單覆蓋，或皆為停產/暫停供貨品項');
      return;
    }

    const orderIdsSet = new Set<string>();
    group.transferableItems.forEach(it => it.order_ids.forEach(oid => orderIdsSet.add(oid)));

    setPendingPurchaseOrderDraft({
      vendor_id: group.isUnassigned ? '' : group.vendor_id,
      vendor_name: group.isUnassigned ? '' : group.vendor_name,
      sourceLabel: group.isUnassigned ? '網路訂單缺貨轉入（未指定供應商）' : `網路訂單缺貨轉入（${group.vendor_name}）`,
      note: `由網路訂單缺貨彙整轉入（涵蓋 ${orderIdsSet.size} 筆訂單，已扣抵在途採購）`,
      items: group.transferableItems.map(it => ({
        product_id: it.product_id,
        name: it.product_name,
        specification: it.specification || '',
        ordered_quantity: it.net_shortfall_qty,
        cost_price: Number(it.cost_price) || 0,
        note: `網單淨缺貨 (訂單 ${it.order_ids.slice(0, 2).join(', ')}${it.order_ids.length > 2 ? ` 等${it.order_ids.length}筆` : ''})`
      }))
    });

    navigate('/purchases?tab=create');
  };

  const summaryVendorOptions = useMemo(() => {
    const set = new Set<string>();
    consolidatedOrderItems.forEach(i => set.add(i.vendor_name));
    return Array.from(set);
  }, [consolidatedOrderItems]);

  const filteredConsolidatedItems = useMemo(() => {
    return consolidatedOrderItems.filter(item => {
      if (summaryOnlyShortfall && item.shortfall_qty <= 0) return false;
      if (summaryVendorFilter !== 'ALL' && item.vendor_name !== summaryVendorFilter) return false;
      if (summarySearchQuery.trim()) {
        const q = summarySearchQuery.toLowerCase().trim();
        const pidMatch = (item.product_id || '').toLowerCase().includes(q);
        const nameMatch = (item.product_name || '').toLowerCase().includes(q);
        const specMatch = (item.specification || '').toLowerCase().includes(q);
        const vendorMatch = (item.vendor_name || '').toLowerCase().includes(q);
        const ordersMatch = item.order_ids.some(id => id.toLowerCase().includes(q));
        if (!pidMatch && !nameMatch && !specMatch && !vendorMatch && !ordersMatch) return false;
      }
      return true;
    });
  }, [consolidatedOrderItems, summaryOnlyShortfall, summaryVendorFilter, summarySearchQuery]);

  const exportSummaryToExcel = () => {
    if (filteredConsolidatedItems.length === 0) {
      showToast('⚠️ 目前沒有可匯出的商品資料');
      return;
    }
    const headers = [
      '商品編號',
      '商品名稱',
      '規格',
      '供應商 / 來源',
      '單位',
      '網路訂單需求總量',
      '目前現有庫存量',
      '在途採購量(未到貨)',
      '建議訂購數量(缺貨)',
      '預估進價成本',
      '預估採購小計',
      '涉及訂單筆數',
      '訂單編號列表',
      '系統建檔狀態'
    ];
    const safeCsvText = (val: unknown) => {
      const s = String(val ?? '');
      const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
      return `"${neutralized.replace(/"/g, '""')}"`;
    };
    const rows = filteredConsolidatedItems.map(item => {
      const rawSpec = item.specification ? String(item.specification).trim() : '';
      const isBlankSpec =
        !rawSpec || ['預設規格', '無', '無規格', '-', '預設', '未指定'].includes(rawSpec);
      const cleanSpec = isBlankSpec ? '' : rawSpec;
      return [
        safeCsvText(item.product_id || ''),
        safeCsvText(item.product_name || ''),
        safeCsvText(cleanSpec),
        safeCsvText(item.vendor_name || ''),
        safeCsvText(item.unit || '個'),
        item.total_ordered_qty,
        item.current_stock_qty,
        item.on_order_qty || 0,
        item.shortfall_qty,
        item.cost_price || 0,
        (item.cost_price || 0) * item.shortfall_qty,
        item.orders_count,
        safeCsvText(item.order_ids.join('; ')),
        safeCsvText(item.is_non_system ? '非系統商品' : '系統商品')
      ];
    });
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map(r => r.join(','))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `網路訂單_全單商品訂貨彙整單_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast('✅ 已成功匯出 Excel CSV 檔！');
  };

  const copySummaryForExcel = () => {
    if (filteredConsolidatedItems.length === 0) {
      showToast('⚠️ 目前沒有可複製的商品資料');
      return;
    }
    const headers = ['商品名稱', '規格', '建議訂購量(缺貨)', '在途採購量'];
    const rows = filteredConsolidatedItems.map(item => {
      const rawSpec = item.specification ? String(item.specification).trim() : '';
      const isBlankSpec =
        !rawSpec || ['預設規格', '無', '無規格', '-', '預設', '未指定'].includes(rawSpec);
      const cleanSpec = isBlankSpec ? '' : rawSpec;
      return [
        item.product_name || '',
        cleanSpec,
        item.shortfall_qty > 0 ? item.shortfall_qty : item.total_ordered_qty,
        item.on_order_qty || 0
      ];
    });
    const tsvContent = [headers.join('\t'), ...rows.map(r => r.join('\t'))].join('\n');
    navigator.clipboard
      .writeText(tsvContent)
      .then(() => {
        showToast('📋 已複製至剪貼簿！可在 Excel 直接貼上 (Ctrl+V)');
      })
      .catch(() => {
        showToast('❌ 複製失敗，請手動選取複製');
      });
  };

  // Ship Order Action
  const handleShipOrder = async (order: GroupedOnlineOrder, isForced = false) => {
    const orderIdStr = String(order.order_id || '').trim();
    if (!orderIdStr || shippingOrderIds.has(orderIdStr)) return;

    const health = checkOrderHealth(order, products, stock, purchaseOrders, transactions);
    if (!health.ok && !isForced) {
      setConfirmShipOrderModal({ order, errors: health.errors });
      showToast('⚠️ 此訂單包含庫存異常，已暫擋出貨，請確認是否強行出貨');
      return;
    }

    setShippingOrderIds(prev => new Set(prev).add(orderIdStr));
    try {
      const normPlatform = normalizePlatformName(order.platform);
      const txType = `stock_out ${normPlatform}`;
      const cleanOrderId = orderIdStr.replace(/[^a-zA-Z0-9_-]/g, '_');
      const dominantSep = getDominantDateSeparator(useStore.getState().transactions);
      const timestampDate = formatConsistentTxDate(new Date(), dominantSep);
      const orderTxId = `TX_ORD_${cleanOrderId}`;

      for (let itemIdx = 0; itemIdx < order.items.length; itemIdx++) {
        const item = order.items[itemIdx];
        let remainingNeeded = Number(item.quantity) || 1;
        const itemPrice = Number(item.price || 0);

        const currentProducts = useStore.getState().products;
        const currentStock = useStore.getState().stock;

        const targetPid = String(item.product_id || '').trim().toLowerCase();
        const itemSpec = item.specification ? String(item.specification).trim() : '';
        const isProductInSystem = currentProducts.some(
          p => String(p.product_id || '').trim().toLowerCase() === targetPid
        );
        const p = currentProducts.find(
          prod => String(prod.product_id || '').trim().toLowerCase() === targetPid
        );
        const itemCostPrice = p ? Number(p.cost_price) || 0 : 0;

        const productStockAll = isProductInSystem
          ? currentStock.filter(s => String(s.product_id || '').trim().toLowerCase() === targetPid)
          : [];

        const isMultiSpecProduct = parseSpecifications(p?.specification).length > 1;
        let productStock = productStockAll.filter(s => {
          if (itemSpec) {
            return isSpecificationMatch(
              s.specification,
              itemSpec,
              isMultiSpecProduct ? undefined : p?.name || item.product_name
            );
          }
          return true;
        });

        if (productStock.length === 0 && itemSpec && productStockAll.length > 0 && !isMultiSpecProduct) {
          const prodName = p?.name || item.product_name || '';
          const unspecifiedStocks = productStockAll.filter(
            s =>
              !s.specification ||
              ['-', '無', '預設', '單一規格', '標準'].includes(String(s.specification).trim())
          );
          const nameHasSpec = prodName ? doesProductNameContainSpec(prodName, itemSpec) : false;
          const isSingleSpecProduct = unspecifiedStocks.length === productStockAll.length;
          if (unspecifiedStocks.length > 0 && (nameHasSpec || isSingleSpecProduct)) {
            productStock = unspecifiedStocks;
          }
        }

        const isExpired = (expiryStr?: string) => {
          if (!expiryStr) return false;
          const exp = new Date(expiryStr);
          if (isNaN(exp.getTime())) return false;
          const today = new Date();
          today.setHours(0, 0, 0, 0);
          return exp < today;
        };
        const sortedStock = [...productStock.filter(s => !isExpired(s.expiry_date))].sort((a, b) => {
          if (!a.expiry_date) return 1;
          if (!b.expiry_date) return -1;
          return a.expiry_date.localeCompare(b.expiry_date);
        });

        let deductIdx = 0;
        if (isProductInSystem && sortedStock.length > 0) {
          for (const entry of sortedStock) {
            if (remainingNeeded <= 0) break;
            const deductQty = Math.min(Number(entry.quantity) || 0, remainingNeeded);
            if (deductQty <= 0) continue;
            const rowUniqueId = `${orderTxId}_${itemIdx}_${deductIdx}_${Math.random().toString(36).substring(2, 6)}`;

            await enqueueAction('stockOut', {
              id: rowUniqueId,
              transaction_id: orderTxId,
              online_order_id: order.order_id,
              batch_id: orderTxId,
              batch_tx_id: orderTxId,
              platform: normPlatform,
              type: txType,
              stock_id: entry.stock_id,
              product_id: item.product_id || p?.product_id || '',
              product_name: item.product_name || p?.name || '',
              cost_price: itemCostPrice * deductQty,
              price: itemPrice,
              quantity: deductQty,
              location: entry.location || '',
              floor: entry.floor || '',
              area: entry.area || '',
              expiry_date: entry.expiry_date,
              specification: item.specification || entry.specification || p?.specification || '',
              date: timestampDate,
              note: `${isForced ? '[強行出貨] ' : ''}網路訂單出貨 | 訂單號: ${order.order_id} | 平台: ${normPlatform} | 買家: ${order.customer_name || '未指定'} | 物流: ${order.shipping_method || '未指定'}`
            });

            remainingNeeded -= deductQty;
            deductIdx++;
          }
        }

        if (remainingNeeded > 0) {
          const rowUniqueId = `${orderTxId}_${itemIdx}_forced_${deductIdx}_${Math.random().toString(36).substring(2, 6)}`;
          const forcedNote = !isProductInSystem
            ? `[強行出貨-非系統商品] 網路訂單出貨 | 訂單號: ${order.order_id} | 平台: ${normPlatform} | 買家: ${order.customer_name || '未指定'} | 物流: ${order.shipping_method || '未指定'}`
            : `[強行出貨-缺貨紀錄] 網路訂單出貨 | 訂單號: ${order.order_id} | 平台: ${normPlatform} | 買家: ${order.customer_name || '未指定'} | 物流: ${order.shipping_method || '未指定'}`;

          await enqueueAction('stockOut', {
            id: rowUniqueId,
            transaction_id: orderTxId,
            online_order_id: order.order_id,
            batch_id: orderTxId,
            batch_tx_id: orderTxId,
            platform: normPlatform,
            type: txType,
            product_id: item.product_id || p?.product_id || '',
            product_name: item.product_name || p?.name || '',
            cost_price: itemCostPrice * remainingNeeded,
            price: itemPrice,
            quantity: remainingNeeded,
            location: '',
            floor: '',
            area: '',
            specification: item.specification || p?.specification || '',
            date: timestampDate,
            note: forcedNote
          });
        }
      }

      await deleteOnlineOrder(order.order_id);
      showToast(`✅ 訂單 ${order.order_id} ${isForced ? '(強行)' : ''}出貨完成，已扣除庫存並寫入交易歷史`);
      setSelectedOrder(null);
      setConfirmShipOrderModal(null);
    } catch (e: any) {
      showToast(`❌ 出貨失敗: ${e.message}`);
    } finally {
      setShippingOrderIds(prev => {
        const next = new Set(prev);
        next.delete(orderIdStr);
        return next;
      });
    }
  };

  const handleDeleteOrder = async (orderId: string) => {
    await deleteOnlineOrder(orderId);
    showToast(`🗑️ 訂單 ${orderId} 記錄已刪除`);
    if (selectedOrder && selectedOrder.order_id === orderId) {
      setSelectedOrder(null);
    }
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    platformFilter !== 'ALL' ||
    shippingFilter !== 'ALL' ||
    statusStrip !== 'ALL';

  const statusTabs: Array<{ id: StatusStripTab; label: string; count: number; tone?: string }> = [
    { id: 'ALL', label: '全部待處理', count: counts.all },
    { id: 'OVERDUE', label: '已逾期', count: counts.overdue, tone: 'rose' },
    { id: 'DUE_SOON', label: '即將到期', count: counts.dueSoon, tone: 'amber' },
    { id: 'READY', label: '可立即出貨', count: counts.ready, tone: 'emerald' },
    { id: 'SHORTFALL', label: '缺貨需補貨', count: counts.shortfall, tone: 'red' },
    { id: 'ISSUES', label: '異常單', count: counts.issues, tone: 'amber' }
  ];

  const getShippingText = (order: GroupedOnlineOrder) => {
    const itemShipMethods = order.items
      .map(it => String(it.shipping_method || '').trim())
      .filter(Boolean);
    const fallbackShip = String(order.shipping_method || '').trim();
    const unique = Array.from(
      new Set(itemShipMethods.length > 0 ? itemShipMethods : fallbackShip ? [fallbackShip] : [])
    );
    return unique.length > 0 ? unique.join(' / ') : '未指定物流';
  };

  return (
    <div className="space-y-4">
      {/* Top Action Header Bar */}
      <div className="ds-panel rounded-2xl p-4 md:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3 md:gap-4">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/12 border border-indigo-500/25 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
            <Globe className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-lg md:text-xl font-bold text-[var(--text-primary)] tracking-tight">
                網路訂單管理看板
              </h1>
              <span className="px-2 py-0.5 text-xs font-mono font-bold tabular-nums bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 rounded-md">
                待處理 {counts.all} 筆
              </span>
              {counts.overdue > 0 && (
                <span className="px-2 py-0.5 text-xs font-mono font-bold tabular-nums bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30 rounded-md">
                  逾期 {counts.overdue} 筆
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              高密度整單檢視、庫存健康比對、手動／Excel／明細文字匯入與一鍵 FIFO 扣存出貨
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={fetchOnlineOrders}
            disabled={isLoading}
            className="ds-btn ds-btn-secondary flex-1 sm:flex-none"
          >
            <RefreshCcw className={`w-3.5 h-3.5 text-sky-600 dark:text-sky-400 ${isLoading ? 'animate-spin' : ''}`} />
            <span>同步最新訂單</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAddModalTab('manual');
              setIsAddModalOpen(true);
            }}
            className="ds-btn bg-indigo-600 hover:bg-indigo-500 text-white font-bold flex-1 sm:flex-none"
          >
            <Plus className="w-4 h-4" />
            <span>新增網路訂單</span>
          </button>
        </div>
      </div>

      {/* Primary Workspace Switcher */}
      <div className="flex items-center justify-between border-b border-[var(--border-hairline)] gap-2 overflow-x-auto">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setWorkspaceTab('orders')}
            className={`px-3.5 md:px-4 min-h-[44px] md:min-h-[40px] text-xs sm:text-sm font-bold border-b-2 transition-colors flex items-center gap-2 shrink-0 cursor-pointer ${
              workspaceTab === 'orders'
                ? 'border-indigo-500 text-indigo-600 dark:text-white'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Globe className="w-4 h-4" />
            <span>訂單作業看板 ({groupedOrders.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setWorkspaceTab('items_summary')}
            className={`px-3.5 md:px-4 min-h-[44px] md:min-h-[40px] text-xs sm:text-sm font-bold border-b-2 transition-colors flex items-center gap-2 shrink-0 cursor-pointer ${
              workspaceTab === 'items_summary'
                ? 'border-indigo-500 text-indigo-600 dark:text-white'
                : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" />
            <span>全單商品需求彙整 (製作訂貨單)</span>
            {consolidatedOrderItems.some(i => i.shortfall_qty > 0) && (
              <span className="px-1.5 py-0.5 text-[10px] font-mono font-bold tabular-nums bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30 rounded">
                {consolidatedOrderItems.filter(i => i.shortfall_qty > 0).length} 缺貨
              </span>
            )}
          </button>
        </div>

        {/* Quick secondary import triggers on desktop */}
        <div className="hidden lg:flex items-center gap-1.5 pb-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setAddModalTab('excel');
              setIsAddModalOpen(true);
            }}
            className="ds-btn ds-btn-secondary !h-8 !min-h-[32px] !text-[11px]"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>上傳 Excel/CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setAddModalTab('paste');
              setIsAddModalOpen(true);
            }}
            className="ds-btn ds-btn-secondary !h-8 !min-h-[32px] !text-[11px]"
          >
            <Layers className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span>貼上明細解析</span>
          </button>
        </div>
      </div>

      {/* ================================================================ */}
      {/* TAB 1: ORDERS BOARD                                              */}
      {/* ================================================================ */}
      {workspaceTab === 'orders' && (
        <div className="space-y-4">
          {/* Collapsible Fetch / Anomaly Report Strip */}
          {(orderFetchSummary || cleanableDuplicateInfo.hasCleanable) && (
            <div className="ds-panel rounded-xl px-4 py-3 text-xs space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <Layers className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span className="font-bold text-[var(--text-primary)]">訂單查重與品號健康檢查</span>
                  {orderFetchSummary?.fetchedAt && (
                    <span className="text-[11px] font-mono text-[var(--text-muted)] tabular-nums">
                      更新 {format(new Date(orderFetchSummary.fetchedAt), 'HH:mm:ss')}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setShowFetchReport(prev => !prev)}
                    className="ds-icon-btn ds-btn-ghost"
                    title={showFetchReport ? '收合報告' : '展開報告'}
                  >
                    {showFetchReport ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </button>
                  {orderFetchSummary && (
                    <button
                      type="button"
                      onClick={clearOrderFetchSummary}
                      className="ds-icon-btn ds-btn-ghost"
                      title="關閉此報告"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {showFetchReport && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--border-hairline)]">
                  {orderFetchSummary && (
                    <>
                      <span className="px-2.5 py-1 rounded-md ds-panel-elevated text-[var(--text-primary)] font-mono tabular-nums">
                        讀取 {orderFetchSummary.totalUniqueOrders} 筆
                      </span>
                      <span className="px-2.5 py-1 rounded-md bg-emerald-500/12 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 font-mono tabular-nums">
                        新單 {orderFetchSummary.newOrderCount} 筆
                      </span>
                      {orderFetchSummary.duplicateOrderCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setStatusStrip('ISSUES')}
                          className="px-2.5 py-1 rounded-md bg-amber-500/12 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-semibold hover:bg-amber-500/20 cursor-pointer"
                        >
                          相同品項單號 {orderFetchSummary.duplicateOrderCount} 筆 (點擊篩選)
                        </button>
                      )}
                      {orderFetchSummary.alreadyShippedOrderIds.length > 0 && (
                        <span className="px-2.5 py-1 rounded-md bg-rose-500/12 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-mono tabular-nums">
                          歷史已出貨 {orderFetchSummary.alreadyShippedOrderIds.length} 筆
                        </span>
                      )}
                      {orderFetchSummary.invalidProductIdCount > 0 && (
                        <span className="px-2.5 py-1 rounded-md bg-rose-500/12 border border-rose-500/30 text-rose-700 dark:text-rose-300 font-mono tabular-nums">
                          品號異常 {orderFetchSummary.invalidProductIdCount} 項
                        </span>
                      )}
                    </>
                  )}

                  {orderFetchSummary && orderFetchSummary.invalidProductIdFixableCount > 0 && (
                    <button
                      type="button"
                      onClick={() => fixAllInvalidProductIds()}
                      className="ds-btn bg-indigo-600 hover:bg-indigo-500 text-white"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>一鍵修正可比對品號 ({orderFetchSummary.invalidProductIdFixableCount})</span>
                    </button>
                  )}

                  {cleanableDuplicateInfo.hasCleanable && (
                    <button
                      type="button"
                      onClick={() =>
                        setConfirmDeduplicateModal({
                          count: cleanableDuplicateInfo.duplicateRowCount,
                          affectedOrders: cleanableDuplicateInfo.affectedOrderCount
                        })
                      }
                      className="ds-btn bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold sm:ml-auto"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>一鍵清理重複行 ({cleanableDuplicateInfo.duplicateRowCount} 項)</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Status Strip Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 custom-scrollbar">
            {statusTabs.map(tab => {
              const isActive = statusStrip === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusStrip(tab.id)}
                  className={`px-3 min-h-[44px] md:min-h-[36px] rounded-lg text-xs font-bold border transition-colors shrink-0 flex items-center gap-2 cursor-pointer ${
                    isActive
                      ? 'bg-indigo-500/15 border-indigo-500 text-indigo-700 dark:text-white'
                      : 'ds-panel text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`px-1.5 py-0.5 text-[11px] font-mono tabular-nums rounded ${
                      isActive
                        ? 'bg-indigo-600 text-white font-bold'
                        : tab.tone === 'rose' && tab.count > 0
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : tab.tone === 'amber' && tab.count > 0
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                            : 'bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Filter & Sort Toolbar */}
          <div className="ds-panel rounded-xl p-3 space-y-2.5">
            <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center text-xs">
              <div className="md:col-span-5 relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="搜尋訂單編號、買家、品名、規格、商品編號..."
                  className="ds-input !pl-9 !pr-9"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1"
                    aria-label="清除搜尋"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="md:col-span-2">
                <select
                  value={platformFilter}
                  onChange={e => setPlatformFilter(e.target.value)}
                  className="ds-input"
                >
                  <option value="ALL">所有平台 ({availablePlatforms.length})</option>
                  {availablePlatforms.map(p => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <select
                  value={shippingFilter}
                  onChange={e => setShippingFilter(e.target.value)}
                  className="ds-input"
                >
                  <option value="ALL">所有物流 ({availableShippingMethods.length || '全部'})</option>
                  {availableShippingMethods.map(m => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-3 flex items-center gap-1.5">
                <ArrowUpDown className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <select
                  value={sortType}
                  onChange={e => setSortType(e.target.value as any)}
                  className="ds-input"
                >
                  <option value="deadline_asc">最晚出貨期限：近 ➔ 遠</option>
                  <option value="deadline_desc">最晚出貨期限：遠 ➔ 近</option>
                  <option value="status">狀態緊急度優先</option>
                  <option value="created_desc">下單時間：最新 ➔ 最舊</option>
                  <option value="created_asc">下單時間：最舊 ➔ 最新</option>
                  <option value="amount_desc">訂單金額：高 ➔ 低</option>
                  <option value="amount_asc">訂單金額：低 ➔ 高</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] pt-2 border-t border-[var(--border-hairline)]">
              <span>
                顯示{' '}
                <strong className="font-mono tabular-nums text-indigo-600 dark:text-indigo-300">
                  {filteredAndSortedOrders.length}
                </strong>{' '}
                / {groupedOrders.length} 筆訂單
              </span>
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setPlatformFilter('ALL');
                    setShippingFilter('ALL');
                    setStatusStrip('ALL');
                  }}
                  className="text-indigo-600 dark:text-indigo-400 hover:underline font-semibold cursor-pointer"
                >
                  重置篩選條件
                </button>
              )}
            </div>
          </div>

          {/* Empty State */}
          {groupedOrders.length === 0 ? (
            <div className="ds-panel rounded-xl py-16 px-4 text-center space-y-3">
              <Flame className="w-10 h-10 text-[var(--text-muted)] mx-auto" />
              <p className="text-sm font-semibold text-[var(--text-primary)]">目前尚無任何待處理的網路訂單</p>
              <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setAddModalTab('manual');
                    setIsAddModalOpen(true);
                  }}
                  className="ds-btn bg-indigo-600 hover:bg-indigo-500 text-white"
                >
                  + 手動建立第一筆訂單
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddModalTab('excel');
                    setIsAddModalOpen(true);
                  }}
                  className="ds-btn ds-btn-secondary"
                >
                  匯入 Excel / CSV
                </button>
              </div>
            </div>
          ) : filteredAndSortedOrders.length === 0 ? (
            <div className="ds-panel rounded-xl py-14 px-4 text-center space-y-2">
              <Search className="w-9 h-9 text-[var(--text-muted)] mx-auto" />
              <p className="text-sm text-[var(--text-secondary)]">找不到符合目前篩選條件的訂單</p>
            </div>
          ) : (
            <>
              {/* DESKTOP: High-Density Single-Row Order Table */}
              <div className="hidden md:block ds-panel rounded-xl overflow-x-auto custom-scrollbar">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)] font-bold">
                      <th className="py-3 px-3.5 whitespace-nowrap">平台 / 訂單編號</th>
                      <th className="py-3 px-3 whitespace-nowrap">買家 / 物流</th>
                      <th className="py-3 px-3 min-w-[320px]">訂購品項與庫存健康</th>
                      <th className="py-3 px-3 whitespace-nowrap">最晚出貨 / 狀態</th>
                      <th className="py-3 px-3 text-right whitespace-nowrap">金額 / 進貨成本</th>
                      <th className="py-3 px-3.5 text-right whitespace-nowrap">作業操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {filteredAndSortedOrders.map(order => {
                      const isShopee = order.platform === '蝦皮購物';
                      const isMomo = order.platform === 'MOMO購物網';
                      const statusStyle = getStatusBadgeStyle(order.order_status);
                      const orderPrice = getOrderPrice(order);
                      const evalInfo = orderEvalMap.get(order.order_id);
                      const shippingText = getShippingText(order);
                      const isShippingThis = shippingOrderIds.has(String(order.order_id));

                      return (
                        <tr
                          key={order.order_id}
                          className="hover:bg-[var(--bg-surface-hover)] transition-colors align-top"
                        >
                          {/* Col 1: Platform & Order ID */}
                          <td className="py-3 px-3.5 space-y-1.5">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                  isShopee
                                    ? 'bg-orange-500/12 text-orange-700 dark:text-orange-300 border-orange-500/30'
                                    : isMomo
                                      ? 'bg-pink-500/12 text-pink-700 dark:text-pink-300 border-pink-500/30'
                                      : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                }`}
                              >
                                {order.platform}
                              </span>
                              {evalInfo?.isDuplicate && (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                  重複單號
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(order)}
                              className="font-mono font-bold text-[var(--text-primary)] hover:text-indigo-600 dark:hover:text-indigo-300 text-left block break-all cursor-pointer"
                            >
                              {order.order_id}
                            </button>
                            {order.created_at && (
                              <span className="block text-[10px] font-mono text-[var(--text-muted)] tabular-nums">
                                {order.created_at}
                              </span>
                            )}
                          </td>

                          {/* Col 2: Buyer & Shipping */}
                          <td className="py-3 px-3 space-y-1.5">
                            <div className="flex items-center gap-1.5 text-[var(--text-primary)] font-semibold">
                              <User className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400 shrink-0" />
                              <span className="truncate max-w-[140px]" title={order.customer_name}>
                                {order.customer_name || '顧客'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-teal-700 dark:text-teal-300">
                              <Truck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
                              <span className="truncate max-w-[140px]" title={shippingText}>
                                {shippingText}
                              </span>
                            </div>
                          </td>

                          {/* Col 3: Items Summary */}
                          <td className="py-3 px-3 space-y-1.5">
                            {order.items.map((item, idx) => {
                              const inv = getItemInventoryStatus(
                                item,
                                products,
                                stock,
                                purchaseOrders,
                                transactions
                              );
                              const spec = item.specification || inv.product?.specification || '';
                              const specOptions = getProductSpecifications(
                                item.product_id || item.product_name,
                                products,
                                stock
                              );

                              return (
                                <div
                                  key={idx}
                                  className="flex items-center justify-between gap-2 ds-panel-elevated rounded-lg px-2.5 py-1.5"
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span
                                        className="font-semibold text-[var(--text-primary)] truncate max-w-[260px]"
                                        title={item.product_name}
                                      >
                                        {item.product_name}
                                      </span>
                                      {specOptions.length > 0 ? (
                                        <select
                                          value={spec || ''}
                                          onChange={e =>
                                            updateOnlineOrderItemSpecification(
                                              order.order_id,
                                              idx,
                                              e.target.value
                                            )
                                          }
                                          className="bg-[var(--bg-input)] text-indigo-700 dark:text-indigo-200 border border-indigo-500/35 rounded px-1.5 py-0.5 text-[10px] font-semibold outline-none cursor-pointer"
                                        >
                                          <option value="">(未指定)</option>
                                          {specOptions.map(opt => (
                                            <option key={opt} value={opt}>
                                              {opt}
                                            </option>
                                          ))}
                                        </select>
                                      ) : spec ? (
                                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25">
                                          {spec}
                                        </span>
                                      ) : null}

                                      {item.has_invalid_product_id && item.suggested_product_id && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateOnlineOrderItemProductId(
                                              order.order_id,
                                              idx,
                                              item.suggested_product_id!
                                            )
                                          }
                                          className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
                                          title={`修正為 ${item.suggested_product_id}`}
                                        >
                                          修正品號
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2 shrink-0 font-mono tabular-nums">
                                    <span className="text-[var(--text-primary)] font-bold">×{item.quantity}</span>
                                    {!inv.product ? (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                        未建檔
                                      </span>
                                    ) : inv.statusInfo.isDiscontinued ? (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                                        停產
                                      </span>
                                    ) : inv.totalStock < inv.reqQty ? (
                                      <span
                                        className={`text-[10px] px-1.5 py-0.5 rounded border font-bold ${
                                          inv.onOrderQty >= inv.shortfall
                                            ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                            : 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30'
                                        }`}
                                      >
                                        缺 {inv.shortfall}
                                        {inv.onOrderQty > 0 ? ` (途${inv.onOrderQty})` : ''}
                                      </span>
                                    ) : (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25">
                                        足 ({inv.validStock})
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </td>

                          {/* Col 4: Deadline & Status */}
                          <td className="py-3 px-3 space-y-1.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`text-[11px] px-2 py-0.5 rounded font-semibold ${statusStyle.color}`}
                              >
                                {statusStyle.text}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingStatusOrder(order);
                                  setCustomStatusInput(order.raw_order_status || order.order_status);
                                }}
                                className="p-1.5 text-[var(--text-muted)] hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-[var(--bg-surface-hover)] rounded-md cursor-pointer"
                                title="手動修改狀態"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <div className="flex items-center gap-1 text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-300">
                              <Clock className="w-3 h-3 shrink-0" />
                              <span>{order.shipping_deadline || '未設定'}</span>
                            </div>
                          </td>

                          {/* Col 5: Price & Cost */}
                          <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap space-y-1">
                            <div className="font-bold text-indigo-600 dark:text-indigo-300 text-sm">
                              {orderPrice > 0 ? `$${orderPrice.toLocaleString()}` : '-'}
                            </div>
                            <div className="text-[11px] text-amber-700 dark:text-amber-300/90">
                              成本 {evalInfo?.hasAnyCost ? `$${evalInfo.totalCost.toLocaleString()}` : '未設'}
                            </div>
                          </td>

                          {/* Col 6: Actions */}
                          <td className="py-3 px-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedOrder(order)}
                                className="ds-btn ds-btn-secondary !h-8 !min-h-[32px] !px-2.5"
                              >
                                詳情
                              </button>
                              <button
                                type="button"
                                disabled={isShippingThis}
                                onClick={() => handleShipOrder(order)}
                                className={`ds-btn !h-8 !min-h-[32px] !px-3 ${
                                  isShippingThis
                                    ? 'ds-btn-secondary opacity-50'
                                    : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                                }`}
                              >
                                {isShippingThis ? (
                                  <span>處理中...</span>
                                ) : (
                                  <>
                                    <Truck className="w-3.5 h-3.5" />
                                    <span>出貨</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteOrderModal(order)}
                                className="ds-icon-btn ds-btn-secondary !h-8 !w-8 !min-h-[32px] !min-w-[32px] text-[var(--text-muted)] hover:text-rose-600 dark:hover:text-rose-400"
                                title="刪除訂單"
                                aria-label="刪除訂單"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* MOBILE: Touch-Friendly Single-Layer Cards */}
              <div className="md:hidden space-y-3">
                {filteredAndSortedOrders.map(order => {
                  const isShopee = order.platform === '蝦皮購物';
                  const isMomo = order.platform === 'MOMO購物網';
                  const statusStyle = getStatusBadgeStyle(order.order_status);
                  const orderPrice = getOrderPrice(order);
                  const evalInfo = orderEvalMap.get(order.order_id);
                  const shippingText = getShippingText(order);
                  const isShippingThis = shippingOrderIds.has(String(order.order_id));

                  return (
                    <div
                      key={order.order_id}
                      className="ds-panel rounded-xl p-4 space-y-3"
                    >
                      {/* Card Top */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                                isShopee
                                  ? 'bg-orange-500/12 text-orange-700 dark:text-orange-300 border-orange-500/30'
                                  : isMomo
                                    ? 'bg-pink-500/12 text-pink-700 dark:text-pink-300 border-pink-500/30'
                                    : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              }`}
                            >
                              {order.platform}
                            </span>
                            <span className="font-mono font-bold text-xs text-[var(--text-primary)] break-all">
                              {order.order_id}
                            </span>
                            {evalInfo?.isDuplicate && (
                              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                重複
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-3 text-xs text-[var(--text-secondary)] flex-wrap">
                            <span className="flex items-center gap-1">
                              <User className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                              {order.customer_name || '顧客'}
                            </span>
                            <span className="flex items-center gap-1 text-teal-700 dark:text-teal-300">
                              <Truck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                              {shippingText}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <span className={`text-[11px] px-2 py-0.5 rounded font-semibold ${statusStyle.color}`}>
                            {statusStyle.text}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingStatusOrder(order);
                              setCustomStatusInput(order.raw_order_status || order.order_status);
                            }}
                            className="ds-icon-btn ds-btn-ghost"
                            aria-label="修改狀態"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* Card Items */}
                      <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)]">
                        {order.items.map((item, idx) => {
                          const inv = getItemInventoryStatus(
                            item,
                            products,
                            stock,
                            purchaseOrders,
                            transactions
                          );
                          return (
                            <div
                              key={idx}
                              onClick={() => setSelectedOrder(order)}
                              className="flex items-center justify-between gap-2 text-xs ds-panel-elevated rounded-lg p-2.5 cursor-pointer"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="font-semibold text-[var(--text-primary)] break-words">
                                  {item.product_name}
                                </p>
                                {item.specification && (
                                  <span className="text-[11px] text-indigo-600 dark:text-indigo-300">
                                    規格: {item.specification}
                                  </span>
                                )}
                              </div>
                              <div className="text-right shrink-0 font-mono tabular-nums space-y-0.5">
                                <span className="block font-bold text-[var(--text-primary)]">×{item.quantity}</span>
                                {!inv.product ? (
                                  <span className="text-[10px] text-amber-700 dark:text-amber-300">未建檔</span>
                                ) : inv.totalStock < inv.reqQty ? (
                                  <span className="text-[10px] text-rose-600 dark:text-rose-300 font-bold">
                                    缺 {inv.shortfall}
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-emerald-700 dark:text-emerald-300">
                                    足 ({inv.validStock})
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Card Meta & 44px Touch Footer */}
                      <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2.5">
                        <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                          <span className="text-amber-700 dark:text-amber-300 flex items-center gap-1">
                            <Clock className="w-3.5 h-3.5" />
                            {order.shipping_deadline || '未設期限'}
                          </span>
                          <div className="flex items-center gap-3">
                            <span className="text-[var(--text-muted)] text-[11px]">
                              成本 {evalInfo?.hasAnyCost ? `$${evalInfo.totalCost.toLocaleString()}` : '-'}
                            </span>
                            <span className="font-bold text-indigo-600 dark:text-indigo-300">
                              {orderPrice > 0 ? `$${orderPrice.toLocaleString()}` : '-'}
                            </span>
                          </div>
                        </div>

                        <div className="grid grid-cols-12 gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedOrder(order)}
                            className="col-span-4 ds-btn ds-btn-secondary"
                          >
                            詳情
                          </button>
                          <button
                            type="button"
                            disabled={isShippingThis}
                            onClick={() => handleShipOrder(order)}
                            className="col-span-6 ds-btn bg-indigo-600 hover:bg-indigo-500 text-white font-bold"
                          >
                            <Truck className="w-4 h-4" />
                            <span>{isShippingThis ? '出貨中...' : '立即出貨'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteOrderModal(order)}
                            className="col-span-2 ds-btn ds-btn-secondary text-[var(--text-muted)] hover:text-rose-600 dark:hover:text-rose-400"
                            aria-label="刪除訂單"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================ */}
      {/* TAB 2: CONSOLIDATED ITEMS DEMAND SUMMARY                         */}
      {/* ================================================================ */}
      {workspaceTab === 'items_summary' && (
        <div className="space-y-4">
          {/* KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="ds-panel rounded-xl p-3.5 space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)] font-medium block">需求商品品項數</span>
              <span className="text-xl font-bold text-indigo-600 dark:text-indigo-400 font-mono tabular-nums">
                {consolidatedOrderItems.length}{' '}
                <span className="text-xs font-sans font-normal text-[var(--text-muted)]">種</span>
              </span>
            </div>
            <div className="ds-panel rounded-xl p-3.5 space-y-1">
              <span className="text-[11px] text-[var(--text-secondary)] font-medium block">網路訂單總需求件數</span>
              <span className="text-xl font-bold text-sky-600 dark:text-sky-400 font-mono tabular-nums">
                {consolidatedOrderItems.reduce((a, c) => a + c.total_ordered_qty, 0)}{' '}
                <span className="text-xs font-sans font-normal text-[var(--text-muted)]">件</span>
              </span>
            </div>
            <div className="ds-panel rounded-xl border-amber-500/30 p-3.5 space-y-1">
              <span className="text-[11px] text-amber-700 dark:text-amber-300 font-medium block">扣在途後淨缺貨品項</span>
              <span className="text-xl font-bold text-amber-600 dark:text-amber-400 font-mono tabular-nums">
                {consolidatedOrderItems.filter(i => i.net_shortfall_qty > 0).length}{' '}
                <span className="text-xs font-sans font-normal text-[var(--text-muted)]">
                  種 (總缺 {consolidatedOrderItems.filter(i => i.shortfall_qty > 0).length})
                </span>
              </span>
            </div>
            <div className="ds-panel rounded-xl border-emerald-500/30 p-3.5 space-y-1">
              <span className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium block">預估淨缺貨採購金額</span>
              <span className="text-xl font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                ${consolidatedOrderItems.reduce((a, c) => a + c.cost_price * c.net_shortfall_qty, 0).toLocaleString()}
              </span>
            </div>
          </div>

          {/* Supplier-Grouped Shortfall -> PO Transfer Cards */}
          {vendorRestockGroups.length > 0 && (
            <div className="ds-panel rounded-xl border-indigo-500/25 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-indigo-500/12 border border-indigo-500/25 flex items-center justify-center text-indigo-600 dark:text-indigo-300 shrink-0">
                    <ShoppingCart className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">缺貨商品依供應商轉建立採購單</h3>
                    <p className="text-xs text-[var(--text-secondary)]">
                      已自動扣除未到貨的在途採購數量；點選單一供應商即可直接帶入淨缺貨明細至採購單
                    </p>
                  </div>
                </div>
                <span className="text-xs font-mono tabular-nums text-indigo-600 dark:text-indigo-300 font-bold shrink-0">
                  共 {vendorRestockGroups.filter(g => g.transferableItems.length > 0).length} 家待補貨廠商
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {vendorRestockGroups.map(group => {
                  const isExpanded = Boolean(expandedVendorGroups[group.groupKey]);
                  const hasTransferable = group.transferableItems.length > 0;
                  const threshold = group.freeShippingThreshold;
                  const thresholdDiff = threshold ? Math.max(0, threshold - group.estimatedCost) : 0;
                  const thresholdMet = Boolean(threshold && group.estimatedCost >= threshold);

                  return (
                    <div
                      key={group.groupKey}
                      className={`rounded-xl border p-3.5 flex flex-col justify-between gap-3 ${
                        hasTransferable
                          ? 'ds-panel-elevated border-[var(--border-strong)]'
                          : 'ds-panel-elevated opacity-75'
                      }`}
                    >
                      <div className="space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Building2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                              <span className="font-bold text-sm text-[var(--text-primary)] break-words">
                                {group.vendor_name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 mt-1 text-[11px] text-[var(--text-secondary)] font-mono tabular-nums flex-wrap">
                              {hasTransferable ? (
                                <>
                                  <span className="text-amber-700 dark:text-amber-300 font-bold">
                                    待補 {group.transferableItems.length} 品項 / {group.totalNetUnits} 件
                                  </span>
                                  <span>•</span>
                                  <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                                    預估 ${group.estimatedCost.toLocaleString()}
                                  </span>
                                </>
                              ) : (
                                <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                                  缺貨品項已由在途採購覆蓋
                                </span>
                              )}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedVendorGroups(prev => ({
                                ...prev,
                                [group.groupKey]: !prev[group.groupKey]
                              }))
                            }
                            className="ds-icon-btn ds-btn-secondary shrink-0"
                            title={isExpanded ? '收合品項明細' : '展開品項明細'}
                          >
                            {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                          </button>
                        </div>

                        {/* Free shipping threshold status */}
                        {hasTransferable && threshold ? (
                          <div className="px-2.5 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11px] font-mono tabular-nums flex items-center justify-between gap-2">
                            <span className="text-[var(--text-secondary)]">免運門檻 ${threshold.toLocaleString()}</span>
                            {thresholdMet ? (
                              <span className="text-emerald-700 dark:text-emerald-300 font-bold">已達免運</span>
                            ) : (
                              <span className="text-amber-700 dark:text-amber-300 font-bold">
                                還差 ${thresholdDiff.toLocaleString()} 達免運
                              </span>
                            )}
                          </div>
                        ) : null}

                        {/* In-transit / paused notice */}
                        {(group.coveredByInTransitCount > 0 || group.pausedCount > 0) && (
                          <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-2 flex-wrap">
                            {group.coveredByInTransitCount > 0 && (
                              <span className="text-sky-600 dark:text-sky-300">
                                在途已足 {group.coveredByInTransitCount} 項
                              </span>
                            )}
                            {group.pausedCount > 0 && (
                              <span className="text-rose-600 dark:text-rose-300">
                                停產/暫缺排除 {group.pausedCount} 項
                              </span>
                            )}
                          </div>
                        )}

                        {/* Compact / Expandable item preview */}
                        {isExpanded ? (
                          <div className="space-y-1.5 pt-2 border-t border-[var(--border-hairline)] max-h-48 overflow-y-auto custom-scrollbar">
                            {group.items.map((it, iIdx) => (
                              <div
                                key={`${group.groupKey}-${iIdx}`}
                                className="flex items-center justify-between gap-2 text-[11px] bg-[var(--bg-surface)] px-2.5 py-1.5 rounded-lg border border-[var(--border-hairline)]"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="text-[var(--text-primary)] font-medium truncate">{it.product_name}</p>
                                  <span className="text-[10px] text-[var(--text-muted)] font-mono">
                                    {it.specification ? `${it.specification} • ` : ''}
                                    總缺 {it.shortfall_qty}
                                    {it.on_order_qty > 0 ? ` / 在途 ${it.on_order_qty}` : ''}
                                  </span>
                                </div>
                                <div className="shrink-0 font-mono tabular-nums text-right">
                                  {it.is_paused ? (
                                    <span className="text-rose-600 dark:text-rose-300 font-bold">停供</span>
                                  ) : it.net_shortfall_qty > 0 ? (
                                    <span className="text-amber-700 dark:text-amber-300 font-bold">
                                      補 {it.net_shortfall_qty} {it.unit}
                                    </span>
                                  ) : (
                                    <span className="text-sky-600 dark:text-sky-300">在途覆蓋</span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          hasTransferable && (
                            <p className="text-[11px] text-[var(--text-secondary)] truncate">
                              包含：{group.transferableItems.slice(0, 3).map(it => `${it.product_name}×${it.net_shortfall_qty}`).join('、')}
                              {group.transferableItems.length > 3 ? ` 等 ${group.transferableItems.length} 項` : ''}
                            </p>
                          )
                        )}
                      </div>

                      <button
                        type="button"
                        disabled={!hasTransferable}
                        onClick={() => handleTransferVendorToPO(group)}
                        className={`ds-btn w-full ${
                          hasTransferable
                            ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
                            : 'ds-btn-secondary opacity-50'
                        }`}
                      >
                        <span>
                          {group.isUnassigned ? '帶入品項並選擇供應商' : '轉入建立採購單'}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Toolbar */}
          <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between ds-panel p-3 rounded-xl text-xs">
            <div className="flex flex-col sm:flex-row gap-2 flex-1">
              <div className="relative flex-1">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
                <input
                  type="text"
                  placeholder="搜尋品名、編號、規格、供應商或訂單號..."
                  value={summarySearchQuery}
                  onChange={e => setSummarySearchQuery(e.target.value)}
                  className="ds-input !pl-9 !pr-9"
                />
                {summarySearchQuery && (
                  <button
                    type="button"
                    onClick={() => setSummarySearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1"
                    aria-label="清除搜尋"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={summaryVendorFilter}
                onChange={e => setSummaryVendorFilter(e.target.value)}
                className="ds-input sm:w-48"
              >
                <option value="ALL">所有供應商 ({summaryVendorOptions.length})</option>
                {summaryVendorOptions.map(v => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setSummaryOnlyShortfall(!summaryOnlyShortfall)}
                className={`ds-btn shrink-0 ${
                  summaryOnlyShortfall
                    ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold'
                    : 'ds-btn-secondary'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>僅看缺貨 ({consolidatedOrderItems.filter(i => i.shortfall_qty > 0).length})</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 justify-end">
              <button
                type="button"
                onClick={copySummaryForExcel}
                className="ds-btn bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 flex-1 sm:flex-none"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>複製至 Excel</span>
              </button>
              <button
                type="button"
                onClick={exportSummaryToExcel}
                className="ds-btn bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex-1 sm:flex-none"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>下載 CSV</span>
              </button>
            </div>
          </div>

          {filteredConsolidatedItems.length === 0 ? (
            <div className="text-center py-14 ds-panel rounded-xl space-y-2">
              <ShoppingBag className="w-10 h-10 text-[var(--text-muted)] mx-auto" />
              <p className="text-sm text-[var(--text-secondary)]">目前沒有符合條件的彙整商品</p>
            </div>
          ) : (
            <>
              {/* Mobile Summary Cards */}
              <div className="md:hidden space-y-3">
                {filteredConsolidatedItems.map((item, idx) => {
                  const isShortfall = item.shortfall_qty > 0;
                  const subtotal = (item.cost_price || 0) * item.shortfall_qty;
                  return (
                    <div
                      key={`mob-sum-${idx}`}
                      className={`ds-panel rounded-xl p-4 space-y-2.5 text-xs ${
                        isShortfall ? 'border-amber-500/40' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="font-bold text-[var(--text-primary)] text-sm break-words">{item.product_name}</p>
                          <div className="flex items-center gap-1.5 flex-wrap font-mono text-[11px]">
                            <span className="text-[var(--text-muted)]">{item.product_id}</span>
                            {item.specification && (
                              <span className="text-indigo-700 dark:text-indigo-300 bg-indigo-500/12 px-1.5 py-0.5 rounded border border-indigo-500/25">
                                {item.specification}
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[var(--text-secondary)]">供應商：{item.vendor_name}</p>
                        </div>
                        {isShortfall ? (
                          <span className="px-2 py-0.5 bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30 rounded font-mono font-bold tabular-nums shrink-0">
                            補 {item.shortfall_qty} {item.unit}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 rounded font-bold shrink-0">
                            充裕
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2 ds-panel-elevated rounded-lg p-2.5 font-mono tabular-nums">
                        <div>
                          <span className="block text-[10px] text-[var(--text-muted)]">需求量</span>
                          <span className="font-bold text-sky-600 dark:text-sky-400">
                            {item.total_ordered_qty} {item.unit}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-[var(--text-muted)]">現有庫存</span>
                          <span
                            className={
                              item.current_stock_qty >= item.total_ordered_qty
                                ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                                : 'text-amber-600 dark:text-amber-400 font-bold'
                            }
                          >
                            {item.current_stock_qty} {item.unit}
                          </span>
                        </div>
                        <div>
                          <span className="block text-[10px] text-[var(--text-muted)]">採購預算</span>
                          <span className="font-bold text-emerald-600 dark:text-emerald-400">
                            ${subtotal.toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Summary Table */}
              <div className="hidden md:block overflow-x-auto rounded-xl ds-panel custom-scrollbar">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-[var(--bg-surface-elevated)] text-[var(--text-secondary)] border-b border-[var(--border-hairline)] font-bold">
                      <th className="p-3">商品名稱 / 編號 / 規格</th>
                      <th className="p-3">供應商</th>
                      <th className="p-3 text-right">需求總量</th>
                      <th className="p-3 text-right">現有庫存</th>
                      <th className="p-3 text-center">建議訂購 (缺貨)</th>
                      <th className="p-3 text-center">在途採購</th>
                      <th className="p-3 text-right">預估進價</th>
                      <th className="p-3 text-right">預算小計</th>
                      <th className="p-3 text-center">訂單筆數</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {filteredConsolidatedItems.map((item, idx) => {
                      const isShortfall = item.shortfall_qty > 0;
                      const subtotal = (item.cost_price || 0) * item.shortfall_qty;
                      return (
                        <tr
                          key={idx}
                          className={`hover:bg-[var(--bg-surface-hover)] ${isShortfall ? 'bg-amber-500/[0.04]' : ''}`}
                        >
                          <td className="p-3">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-[var(--text-primary)]">{item.product_name}</span>
                              {item.is_non_system && (
                                <span className="px-1.5 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded text-[10px]">
                                  非系統
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5 font-mono text-[11px]">
                              <span className="text-[var(--text-muted)]">{item.product_id}</span>
                              {item.specification && (
                                <span className="text-indigo-700 dark:text-indigo-300 bg-indigo-500/12 px-1.5 py-0.5 rounded border border-indigo-500/25">
                                  {item.specification}
                                </span>
                              )}
                            </div>
                            {item.product_id && !item.is_non_system && (
                              <div className="mt-1">
                                <ProductSpecStockBadges productId={item.product_id} size="xs" />
                              </div>
                            )}
                          </td>
                          <td className="p-3 text-[var(--text-secondary)]">{item.vendor_name}</td>
                          <td className="p-3 text-right font-mono font-bold text-sky-600 dark:text-sky-400 tabular-nums">
                            {item.total_ordered_qty} {item.unit}
                          </td>
                          <td className="p-3 text-right font-mono font-bold tabular-nums">
                            <span
                              className={
                                item.current_stock_qty >= item.total_ordered_qty
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }
                            >
                              {item.current_stock_qty} {item.unit}
                            </span>
                          </td>
                          <td className="p-3 text-center font-mono tabular-nums">
                            {isShortfall ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-rose-500/12 text-rose-700 dark:text-rose-300 border border-rose-500/30 rounded font-bold">
                                需補 {item.shortfall_qty} {item.unit}
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 rounded font-semibold">
                                充裕
                              </span>
                            )}
                          </td>
                          <td className="p-3 text-center font-mono tabular-nums">
                            {(item.on_order_qty || 0) > 0 ? (
                              <span className="px-2 py-0.5 bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded font-bold">
                                {item.on_order_qty} {item.unit}
                              </span>
                            ) : (
                              <span className="text-[var(--text-muted)]">0</span>
                            )}
                          </td>
                          <td className="p-3 text-right font-mono text-[var(--text-secondary)] tabular-nums">
                            ${(item.cost_price || 0).toLocaleString()}
                          </td>
                          <td className="p-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            ${subtotal.toLocaleString()}
                          </td>
                          <td className="p-3 text-center font-mono tabular-nums">
                            <span
                              className="px-2 py-0.5 ds-panel-elevated text-[var(--text-primary)] rounded font-bold"
                              title={item.order_ids.join(', ')}
                            >
                              {item.orders_count} 筆
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================ */}
      {/* MODALS                                                           */}
      {/* ================================================================ */}

      {/* Add Online Order 3-mode Modal */}
      <AddOnlineOrderModal
        isOpen={isAddModalOpen}
        initialTab={addModalTab}
        onClose={() => setIsAddModalOpen(false)}
        products={products}
        stock={stock}
        purchaseOrders={purchaseOrders}
        transactions={transactions}
        existingOrders={onlineOrders}
        onSaveOrders={saveOnlineOrders}
        showToast={showToast}
      />

      {/* Order Detail Modal */}
      {selectedOrder && (
        <div className="ds-modal-backdrop !z-[70]">
          <div className="ds-modal-panel max-w-xl">
            <div className="p-4 border-b border-[var(--border-hairline)] flex items-center justify-between bg-[var(--bg-surface-elevated)]">
              <div className="flex items-center gap-2 min-w-0">
                <Globe className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <h3 className="text-sm font-bold text-[var(--text-primary)] truncate font-mono">
                  訂單詳情：{selectedOrder.order_id}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="ds-icon-btn ds-btn-ghost"
                aria-label="關閉"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-4 flex-1 overflow-y-auto custom-scrollbar">
              {duplicateOrderIdsSet.has(selectedOrder.order_id) && (
                <div className="bg-amber-500/12 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-bold text-amber-900 dark:text-amber-300">查重比對提醒：檢測到相同單號且品項相符</p>
                    {selectedOrderDupDetail?.duplicateItemDescriptions?.length ? (
                      <ul className="list-disc pl-4 text-[11px] space-y-0.5">
                        {selectedOrderDupDetail.duplicateItemDescriptions.map((desc, di) => (
                          <li key={di}>{desc}</li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-xs ds-panel-elevated p-3.5 rounded-xl">
                <div>
                  <span className="text-[var(--text-muted)] block mb-0.5">來源平台</span>
                  <span className="font-bold text-[var(--text-primary)]">{selectedOrder.platform}</span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block mb-0.5">訂單狀態</span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`px-2 py-0.5 rounded font-semibold ${getStatusBadgeStyle(selectedOrder.order_status).color}`}>
                      {getStatusBadgeStyle(selectedOrder.order_status).text}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingStatusOrder(selectedOrder);
                        setCustomStatusInput(selectedOrder.raw_order_status || selectedOrder.order_status);
                      }}
                      className="px-2 py-1 bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-[11px] rounded font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Edit2 className="w-3 h-3" /> 修改
                    </button>
                  </div>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block mb-0.5">收件人 / 買家</span>
                  <span className="font-bold text-[var(--text-primary)]">{selectedOrder.customer_name}</span>
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block mb-0.5">最晚出貨期限</span>
                  <span className="font-mono font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                    {selectedOrder.shipping_deadline || '未設定'}
                  </span>
                </div>
                {selectedOrder.created_at && (
                  <div>
                    <span className="text-[var(--text-muted)] block mb-0.5">下單時間</span>
                    <span className="font-mono text-[var(--text-secondary)] tabular-nums">{selectedOrder.created_at}</span>
                  </div>
                )}
                <div>
                  <span className="text-[var(--text-muted)] block mb-0.5">物流方式</span>
                  <span className="font-bold text-teal-700 dark:text-teal-300">{getShippingText(selectedOrder)}</span>
                </div>
              </div>

              <div className="space-y-2.5">
                <h4 className="text-xs font-bold text-[var(--text-secondary)] uppercase tracking-wider">
                  訂購商品品項 ({selectedOrder.items.length})
                </h4>
                {selectedOrder.items.map((item, idx) => {
                  const inv = getItemInventoryStatus(item, products, stock, purchaseOrders, transactions);
                  const spec = item.specification || inv.product?.specification || '';
                  const sysProd = (item.product_id ? productMap.get(item.product_id) : null) || inv.product;
                  const itemSpecOptions = getProductSpecifications(
                    item.product_id || item.product_name,
                    products,
                    stock
                  );
                  const isHealthy = !inv.isShortage && !inv.statusInfo.isPaused;
                  const isPoCovered = inv.isShortage && inv.onOrderQty >= inv.shortfall;

                  return (
                    <div key={idx} className="ds-panel-elevated rounded-xl p-3 space-y-2.5 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <p className="font-bold text-[var(--text-primary)]">{item.product_name}</p>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {item.product_id ? (
                              <span className="text-[10px] font-mono bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-secondary)] px-1.5 py-0.5 rounded">
                                ID: {item.product_id}
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  navigate(
                                    `/add-product?name=${encodeURIComponent(item.product_name)}&spec=${encodeURIComponent(spec || '')}`
                                  )
                                }
                                className="text-[10px] bg-indigo-600 hover:bg-indigo-500 text-white px-2 py-1 rounded flex items-center gap-1 font-semibold cursor-pointer"
                              >
                                <PlusCircle className="w-3 h-3" /> 新增為系統商品
                              </button>
                            )}
                            {item.has_invalid_product_id && item.suggested_product_id && (
                              <button
                                type="button"
                                onClick={() => {
                                  updateOnlineOrderItemProductId(
                                    selectedOrder.order_id,
                                    idx,
                                    item.suggested_product_id!
                                  );
                                  setSelectedOrder(prev => {
                                    if (!prev) return prev;
                                    const nextItems = [...prev.items];
                                    nextItems[idx] = {
                                      ...nextItems[idx],
                                      product_id: item.suggested_product_id!,
                                      has_invalid_product_id: false,
                                      suggested_product_id: undefined
                                    };
                                    return { ...prev, items: nextItems };
                                  });
                                }}
                                className="text-[10px] font-bold bg-indigo-600 hover:bg-indigo-500 text-white px-2 py-1 rounded flex items-center gap-1 cursor-pointer"
                              >
                                <Sparkles className="w-2.5 h-2.5" />
                                <span>修正品號 [{item.suggested_product_id}]</span>
                              </button>
                            )}
                            {itemSpecOptions.length > 0 ? (
                              <select
                                value={spec || ''}
                                onChange={e => {
                                  const newSpec = e.target.value;
                                  updateOnlineOrderItemSpecification(selectedOrder.order_id, idx, newSpec);
                                  setSelectedOrder(prev => {
                                    if (!prev) return prev;
                                    const nextItems = [...prev.items];
                                    nextItems[idx] = { ...nextItems[idx], specification: newSpec };
                                    return { ...prev, items: nextItems };
                                  });
                                }}
                                className="bg-[var(--bg-input)] text-indigo-700 dark:text-indigo-200 border border-indigo-500/40 rounded px-2 py-1 text-[11px] font-bold outline-none"
                              >
                                <option value="">(未指定規格)</option>
                                {itemSpecOptions.map(opt => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : spec ? (
                              <span className="text-[10px] bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 px-1.5 py-0.5 rounded border border-indigo-500/25">
                                規格: {spec}
                              </span>
                            ) : null}
                            {sysProd && (
                              <span className="text-[10px] bg-[var(--bg-surface)] text-[var(--text-secondary)] px-1.5 py-0.5 rounded border border-[var(--border-hairline)]">
                                供應商: {sysProd.vendor_id ? vendorsMap.get(sysProd.vendor_id) || sysProd.vendor_id : '未指定'}
                              </span>
                            )}
                          </div>
                        </div>
                        <span className="font-mono font-bold text-[var(--text-primary)] text-sm shrink-0 tabular-nums">
                          ×{item.quantity}
                        </span>
                      </div>

                      <div
                        className={`p-2.5 rounded-lg border text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                          isHealthy
                            ? 'bg-emerald-500/12 border-emerald-500/25 text-emerald-800 dark:text-emerald-200'
                            : isPoCovered
                              ? 'bg-amber-500/12 border-amber-500/25 text-amber-800 dark:text-amber-200'
                              : 'bg-rose-500/12 border-rose-500/25 text-rose-800 dark:text-rose-200'
                        }`}
                      >
                        <span className="font-semibold">
                          {inv.statusInfo.isDiscontinued
                            ? '商品已標註「停產」，禁止出貨'
                            : inv.statusInfo.isPaused
                              ? `商品「暫時缺貨」${inv.statusInfo.expectedDate ? ` (${inv.statusInfo.expectedDate})` : ''}`
                              : isHealthy
                                ? '庫存充足，可正常扣存出貨'
                                : `庫存短缺 ${inv.shortfall} 件`}
                        </span>
                        <span className="font-mono tabular-nums">
                          現貨 {inv.totalStock} · 在途 {inv.onOrderQty}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex justify-between items-center ds-panel-elevated p-3 rounded-xl text-sm">
                <span className="text-[var(--text-secondary)] font-medium">訂單成交總金額</span>
                <span className="font-mono font-bold text-indigo-600 dark:text-indigo-300 text-lg tabular-nums">
                  {getOrderPrice(selectedOrder) > 0 ? `$${getOrderPrice(selectedOrder).toLocaleString()}` : '未填寫'}
                </span>
              </div>
            </div>

            <div className="p-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] flex justify-end gap-2 pb-safe">
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="ds-btn ds-btn-secondary"
              >
                關閉
              </button>
              <button
                type="button"
                disabled={shippingOrderIds.has(String(selectedOrder.order_id))}
                onClick={() => handleShipOrder(selectedOrder)}
                className="ds-btn bg-indigo-600 hover:bg-indigo-500 text-white font-bold"
              >
                <Truck className="w-4 h-4" />
                <span>
                  {shippingOrderIds.has(String(selectedOrder.order_id))
                    ? '執行出貨中...'
                    : '執行整單出貨 (扣存並刪單)'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Manual Status Override Modal */}
      {editingStatusOrder && (
        <div className="ds-modal-backdrop !z-[85]">
          <div className="ds-modal-panel max-w-md border-indigo-500/35 p-4 md:p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
              <h3 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>修改訂單狀態 ({editingStatusOrder.order_id})</span>
              </h3>
              <button
                type="button"
                onClick={() => setEditingStatusOrder(null)}
                className="ds-icon-btn ds-btn-ghost"
                aria-label="關閉"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {['待出貨', '處理中', '已包裝', '暫緩出貨', '已逾期', '即將到期'].map(st => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setCustomStatusInput(st)}
                  className={`ds-btn !justify-between ${
                    customStatusInput === st
                      ? 'bg-indigo-600 text-white'
                      : 'ds-btn-secondary'
                  }`}
                >
                  <span>{st}</span>
                  {customStatusInput === st && <Check className="w-3.5 h-3.5" />}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-[var(--text-secondary)] block">自訂狀態文字：</label>
              <input
                type="text"
                value={customStatusInput}
                onChange={e => setCustomStatusInput(e.target.value)}
                placeholder="輸入自訂狀態..."
                className="ds-input"
              />
            </div>

            <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 pb-safe">
              <button
                type="button"
                onClick={async () => {
                  await updateOnlineOrderStatus(editingStatusOrder.order_id, '');
                  showToast(`🔄 已重置訂單 ${editingStatusOrder.order_id} 為自動計算狀態`);
                  setEditingStatusOrder(null);
                }}
                className="ds-btn ds-btn-secondary"
              >
                重置為自動計算
              </button>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setEditingStatusOrder(null)}
                  className="ds-btn ds-btn-ghost"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const statusToSave = customStatusInput.trim();
                    await updateOnlineOrderStatus(editingStatusOrder.order_id, statusToSave);
                    showToast(`✨ 訂單 ${editingStatusOrder.order_id} 狀態已更新`);
                    setEditingStatusOrder(null);
                  }}
                  className="ds-btn bg-indigo-600 hover:bg-indigo-500 text-white font-bold"
                >
                  確定儲存
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Force Shipment Confirmation Modal */}
      {confirmShipOrderModal && (
        <div className="ds-modal-backdrop !z-[90]">
          <div className="ds-modal-panel max-w-lg border-amber-500/40">
            <div className="p-4 border-b border-amber-500/20 bg-amber-500/12 flex items-center justify-between">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  庫存異常安全擋：訂單 {confirmShipOrderModal.order.order_id}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConfirmShipOrderModal(null)}
                className="ds-icon-btn ds-btn-ghost"
                aria-label="關閉"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 md:p-5 space-y-4 max-h-[60vh] overflow-y-auto custom-scrollbar text-xs">
              <div className="bg-amber-500/12 border border-amber-500/30 rounded-xl p-3 text-amber-900 dark:text-amber-200">
                <p className="font-bold mb-1">系統檢測出以下庫存異常：</p>
                <ul className="list-disc pl-5 space-y-1 text-rose-700 dark:text-rose-300 mt-1.5">
                  {confirmShipOrderModal.errors.map((err, idx) => (
                    <li key={idx}>{err}</li>
                  ))}
                </ul>
              </div>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                請問要暫緩出貨（先補貨或校正），或強制執行出貨（扣除可用庫存並寫入出貨紀錄）？
              </p>
            </div>
            <div className="p-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-elevated)] flex items-center justify-end gap-2.5 pb-safe">
              <button
                type="button"
                onClick={() => setConfirmShipOrderModal(null)}
                className="ds-btn ds-btn-secondary"
              >
                取消 / 暫緩出貨
              </button>
              <button
                type="button"
                disabled={shippingOrderIds.has(String(confirmShipOrderModal.order.order_id))}
                onClick={() => handleShipOrder(confirmShipOrderModal.order, true)}
                className="ds-btn bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
              >
                <Truck className="w-4 h-4" />
                <span>
                  {shippingOrderIds.has(String(confirmShipOrderModal.order.order_id))
                    ? '強行出貨中...'
                    : '強行繼續出貨'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Deduplicate Confirmation Modal */}
      {confirmDeduplicateModal && (
        <div className="ds-modal-backdrop !z-[95]">
          <div className="ds-modal-panel max-w-md border-amber-500/35 p-4 md:p-5 space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-amber-500/15 text-amber-600 dark:text-amber-400 rounded-xl shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  {confirmDeduplicateModal.orderId
                    ? `清理訂單 #${confirmDeduplicateModal.orderId} 重複品項`
                    : '清理全部重複訂單行（每項只留一筆）'}
                </h3>
                <p className="text-[var(--text-secondary)] leading-relaxed">
                  系統將自動比對品名、編號與數量，刪除多餘的重複商品列並同步試算表。
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 pb-safe">
              <button
                type="button"
                disabled={isDeduplicating}
                onClick={() => setConfirmDeduplicateModal(null)}
                className="ds-btn ds-btn-secondary"
              >
                取消
              </button>
              <button
                type="button"
                disabled={isDeduplicating}
                onClick={async () => {
                  setIsDeduplicating(true);
                  try {
                    await deduplicateOnlineOrders(confirmDeduplicateModal.orderId);
                    setConfirmDeduplicateModal(null);
                  } finally {
                    setIsDeduplicating(false);
                  }
                }}
                className="ds-btn bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeduplicating ? '清理中...' : '確認清理'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Order Confirmation Modal */}
      {confirmDeleteOrderModal && (
        <div className="ds-modal-backdrop !z-[100]">
          <div className="ds-modal-panel max-w-md border-rose-500/35 p-4 md:p-5 space-y-4 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2.5 bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30 rounded-xl shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">確認刪除此網路訂單？</h3>
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    刪除後將一併從看板與 Google 試算表移除此筆記錄（不扣減庫存）。
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isDeletingOrder}
                onClick={() => setConfirmDeleteOrderModal(null)}
                className="ds-icon-btn ds-btn-ghost"
                aria-label="關閉"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="ds-panel-elevated rounded-xl p-3 space-y-1.5">
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-muted)]">訂單編號</span>
                <span className="font-mono font-bold text-rose-600 dark:text-rose-300">
                  {confirmDeleteOrderModal.order_id}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-muted)]">平台 / 買家</span>
                <span className="font-bold text-[var(--text-primary)]">
                  {confirmDeleteOrderModal.platform} · {confirmDeleteOrderModal.customer_name}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[var(--text-muted)]">品項數量</span>
                <span className="font-mono text-[var(--text-secondary)]">
                  {confirmDeleteOrderModal.items.length} 項
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pb-safe">
              <button
                type="button"
                disabled={isDeletingOrder}
                onClick={() => setConfirmDeleteOrderModal(null)}
                className="ds-btn ds-btn-secondary"
              >
                取消保留
              </button>
              <button
                type="button"
                disabled={isDeletingOrder}
                onClick={async () => {
                  setIsDeletingOrder(true);
                  try {
                    await handleDeleteOrder(confirmDeleteOrderModal.order_id);
                    setConfirmDeleteOrderModal(null);
                  } finally {
                    setIsDeletingOrder(false);
                  }
                }}
                className="ds-btn bg-rose-600 hover:bg-rose-500 text-white font-bold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isDeletingOrder ? '刪除中...' : '確認刪除訂單'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
