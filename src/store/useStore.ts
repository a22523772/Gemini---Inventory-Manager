import { create } from 'zustand';
import { dbProducts, dbStock, dbVendors, dbSyncQueue, dbSettings, dbTransactions, dbOnlineOrders, dbPurchaseOrders, Product, Stock, Vendor, SyncItem, Transaction, OnlineOrder, PurchaseOrder, PurchaseOrderItem } from '../lib/db';
import { v4 as uuidv4 } from 'uuid';
import { format, subDays } from 'date-fns';

export const parseToDate = (dateVal?: any): Date | null => {
  if (!dateVal && dateVal !== 0) return null;
  if (dateVal instanceof Date) {
    return isNaN(dateVal.getTime()) ? null : dateVal;
  }
  if (typeof dateVal === 'number') {
    if (isNaN(dateVal)) return null;
    if (dateVal > 30000 && dateVal < 70000) {
      const d = new Date(Math.round((dateVal - 25569) * 86400 * 1000));
      return isNaN(d.getTime()) ? null : d;
    }
    if (dateVal > 1000000000 && dateVal < 10000000000) {
      return new Date(dateVal * 1000);
    }
    const d = new Date(dateVal);
    return isNaN(d.getTime()) ? null : d;
  }

  let str = String(dateVal).trim();
  if (!str || str === '-' || str === 'undefined' || str === 'null') return null;

  // Pure numeric string
  if (/^\d+(\.\d+)?$/.test(str)) {
    const num = Number(str);
    if (!isNaN(num)) {
      if (num > 30000 && num < 70000) {
        const d = new Date(Math.round((num - 25569) * 86400 * 1000));
        if (!isNaN(d.getTime())) return d;
      } else if (num > 1000000000 && num < 10000000000) {
        return new Date(num * 1000);
      } else if (num >= 10000000000) {
        return new Date(num);
      }
    }
  }

  // ISO string
  if (str.includes('T') || str.endsWith('Z')) {
    try {
      const d = new Date(str);
      if (!isNaN(d.getTime())) return d;
    } catch {}
  }

  // Check for AM / PM or Chinese 上午 / 下午
  let isPM = false;
  let isAM = false;
  if (/下午|pm|p\.m\./i.test(str)) {
    isPM = true;
    str = str.replace(/下午|pm|p\.m\./gi, ' ').trim();
  } else if (/上午|am|a\.m\./i.test(str)) {
    isAM = true;
    str = str.replace(/上午|am|a\.m\./gi, ' ').trim();
  }

  // Replace Chinese characters 年, 月 with / and remove 日
  str = str.replace(/[年月]/g, '/').replace(/日/g, ' ').trim();

  // Pattern: YYYY/MM/DD or YYYY-MM-DD or YYYY.MM.DD
  const ymdMatch = str.match(/^(\d{4})[\/\-\.](\d{1,2})[\/\-\.](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (ymdMatch) {
    const y = parseInt(ymdMatch[1], 10);
    const m = parseInt(ymdMatch[2], 10) - 1;
    const d = parseInt(ymdMatch[3], 10);
    let hh = ymdMatch[4] !== undefined ? parseInt(ymdMatch[4], 10) : 0;
    const mm = ymdMatch[5] !== undefined ? parseInt(ymdMatch[5], 10) : 0;
    const ss = ymdMatch[6] !== undefined ? parseInt(ymdMatch[6], 10) : 0;

    if (isPM && hh < 12) hh += 12;
    if (isAM && hh === 12) hh = 0;

    const dateObj = new Date(y, m, d, hh, mm, ss);
    if (!isNaN(dateObj.getTime())) return dateObj;
  }

  // Pattern: MM/DD/YYYY
  const mdyMatch = str.match(/^(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (mdyMatch) {
    const m = parseInt(mdyMatch[1], 10) - 1;
    const d = parseInt(mdyMatch[2], 10);
    const y = parseInt(mdyMatch[3], 10);
    let hh = mdyMatch[4] !== undefined ? parseInt(mdyMatch[4], 10) : 0;
    const mm = mdyMatch[5] !== undefined ? parseInt(mdyMatch[5], 10) : 0;
    const ss = mdyMatch[6] !== undefined ? parseInt(mdyMatch[6], 10) : 0;

    if (isPM && hh < 12) hh += 12;
    if (isAM && hh === 12) hh = 0;

    const dateObj = new Date(y, m, d, hh, mm, ss);
    if (!isNaN(dateObj.getTime())) return dateObj;
  }

  // Native Date fallback
  try {
    const d = new Date(str);
    if (!isNaN(d.getTime())) return d;
  } catch {}

  return null;
};

export const getTxTimestamp = (dateVal?: any): number => {
  const d = parseToDate(dateVal);
  return d ? d.getTime() : 0;
};

export const normalizeDateToYMD = (dateVal?: any): string => {
  const d = parseToDate(dateVal);
  return d ? format(d, 'yyyy-MM-dd') : '';
};

export const formatTxDate = (dateVal?: any): string => {
  if (!dateVal && dateVal !== 0) return '-';
  const rawStr = String(dateVal).trim();
  if (!rawStr || rawStr === '-' || rawStr === 'undefined' || rawStr === 'null') return '-';

  const d = parseToDate(dateVal);
  if (!d) return rawStr;

  return format(d, 'yyyy/M/d  HH:mm:ss');
};

export const getDominantDateSeparator = (_transactions?: Transaction[]): '/' => {
  return '/';
};

export const formatConsistentTxDate = (dateVal?: any, _preferredSeparator?: any): string => {
  const d = parseToDate(dateVal) || new Date();
  return format(d, 'yyyy/M/d  HH:mm:ss');
};

export type ProductAvailabilityStatus = 'normal' | 'out_of_stock' | 'discontinued';

export interface ProductStatusInfo {
  isPaused: boolean;
  status: ProductAvailabilityStatus;
  label: string;
  badgeClass: string;
  expectedDate?: string;
  isDiscontinued: boolean;
}

export const getProductStatusInfo = (p: any): ProductStatusInfo => {
  if (!p) return { isPaused: false, status: 'normal', label: '正常供應', badgeClass: 'bg-emerald-500/20 text-emerald-300', isDiscontinued: false };

  // Determine if out of stock or discontinued
  let isOut = false;
  if (p.is_discontinued || p.is_out_of_stock) {
    isOut = true;
  }

  const rawStatus = String(p.status || p['狀態'] || p.state || '').trim();
  if (rawStatus.includes('停產') || rawStatus.includes('缺貨') || rawStatus.toLowerCase() === 'discontinued' || rawStatus.toLowerCase() === 'out_of_stock') {
    isOut = true;
  }

  if (String(p['暫時停產'] || '').toUpperCase() === 'TRUE' || String(p['停產'] || '').toUpperCase() === 'TRUE' || String(p['暫時缺貨'] || '').toUpperCase() === 'TRUE' || String(p['缺貨'] || '').toUpperCase() === 'TRUE') {
    isOut = true;
  }

  if (isOut) {
    const expDate = String(p.expected_restock_date || p['預計進貨日'] || p['預計到貨日'] || '').trim();
    if (expDate) {
      return {
        isPaused: true,
        status: 'out_of_stock',
        label: `暫時缺貨 (預計 ${expDate} 到貨)`,
        badgeClass: 'bg-amber-500/25 text-amber-300 border border-amber-500/40',
        expectedDate: expDate,
        isDiscontinued: false
      };
    } else {
      return {
        isPaused: true,
        status: 'discontinued',
        label: '停產 (無預計進貨日)',
        badgeClass: 'bg-rose-500/25 text-rose-300 border border-rose-500/40',
        expectedDate: undefined,
        isDiscontinued: true
      };
    }
  }

  return { isPaused: false, status: 'normal', label: '正常供應', badgeClass: 'bg-emerald-500/20 text-emerald-300', isDiscontinued: false };
};

export const formatAdjustQuantity = (t: any): { display: string; delta: number; finalQty: number; isPositive: boolean } => {
  if (!t) return { display: '0=0', delta: 0, finalQty: 0, isPositive: true };

  // 1. Direct delta and final_quantity fields
  if (t.delta !== undefined && t.final_quantity !== undefined) {
    const delta = Number(t.delta);
    const finalQty = Number(t.final_quantity);
    const deltaStr = delta >= 0 ? `+${delta}` : `${delta}`;
    return { display: `${deltaStr}=${finalQty}`, delta, finalQty, isPositive: delta >= 0 };
  }

  const note = String(t.note || '');

  // 2. Pattern: [ +2=5 ] or +2=5 or -3=5 or 0=5
  const eqMatch = note.match(/([+-]?\d+)\s*=\s*(\d+)/);
  if (eqMatch) {
    const delta = parseInt(eqMatch[1], 10);
    const finalQty = parseInt(eqMatch[2], 10);
    const deltaStr = delta >= 0 ? `+${delta}` : `${delta}`;
    return { display: `${deltaStr}=${finalQty}`, delta, finalQty, isPositive: delta >= 0 };
  }

  // 3. Pattern: 原庫存 3 -> 5 or 3 → 5 or 原 3, 新 5
  const arrowMatch = note.match(/(?:原庫存|原數量|原)?[:：\s]*(\d+)\s*(?:->|→|至|到)\s*(?:校正為|調整為|新庫存|新數量|新)?[:：\s]*(\d+)/);
  if (arrowMatch) {
    const prev = parseInt(arrowMatch[1], 10);
    const finalQty = parseInt(arrowMatch[2], 10);
    const delta = finalQty - prev;
    const deltaStr = delta >= 0 ? `+${delta}` : `${delta}`;
    return { display: `${deltaStr}=${finalQty}`, delta, finalQty, isPositive: delta >= 0 };
  }

  // 4. Pattern: 變化量 +2
  const deltaMatch = note.match(/變化量\s*[:：]?\s*([+-]?\d+)/);
  if (deltaMatch) {
    const delta = parseInt(deltaMatch[1], 10);
    const finalQty = Number(t.quantity) || 0;
    const deltaStr = delta >= 0 ? `+${delta}` : `${delta}`;
    return { display: `${deltaStr}=${finalQty}`, delta, finalQty, isPositive: delta >= 0 };
  }

  // 5. Fallback: quantity is target stock
  const qty = Number(t.quantity) || 0;
  const deltaStr = qty >= 0 ? `+${qty}` : `${qty}`;
  return { display: `${deltaStr}=${qty}`, delta: qty, finalQty: qty, isPositive: qty >= 0 };
};

const normalizeKeys = (obj: any) => {
  if (!obj || typeof obj !== 'object') return obj;
  const result: any = {};
  for (const key of Object.keys(obj)) {
    const cleanKey = key.trim().toLowerCase();
    result[cleanKey] = typeof obj[key] === 'string' ? obj[key].trim() : obj[key];
  }
  return result;
};

export const calculateOrderStatus = (deadlineStr: string, manualStatus?: string): string => {
  if (manualStatus && manualStatus.trim() && manualStatus.trim() !== 'AUTO') {
    return manualStatus.trim();
  }

  if (!deadlineStr) return '待出貨';

  const cleanStr = deadlineStr.replace(/\//g, '-').trim();
  const deadline = new Date(cleanStr);
  if (isNaN(deadline.getTime())) {
    return deadlineStr; // Return custom string if not a date
  }

  const now = new Date();
  
  // Extract year, month, day components for strict calendar day comparison
  const dYear = deadline.getFullYear();
  const dMonth = deadline.getMonth();
  const dDay = deadline.getDate();

  const nYear = now.getFullYear();
  const nMonth = now.getMonth();
  const nDay = now.getDate();

  // Date-only string handling (e.g. YYYY-MM-DD)
  const dateOnlyMatch = cleanStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (dateOnlyMatch) {
    const yr = parseInt(dateOnlyMatch[1], 10);
    const mo = parseInt(dateOnlyMatch[2], 10) - 1;
    const dy = parseInt(dateOnlyMatch[3], 10);

    const targetDate = new Date(yr, mo, dy);
    const todayDate = new Date(nYear, nMonth, nDay);

    if (targetDate < todayDate) {
      return '已逾期';
    } else if (targetDate.getTime() === todayDate.getTime() || (targetDate.getTime() - todayDate.getTime()) <= 24 * 60 * 60 * 1000) {
      return '即將到期';
    } else {
      return '待出貨';
    }
  }

  const diffMs = deadline.getTime() - now.getTime();
  const diffHours = diffMs / (1000 * 60 * 60);

  const deadlineDate = new Date(dYear, dMonth, dDay);
  const todayDate = new Date(nYear, nMonth, nDay);

  // If deadline is strictly earlier calendar day than today and time has passed
  if (deadlineDate < todayDate && diffHours < 0) {
    return '已逾期';
  } else if (deadlineDate.getTime() === todayDate.getTime() || (diffHours >= 0 && diffHours <= 24)) {
    return '即將到期';
  } else if (diffHours < 0) {
    return '已逾期';
  } else {
    return '待出貨';
  }
};

const stripKey = (s: string) => String(s || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '');

const normalizeAndFillOnlineOrders = (rawItems: any[], _products?: Product[], _stock?: Stock[]): OnlineOrder[] => {
  if (!Array.isArray(rawItems)) return [];

  let lastOrderHeader: {
    order_id: string;
    platform: string;
    customer_name: string;
    shipping_deadline: string;
    order_status: string;
    created_at: string;
    shipping_method: string;
    price: number;
  } | null = null;

  const result: OnlineOrder[] = [];

  for (const rawItem of rawItems) {
    if (!rawItem || typeof rawItem !== 'object') continue;

    const map: Record<string, any> = {};
    for (const k of Object.keys(rawItem)) {
      const val = rawItem[k];
      const cleanKey = k.trim().toLowerCase();
      const stripped = stripKey(k);
      map[cleanKey] = typeof val === 'string' ? val.trim() : val;
      map[k.trim()] = typeof val === 'string' ? val.trim() : val;
      if (stripped) map[stripped] = typeof val === 'string' ? val.trim() : val;
    }

    const getVal = (keys: string[]) => {
      for (const key of keys) {
        if (map[key] !== undefined && map[key] !== '') return map[key];
        if (map[key.toLowerCase()] !== undefined && map[key.toLowerCase()] !== '') return map[key.toLowerCase()];
        const targetStripped = stripKey(key);
        if (map[targetStripped] !== undefined && map[targetStripped] !== '') return map[targetStripped];
        
        // Substring / prefix search on keys
        for (const mk of Object.keys(map)) {
          const strippedMk = stripKey(mk);
          if (strippedMk && targetStripped && (strippedMk === targetStripped || strippedMk.includes(targetStripped) || targetStripped.includes(strippedMk))) {
            if (map[mk] !== undefined && map[mk] !== '') return map[mk];
          }
        }
      }
      return '';
    };

    let order_id = String(getVal(['order_id', '訂單編號', '訂單id', 'id'])).trim();
    let platform = String(getVal(['platform', '來源平台', '平台'])).trim();
    let customer_name = String(getVal(['customer_name', '收件人', '顧客姓名', '買家', '顧客', '姓名', '買家帳號', '會員名稱'])).trim();
    let shipping_deadline = String(getVal(['最晚出貨期限', 'shipping_deadline', '最晚出貨時間', '出貨期限', 'shipping_date', 'deadline', '預計出貨日', '最晚發貨日'])).trim();
    let order_status = String(getVal(['order_status', '訂單狀態', '狀態'])).trim();

    let rawStatus = String(getVal(['status'])).trim();
    if (!shipping_deadline && rawStatus) {
      if (!isNaN(new Date(rawStatus).getTime())) {
        shipping_deadline = rawStatus;
      } else if (!order_status) {
        order_status = rawStatus;
      }
    }

    let created_at = String(getVal(['created_at', '下單時間', '下單日期', '建立時間', '日期', '時間', '訂單成立時間'])).trim();
    let shipping_method = String(getVal(['shipping_method', '物流方式', '物流', '寄送方式', '物流管道', '配送方式'])).trim();
    
    let rawPriceVal = getVal([
      'price', 'totalprice', 'totalamount', 'orderamount', 'orderprice', 'amount', 'total', 'grandtotal', 'subtotal',
      '價格', '售價', '金額', '訂單金額', '訂單總金額', '總金額', '總價', '買家支付金額', '實付金額', '結帳金額', '總計', '買家付費金額', '商品金額'
    ]);
    let cleanedPriceStr = typeof rawPriceVal === 'number' ? String(rawPriceVal) : String(rawPriceVal || '').replace(/[^0-9.]/g, '');
    let priceNum = Number(cleanedPriceStr) || 0;

    // Fill-down for multi-item orders where spreadsheet only logs order_id on first row or repeats order_id with empty header fields
    if (lastOrderHeader && (!order_id || order_id === lastOrderHeader.order_id)) {
      if (!order_id) order_id = lastOrderHeader.order_id;
      if (!platform) platform = lastOrderHeader.platform;
      if (!customer_name) customer_name = lastOrderHeader.customer_name;
      if (!shipping_deadline) shipping_deadline = lastOrderHeader.shipping_deadline;
      if (!order_status) order_status = lastOrderHeader.order_status;
      if (!created_at) created_at = lastOrderHeader.created_at;
      if (!shipping_method) shipping_method = lastOrderHeader.shipping_method;
      if (!priceNum) priceNum = lastOrderHeader.price;
    }

    if (!order_id) continue;

    lastOrderHeader = {
      order_id,
      platform: platform || '蝦皮購物',
      customer_name: customer_name || '顧客',
      shipping_deadline,
      order_status,
      created_at,
      shipping_method,
      price: priceNum || (lastOrderHeader?.order_id === order_id ? lastOrderHeader.price : 0)
    };

    let product_id = String(getVal([
      'product_id', 'productid', 'productcode', 'sku', 'itemid', 'itemcode', 'barcode',
      '商品id', '商品ID', '商品編號', '商品料號', '商品貨號', '商品條碼', '商品代碼', '品號',
      '產品編號', '產品id', '產品ID', '產品料號', '代碼', '料號', '貨號', '條碼', 'SKU', 'SKU編號', '主商品貨號', '規格貨號', 'PID'
    ])).trim();

    // 若未透過表頭找到，嘗試以第 4 欄 (Index 3) 提取
    if (!product_id) {
      const rawKeys = Object.keys(rawItem);
      if (rawKeys.length >= 4 && rawItem[rawKeys[3]]) {
        const possiblePid = String(rawItem[rawKeys[3]]).trim();
        if (possiblePid && !possiblePid.includes(' ') && (possiblePid.startsWith('P') || possiblePid.length >= 3)) {
          product_id = possiblePid;
        }
      }
    }

    let product_name = String(getVal([
      'product_name', 'productname', 'itemname', 'name', 'title',
      '商品名稱', '產品名稱', '品名', '名稱', '商品', '產品', '項目名稱'
    ])).trim();

    const quantity = Number(getVal(['quantity', 'qty', 'count', '數量', '件數', '個數', '買家購買數量'])) || 1;
    let specification = String(getVal(['specification', 'spec', 'variant', '商品規格', '規格', '規格描述', '選項'])).trim();

    const rawSheetProductId = product_id;
    let has_invalid_product_id = false;
    let invalid_product_id_reason: 'missing' | 'not_found' | 'mismatch' | undefined;
    let suggested_product_id: string | undefined;
    let suggested_product_name: string | undefined;

    // Link and validate with system products if available
    let matchedProd: Product | undefined;
    if (_products && _products.length > 0) {
      const prodById = rawSheetProductId
        ? _products.find(p => String(p.product_id || '').trim().toLowerCase() === rawSheetProductId.toLowerCase())
        : undefined;

      const prodByName = product_name
        ? _products.find(p => {
            const pName = String(p.name || '').trim().toLowerCase();
            const targetName = product_name.toLowerCase();
            return pName === targetName || (pName.length >= 4 && targetName.length >= 4 && (pName.includes(targetName) || targetName.includes(pName)));
          })
        : undefined;

      if (!rawSheetProductId) {
        has_invalid_product_id = true;
        invalid_product_id_reason = 'missing';
        if (prodByName) {
          suggested_product_id = prodByName.product_id;
          suggested_product_name = prodByName.name;
          matchedProd = prodByName;
        }
      } else if (!prodById) {
        has_invalid_product_id = true;
        invalid_product_id_reason = 'not_found';
        if (prodByName) {
          suggested_product_id = prodByName.product_id;
          suggested_product_name = prodByName.name;
          matchedProd = prodByName;
        }
      } else if (prodByName && prodById && prodById.product_id !== prodByName.product_id) {
        const pIdName = String(prodById.name || '').trim().toLowerCase();
        const curName = product_name.toLowerCase();
        if (!pIdName.includes(curName) && !curName.includes(pIdName)) {
          has_invalid_product_id = true;
          invalid_product_id_reason = 'mismatch';
          suggested_product_id = prodByName.product_id;
          suggested_product_name = prodByName.name;
          matchedProd = prodById;
        } else {
          matchedProd = prodById;
        }
      } else {
        matchedProd = prodById || prodByName;
      }

      if (matchedProd && !product_name) {
        product_name = matchedProd.name;
      }
    }

    // Pre-match and normalize specification against standard product specifications
    specification = resolveStandardProductSpecification(specification, product_id || product_name, _products, _stock);

    // Fallback: if product_name is empty but product_id is provided, use product_id as name
    if (!product_name && product_id) {
      product_name = product_id;
    } else if (!product_name && specification) {
      product_name = specification;
    } else if (!product_name) {
      product_name = '非系統商品 (未命名)';
    }

    const calcStatus = calculateOrderStatus(shipping_deadline, order_status);

    result.push({
      order_id,
      platform: platform || '蝦皮購物',
      product_id,
      product_name,
      quantity,
      price: priceNum,
      customer_name: customer_name || '顧客',
      status: shipping_deadline || rawStatus || calcStatus,
      shipping_deadline: shipping_deadline || rawStatus,
      order_status: calcStatus,
      created_at,
      specification,
      shipping_method,
      has_invalid_product_id,
      raw_sheet_product_id: rawSheetProductId,
      invalid_product_id_reason,
      suggested_product_id,
      suggested_product_name
    });
  }

  // Ensure every item under the same order has the non-zero order price if available anywhere in the order
  const orderPriceMap = new Map<string, number>();
  for (const item of result) {
    if (item.price && item.price > 0) {
      orderPriceMap.set(item.order_id, item.price);
    }
  }

  for (const item of result) {
    if (!item.price && orderPriceMap.has(item.order_id)) {
      item.price = orderPriceMap.get(item.order_id)!;
    }
  }

  return result;
};

/**
 * Generates an exact identity fingerprint for an order item based on 5 dimensions:
 * 1. 訂單編號 (order_id)
 * 2. 商品名稱 (product_name)
 * 3. 商品編號 (product_id)
 * 4. 商品數量 (quantity)
 * 5. 商品規格 (specification)
 */
export const buildOrderItemFingerprint = (
  orderId: string | number,
  productId: string | number,
  productName: string,
  quantity: number | string,
  specification?: string
): string => {
  const cleanOrderId = String(orderId || '').trim().toLowerCase();
  const cleanProductId = String(productId || '').trim().toLowerCase();
  const cleanProductName = String(productName || '').trim().toLowerCase();
  const cleanQty = Number(quantity) || 0;
  const cleanSpec = String(specification || '').trim().toLowerCase();
  return `${cleanOrderId}:::${cleanProductId}:::${cleanProductName}:::${cleanQty}:::${cleanSpec}`;
};

export interface OrderDuplicateCheckResult {
  orderId: string;
  countInSheet: number;
  isDuplicateInSheet: boolean; // 試算表內部有完全相同之重複商品行 (訂單編號、商品名稱、商品編號、數量皆相同)
  wasAlreadyInLocal: boolean;  // 與現有訂單之商品完全相符 (訂單編號、商品名稱、商品編號、數量皆相同)
  wasAlreadyShipped: boolean;  // 歷史出貨紀錄中已存在相同商品 (訂單編號、商品名稱、商品編號、數量皆相同)
  hasNewItems: boolean;        // 含有新商品品項或數量不同之項目
  platform?: string;
  customerName?: string;
  duplicateItemDescriptions: string[]; // 詳細重複品項清單，例：「商品名稱 (編號: P01, 數量: 2)」
}

export interface OrderFetchSummary {
  fetchedAt: string;
  totalRawRows: number;
  totalUniqueOrders: number;
  newOrderCount: number;
  duplicateOrderCount: number;
  sheetDuplicateRowCount: number;
  newOrderIds: string[];
  duplicateOrderIds: string[];
  alreadyShippedOrderIds: string[];
  sheetDuplicateOrderIds: string[];
  invalidProductIdCount: number;
  invalidProductIdFixableCount: number;
  invalidProductIdItems: Array<{
    orderId: string;
    itemIndex: number;
    productName: string;
    rawSheetProductId?: string;
    suggestedProductId?: string;
    suggestedProductName?: string;
    reason: 'missing' | 'not_found' | 'mismatch';
  }>;
  details: OrderDuplicateCheckResult[];
}

export const analyzeOnlineOrdersDuplication = (
  rawIncomingOrders: any[],
  resolvedIncomingOrders: OnlineOrder[],
  currentLocalOrders: OnlineOrder[],
  transactions: Transaction[]
): OrderFetchSummary => {
  // 1. Build fingerprint set for local existing orders
  const localItemFingerprints = new Set<string>();
  const localOrderItemsMap = new Map<string, string[]>();
  for (const lo of currentLocalOrders || []) {
    const oid = String(lo.order_id || '').trim();
    if (!oid) continue;
    const fp = buildOrderItemFingerprint(lo.order_id, lo.product_id, lo.product_name, lo.quantity, lo.specification);
    localItemFingerprints.add(fp);
    const cleanOid = oid.toLowerCase();
    if (!localOrderItemsMap.has(cleanOid)) {
      localOrderItemsMap.set(cleanOid, []);
    }
    localOrderItemsMap.get(cleanOid)!.push(fp);
  }

  // 2. Build fingerprint set for completed shipped transactions
  const shippedItemFingerprints = new Set<string>();
  for (const t of transactions || []) {
    const toid = String(t.online_order_id || '').trim();
    if (!toid) continue;
    const fp = buildOrderItemFingerprint(toid, t.product_id || '', t.product_name, t.quantity, t.specification);
    shippedItemFingerprints.add(fp);
  }

  // 3. Group incoming orders by order_id
  const incomingMap = new Map<string, OnlineOrder[]>();
  for (const item of resolvedIncomingOrders) {
    const oid = String(item.order_id || '').trim();
    if (!oid) continue;
    if (!incomingMap.has(oid)) {
      incomingMap.set(oid, []);
    }
    incomingMap.get(oid)!.push(item);
  }

  let sheetDuplicateRowCount = 0;
  const sheetDuplicateOrderIds: string[] = [];
  const duplicateOrderIds: string[] = [];
  const newOrderIds: string[] = [];
  const alreadyShippedOrderIds: string[] = [];
  const details: OrderDuplicateCheckResult[] = [];

  for (const [oid, items] of incomingMap.entries()) {
    const cleanOid = oid.toLowerCase();
    const seenItemFingerprintsInOrder = new Set<string>();
    let isDuplicateInSheet = false;
    const duplicateItemDescriptions: string[] = [];

    // Step A: Check duplicates within the spreadsheet itself
    // A duplicate occurs ONLY if another row in the same order has the EXACT same product_id, product_name, quantity, and specification!
    for (const it of items) {
      const fp = buildOrderItemFingerprint(oid, it.product_id, it.product_name, it.quantity, it.specification);
      if (seenItemFingerprintsInOrder.has(fp)) {
        isDuplicateInSheet = true;
        sheetDuplicateRowCount++;
        duplicateItemDescriptions.push(`試算表重複登錄相同品項：${it.product_name}${it.product_id ? ` (編號: ${it.product_id})` : ''} x ${it.quantity}`);
      } else {
        seenItemFingerprintsInOrder.add(fp);
      }
    }

    if (isDuplicateInSheet) {
      sheetDuplicateOrderIds.push(oid);
    }

    // Step B: Compare against existing local orders
    const localFps = localOrderItemsMap.get(cleanOid) || [];
    const hasLocalOrder = localFps.length > 0;
    let allIncomingItemsMatchLocal = hasLocalOrder && items.length > 0;
    let hasAnyNewItemComparedToLocal = false;

    for (const it of items) {
      const fp = buildOrderItemFingerprint(oid, it.product_id, it.product_name, it.quantity, it.specification);
      if (!localItemFingerprints.has(fp)) {
        allIncomingItemsMatchLocal = false;
        hasAnyNewItemComparedToLocal = true;
      }
    }

    const wasAlreadyInLocal = hasLocalOrder && allIncomingItemsMatchLocal;

    // Step C: Compare against shipped transactions
    let wasAlreadyShipped = false;
    for (const it of items) {
      const fp = buildOrderItemFingerprint(oid, it.product_id, it.product_name, it.quantity, it.specification);
      if (shippedItemFingerprints.has(fp)) {
        wasAlreadyShipped = true;
        duplicateItemDescriptions.push(`歷史已出貨商品：${it.product_name}${it.product_id ? ` (編號: ${it.product_id})` : ''} x ${it.quantity}`);
      }
    }

    if (wasAlreadyShipped) {
      alreadyShippedOrderIds.push(oid);
    }

    // Determine if this order should be flagged as duplicate:
    // A duplicate order is defined strictly as:
    // 1. It contains duplicate rows in the spreadsheet with identical item name, ID, and quantity (isDuplicateInSheet)
    // 2. OR it was already shipped with identical item name, ID, and quantity in historical transactions (wasAlreadyShipped)
    // NOTE: An order being already present on the local board from a prior fetch is NORMAL and must NEVER be treated as a duplicate!
    const isDuplicate = isDuplicateInSheet || wasAlreadyShipped;

    if (isDuplicate) {
      duplicateOrderIds.push(oid);
    }

    // Track newly fetched orders (orders that were not present on local board before this fetch)
    const isNewOrder = !hasLocalOrder;
    if (isNewOrder) {
      newOrderIds.push(oid);
    }

    details.push({
      orderId: oid,
      countInSheet: items.length,
      isDuplicateInSheet,
      wasAlreadyInLocal,
      wasAlreadyShipped,
      hasNewItems: hasAnyNewItemComparedToLocal,
      platform: items[0]?.platform,
      customerName: items[0]?.customer_name,
      duplicateItemDescriptions
    });
  }

  // Calculate product_id validity across all incoming items
  const invalidProductIdItems: Array<{
    orderId: string;
    itemIndex: number;
    productName: string;
    rawSheetProductId?: string;
    suggestedProductId?: string;
    suggestedProductName?: string;
    reason: 'missing' | 'not_found' | 'mismatch';
  }> = [];

  const orderItemIndexTracker = new Map<string, number>();
  for (const it of resolvedIncomingOrders) {
    const curIdx = orderItemIndexTracker.get(it.order_id) || 0;
    orderItemIndexTracker.set(it.order_id, curIdx + 1);

    if (it.has_invalid_product_id) {
      invalidProductIdItems.push({
        orderId: it.order_id,
        itemIndex: curIdx,
        productName: it.product_name,
        rawSheetProductId: it.raw_sheet_product_id,
        suggestedProductId: it.suggested_product_id,
        suggestedProductName: it.suggested_product_name,
        reason: it.invalid_product_id_reason || 'not_found'
      });
    }
  }

  const invalidProductIdFixableCount = invalidProductIdItems.filter(i => Boolean(i.suggestedProductId)).length;

  return {
    fetchedAt: new Date().toISOString(),
    totalRawRows: rawIncomingOrders.length,
    totalUniqueOrders: incomingMap.size,
    newOrderCount: newOrderIds.length,
    duplicateOrderCount: duplicateOrderIds.length,
    sheetDuplicateRowCount,
    newOrderIds,
    duplicateOrderIds,
    alreadyShippedOrderIds,
    sheetDuplicateOrderIds,
    invalidProductIdCount: invalidProductIdItems.length,
    invalidProductIdFixableCount,
    invalidProductIdItems,
    details
  };
};

const PO_LOCAL_EDIT_PROTECTION_MS = 60_000;
const recentlyEditedPOs = new Map<string, { po: PurchaseOrder; expiresAt: number; fallbackTriggered?: boolean }>();
const recentlyDeletedPOIds = new Map<string, number>();

export const normalizeGasApiUrl = (rawUrl?: string): string => {
  let clean = String(rawUrl || '').trim().replace(/[\r\n\t]+/g, '');
  if (!clean) return '';
  clean = clean.replace(/\/+$/, '');
  // Strip Google multi-account selector (/macros/u/0/s/ -> /macros/s/) which triggers CORS redirect failures
  clean = clean.replace(/(https:\/\/script\.google\.com\/macros)\/u\/\d+\/(s\/)/i, '$1/$2');
  clean = clean.replace(/(https:\/\/script\.google\.com\/a\/macros\/[^/]+\/)u\/\d+\/(s\/)/i, '$1$2');
  return clean;
};

export const validateGasApiUrl = (rawUrl?: string): {
  valid: boolean;
  normalizedUrl: string;
  error?: string;
  warning?: string;
} => {
  const normalizedUrl = normalizeGasApiUrl(rawUrl);
  if (!normalizedUrl) {
    return { valid: false, normalizedUrl, error: '尚未設定 Google Apps Script 網址。' };
  }
  if (!/^https?:\/\//i.test(normalizedUrl)) {
    return { valid: false, normalizedUrl, error: '網址格式無效，必須以 https:// 開頭。' };
  }
  if (/docs\.google\.com\/spreadsheets/i.test(normalizedUrl)) {
    return {
      valid: false,
      normalizedUrl,
      error: '您填寫的是 Google 試算表網址，而非 Apps Script Web App 網址（請從「擴充功能 > Apps Script > 部署」複製以 /exec 結尾的網址）。'
    };
  }
  const pathWithoutQuery = normalizedUrl.split('?')[0];
  if (/script\.google\.com/i.test(normalizedUrl) && /\/dev$/i.test(pathWithoutQuery)) {
    return {
      valid: false,
      normalizedUrl,
      error: '這是 Apps Script 測試網址 (/dev)，瀏覽器無法跨網域同步；請使用正式部署的 /exec 網址。'
    };
  }
  if (/script\.google\.com/i.test(normalizedUrl) && !/\/exec$/i.test(pathWithoutQuery)) {
    return {
      valid: true,
      normalizedUrl,
      warning: 'Apps Script 正式部署網址通常應以 /exec 結尾，若連線失敗請重新檢查部署網址。'
    };
  }
  return { valid: true, normalizedUrl };
};

const buildGasActionUrl = (baseUrl: string, action: string, overrideToken?: string): string => {
  const cleanUrl = normalizeGasApiUrl(baseUrl);
  const sep = cleanUrl.includes('?') ? '&' : '?';
  const storedToken = typeof useStore !== 'undefined' ? useStore.getState()?.gasApiToken : '';
  const cleanToken = String(overrideToken !== undefined ? overrideToken : (storedToken || '')).trim();
  const hasTokenParam = /[?&]token=/i.test(cleanUrl);
  const tokenQuery = cleanToken && !hasTokenParam ? `&token=${encodeURIComponent(cleanToken)}` : '';
  return `${cleanUrl}${sep}action=${encodeURIComponent(action)}${tokenQuery}`;
};

const gasFetch = async (
  url: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> => {
  const { timeoutMs, ...fetchInit } = init;
  if (timeoutMs && timeoutMs > 0 && typeof AbortController !== 'undefined') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        mode: 'cors',
        redirect: 'follow',
        credentials: 'omit',
        ...fetchInit,
        signal: fetchInit.signal || controller.signal
      });
    } finally {
      clearTimeout(timer);
    }
  }
  return fetch(url, {
    mode: 'cors',
    redirect: 'follow',
    credentials: 'omit',
    ...fetchInit
  });
};

const parseGasJsonText = (rawText: string): { parsed: any; isHtml: boolean } => {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return { parsed: null, isHtml: false };
  if (trimmed.startsWith('<')) return { parsed: null, isHtml: true };
  try {
    return { parsed: JSON.parse(trimmed), isHtml: false };
  } catch {
    return { parsed: null, isHtml: false };
  }
};

const SYNC_ACTION_LABELS: Record<string, string> = {
  batchStockIn: '批次到貨入庫',
  stockIn: '單筆入庫',
  stockOut: '商品出貨',
  adjustStock: '庫存校正',
  editPurchaseOrder: '採購單更新',
  addPurchaseOrder: '建立採購單',
  deletePurchaseOrder: '刪除採購單',
  addProduct: '新增商品',
  editProduct: '編輯商品',
  deleteProduct: '刪除商品',
  addVendor: '新增廠商',
  editVendor: '編輯廠商',
  deleteVendor: '刪除廠商',
  batchShipment: '批次訂單出貨',
  saveOnlineOrders: '儲存網路訂單',
  updateOnlineOrder: '更新網路訂單狀態',
  deleteOnlineOrder: '刪除網路訂單',
  overwriteStock: '覆寫雲端庫存',
  overwriteTransactions: '覆寫雲端交易紀錄',
  overwritePurchaseOrders: '覆寫雲端採購單',
  overwriteProducts: '覆寫雲端商品主檔',
  overwriteVendors: '覆寫雲端廠商清單'
};

const probeGasEndpoint = async (rawUrl: string, overrideToken?: string): Promise<{
  getOk: boolean;
  postOk: boolean;
  category: 'invalid_url' | 'offline' | 'unreachable_or_permission' | 'post_only_error' | 'ok';
  detail: string;
}> => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      getOk: false,
      postOk: false,
      category: 'offline',
      detail: '目前裝置處於離線狀態。'
    };
  }
  const validation = validateGasApiUrl(rawUrl);
  if (!validation.valid) {
    return {
      getOk: false,
      postOk: false,
      category: 'invalid_url',
      detail: validation.error || 'Apps Script 網址格式不正確。'
    };
  }

  const targetUrl = validation.normalizedUrl;
  let getOk = false;
  try {
    const getRes = await gasFetch(buildGasActionUrl(targetUrl, 'getVendors', overrideToken), { timeoutMs: 8000 });
    const getText = await getRes.text();
    const { parsed, isHtml } = parseGasJsonText(getText);
    if (getRes.ok && !isHtml && parsed !== null) {
      if (!Array.isArray(parsed) && parsed.success === false) {
        return {
          getOk: false,
          postOk: false,
          category: 'unreachable_or_permission',
          detail: parsed.error || 'Apps Script 拒絕存取（請確認 API 存取金鑰是否正確）。'
        };
      }
      getOk = true;
    } else if (isHtml) {
      return {
        getOk: false,
        postOk: false,
        category: 'unreachable_or_permission',
        detail: 'Apps Script 回傳了網頁/登入畫面而非 JSON，請確認部署權限「誰可以存取」已設為「所有人」。'
      };
    }
  } catch {
    return {
      getOk: false,
      postOk: false,
      category: 'unreachable_or_permission',
      detail: '無法連線至 Apps Script（CORS 被拒或網址無法存取），請確認部署權限「誰可以存取」為「所有人」且網址為 /exec 正式版本。'
    };
  }

  if (!getOk) {
    return {
      getOk: false,
      postOk: false,
      category: 'unreachable_or_permission',
      detail: '讀取測試未取得有效 JSON 回應。'
    };
  }

  // Test POST connectivity with a read-only ping action
  try {
    const postRes = await gasFetch(buildGasActionUrl(targetUrl, 'ping', overrideToken), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({}),
      timeoutMs: 8000
    });
    const postText = await postRes.text();
    const { parsed, isHtml } = parseGasJsonText(postText);
    if (postRes.ok && !isHtml && parsed !== null) {
      if (parsed.success === false) {
        return {
          getOk: true,
          postOk: false,
          category: 'post_only_error',
          detail: parsed.error || 'GET 讀取正常，但 POST 驗證失敗。'
        };
      }
      return {
        getOk: true,
        postOk: true,
        category: 'ok',
        detail: 'GET 讀取與 POST 寫入皆可正常連線至 Apps Script。'
      };
    }
    return {
      getOk: true,
      postOk: false,
      category: 'post_only_error',
      detail: isHtml
        ? 'GET 讀取正常，但 POST 寫入時 Apps Script 發生錯誤回傳網頁。請至「後端代碼與文件」複製最新 v2.6 腳本重新部署。'
        : 'GET 讀取正常，但 POST 回應格式異常。'
    };
  } catch {
    return {
      getOk: true,
      postOk: false,
      category: 'post_only_error',
      detail: 'GET 讀取正常，但 POST 寫入連線失敗（請確認 Apps Script 腳本 doPost 已更新並重新部署新版本）。'
    };
  }
};

const parseIsoTimestamp = (value?: string): number => {
  if (!value) return 0;
  const t = Date.parse(String(value).trim());
  return Number.isNaN(t) ? 0 : t;
};

const stripInvoiceTagFromNote = (note: string): string =>
  (note || '').replace(/\[(?:單據|發票|單據號|發票號)[:：]\s*[^\]]+\]/g, '').trim();

const MAX_SHEET_CELL_LENGTH = 45000;

export const sanitizeCellImageUrlsForCloud = (raw?: string): { cleanUrl: string; strippedOversizedCount: number } => {
  if (!raw || !String(raw).trim()) return { cleanUrl: '', strippedOversizedCount: 0 };
  const lines = String(raw)
    .split('\n')
    .map(u => u.trim())
    .filter(Boolean);

  const kept: string[] = [];
  let strippedOversizedCount = 0;
  let runningLen = 0;

  for (const line of lines) {
    const isOversizedDataUri = line.startsWith('data:image') && line.length > MAX_SHEET_CELL_LENGTH;
    const wouldExceedTotal = (runningLen + (kept.length > 0 ? 1 : 0) + line.length) > MAX_SHEET_CELL_LENGTH;
    if (isOversizedDataUri || (line.startsWith('data:image') && wouldExceedTotal)) {
      strippedOversizedCount++;
      continue;
    }
    if (wouldExceedTotal) {
      strippedOversizedCount++;
      continue;
    }
    kept.push(line);
    runningLen += (kept.length > 1 ? 1 : 0) + line.length;
  }

  return {
    cleanUrl: kept.join('\n'),
    strippedOversizedCount
  };
};

export const mergeImageUrlStrings = (...parts: Array<string | undefined>): string => {
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const part of parts) {
    if (!part) continue;
    String(part)
      .split('\n')
      .map((u) => u.trim())
      .filter(Boolean)
      .forEach((url) => {
        if (!seen.has(url)) {
          seen.add(url);
          ordered.push(url);
        }
      });
  }
  return ordered.join('\n');
};

const normalizeDateOnlyForCompare = (val?: any): string => {
  const s = String(val ?? '').trim();
  if (!s) return '';
  const isoMatch = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const parsed = parseToDate(s);
  if (parsed) {
    return format(parsed, 'yyyy-MM-dd');
  }
  return s;
};

const sanitizeSinglePOForCloud = (po: PurchaseOrder, products: Product[]): PurchaseOrder => {
  const prodNameMap = new Map((products || []).map(p => [String(p.product_id || '').toLowerCase().trim(), p.name]));
  const poNoteClean = (po.note || '').trim();
  const poNoteStripped = stripInvoiceTagFromNote(poNoteClean);
  const { cleanUrl } = sanitizeCellImageUrlsForCloud(po.invoice_image_url);
  return {
    ...po,
    invoice_image_url: cleanUrl,
    items: (po.items || []).map(it => {
      const cleanPid = String(it.product_id || '').toLowerCase().trim();
      const resolvedName = (it.name || (it as any).product_name || (cleanPid ? prodNameMap.get(cleanPid) : '') || it.product_id || '').trim();
      const rawItemNote = String(it.note || '').trim();
      const isRedundantNote =
        !rawItemNote ||
        rawItemNote === poNoteClean ||
        rawItemNote === poNoteStripped ||
        /^\[(?:單據|發票|單據號|發票號)[:：]\s*[^\]]+\]$/.test(rawItemNote);
      return {
        ...it,
        name: resolvedName,
        product_name: resolvedName,
        note: isRedundantNote ? '' : rawItemNote
      };
    })
  };
};

const sanitizePurchaseOrdersForCloud = (purchaseOrders: PurchaseOrder[], products: Product[]): PurchaseOrder[] =>
  (purchaseOrders || []).map(po => sanitizeSinglePOForCloud(po, products));

const sanitizeStockForCloud = (stockList: Stock[], products: Product[]): Stock[] => {
  const prodNameMap = new Map((products || []).map(p => [String(p.product_id || '').toLowerCase().trim(), p.name]));
  return (stockList || [])
    .filter(s => Number(s.quantity) !== 0)
    .map(s => {
      const cleanPid = String(s.product_id || '').toLowerCase().trim();
      const resolvedName = (s.name || (cleanPid ? prodNameMap.get(cleanPid) : '') || s.product_id || '').trim();
      return {
        ...s,
        name: resolvedName,
        quantity: Number(s.quantity) || 0,
        location: (s.location || '').trim() || '倉庫',
        floor: (s.floor || '').trim() || '1F',
        area: (s.area || '').trim() || 'A區',
        expiry_date: s.expiry_date || '',
        specification: s.specification || ''
      };
    });
};

const sanitizeTransactionsForCloud = (transactions: Transaction[], products: Product[]): Transaction[] => {
  const prodCostMap = new Map((products || []).map(p => [p.product_id, Number(p.cost_price) || 0]));
  const prodNameMap = new Map((products || []).map(p => [String(p.product_id || '').toLowerCase().trim(), p.name]));
  return (transactions || []).map(t => {
    let cp = Number(t.cost_price);
    if (isNaN(cp) || cp === 0) {
      cp = (t.product_id && prodCostMap.has(t.product_id)) ? (prodCostMap.get(t.product_id) || 0) : 0;
    }
    const cleanPid = String(t.product_id || '').toLowerCase().trim();
    const resolvedName = (t.name || t.product_name || (cleanPid ? prodNameMap.get(cleanPid) : '') || t.product_id || '').trim();
    const { cleanUrl } = sanitizeCellImageUrlsForCloud(t.invoice_image_url);
    return {
      ...t,
      name: resolvedName,
      product_name: resolvedName,
      invoice_image_url: cleanUrl,
      date: formatConsistentTxDate(t.date),
      cost_price: cp,
      price: Number(t.price) || 0,
      quantity: Number(t.quantity) || 0
    };
  });
};

const sanitizeProductsForCloud = (products: Product[]): Product[] =>
  (products || [])
    .filter(p => p && p.product_id)
    .map(p => ({
      ...p,
      product_id: String(p.product_id).trim(),
      barcode: String(p.barcode || '').trim(),
      name: String(p.name || '').trim(),
      category: String(p.category || '').trim(),
      brand: String(p.brand || '').trim(),
      unit: String(p.unit || '').trim(),
      specification: String(p.specification || '').trim(),
      cost_price: Number(p.cost_price) || 0,
      vendor_id: String(p.vendor_id || '').trim(),
      has_expiry: Boolean(p.has_expiry),
      min_stock: p.min_stock !== undefined && p.min_stock !== null && !isNaN(Number(p.min_stock)) ? Number(p.min_stock) : undefined,
      is_discontinued: Boolean(p.is_discontinued || p.is_out_of_stock),
      is_out_of_stock: Boolean(p.is_out_of_stock || p.is_discontinued),
      expected_restock_date: String(p.expected_restock_date || '').trim(),
      created_at: String(p.created_at || '').trim()
    }));

export interface PendingPurchaseOrderDraft {
  vendor_id: string;
  vendor_name: string;
  sourceLabel?: string;
  note?: string;
  items: Array<{
    product_id: string;
    name: string;
    specification: string;
    ordered_quantity: number;
    cost_price: number;
    note?: string;
  }>;
}

export const normalizeVendorThresholdsMap = (raw: any): Record<string, number> => {
  const next: Record<string, number> = {};
  if (!raw || typeof raw !== 'object') return next;
  Object.entries(raw).forEach(([k, v]) => {
    const cleanKey = String(k || '').trim();
    const num = Number(v);
    if (cleanKey && Number.isFinite(num) && num > 0) {
      next[cleanKey] = num;
    }
  });
  return next;
};

export const resolveVendorThreshold = (
  vendorOrKey: Partial<Vendor> | string | undefined,
  thresholdsMap: Record<string, number> = {},
  vendorsList?: Vendor[]
): number | undefined => {
  if (!vendorOrKey) return undefined;

  if (typeof vendorOrKey === 'string') {
    const rawKey = vendorOrKey.trim();
    if (!rawKey) return undefined;
    const lowerKey = rawKey.toLowerCase();
    const direct = thresholdsMap[rawKey] ?? thresholdsMap[lowerKey];
    if (direct !== undefined && Number.isFinite(Number(direct)) && Number(direct) > 0) {
      return Number(direct);
    }
    if (vendorsList && vendorsList.length > 0) {
      const matched = vendorsList.find(v => {
        const vid = String(v.vendor_id || '').trim().toLowerCase();
        const vname = String(v.vendor_name || v.name || '').trim().toLowerCase();
        return vid === lowerKey || vname === lowerKey;
      });
      if (matched) {
        return resolveVendorThreshold(matched, thresholdsMap);
      }
    }
    return undefined;
  }

  const directVal = Number(vendorOrKey.free_shipping_threshold);
  if (Number.isFinite(directVal) && directVal > 0) {
    return directVal;
  }
  const vid = String(vendorOrKey.vendor_id || '').trim();
  const vname = String(vendorOrKey.vendor_name || vendorOrKey.name || '').trim();
  const candidates = [vid, vid.toLowerCase(), vname, vname.toLowerCase()].filter(Boolean);
  for (const key of candidates) {
    const val = Number(thresholdsMap[key]);
    if (Number.isFinite(val) && val > 0) {
      return val;
    }
  }
  return undefined;
};

const mergeVendorsWithThresholds = (
  vendorsList: Vendor[],
  existingMap: Record<string, number>
): { vendors: Vendor[]; thresholdsMap: Record<string, number> } => {
  const nextMap = normalizeVendorThresholdsMap(existingMap);
  const nextVendors = (vendorsList || []).map(v => {
    const remoteNum = Number(v.free_shipping_threshold);
    const vid = String(v.vendor_id || '').trim();
    const vname = String(v.vendor_name || v.name || '').trim();
    if (Number.isFinite(remoteNum) && remoteNum > 0) {
      if (vid) nextMap[vid] = remoteNum;
      if (vname) nextMap[vname.toLowerCase()] = remoteNum;
      return { ...v, free_shipping_threshold: remoteNum };
    }
    const fallbackNum = resolveVendorThreshold(v, nextMap);
    return {
      ...v,
      free_shipping_threshold: fallbackNum
    };
  });
  return { vendors: nextVendors, thresholdsMap: nextMap };
};

const sanitizeVendorsForCloud = (vendors: Vendor[]): Vendor[] =>
  (vendors || [])
    .filter(v => v && (v.vendor_id || v.vendor_name || v.name))
    .map(v => {
      const vId = String(v.vendor_id || v.vendor_name || v.name || '').trim();
      const vName = String(v.vendor_name || v.name || vId).trim();
      const thresholdNum = Number(v.free_shipping_threshold);
      return {
        ...v,
        vendor_id: vId,
        vendor_name: vName,
        name: vName,
        contact: String(v.contact || '').trim(),
        phone: String(v.phone || '').trim(),
        free_shipping_threshold: Number.isFinite(thresholdNum) && thresholdNum > 0 ? thresholdNum : undefined
      };
    });

export interface FullSiteBackup {
  app: 'StockApp';
  schemaVersion: number;
  exportedAt: string;
  operator: string;
  settings: {
    lowStockAlertEnabled: boolean;
    expiryThreshold: number;
    vendorFreeShippingThresholds?: Record<string, number>;
  };
  data: {
    products: Product[];
    stock: Stock[];
    vendors: Vendor[];
    transactions: Transaction[];
    purchaseOrders: PurchaseOrder[];
    onlineOrders: OnlineOrder[];
  };
}

export const countBackupPhotos = (purchaseOrders: PurchaseOrder[] = [], transactions: Transaction[] = []): number => {
  const uniquePhotos = new Set<string>();
  const collect = (raw?: string) => {
    if (!raw || typeof raw !== 'string') return;
    raw.split('\n').map(u => u.trim()).filter(Boolean).forEach(u => uniquePhotos.add(u));
  };
  (purchaseOrders || []).forEach(po => collect(po?.invoice_image_url));
  (transactions || []).forEach(tx => collect(tx?.invoice_image_url));
  return uniquePhotos.size;
};

export const validateFullBackupPayload = (raw: any): {
  valid: boolean;
  error?: string;
  backup?: FullSiteBackup;
  counts?: {
    products: number;
    stock: number;
    vendors: number;
    transactions: number;
    purchaseOrders: number;
    onlineOrders: number;
    photos: number;
  };
} => {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: '檔案格式錯誤，必須為有效的 JSON 物件' };
  }
  const d = raw.data && typeof raw.data === 'object' ? raw.data : raw;
  const products = Array.isArray(d.products) ? d.products : null;
  const stock = Array.isArray(d.stock) ? d.stock : null;
  const vendors = Array.isArray(d.vendors) ? d.vendors : null;
  const transactions = Array.isArray(d.transactions) ? d.transactions : null;
  const purchaseOrders = Array.isArray(d.purchaseOrders) ? d.purchaseOrders : null;
  const onlineOrders = Array.isArray(d.onlineOrders) ? d.onlineOrders : [];

  if (!products || !stock || !vendors || !transactions || !purchaseOrders) {
    return {
      valid: false,
      error: '備份檔缺少必要資料表（需包含 products、stock、vendors、transactions、purchaseOrders）'
    };
  }

  const normalized: FullSiteBackup = {
    app: 'StockApp',
    schemaVersion: Number(raw.schemaVersion) || 1,
    exportedAt: String(raw.exportedAt || new Date().toISOString()),
    operator: String(raw.operator || 'admin'),
    settings: {
      lowStockAlertEnabled: raw.settings?.lowStockAlertEnabled !== undefined ? Boolean(raw.settings.lowStockAlertEnabled) : true,
      expiryThreshold: Number(raw.settings?.expiryThreshold) || 30,
      vendorFreeShippingThresholds: normalizeVendorThresholdsMap(raw.settings?.vendorFreeShippingThresholds)
    },
    data: {
      products,
      stock,
      vendors,
      transactions,
      purchaseOrders,
      onlineOrders
    }
  };

  return {
    valid: true,
    backup: normalized,
    counts: {
      products: products.length,
      stock: stock.length,
      vendors: vendors.length,
      transactions: transactions.length,
      purchaseOrders: purchaseOrders.length,
      onlineOrders: onlineOrders.length,
      photos: countBackupPhotos(purchaseOrders, transactions)
    }
  };
};

const isRemotePOStaleComparedToLocal = (localPO: PurchaseOrder, remotePO: any): boolean => {
  if (!localPO || !remotePO) return false;
  const norm = (v: any) => String(v ?? '').trim();
  if (norm(localPO.vendor_name) !== norm(remotePO.vendor_name)) return true;
  if (norm(localPO.status) !== norm(remotePO.status)) return true;
  if (normalizeDateOnlyForCompare(localPO.order_date) !== normalizeDateOnlyForCompare(remotePO.order_date)) return true;
  if (normalizeDateOnlyForCompare(localPO.expected_date) !== normalizeDateOnlyForCompare(remotePO.expected_date)) return true;
  if (norm(localPO.note) !== norm(remotePO.note)) return true;
  if (norm(localPO.invoice_number) !== norm(remotePO.invoice_number)) return true;
  if (sanitizeCellImageUrlsForCloud(localPO.invoice_image_url).cleanUrl !== sanitizeCellImageUrlsForCloud(remotePO.invoice_image_url).cleanUrl) return true;

  const localItems = Array.isArray(localPO.items) ? localPO.items : [];
  const remoteItems = Array.isArray(remotePO.items) ? remotePO.items : [];
  if (localItems.length !== remoteItems.length) return true;
  for (let i = 0; i < localItems.length; i++) {
    const li = localItems[i];
    const ri = remoteItems[i];
    if (!ri) return true;
    if (norm(li.product_id) !== norm(ri.product_id)) return true;
    if (norm(li.specification) !== norm(ri.specification)) return true;
    if (Number(li.ordered_quantity || 0) !== Number(ri.ordered_quantity || 0)) return true;
    if (Number(li.received_quantity || 0) !== Number(ri.received_quantity || 0)) return true;
    if (Number(li.cost_price || 0) !== Number(ri.cost_price || 0)) return true;
  }
  return false;
};

export const mergeAndProtectPurchaseOrders = (
  remotePOs: any[],
  currentLocalPOs: PurchaseOrder[],
  pendingSyncQueue?: SyncItem[]
): PurchaseOrder[] => {
  const nowMs = Date.now();
  for (const [k, v] of recentlyEditedPOs.entries()) {
    if (v.expiresAt <= nowMs) recentlyEditedPOs.delete(k);
  }
  for (const [k, exp] of recentlyDeletedPOIds.entries()) {
    if (exp <= nowMs) recentlyDeletedPOIds.delete(k);
  }

  const queue = pendingSyncQueue ?? (useStore.getState ? (useStore.getState().syncQueue || []) : []);
  const pendingEditedMap = new Map<string, PurchaseOrder>();
  const pendingDeletedSet = new Set<string>();
  queue.forEach(q => {
    if ((q.action === 'addPurchaseOrder' || q.action === 'editPurchaseOrder') && q.payload?.po_id) {
      pendingEditedMap.set(String(q.payload.po_id).trim(), q.payload as PurchaseOrder);
      pendingDeletedSet.delete(String(q.payload.po_id).trim());
    } else if (q.action === 'deletePurchaseOrder' && q.payload?.po_id) {
      const delId = String(q.payload.po_id).trim();
      pendingDeletedSet.add(delId);
      pendingEditedMap.delete(delId);
    }
  });

  const localPOMap = new Map<string, PurchaseOrder>();
  (currentLocalPOs || []).forEach(p => {
    if (p && p.po_id) {
      localPOMap.set(String(p.po_id).trim(), p);
    }
  });

  const stateProducts = (useStore.getState ? useStore.getState().products : []) || [];
  const prodCatalogMap = new Map<string, string>();
  stateProducts.forEach(prod => {
    if (prod && prod.product_id && prod.name) {
      prodCatalogMap.set(String(prod.product_id).trim().toLowerCase(), prod.name.trim());
    }
  });

  const processedList: PurchaseOrder[] = [];

  (remotePOs || []).forEach((remote: any) => {
    const poId = String(remote.po_id || '').trim();
    if (!poId) return;

    // 1. Protect pending deletes & recently deleted POs from resurrecting
    const recentDelExp = recentlyDeletedPOIds.get(poId);
    if (pendingDeletedSet.has(poId) || (recentDelExp && recentDelExp > nowMs)) {
      return;
    }

    // 2. Protect unsynced local edits sitting in syncQueue
    if (pendingEditedMap.has(poId)) {
      processedList.push(pendingEditedMap.get(poId)!);
      return;
    }

    // 3. Protect recently edited POs within protection window
    const recentEdit = recentlyEditedPOs.get(poId);
    if (recentEdit && recentEdit.expiresAt > nowMs) {
      processedList.push(recentEdit.po);
      return;
    }

    const local = localPOMap.get(poId);
    const localUpdatedMs = Math.max(parseIsoTimestamp(local?.updated_at), parseIsoTimestamp(local?.manual_edited_at));
    const remoteUpdatedMs = Math.max(parseIsoTimestamp(remote?.updated_at), parseIsoTimestamp(remote?.manual_edited_at));

    // 4. Timestamp protection: if local timestamp is strictly newer than remote, keep local
    if (local && remoteUpdatedMs > 0 && localUpdatedMs > remoteUpdatedMs) {
      processedList.push(local);
      return;
    }

    // Extract invoice_number from various possible fields in Sheets
    let invoiceNumber = String(
      remote.invoice_number ||
      remote['發票號碼'] ||
      remote['單據號'] ||
      remote['發票號'] ||
      remote['單號'] ||
      remote['發票號/單據號'] ||
      ''
    ).trim();

    // Extract from note fallback if empty
    if (!invoiceNumber && remote.note) {
      const match = String(remote.note).match(/\[(?:單據|發票|單據號|發票號)[:：]\s*([^\]]+)\]/);
      if (match && match[1]) {
        invoiceNumber = match[1].trim();
      }
    }

    // Protection: If remote has no invoice_number, but local has one, preserve local!
    if (!invoiceNumber && local && local.invoice_number && local.invoice_number.trim()) {
      invoiceNumber = local.invoice_number.trim();
    }

    // Protection: If remote lacks invoice_image_url (e.g. legacy sheet without column) and local has one, preserve local,
    // EXCEPT when remote explicitly returned the field as empty with a strictly newer timestamp (cross-device photo clear).
    const hasRemoteImageField = remote.invoice_image_url !== undefined;
    const isRemoteStrictlyNewer = remoteUpdatedMs > 0 && localUpdatedMs > 0 && remoteUpdatedMs > localUpdatedMs;
    let invoiceImageUrl = remote.invoice_image_url || '';
    if (!invoiceImageUrl && local && local.invoice_image_url && !(hasRemoteImageField && isRemoteStrictlyNewer)) {
      invoiceImageUrl = local.invoice_image_url;
    }

    // Build normalized note with invoice number tag
    let finalNote = remote.note !== undefined ? String(remote.note || '') : ((local ? local.note : '') || '');
    if (invoiceNumber) {
      if (!finalNote.includes(`[單據: ${invoiceNumber}]`) && !finalNote.includes(`[發票: ${invoiceNumber}]`)) {
        const cleanNote = stripInvoiceTagFromNote(finalNote);
        finalNote = cleanNote ? `[單據: ${invoiceNumber}] ${cleanNote}` : `[單據: ${invoiceNumber}]`;
      }
    }

    // Normalize items
    const rawItems = Array.isArray(remote.items) ? remote.items : [];
    const items = rawItems.map((it: any) => {
      const pid = String(it.product_id || '').trim();
      const cleanPid = pid.toLowerCase();
      const localItem = local?.items?.find(li => String(li.product_id || '').trim().toLowerCase() === cleanPid);
      const resolvedName = String(
        it.name ||
        it.product_name ||
        it['商品名稱'] ||
        it['品名'] ||
        localItem?.name ||
        localItem?.product_name ||
        (cleanPid ? prodCatalogMap.get(cleanPid) : '') ||
        pid ||
        '未命名商品'
      ).trim();

      const rawItemNote = String(it.note || '').trim();
      const cleanItemNote = (rawItemNote === finalNote.trim() || rawItemNote === String(remote.note || '').trim()) ? '' : rawItemNote;

      return {
        product_id: pid,
        name: resolvedName,
        product_name: resolvedName,
        specification: String(it.specification || it['規格'] || localItem?.specification || '').trim(),
        ordered_quantity: Number(it.ordered_quantity !== undefined ? it.ordered_quantity : (it.quantity || 1)) || 0,
        received_quantity: Number(it.received_quantity !== undefined ? it.received_quantity : (localItem?.received_quantity || 0)) || 0,
        cost_price: Number(it.cost_price !== undefined ? it.cost_price : (localItem?.cost_price || 0)) || 0,
        note: cleanItemNote
      };
    });

    const remoteManualOverride =
      remote.manual_override === true ||
      String(remote.manual_override || '').trim().toUpperCase() === 'TRUE';
    const remoteManualEditedAt = remote.manual_edited_at ? String(remote.manual_edited_at).trim() : undefined;

    const mergedPO: PurchaseOrder = {
      po_id: poId,
      vendor_id: String(remote.vendor_id || (local ? local.vendor_id : '') || '').trim(),
      vendor_name: String(remote.vendor_name || (local ? local.vendor_name : '') || '').trim(),
      status: (remote.status || (local ? local.status : 'pending')) as PurchaseOrder['status'],
      order_date: String(remote.order_date || (local ? local.order_date : '') || '').trim(),
      expected_date: String(remote.expected_date !== undefined ? (remote.expected_date || '') : (local ? (local.expected_date || '') : '')).trim(),
      note: finalNote,
      operator: String(remote.operator || (local ? local.operator : '') || '').trim(),
      invoice_number: invoiceNumber,
      invoice_image_url: invoiceImageUrl,
      items: items.length > 0 ? items : (local ? local.items : []),
      created_at: remote.created_at || (local ? local.created_at : undefined),
      updated_at: remote.updated_at || (local ? local.updated_at : undefined),
      manual_edited_at: remoteManualEditedAt || (local ? local.manual_edited_at : undefined),
      manual_override: remoteManualOverride || (remote.manual_override === undefined && Boolean(local?.manual_override))
    };

    processedList.push(mergedPO);
  });

  // Also preserve any local POs that might not yet be in remote (e.g. offline created or pending edit)
  const remotePoIds = new Set(processedList.map(p => p.po_id));
  pendingEditedMap.forEach((pendingPO, poId) => {
    if (!remotePoIds.has(poId) && !pendingDeletedSet.has(poId)) {
      processedList.push(pendingPO);
      remotePoIds.add(poId);
    }
  });
  (currentLocalPOs || []).forEach(localPO => {
    if (localPO && localPO.po_id && !remotePoIds.has(localPO.po_id) && !pendingDeletedSet.has(localPO.po_id)) {
      const recentDelExp = recentlyDeletedPOIds.get(localPO.po_id);
      if (!recentDelExp || recentDelExp <= nowMs) {
        processedList.push(localPO);
      }
    }
  });

  return processedList;
};

export interface ResolvedPoItem extends PurchaseOrderItem {
  effective_received_quantity: number;
  remaining_quantity: number;
}

export const parseSpecifications = (specStr?: string): string[] => {
  if (!specStr || !specStr.trim()) return [];
  const parts = specStr
    .split(/[,，、\/|;\n]+/)
    .map(s => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? parts : [specStr.trim()];
};

export const normalizeSpecString = (raw?: string): string => {
  if (!raw) return '';
  return raw
    .replace(/[（【［〔]/g, '(')
    .replace(/[）】］〕]/g, ')')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
};

const GENERIC_SPEC_LABELS = new Set(['預設規格', '預設', '無', '無規格', '-', '未指定', '單一規格', '單一', '標準', 'default', 'none', 'single']);

const stripPromoFromSpec = (str: string): string => {
  let cleaned = str
    .replace(/[★☆●○◆◇■□▲△▼▽※•·]+/g, ' ')
    .replace(/\([^)]*(?:現貨|特惠|特價|免運|秒發|促銷|升級|加贈|附贈|贈品|建議|適合|體重|kg|cm|公分|台灣|快速|熱銷|推薦|預購|款)[^)]*\)/gi, ' ')
    .replace(/^[0-9]+[\.\-、_\)\s]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Strip trailing size unit (號/碼) on standard letter sizes like "M號" -> "M", "XL碼" -> "XL"
  cleaned = cleaned.replace(/^([0-9]*x*[smlf]|free)[號碼]$/i, '$1');
  return cleaned.replace(/[\s\-_/]+/g, '').trim();
};

export const doesProductNameContainSpec = (productName?: string, specRaw?: string): boolean => {
  if (!productName || !specRaw) return false;
  const spec = normalizeSpecString(specRaw);
  if (!spec || GENERIC_SPEC_LABELS.has(spec)) return false;

  const cleanProd = productName.toLowerCase();
  const escaped = spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // Pure ASCII alphanumeric spec (e.g. "S", "M", "L", "XL", "2XL", "M10", "T3")
  if (/^[a-z0-9.\-+/]+$/i.test(spec)) {
    if (spec.length === 1) {
      // Single letter/digit (e.g. "M", "L", "S"): require explicit delimiter or size suffix, never match inside "JUMP" or "LAPOLO"
      const strictSingleRe = new RegExp(`(?:^|[\\s(\\[【/、,])(${escaped})(?:[號碼]?)(?=$|[\\s)\\]】/、,])`, 'i');
      return strictSingleRe.test(productName);
    }
    const boundaryRe = new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, 'i');
    return boundaryRe.test(cleanProd);
  }

  // Starts or ends with ASCII alphanumeric (e.g. "18吋", "50ml", "TYPE-C線"): enforce non-alphanumeric boundary on ASCII edge(s)
  const startsWithAlnum = /^[a-z0-9]/i.test(spec);
  const endsWithAlnum = /[a-z0-9]$/i.test(spec);
  if (startsWithAlnum || endsWithAlnum) {
    const left = startsWithAlnum ? '(?:^|[^a-z0-9])' : '';
    const right = endsWithAlnum ? '(?=$|[^a-z0-9])' : '';
    const mixedRe = new RegExp(`${left}${escaped}${right}`, 'i');
    return mixedRe.test(cleanProd);
  }

  // Pure non-ASCII (CJK): single character needs delimiter boundary so "大" won't match "大容量"; >=2 chars exact match
  if (spec.length === 1) {
    const singleCjkRe = new RegExp(`(?:^|[\\s(\\[【/、,])(${escaped})(?:[色款號碼]?)(?=$|[\\s)\\]】/、,])`, 'i');
    return singleCjkRe.test(cleanProd);
  }

  return cleanProd.includes(spec);
};

export const isSpecificationMatch = (itemSpecRaw?: string, targetSpecRaw?: string, productName?: string): boolean => {
  const norm1 = normalizeSpecString(itemSpecRaw);
  const norm2 = normalizeSpecString(targetSpecRaw);
  if (!norm1 && !norm2) return true;
  if (norm1 === norm2) return true;

  // 品名包含規格之智慧比對 (僅限安全詞界比對，避免 "JUMP" 誤配 "M" 或 "LAPOLO" 誤配 "L")
  if (productName && (!norm1 || !norm2)) {
    const presentSpec = (norm1 || norm2).trim();
    if (presentSpec && doesProductNameContainSpec(productName, presentSpec)) {
      return true;
    }
  }

  if (!norm1 || !norm2) return false;

  const clean1 = norm1.replace(/[\(\)]/g, ' ').replace(/\s+/g, ' ').trim();
  const clean2 = norm2.replace(/[\(\)]/g, ' ').replace(/\s+/g, ' ').trim();
  if (clean1 === clean2) return true;

  // 智慧過濾促銷字詞、編號前綴與標準尺碼後綴（精準比對，禁止跨尺碼子字串包含）
  const promoClean1 = stripPromoFromSpec(norm1);
  const promoClean2 = stripPromoFromSpec(norm2);
  if (promoClean1 && promoClean2 && promoClean1 === promoClean2) return true;

  // 僅當一側為多規格逗號/斜線清單，另一側為單一規格項目時，才檢查是否精準包含於該清單中
  const parts1 = parseSpecifications(norm1).map(s => normalizeSpecString(s)).filter(Boolean);
  const parts2 = parseSpecifications(norm2).map(s => normalizeSpecString(s)).filter(Boolean);

  if (parts1.length > 1 && parts2.length === 1) {
    if (parts1.some(p1 => p1 === norm2 || (promoClean2 && stripPromoFromSpec(p1) === promoClean2))) {
      return true;
    }
  }

  if (parts2.length > 1 && parts1.length === 1) {
    if (parts2.some(p2 => p2 === norm1 || (promoClean1 && stripPromoFromSpec(p2) === promoClean1))) {
      return true;
    }
  }

  return false;
};

/**
 * Retrieves all unique specifications available for a given product (from product definition and stock)
 */
export const getProductSpecifications = (
  productIdOrName?: string,
  products?: Product[],
  stock?: Stock[]
): string[] => {
  if (!productIdOrName) return [];
  const cleanKey = String(productIdOrName).trim().toLowerCase();
  if (!cleanKey) return [];

  const matchedProd = (products || []).find(p =>
    (p.product_id && p.product_id.toLowerCase() === cleanKey) ||
    (p.name && p.name.toLowerCase() === cleanKey) ||
    (p.barcode && p.barcode.toLowerCase() === cleanKey)
  );

  const targetPid = matchedProd ? matchedProd.product_id.toLowerCase() : cleanKey;
  const specSet = new Set<string>();

  if (matchedProd?.specification) {
    parseSpecifications(matchedProd.specification).forEach(s => {
      const clean = s.trim();
      if (clean) specSet.add(clean);
    });
  }

  (stock || []).forEach(s => {
    if (s.product_id && s.product_id.toLowerCase() === targetPid && s.specification) {
      parseSpecifications(s.specification).forEach(sp => {
        const clean = sp.trim();
        if (clean) specSet.add(clean);
      });
    }
  });

  return Array.from(specSet);
};

/**
 * Pre-matches and resolves a raw imported/inputted specification against standard product specifications
 */
export const resolveStandardProductSpecification = (
  rawSpec: string | undefined,
  productIdOrName: string | undefined,
  products?: Product[],
  stock?: Stock[]
): string => {
  const cleanRaw = String(rawSpec || '').trim();
  const availableSpecs = getProductSpecifications(productIdOrName, products, stock);

  if (availableSpecs.length === 0) {
    return cleanRaw;
  }

  const isBlankOrGeneric = !cleanRaw || 
    ['預設規格', '預設', '無', '無規格', '-', '未指定', 'default', 'none'].includes(cleanRaw.toLowerCase());

  if (isBlankOrGeneric) {
    if (availableSpecs.length === 1) {
      return availableSpecs[0];
    }
    return '';
  }

  // 1. Exact string match (case-insensitive)
  const exactMatch = availableSpecs.find(s => s.toLowerCase() === cleanRaw.toLowerCase());
  if (exactMatch) return exactMatch;

  // 2. Intelligent fuzzy/inclusive match
  const smartMatch = availableSpecs.find(s => isSpecificationMatch(s, cleanRaw));
  if (smartMatch) return smartMatch;

  return cleanRaw;
};

export const isStockInType = (type?: string): boolean => {
  if (!type) return false;
  const s = String(type).trim().toLowerCase();
  return s === 'stock_in' || s.startsWith('stock_in') || s === '進貨' || s === '入庫';
};

export const isAdjustType = (type?: string): boolean => {
  if (!type) return false;
  const s = String(type).trim().toLowerCase();
  return s === 'adjust' || s === '盤點調整' || s === '盤點' || s === '調整';
};

export const isStockOutType = (type?: string, tx?: any): boolean => {
  if (tx && tx.online_order_id && String(tx.online_order_id).trim()) return true;
  if (!type) return false;
  if (isStockInType(type) || isAdjustType(type)) return false;
  return true;
};

export const findMatchingStockIndex = (stockList: Stock[], tx: Transaction, productsList?: Product[]): number => {
  if (!stockList || stockList.length === 0 || !tx) return -1;
  let targetPid = (tx.product_id || '').trim();
  const targetName = (tx.product_name || (tx as any).name || '').trim();
  const targetSpec = (tx.specification || '').trim();
  const targetLoc = (tx.location || '').trim();
  const targetFloor = (tx.floor || '').trim();
  const targetArea = (tx.area || '').trim();

  // If targetPid is missing, attempt resolution by name from productsList or stockList
  if (!targetPid && targetName) {
    const p = productsList?.find(prod => 
      prod.name === targetName || 
      prod.product_id === targetName ||
      (prod.name && prod.name.toLowerCase() === targetName.toLowerCase()) ||
      (prod.product_id && prod.product_id.toLowerCase() === targetName.toLowerCase())
    );
    if (p) {
      targetPid = p.product_id;
    } else {
      const s = stockList.find(stk => 
        (stk as any).name === targetName ||
        (stk as any).name?.toLowerCase() === targetName.toLowerCase()
      );
      if (s) targetPid = s.product_id;
    }
  }

  const cleanTargetPid = targetPid.toLowerCase();

  // 1. Match by stock_id if available (exact string)
  if (tx.stock_id && tx.stock_id.trim()) {
    const idx = stockList.findIndex(s => s.stock_id === tx.stock_id.trim());
    if (idx !== -1) return idx;
  }

  // 2. Exact match: product_id + location + floor + area + spec (+ expiry priority)
  const targetExpiry = normalizeDateToYMD(tx.expiry_date) || String(tx.expiry_date || '').trim();
  const isExpiryMatch = (sExpiry?: string) => {
    const cleanS = normalizeDateToYMD(sExpiry) || String(sExpiry || '').trim();
    return cleanS === targetExpiry;
  };

  if (cleanTargetPid) {
    if (targetLoc) {
      if (targetExpiry) {
        const exactWithExpIdx = stockList.findIndex(s =>
          (s.product_id || '').trim().toLowerCase() === cleanTargetPid &&
          (s.location || '').trim() === targetLoc &&
          (s.floor || '').trim() === targetFloor &&
          (s.area || '').trim() === targetArea &&
          isSpecificationMatch(s.specification, targetSpec) &&
          isExpiryMatch(s.expiry_date)
        );
        if (exactWithExpIdx !== -1) return exactWithExpIdx;
      }

      const exactIdx = stockList.findIndex(s =>
        (s.product_id || '').trim().toLowerCase() === cleanTargetPid &&
        (s.location || '').trim() === targetLoc &&
        (s.floor || '').trim() === targetFloor &&
        (s.area || '').trim() === targetArea &&
        isSpecificationMatch(s.specification, targetSpec)
      );
      if (exactIdx !== -1) return exactIdx;

      // 2b. Same warehouse location + spec, even if floor/area slightly differed or was blank
      const locSpecIdx = stockList.findIndex(s =>
        (s.product_id || '').trim().toLowerCase() === cleanTargetPid &&
        (s.location || '').trim() === targetLoc &&
        isSpecificationMatch(s.specification, targetSpec)
      );
      if (locSpecIdx !== -1) return locSpecIdx;
    }

    // 3. Match by product_id + spec (any location, prioritize expiry if provided)
    if (targetSpec) {
      if (targetExpiry) {
        const specExpIdx = stockList.findIndex(s =>
          (s.product_id || '').trim().toLowerCase() === cleanTargetPid &&
          isSpecificationMatch(s.specification, targetSpec) &&
          isExpiryMatch(s.expiry_date)
        );
        if (specExpIdx !== -1) return specExpIdx;
      }

      const specMatchIdx = stockList.findIndex(s =>
        (s.product_id || '').trim().toLowerCase() === cleanTargetPid &&
        isSpecificationMatch(s.specification, targetSpec)
      );
      if (specMatchIdx !== -1) return specMatchIdx;
    }

    // 4. If targetSpec is blank/empty/generic, prefer empty specification or any existing stock row of this product
    if (!targetSpec) {
      if (targetExpiry) {
        const expMatchIdx = stockList.findIndex(s =>
          (s.product_id || '').trim().toLowerCase() === cleanTargetPid &&
          isExpiryMatch(s.expiry_date)
        );
        if (expMatchIdx !== -1) return expMatchIdx;
      }

      const emptySpecIdx = stockList.findIndex(s =>
        (s.product_id || '').trim().toLowerCase() === cleanTargetPid &&
        !String(s.specification || '').trim()
      );
      if (emptySpecIdx !== -1) return emptySpecIdx;

      const anyPidIdx = stockList.findIndex(s =>
        (s.product_id || '').trim().toLowerCase() === cleanTargetPid
      );
      if (anyPidIdx !== -1) return anyPidIdx;
    }
  }

  return -1;
};

export const revertTransactionStockEffect = async (
  currentStock: Stock[],
  tx: Transaction,
  productsList?: Product[]
): Promise<Stock[]> => {
  let updatedStock = [...currentStock];
  const qty = Math.abs(Number(tx.quantity) || 0);

  if (isStockInType(tx.type)) {
    // 進貨被刪除：庫存應扣減
    const idx = findMatchingStockIndex(updatedStock, tx, productsList);
    if (idx !== -1) {
      const newQty = Number(updatedStock[idx].quantity || 0) - qty;
      if (newQty <= 0) {
        const removedStockId = updatedStock[idx].stock_id;
        updatedStock.splice(idx, 1);
        await dbStock.removeItem(removedStockId);
      } else {
        updatedStock[idx] = {
          ...updatedStock[idx],
          quantity: newQty,
          last_update: new Date().toISOString()
        };
        await dbStock.setItem(updatedStock[idx].stock_id, updatedStock[idx]);
      }
    }
  } else if (isStockOutType(tx.type, tx)) {
    // 出貨被刪除（含網路訂單出貨、一般出貨）：庫存應加回
    const idx = findMatchingStockIndex(updatedStock, tx, productsList);
    if (idx !== -1) {
      updatedStock[idx] = {
        ...updatedStock[idx],
        quantity: Number(updatedStock[idx].quantity || 0) + qty,
        last_update: new Date().toISOString()
      };
      await dbStock.setItem(updatedStock[idx].stock_id, updatedStock[idx]);
    } else {
      // 庫存先前扣至 0 已被移除，自動重建庫存項目並填入完整規格、倉位與商品資訊
      let resolvedPid = (tx.product_id || '').trim();
      let resolvedName = (tx.product_name || (tx as any).name || '').trim();
      let resolvedSpec = (tx.specification || '').trim();

      const matchedProd = productsList ? (
        (resolvedPid ? productsList.find(p => p.product_id === resolvedPid || p.product_id.toLowerCase() === resolvedPid.toLowerCase()) : null) ||
        (resolvedName ? productsList.find(p => p.name === resolvedName || p.name.toLowerCase() === resolvedName.toLowerCase() || p.product_id === resolvedName) : null)
      ) : null;

      if (matchedProd) {
        resolvedPid = matchedProd.product_id;
        resolvedName = matchedProd.name;
        if (!resolvedSpec && matchedProd.specification) {
          resolvedSpec = resolveStandardProductSpecification(resolvedSpec, resolvedPid, productsList, currentStock);
        }
      }

      const newS: Stock = {
        stock_id: tx.stock_id || `STK_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        product_id: resolvedPid,
        name: resolvedName,
        location: (tx.location || '').trim() || '倉庫',
        floor: (tx.floor || '').trim() || '1F',
        area: (tx.area || '').trim() || 'A區',
        quantity: qty,
        expiry_date: tx.expiry_date || '',
        specification: resolvedSpec,
        last_update: new Date().toISOString()
      };
      updatedStock.push(newS);
      await dbStock.setItem(newS.stock_id, newS);
    }
  } else if (isAdjustType(tx.type)) {
    // 盤點調整被刪除：反向抵銷 delta
    const adj = formatAdjustQuantity(tx);
    const delta = adj.delta; // e.g. +2 or -3
    if (delta === 0) {
      return updatedStock;
    }
    const idx = findMatchingStockIndex(updatedStock, tx, productsList);
    if (idx !== -1) {
      const newQty = Number(updatedStock[idx].quantity || 0) - delta;
      if (newQty <= 0) {
        const removedStockId = updatedStock[idx].stock_id;
        updatedStock.splice(idx, 1);
        await dbStock.removeItem(removedStockId);
      } else {
        updatedStock[idx] = {
          ...updatedStock[idx],
          quantity: newQty,
          last_update: new Date().toISOString()
        };
        await dbStock.setItem(updatedStock[idx].stock_id, updatedStock[idx]);
      }
    } else if (delta < 0) {
      // 原先盤減至0，刪除盤減紀錄時自動重建加回
      let resolvedPid = (tx.product_id || '').trim();
      let resolvedName = (tx.product_name || (tx as any).name || '').trim();
      let resolvedSpec = (tx.specification || '').trim();

      const matchedProd = productsList ? (
        (resolvedPid ? productsList.find(p => p.product_id === resolvedPid || p.product_id.toLowerCase() === resolvedPid.toLowerCase()) : null) ||
        (resolvedName ? productsList.find(p => p.name === resolvedName || p.name.toLowerCase() === resolvedName.toLowerCase() || p.product_id === resolvedName) : null)
      ) : null;

      if (matchedProd) {
        resolvedPid = matchedProd.product_id;
        resolvedName = matchedProd.name;
        if (!resolvedSpec && matchedProd.specification) {
          resolvedSpec = resolveStandardProductSpecification(resolvedSpec, resolvedPid, productsList, currentStock);
        }
      }

      const newS: Stock = {
        stock_id: tx.stock_id || `STK_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        product_id: resolvedPid,
        name: resolvedName,
        location: (tx.location || '').trim() || '倉庫',
        floor: (tx.floor || '').trim() || '1F',
        area: (tx.area || '').trim() || 'A區',
        quantity: -delta,
        expiry_date: tx.expiry_date || '',
        specification: resolvedSpec,
        last_update: new Date().toISOString()
      };
      updatedStock.push(newS);
      await dbStock.setItem(newS.stock_id, newS);
    }
  }

  return updatedStock;
};

export const applyTransactionStockEffect = async (
  currentStock: Stock[],
  newTx: Transaction,
  productsList?: Product[]
): Promise<Stock[]> => {
  let updatedStock = [...currentStock];
  const qty = Math.abs(Number(newTx.quantity) || 0);

  if (isStockInType(newTx.type)) {
    const idx = findMatchingStockIndex(updatedStock, newTx, productsList);
    if (idx !== -1) {
      updatedStock[idx] = {
        ...updatedStock[idx],
        quantity: Number(updatedStock[idx].quantity || 0) + qty,
        last_update: new Date().toISOString()
      };
      await dbStock.setItem(updatedStock[idx].stock_id, updatedStock[idx]);
    } else {
      let resolvedPid = (newTx.product_id || '').trim();
      let resolvedName = (newTx.product_name || (newTx as any).name || '').trim();
      let resolvedSpec = (newTx.specification || '').trim();

      const matchedProd = productsList ? (
        (resolvedPid ? productsList.find(p => p.product_id === resolvedPid) : null) ||
        (resolvedName ? productsList.find(p => p.name === resolvedName || p.product_id === resolvedName) : null)
      ) : null;

      if (matchedProd) {
        if (!resolvedPid) resolvedPid = matchedProd.product_id;
        if (!resolvedName) resolvedName = matchedProd.name;
        if (!resolvedSpec && matchedProd.specification) resolvedSpec = matchedProd.specification;
      }

      const newS: Stock = {
        stock_id: newTx.stock_id || `STK_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        product_id: resolvedPid,
        name: resolvedName,
        location: (newTx.location || '').trim() || '倉庫',
        floor: (newTx.floor || '').trim() || '1F',
        area: (newTx.area || '').trim() || 'A區',
        quantity: qty,
        expiry_date: newTx.expiry_date || '',
        specification: resolvedSpec,
        last_update: new Date().toISOString()
      };
      updatedStock.push(newS);
      await dbStock.setItem(newS.stock_id, newS);
    }
  } else if (isStockOutType(newTx.type)) {
    const idx = findMatchingStockIndex(updatedStock, newTx, productsList);
    if (idx !== -1) {
      const newQty = Number(updatedStock[idx].quantity || 0) - qty;
      if (newQty <= 0) {
        const removedStockId = updatedStock[idx].stock_id;
        updatedStock.splice(idx, 1);
        await dbStock.removeItem(removedStockId);
      } else {
        updatedStock[idx] = {
          ...updatedStock[idx],
          quantity: newQty,
          last_update: new Date().toISOString()
        };
        await dbStock.setItem(updatedStock[idx].stock_id, updatedStock[idx]);
      }
    } else {
      let resolvedPid = (newTx.product_id || '').trim();
      let resolvedName = (newTx.product_name || (newTx as any).name || '').trim();
      let resolvedSpec = (newTx.specification || '').trim();

      const matchedProd = productsList ? (
        (resolvedPid ? productsList.find(p => p.product_id === resolvedPid) : null) ||
        (resolvedName ? productsList.find(p => p.name === resolvedName || p.product_id === resolvedName) : null)
      ) : null;

      if (matchedProd) {
        if (!resolvedPid) resolvedPid = matchedProd.product_id;
        if (!resolvedName) resolvedName = matchedProd.name;
        if (!resolvedSpec && matchedProd.specification) resolvedSpec = matchedProd.specification;
      }

      const newS: Stock = {
        stock_id: newTx.stock_id || `STK_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        product_id: resolvedPid,
        name: resolvedName,
        location: (newTx.location || '').trim() || '倉庫',
        floor: (newTx.floor || '').trim() || '1F',
        area: (newTx.area || '').trim() || 'A區',
        quantity: -qty,
        expiry_date: newTx.expiry_date || '',
        specification: resolvedSpec,
        last_update: new Date().toISOString()
      };
      updatedStock.push(newS);
      await dbStock.setItem(newS.stock_id, newS);
    }
  } else if (isAdjustType(newTx.type)) {
    const idx = findMatchingStockIndex(updatedStock, newTx, productsList);
    const targetAdjustQty = Math.max(0, Number(newTx.quantity) || 0);
    if (idx !== -1) {
      if (targetAdjustQty <= 0) {
        const removedStockId = updatedStock[idx].stock_id;
        updatedStock.splice(idx, 1);
        await dbStock.removeItem(removedStockId);
      } else {
        updatedStock[idx] = {
          ...updatedStock[idx],
          quantity: targetAdjustQty,
          location: (newTx.location || '').trim() || updatedStock[idx].location,
          floor: (newTx.floor || '').trim() || updatedStock[idx].floor,
          area: (newTx.area || '').trim() || updatedStock[idx].area,
          expiry_date: newTx.expiry_date !== undefined ? (newTx.expiry_date || '') : (updatedStock[idx].expiry_date || ''),
          specification: newTx.specification !== undefined ? (newTx.specification || '') : (updatedStock[idx].specification || ''),
          last_update: new Date().toISOString()
        };
        await dbStock.setItem(updatedStock[idx].stock_id, updatedStock[idx]);
      }
    } else if (targetAdjustQty > 0) {
      let resolvedPid = (newTx.product_id || '').trim();
      let resolvedName = (newTx.product_name || (newTx as any).name || '').trim();
      let resolvedSpec = (newTx.specification || '').trim();

      const matchedProd = productsList ? (
        (resolvedPid ? productsList.find(p => p.product_id === resolvedPid || p.product_id.toLowerCase() === resolvedPid.toLowerCase()) : null) ||
        (resolvedName ? productsList.find(p => p.name === resolvedName || p.name.toLowerCase() === resolvedName.toLowerCase() || p.product_id === resolvedName) : null)
      ) : null;

      if (matchedProd) {
        resolvedPid = matchedProd.product_id;
        resolvedName = matchedProd.name;
        if (!resolvedSpec && matchedProd.specification) {
          resolvedSpec = resolveStandardProductSpecification(resolvedSpec, resolvedPid, productsList, currentStock);
        }
      }

      const newS: Stock = {
        stock_id: newTx.stock_id || `STK_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        product_id: resolvedPid,
        name: resolvedName,
        location: (newTx.location || '').trim() || '倉庫',
        floor: (newTx.floor || '').trim() || '1F',
        area: (newTx.area || '').trim() || 'A區',
        quantity: targetAdjustQty,
        expiry_date: newTx.expiry_date || '',
        specification: resolvedSpec,
        last_update: new Date().toISOString()
      };
      updatedStock.push(newS);
      await dbStock.setItem(newS.stock_id, newS);
    }
  }

  return updatedStock;
};

export const getResolvedPoItems = (
  po: PurchaseOrder,
  transactions: Transaction[]
): ResolvedPoItem[] => {
  if (!po || !po.items) return [];

  // Filter stock_in transactions matching this PO
  const relatedTxs = (transactions || []).filter(t => {
    if (t.type !== 'stock_in') return false;
    return (
      t.po_id === po.po_id ||
      (t.transaction_id && t.transaction_id === po.po_id) ||
      (t.transaction_id && t.transaction_id.startsWith(po.po_id)) ||
      (t.batch_id && t.batch_id === po.po_id) ||
      (t.note && (
        t.note.includes(`[採購單: ${po.po_id}]`) ||
        t.note.includes(`採購單號: ${po.po_id}`) ||
        t.note.includes(po.po_id)
      ))
    );
  });

  const remainingTxs = [...relatedTxs];
  const txReceivedByIndex = new Map<number, number>();

  // Pass 1: Exact product_id and exact specification match
  po.items.forEach((item, idx) => {
    const itemSpec = (item.specification || '').trim().toLowerCase();
    for (let i = remainingTxs.length - 1; i >= 0; i--) {
      const tx = remainingTxs[i];
      const matchPid = tx.product_id === item.product_id ||
        (Boolean(tx.product_name) && Boolean(item.name || item.product_name) && (tx.product_name || '').trim() === (item.name || item.product_name || '').trim());
      const txSpec = (tx.specification || '').trim().toLowerCase();

      if (matchPid && itemSpec === txSpec) {
        txReceivedByIndex.set(idx, (txReceivedByIndex.get(idx) || 0) + Number(tx.quantity || 0));
        remainingTxs.splice(i, 1);
      }
    }
  });

  // Pass 2: Inclusive specification match (e.g. item has "黑色、白色", tx has "白色")
  po.items.forEach((item, idx) => {
    for (let i = remainingTxs.length - 1; i >= 0; i--) {
      const tx = remainingTxs[i];
      const matchPid = tx.product_id === item.product_id ||
        (Boolean(tx.product_name) && Boolean(item.name || item.product_name) && (tx.product_name || '').trim() === (item.name || item.product_name || '').trim());

      if (matchPid && isSpecificationMatch(item.specification, tx.specification)) {
        txReceivedByIndex.set(idx, (txReceivedByIndex.get(idx) || 0) + Number(tx.quantity || 0));
        remainingTxs.splice(i, 1);
      }
    }
  });

  // Pass 3: If only one item in PO matches product_id, attribute any remaining transactions
  po.items.forEach((item, idx) => {
    const countWithPid = po.items.filter(it => 
      it.product_id === item.product_id ||
      (Boolean(it.name || it.product_name) && Boolean(item.name || item.product_name) && (it.name || it.product_name || '').trim() === (item.name || item.product_name || '').trim())
    ).length;

    if (countWithPid === 1) {
      for (let i = remainingTxs.length - 1; i >= 0; i--) {
        const tx = remainingTxs[i];
        const matchPid = tx.product_id === item.product_id ||
          (Boolean(tx.product_name) && Boolean(item.name || item.product_name) && (tx.product_name || '').trim() === (item.name || item.product_name || '').trim());

        if (matchPid) {
          txReceivedByIndex.set(idx, (txReceivedByIndex.get(idx) || 0) + Number(tx.quantity || 0));
          remainingTxs.splice(i, 1);
        }
      }
    }
  });

  const isManualPriority = Boolean(po.manual_override);

  return po.items.map((it, idx) => {
    const fromTx = txReceivedByIndex.get(idx) || 0;
    const stored = Number(it.received_quantity || 0);
    const effective = isManualPriority ? stored : Math.max(stored, fromTx);
    const ordered = Number(it.ordered_quantity || 0);
    const remaining = Math.max(0, ordered - effective);
    const resolvedName = (it.name || (it as any).product_name || it.product_id || '').trim();

    return {
      ...it,
      name: resolvedName,
      product_name: resolvedName,
      received_quantity: effective,
      effective_received_quantity: effective,
      remaining_quantity: remaining
    };
  });
};

export const reconcilePurchaseOrdersWithTransactions = (
  pos: PurchaseOrder[],
  txs: Transaction[]
): PurchaseOrder[] => {
  if (!pos || !Array.isArray(pos)) return [];
  return pos.map(po => {
    const resolved = getResolvedPoItems(po, txs);
    if (!resolved || resolved.length === 0) return po;

    const totalOrdered = resolved.reduce((s, it) => s + Number(it.ordered_quantity || 0), 0);
    const totalReceived = resolved.reduce((s, it) => s + Number(it.effective_received_quantity || 0), 0);
    const isManualPriority = Boolean(po.manual_override);

    let status = po.status;
    if (!isManualPriority && status !== 'completed' && status !== 'cancelled') {
      if (totalReceived >= totalOrdered && totalOrdered > 0) {
        status = 'completed';
      } else if (totalReceived > 0) {
        status = 'partial';
      }
    }

    return {
      ...po,
      status,
      items: resolved.map(r => ({
        ...r,
        received_quantity: r.effective_received_quantity
      }))
    };
  });
};

interface AppState {
  products: Product[];
  stock: Stock[];
  vendors: Vendor[];
  transactions: Transaction[];
  onlineOrders: OnlineOrder[];
  purchaseOrders: PurchaseOrder[];
  syncQueue: SyncItem[];
  gasApiUrl: string;
  gasApiToken: string;
  operator: string;
  isLoading: boolean;
  isSyncing: boolean;
  error: string | null;
  loadInitialData: () => Promise<void>;
  setGasApiUrl: (url: string) => Promise<void>;
  setGasApiToken: (token: string) => Promise<void>;
  testGasConnection: (overrideUrl?: string, overrideToken?: string) => Promise<{
    ok: boolean;
    getOk: boolean;
    postOk: boolean;
    message: string;
    normalizedUrl: string;
  }>;
  setOperator: (op: string) => Promise<void>;
  enqueueAction: (action: SyncItem['action'], payload: any) => Promise<void>;
  syncData: () => Promise<void>;
  clearSyncQueue: () => Promise<void>;
  removeFromSyncQueue: (id: string) => Promise<void>;
  fetchRemoteData: () => Promise<void>;
  fetchOnlineOrders: () => Promise<void>;
  fetchPurchaseOrders: () => Promise<void>;
  refreshStock: () => Promise<boolean>;
  refreshProducts: () => Promise<boolean>;
  refreshPurchaseOrders: () => Promise<boolean>;
  refreshOnlineOrders: () => Promise<boolean>;
  refreshTransactions: () => Promise<boolean>;
  refreshVendors: () => Promise<boolean>;
  addPurchaseOrder: (po: Omit<PurchaseOrder, 'created_at' | 'updated_at'>) => Promise<void>;
  updatePurchaseOrder: (poId: string, updated: Partial<PurchaseOrder>, options?: { skipOverwriteTransactions?: boolean; isAutoStockIn?: boolean; keepManualOverride?: boolean }) => Promise<void>;
  deletePurchaseOrder: (poId: string) => Promise<void>;
  uploadInvoiceImage: (base64Data: string, fileName?: string) => Promise<{ success: boolean; url?: string; viewUrl?: string; fileId?: string; error?: string }>;
  batchStockInFromInvoice: (params: {
    items: Array<{
      product_id: string;
      product_name: string;
      specification?: string;
      quantity: number;
      cost_price?: number;
      vendor_id?: string;
      location: string;
      floor: string;
      area: string;
      expiry_date?: string;
      note?: string;
    }>;
    po_id?: string;
    invoice_number?: string;
    invoice_image_url?: string;
    is_close_remaining_po?: boolean;
  }) => Promise<void>;
  completeAndStockInAllRemainingPO: (poId: string) => Promise<void>;
  updateOnlineOrderStatus: (orderId: string, status: string, productId?: string) => Promise<boolean>;
  updateOnlineOrderItemSpecification: (orderId: string, itemIdx: number, newSpec: string) => Promise<void>;
  updateOnlineOrderItemProductId: (orderId: string, itemIdx: number, newProductId: string) => Promise<boolean>;
  fixAllInvalidProductIds: () => Promise<number>;
  saveOnlineOrders: (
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
  ) => Promise<{ success: boolean; savedCount: number; skippedCount: number; syncedToCloud: boolean; queuedOffline: boolean }>;
  deleteOnlineOrder: (orderId: string) => Promise<boolean>;
  deduplicateOnlineOrders: (targetOrderId?: string) => Promise<{ success: boolean; removedRowCount: number; affectedOrderCount: number }>;
  addProduct: (product: Omit<Product, 'created_at'>, isManual?: boolean) => Promise<void>;
  editProduct: (product: Product) => Promise<void>;
  deleteProduct: (productId: string) => Promise<void>;
  toggleDiscontinued: (productId: string) => Promise<void>;
  toggleOutOfStock: (productId: string, expectedRestockDate?: string) => Promise<void>;
  setProductAvailability: (productId: string, status: 'normal' | 'out_of_stock' | 'discontinued', expectedRestockDate?: string) => Promise<void>;
  addVendor: (vendor: Vendor) => Promise<void>;
  editVendor: (vendor: Vendor) => Promise<void>;
  deleteVendor: (vendorId: string) => Promise<void>;
  reformatDatabase: () => Promise<void>;
  overwriteCloudStock: () => Promise<boolean>;
  overwriteCloudTransactions: () => Promise<boolean>;
  overwriteCloudPurchaseOrders: () => Promise<boolean>;
  overwriteCloudProducts: () => Promise<boolean>;
  overwriteCloudVendors: () => Promise<boolean>;
  exportFullBackup: () => FullSiteBackup;
  importFullBackup: (backupData: FullSiteBackup) => Promise<{ success: boolean; counts: Record<string, number>; photoCount: number; error?: string }>;
  cloudSyncWarning: string | null;
  clearCloudSyncWarning: () => void;
  editTransaction: (transactionId: string, updatedFields: Partial<Transaction>) => Promise<void>;
  deleteTransaction: (transactionId: string) => Promise<void>;
  deleteTransactionGroup: (groupIdOrIds: string | string[]) => Promise<void>;
  toastMessage: string | null;
  showToast: (msg: string) => void;
  lowStockAlertEnabled: boolean;
  setLowStockAlertEnabled: (enabled: boolean) => Promise<void>;
  expiryThreshold: number;
  setExpiryThreshold: (days: number) => Promise<void>;
  vendorFreeShippingThresholds: Record<string, number>;
  setVendorFreeShippingThreshold: (vendorKey: string, threshold: number | undefined, vendorNameFallback?: string) => Promise<void>;
  pendingPurchaseOrderDraft: PendingPurchaseOrderDraft | null;
  setPendingPurchaseOrderDraft: (draft: PendingPurchaseOrderDraft | null) => void;
  clearPendingPurchaseOrderDraft: () => void;

  // Page Preserving States
  productsPageState: {
    searchTerm: string;
    filterBrand: string;
    filterCategory: string;
    filterVendor: string;
    filterDiscontinued: 'all' | 'active' | 'out_of_stock' | 'discontinued' | 'paused';
    activeTab: 'list' | 'compact' | 'replenishment';
    sortOrder: string;
    showFilters: boolean;
  };
  setProductsPageState: (state: Partial<AppState['productsPageState']>) => void;

  transactionsPageState: {
    filterType: string;
    filterPlatform: string;
    searchTerm: string;
    startDate: string;
    endDate: string;
    filterLocation: string;
    filterVendor: string;
    showFilters: boolean;
    viewMode: 'detailed' | 'grouped_by_order';
  };
  setTransactionsPageState: (state: Partial<AppState['transactionsPageState']>) => void;

  reportsPageState: {
    activeTab: 'dashboard' | 'hot' | 'list' | 'paused';
    pausedFilterStatus?: 'all' | 'out_of_stock' | 'discontinued';
    pausedSearchTerm?: string;
  };
  setReportsPageState: (state: Partial<AppState['reportsPageState']>) => void;

  vendorsPageState: {
    searchTerm: string;
  };
  setVendorsPageState: (state: Partial<AppState['vendorsPageState']>) => void;

  // Route Memory
  lastPaths: {
    home: string;
    orders: string;
    products: string;
    scan: string;
    manage: string;
    setup: string;
  };
  setLastPath: (key: 'home' | 'orders' | 'products' | 'scan' | 'manage' | 'setup', path: string) => void;
  orderFetchSummary: OrderFetchSummary | null;
  clearOrderFetchSummary: () => void;
}

let remoteFetchDebounceTimer: any = null;

export const useStore = create<AppState>((set, get) => ({
  products: [],
  stock: [],
  vendors: [],
  transactions: [],
  onlineOrders: [],
  orderFetchSummary: null,
  clearOrderFetchSummary: () => set({ orderFetchSummary: null }),
  purchaseOrders: [],
  syncQueue: [],
  gasApiUrl: '',
  gasApiToken: '',
  operator: 'staff',
  isLoading: false,
  isSyncing: false,
  error: null,
  cloudSyncWarning: null,
  clearCloudSyncWarning: () => set({ cloudSyncWarning: null }),
  toastMessage: null,
  lowStockAlertEnabled: true,
  expiryThreshold: 30,
  vendorFreeShippingThresholds: {},
  pendingPurchaseOrderDraft: null,
  setPendingPurchaseOrderDraft: (draft) => set({ pendingPurchaseOrderDraft: draft }),
  clearPendingPurchaseOrderDraft: () => set({ pendingPurchaseOrderDraft: null }),

  // Page Preserving States
  productsPageState: {
    searchTerm: '',
    filterBrand: '',
    filterCategory: '',
    filterVendor: '',
    filterDiscontinued: 'all',
    activeTab: 'list',
    sortOrder: 'name_asc',
    showFilters: false
  },
  setProductsPageState: (newState) => {
    set((state) => ({ productsPageState: { ...state.productsPageState, ...newState } }));
  },

  transactionsPageState: {
    filterType: '',
    filterPlatform: '',
    searchTerm: '',
    startDate: '',
    endDate: '',
    filterLocation: '',
    filterVendor: '',
    showFilters: false,
    viewMode: 'detailed' as 'detailed' | 'grouped_by_order'
  },
  setTransactionsPageState: (newState) => {
    set((state) => ({ transactionsPageState: { ...state.transactionsPageState, ...newState } }));
  },

  reportsPageState: {
    activeTab: 'dashboard',
    pausedFilterStatus: 'all',
    pausedSearchTerm: ''
  },
  setReportsPageState: (newState) => {
    set((state) => ({ reportsPageState: { ...state.reportsPageState, ...newState } }));
  },

  vendorsPageState: {
    searchTerm: ''
  },
  setVendorsPageState: (newState) => {
    set((state) => ({ vendorsPageState: { ...state.vendorsPageState, ...newState } }));
  },

  lastPaths: {
    home: '/',
    orders: '/orders',
    products: '/products',
    scan: '/scan',
    manage: '/manage?type=stock_in',
    setup: '/setup'
  },
  setLastPath: (key, path) => {
    set((state) => ({ lastPaths: { ...state.lastPaths, [key]: path } }));
  },

  setLowStockAlertEnabled: async (enabled: boolean) => {
    await dbSettings.setItem('lowStockAlertEnabled', enabled);
    set({ lowStockAlertEnabled: enabled });
  },

  setExpiryThreshold: async (days: number) => {
    await dbSettings.setItem('expiryThreshold', days);
    set({ expiryThreshold: days });
  },

  setVendorFreeShippingThreshold: async (vendorKey: string, threshold: number | undefined, vendorNameFallback?: string) => {
    const cleanKey = String(vendorKey || '').trim();
    const cleanFallback = String(vendorNameFallback || '').trim();
    if (!cleanKey && !cleanFallback) return;

    const numVal = Number(threshold);
    const validThreshold = Number.isFinite(numVal) && numVal > 0 ? Math.round(numVal) : undefined;

    const state = get();
    const nextMap = { ...state.vendorFreeShippingThresholds };

    const matchedVendor = state.vendors.find(v => {
      const vid = String(v.vendor_id || '').trim().toLowerCase();
      const vname = String(v.vendor_name || v.name || '').trim().toLowerCase();
      return (
        (cleanKey && (vid === cleanKey.toLowerCase() || vname === cleanKey.toLowerCase())) ||
        (cleanFallback && (vid === cleanFallback.toLowerCase() || vname === cleanFallback.toLowerCase()))
      );
    });

    const keysToUpdate = Array.from(
      new Set(
        [
          cleanKey,
          cleanKey.toLowerCase(),
          cleanFallback,
          cleanFallback.toLowerCase(),
          matchedVendor?.vendor_id,
          matchedVendor?.vendor_id?.toLowerCase(),
          matchedVendor?.vendor_name,
          matchedVendor?.vendor_name?.toLowerCase(),
          matchedVendor?.name,
          matchedVendor?.name?.toLowerCase()
        ]
          .map(k => String(k || '').trim())
          .filter(Boolean)
      )
    );

    if (validThreshold !== undefined) {
      keysToUpdate.forEach(k => {
        nextMap[k] = validThreshold;
      });
    } else {
      keysToUpdate.forEach(k => {
        delete nextMap[k];
      });
    }

    await dbSettings.setItem('vendorFreeShippingThresholds', nextMap);
    set({ vendorFreeShippingThresholds: nextMap });

    if (matchedVendor) {
      const updatedVendor: Vendor = {
        ...matchedVendor,
        free_shipping_threshold: validThreshold
      };
      await dbVendors.setItem(updatedVendor.vendor_id, updatedVendor);
      set(s => ({
        vendors: s.vendors.map(v => (v.vendor_id === updatedVendor.vendor_id ? updatedVendor : v))
      }));
      await get().enqueueAction('editVendor', updatedVendor);
    }
  },

  showToast: (msg: string) => {
    set({ toastMessage: msg });
    setTimeout(() => {
      set((state) => state.toastMessage === msg ? { toastMessage: null } : state);
    }, 3000);
  },

  loadInitialData: async () => {
    set({ isLoading: true });
    try {
      const rawStoredUrl = await dbSettings.getItem<string>('gasApiUrl') || '';
      const url = normalizeGasApiUrl(rawStoredUrl);
      if (url && url !== rawStoredUrl) {
        await dbSettings.setItem('gasApiUrl', url);
      }
      const savedToken = String((await dbSettings.getItem<string>('gasApiToken')) || '').trim();
      const op = await dbSettings.getItem<string>('operator') || 'staff';
      const lowStockAlert = await dbSettings.getItem<boolean>('lowStockAlertEnabled');
      const threshold = await dbSettings.getItem<number>('expiryThreshold') || 30;
      const savedVendorThresholds = normalizeVendorThresholdsMap(
        await dbSettings.getItem<Record<string, number>>('vendorFreeShippingThresholds')
      );
      
      const legacyStuckCleanupDone = await dbSettings.getItem<boolean>('cleaned_legacy_stuck_sync_queue_v2');
      if (!legacyStuckCleanupDone) {
        await dbSyncQueue.clear();
        await dbSettings.setItem('cleaned_legacy_stuck_sync_queue_v2', true);
      }

      const qKeys = await dbSyncQueue.keys();
      const q: SyncItem[] = [];
      for (const k of qKeys) {
        const item = await dbSyncQueue.getItem<SyncItem>(k);
        if (item) q.push(item);
      }

      set({ 
        gasApiUrl: url,
        gasApiToken: savedToken,
        operator: op, 
        syncQueue: q.sort((a,b) => a.timestamp.localeCompare(b.timestamp)),
        lowStockAlertEnabled: lowStockAlert === null ? true : lowStockAlert,
        expiryThreshold: threshold,
        vendorFreeShippingThresholds: savedVendorThresholds
      });

      // Load products and stock from cache in fast concurrent batches
      const pKeys = await dbProducts.keys();
      const pList: Product[] = [];
      const batchP = 150;
      for (let i = 0; i < pKeys.length; i += batchP) {
        const chunk = pKeys.slice(i, i + batchP);
        const items = await Promise.all(chunk.map(k => dbProducts.getItem<Product>(k)));
        for (const item of items) {
          if (item) pList.push(item);
        }
      }

      const sKeys = await dbStock.keys();
      const sList: Stock[] = [];
      for (let i = 0; i < sKeys.length; i += batchP) {
        const chunk = sKeys.slice(i, i + batchP);
        const items = await Promise.all(chunk.map(k => dbStock.getItem<Stock>(k)));
        for (const item of items) {
          if (item) {
            if (Number(item.quantity) === 0) {
              await dbStock.removeItem(item.stock_id);
            } else {
              sList.push(item);
            }
          }
        }
      }

      const vKeys = await dbVendors.keys();
      const vList: Vendor[] = [];
      for (let i = 0; i < vKeys.length; i += batchP) {
        const chunk = vKeys.slice(i, i + batchP);
        const items = await Promise.all(chunk.map(k => dbVendors.getItem<Vendor>(k)));
        for (const item of items) {
          if (item) vList.push(item);
        }
      }

      const tKeys = await dbTransactions.keys();
      const tList: Transaction[] = [];
      for (let i = 0; i < tKeys.length; i += batchP) {
        const chunk = tKeys.slice(i, i + batchP);
        const items = await Promise.all(chunk.map(k => dbTransactions.getItem<Transaction>(k)));
        for (const item of items) {
          if (item) tList.push(item);
        }
      }

      const oKeys = await dbOnlineOrders.keys();
      const oList: OnlineOrder[] = [];
      for (let i = 0; i < oKeys.length; i += batchP) {
        const chunk = oKeys.slice(i, i + batchP);
        const items = await Promise.all(chunk.map(k => dbOnlineOrders.getItem<OnlineOrder>(k)));
        for (const item of items) {
          if (item) oList.push(item);
        }
      }

      const poKeys = await dbPurchaseOrders.keys();
      const poList: PurchaseOrder[] = [];
      for (let i = 0; i < poKeys.length; i += batchP) {
        const chunk = poKeys.slice(i, i + batchP);
        const items = await Promise.all(chunk.map(k => dbPurchaseOrders.getItem<PurchaseOrder>(k)));
        for (const item of items) {
          if (item) poList.push(item);
        }
      }

      const prodNameMap = new Map(pList.map(p => [String(p.product_id || '').toLowerCase().trim(), p.name]));
      const seenInitialTx = new Set<string>();
      const dedupedTList: Transaction[] = [];

      for (const t of tList) {
        const cleanPid = String(t.product_id || '').toLowerCase().trim();
        const txKey = t.id && String(t.id).trim()
          ? String(t.id).trim()
          : `${t.transaction_id || ''}___${cleanPid}___${t.specification || ''}___${t.quantity}___${t.location || ''}___${t.date}___${t.type}`;
        if (!seenInitialTx.has(txKey)) {
          seenInitialTx.add(txKey);
          const resolvedName = (t.name || t.product_name || (cleanPid ? prodNameMap.get(cleanPid) : '') || t.product_id || '').trim();
          dedupedTList.push({
            ...t,
            name: resolvedName,
            product_name: resolvedName
          });
        }
      }

      const { vendors: mergedVendors, thresholdsMap: mergedThresholds } = mergeVendorsWithThresholds(
        vList,
        savedVendorThresholds
      );
      if (Object.keys(mergedThresholds).length !== Object.keys(savedVendorThresholds).length) {
        await dbSettings.setItem('vendorFreeShippingThresholds', mergedThresholds);
      }

      set({ 
        products: pList, 
        stock: sList, 
        vendors: mergedVendors, 
        vendorFreeShippingThresholds: mergedThresholds,
        transactions: dedupedTList.sort((a, b) => getTxTimestamp(b.date) - getTxTimestamp(a.date)),
        onlineOrders: oList,
        purchaseOrders: poList
      });
    } catch (e: any) {
      set({ error: e.message });
    } finally {
      set({ isLoading: false });
    }
  },

  setGasApiUrl: async (rawUrl) => {
    const normalized = normalizeGasApiUrl(rawUrl);
    await dbSettings.setItem('gasApiUrl', normalized);
    set({ gasApiUrl: normalized, error: null });
  },

  setGasApiToken: async (rawToken) => {
    const clean = String(rawToken || '').trim();
    await dbSettings.setItem('gasApiToken', clean);
    set({ gasApiToken: clean, error: null });
  },

  testGasConnection: async (overrideUrl, overrideToken) => {
    const targetRaw = overrideUrl !== undefined ? overrideUrl : get().gasApiUrl;
    const tokenToUse = overrideToken !== undefined ? overrideToken : get().gasApiToken;
    const validation = validateGasApiUrl(targetRaw);
    if (!validation.valid) {
      return {
        ok: false,
        getOk: false,
        postOk: false,
        message: validation.error || 'Apps Script 網址格式無效',
        normalizedUrl: validation.normalizedUrl
      };
    }
    const probe = await probeGasEndpoint(validation.normalizedUrl, tokenToUse);
    return {
      ok: probe.getOk && probe.postOk,
      getOk: probe.getOk,
      postOk: probe.postOk,
      message: probe.detail,
      normalizedUrl: validation.normalizedUrl
    };
  },

  setOperator: async (op) => {
    await dbSettings.setItem('operator', op);
    set({ operator: op });
  },

  enqueueAction: async (action, payload) => {
    // Cancel any pending background full-remote refresh so sequential actions aren't interrupted
    if (remoteFetchDebounceTimer) {
      clearTimeout(remoteFetchDebounceTimer);
      remoteFetchDebounceTimer = null;
    }

    // Fill in product name for GAS if missing first!
    const { products } = get();
    const cleanPid = String(payload.product_id || '').trim().toLowerCase();
    const product = products.find(p => String(p.product_id || '').trim().toLowerCase() === cleanPid);
    const resolvedName = (payload.name || payload.product_name || product?.name || payload.product_id || '').trim();
    const updatedPayload = { 
      ...payload,
      name: resolvedName,
      product_name: resolvedName
    };

    // Deterministic or generated transaction ID
    const targetTxId = updatedPayload.transaction_id || `TX_${Date.now()}_${Math.random().toString(36).substring(2,6)}`;
    const targetUniqueId = updatedPayload.id || (updatedPayload.transaction_id ? `${targetTxId}_${Math.random().toString(36).substring(2,7)}` : targetTxId);
    const finalPayload = { ...updatedPayload, transaction_id: targetTxId, id: targetUniqueId, operator: get().operator };

    // Coalesce unstarted redundant editPurchaseOrder entries for the same po_id so sequential Edit -> Check-in never races or sends stale snapshots
    if (action === 'editPurchaseOrder' && finalPayload.po_id) {
      const targetPoId = String(finalPayload.po_id).trim();
      const startProtectIdx = get().isSyncing ? 1 : 0;
      const curQ = get().syncQueue;
      const staleIdsToRemove: string[] = [];
      for (let qi = startProtectIdx; qi < curQ.length; qi++) {
        const qItem = curQ[qi];
        if (qItem.action === 'editPurchaseOrder' && String(qItem.payload?.po_id || '').trim() === targetPoId) {
          staleIdsToRemove.push(qItem.id);
        }
      }
      if (staleIdsToRemove.length > 0) {
        for (const rId of staleIdsToRemove) {
          await dbSyncQueue.removeItem(rId);
        }
        const removeSet = new Set(staleIdsToRemove);
        set(state => ({ syncQueue: state.syncQueue.filter(q => !removeSet.has(q.id)) }));
      }
    }

    const item: SyncItem = {
      id: targetUniqueId,
      action,
      payload: finalPayload,
      timestamp: new Date().toISOString()
    };
    await dbSyncQueue.setItem(item.id, item);

    // Optimistic Local Updates for instant local UI responsiveness & sheet sync assurance!
    if (action === 'stockIn') {
        const { stock, transactions } = get();
        const existingIdx = stock.findIndex(s => 
            s.product_id === updatedPayload.product_id &&
            s.location === updatedPayload.location &&
            s.floor === updatedPayload.floor &&
            s.area === updatedPayload.area &&
            (s.expiry_date || '') === (updatedPayload.expiry_date || '') &&
            (s.specification || '') === (updatedPayload.specification || '')
        );

        let updatedStock = [...stock];
        if (existingIdx !== -1) {
            updatedStock[existingIdx] = {
                ...updatedStock[existingIdx],
                quantity: updatedStock[existingIdx].quantity + Number(updatedPayload.quantity),
                last_update: new Date().toISOString()
            };
            await dbStock.setItem(updatedStock[existingIdx].stock_id, updatedStock[existingIdx]);
        } else {
            const newStock: Stock = {
                stock_id: `STK_${Date.now()}_${Math.random().toString(36).substring(2,7)}`,
                product_id: updatedPayload.product_id,
                name: updatedPayload.product_name || product?.name || '',
                location: updatedPayload.location,
                floor: updatedPayload.floor,
                area: updatedPayload.area,
                quantity: Number(updatedPayload.quantity),
                expiry_date: updatedPayload.expiry_date || '',
                specification: updatedPayload.specification || '',
                last_update: new Date().toISOString()
            };
            updatedStock.push(newStock);
            await dbStock.setItem(newStock.stock_id, newStock);
        }

        const newTx: Transaction = {
            id: targetUniqueId,
            transaction_id: targetTxId,
            stock_id: existingIdx !== -1 ? updatedStock[existingIdx].stock_id : (updatedStock[updatedStock.length - 1]?.stock_id || updatedPayload.stock_id),
            po_id: updatedPayload.po_id || '',
            online_order_id: updatedPayload.online_order_id || updatedPayload.order_id || '',
            batch_id: updatedPayload.batch_id || updatedPayload.batch_tx_id || '',
            batch_tx_id: updatedPayload.batch_tx_id || updatedPayload.batch_id || '',
            platform: updatedPayload.platform || (updatedPayload.type && !['stock_in', 'stock_out', 'adjust'].includes(updatedPayload.type) ? updatedPayload.type.replace(/^stock_out\s*/, '') : '') || '',
            product_id: updatedPayload.product_id || '',
            product_name: resolvedName,
            name: resolvedName,
            type: updatedPayload.type || 'stock_in',
            quantity: Number(updatedPayload.quantity),
            location: updatedPayload.location,
            floor: updatedPayload.floor,
            area: updatedPayload.area,
            specification: updatedPayload.specification || '',
            expiry_date: updatedPayload.expiry_date || '',
            cost_price: Number(updatedPayload.cost_price) || 0,
            price: Number(updatedPayload.price) || 0,
            vendor_id: updatedPayload.vendor_id || '',
            invoice_image_url: updatedPayload.invoice_image_url || '',
            date: formatConsistentTxDate(updatedPayload.date, getDominantDateSeparator(transactions)),
            note: updatedPayload.note || '',
            operator: get().operator
        };

        const existingTxIdx = transactions.findIndex(t => 
            t.id && newTx.id && t.id === newTx.id
        );
        let updatedTx: Transaction[];
        if (existingTxIdx >= 0) {
            updatedTx = [...transactions];
            updatedTx[existingTxIdx] = newTx;
        } else {
            updatedTx = [newTx, ...transactions];
        }
        updatedTx.sort((a, b) => getTxTimestamp(b.date) - getTxTimestamp(a.date));
        await dbTransactions.setItem(newTx.id, newTx);
        
        set({ stock: updatedStock, transactions: updatedTx });
    } else if (action === 'batchStockIn') {
        const { stock, transactions, products } = get();
        let updatedStock = [...stock];
        let updatedTx = [...transactions];
        const rawItems = Array.isArray(updatedPayload.items) ? updatedPayload.items : [];
        const batchPoId = updatedPayload.po_id || '';
        const batchTxId = updatedPayload.batch_tx_id || batchPoId || `TX_IN_${Date.now()}`;
        const dominantSep = getDominantDateSeparator(transactions);

        for (let i = 0; i < rawItems.length; i++) {
          const itm = rawItems[i];
          const targetQty = Number(itm.quantity);
          if (isNaN(targetQty) || targetQty <= 0) continue;
          const cleanPid = String(itm.product_id || '').trim().toLowerCase();
          const p = products.find(prod => String(prod.product_id || '').trim().toLowerCase() === cleanPid);
          const resolvedName = (itm.name || itm.product_name || p?.name || itm.product_id || '').trim();
          const targetLoc = itm.location || '倉庫';
          const targetFloor = itm.floor || '1F';
          const targetArea = itm.area || 'A區';
          const targetSpec = itm.specification || p?.specification || '';
          const targetExpiry = itm.expiry_date || '';

          // Update stock
          const existingStockIdx = updatedStock.findIndex(s =>
            String(s.product_id || '').trim().toLowerCase() === cleanPid &&
            s.location === targetLoc &&
            s.floor === targetFloor &&
            s.area === targetArea &&
            (s.expiry_date || '') === targetExpiry &&
            (s.specification || '') === targetSpec
          );

          let resolvedStockId = '';
          if (existingStockIdx !== -1) {
            updatedStock[existingStockIdx] = {
              ...updatedStock[existingStockIdx],
              quantity: updatedStock[existingStockIdx].quantity + targetQty,
              last_update: new Date().toISOString()
            };
            resolvedStockId = updatedStock[existingStockIdx].stock_id;
            await dbStock.setItem(resolvedStockId, updatedStock[existingStockIdx]);
          } else {
            const newStockId = `STK_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 7)}`;
            resolvedStockId = newStockId;
            const newStock: Stock = {
              stock_id: newStockId,
              product_id: itm.product_id,
              name: resolvedName,
              location: targetLoc,
              floor: targetFloor,
              area: targetArea,
              quantity: targetQty,
              expiry_date: targetExpiry,
              specification: targetSpec,
              last_update: new Date().toISOString()
            };
            updatedStock.push(newStock);
            await dbStock.setItem(newStockId, newStock);
          }

          // Create transaction record
          const uniqueTxItemId = itm.id || `TX_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 7)}`;
          const txDate = formatConsistentTxDate(itm.date || updatedPayload.date, dominantSep);
          const newTx: Transaction = {
            id: uniqueTxItemId,
            transaction_id: itm.transaction_id || batchTxId,
            stock_id: resolvedStockId,
            po_id: batchPoId || itm.po_id || '',
            online_order_id: itm.online_order_id || '',
            batch_id: batchTxId,
            batch_tx_id: batchTxId,
            platform: itm.platform || '',
            product_id: itm.product_id || '',
            product_name: resolvedName,
            name: resolvedName,
            type: itm.type || 'stock_in',
            quantity: targetQty,
            location: targetLoc,
            floor: targetFloor,
            area: targetArea,
            specification: targetSpec,
            cost_price: Number(itm.cost_price) || p?.cost_price || 0,
            price: Number(itm.price) || 0,
            vendor_id: itm.vendor_id || p?.vendor_id || '',
            invoice_image_url: itm.invoice_image_url || updatedPayload.invoice_image_url || '',
            date: txDate,
            note: itm.note || (updatedPayload.invoice_number ? `單據號: ${updatedPayload.invoice_number}` : '採購到貨入庫'),
            operator: get().operator
          };

          const existingTxIdx = updatedTx.findIndex(t =>
            (t.id && newTx.id && t.id === newTx.id) ||
            (t.transaction_id === newTx.transaction_id && t.product_id === newTx.product_id && (t.specification || '') === (newTx.specification || '') && t.quantity === newTx.quantity && t.type === newTx.type)
          );

          if (existingTxIdx >= 0) {
            updatedTx[existingTxIdx] = newTx;
          } else {
            updatedTx = [newTx, ...updatedTx];
          }
          await dbTransactions.setItem(newTx.id, newTx);
        }

        updatedTx.sort((a, b) => getTxTimestamp(b.date) - getTxTimestamp(a.date));
        set({ stock: updatedStock, transactions: updatedTx });
    } else if (action === 'stockOut') {
        const { stock, transactions } = get();
        let updatedStock = [...stock];
        let originalStockId = updatedPayload.stock_id || '';
        let deductRemaining = Number(updatedPayload.quantity) || 0;
        const targetPid = String(updatedPayload.product_id || '').trim().toLowerCase();
        const targetStockId = String(updatedPayload.stock_id || '').trim();
        const targetSpec = String(updatedPayload.specification || '').trim();

        // 1. If a specific stock_id was provided, try to deduct from it first
        let primaryIdx = targetStockId ? updatedStock.findIndex(s => String(s.stock_id || '').trim() === targetStockId) : -1;
        
        // If primaryIdx was not found by stock_id, but product_id is given, find matching stock entries with matching specification
        if (primaryIdx === -1 && targetPid) {
          if (targetSpec) {
            primaryIdx = updatedStock.findIndex(s => 
              String(s.product_id || '').trim().toLowerCase() === targetPid &&
              isSpecificationMatch(s.specification, targetSpec)
            );
          } else {
            // No spec specified: prefer empty spec entry
            primaryIdx = updatedStock.findIndex(s => 
              String(s.product_id || '').trim().toLowerCase() === targetPid &&
              !String(s.specification || '').trim()
            );
            if (primaryIdx === -1) {
              primaryIdx = updatedStock.findIndex(s => String(s.product_id || '').trim().toLowerCase() === targetPid);
            }
          }
        }

        if (primaryIdx !== -1) {
          originalStockId = updatedStock[primaryIdx].stock_id;
          const currentQty = Number(updatedStock[primaryIdx].quantity) || 0;
          const deductFromThis = Math.min(currentQty, deductRemaining);
          deductRemaining -= deductFromThis;

          if (currentQty <= deductFromThis) {
            const deletedId = updatedStock[primaryIdx].stock_id;
            updatedStock.splice(primaryIdx, 1);
            await dbStock.removeItem(deletedId);
          } else {
            updatedStock[primaryIdx] = {
              ...updatedStock[primaryIdx],
              quantity: currentQty - deductFromThis,
              last_update: new Date().toISOString()
            };
            await dbStock.setItem(updatedStock[primaryIdx].stock_id, updatedStock[primaryIdx]);
          }
        }

        // 2. If deductRemaining > 0 and product_id is provided, deduct remaining from other batches of this product with MATCHING specification
        if (deductRemaining > 0 && targetPid) {
          for (let i = 0; i < updatedStock.length && deductRemaining > 0; i++) {
            const rowPid = String(updatedStock[i].product_id || '').trim().toLowerCase();
            if (rowPid !== targetPid) continue;

            // Strict specification check: If targetSpec is provided, it MUST match!
            if (targetSpec && !isSpecificationMatch(updatedStock[i].specification, targetSpec)) {
              continue;
            }

            const currentQty = Number(updatedStock[i].quantity) || 0;
            const deductFromThis = Math.min(currentQty, deductRemaining);
            deductRemaining -= deductFromThis;

            if (currentQty <= deductFromThis) {
              const deletedId = updatedStock[i].stock_id;
              updatedStock.splice(i, 1);
              await dbStock.removeItem(deletedId);
              i--; // Adjust index after removal
            } else {
              updatedStock[i] = {
                ...updatedStock[i],
                quantity: currentQty - deductFromThis,
                last_update: new Date().toISOString()
              };
              await dbStock.setItem(updatedStock[i].stock_id, updatedStock[i]);
            }
          }
        }

        const newTx: Transaction = {
            id: targetUniqueId,
            transaction_id: targetTxId,
            stock_id: originalStockId,
            online_order_id: updatedPayload.online_order_id || updatedPayload.order_id || '',
            batch_id: updatedPayload.batch_id || updatedPayload.batch_tx_id || '',
            batch_tx_id: updatedPayload.batch_tx_id || updatedPayload.batch_id || '',
            platform: updatedPayload.platform || (updatedPayload.type && !['stock_in', 'stock_out', 'adjust'].includes(updatedPayload.type) ? updatedPayload.type.replace(/^stock_out\s*/, '') : '') || '',
            product_id: updatedPayload.product_id || '',
            product_name: resolvedName,
            name: resolvedName,
            type: updatedPayload.type || 'stock_out',
            quantity: Number(updatedPayload.quantity),
            location: updatedPayload.location,
            floor: updatedPayload.floor,
            area: updatedPayload.area,
            specification: updatedPayload.specification || '',
            expiry_date: updatedPayload.expiry_date || '',
            cost_price: updatedPayload.cost_price !== undefined ? Number(updatedPayload.cost_price) : ((product?.cost_price ? Number(product.cost_price) * Number(updatedPayload.quantity) : 0)),
            price: updatedPayload.price !== undefined ? Number(updatedPayload.price) : (product?.cost_price || 0),
            vendor_id: product?.vendor_id || '',
            date: formatConsistentTxDate(updatedPayload.date, getDominantDateSeparator(transactions)),
            note: updatedPayload.note || '',
            operator: get().operator
        };

        const existingTxIdx = transactions.findIndex(t => 
            t.id && newTx.id && t.id === newTx.id
        );
        let updatedTx: Transaction[];
        if (existingTxIdx >= 0) {
            updatedTx = [...transactions];
            updatedTx[existingTxIdx] = newTx;
        } else {
            updatedTx = [newTx, ...transactions];
        }
        updatedTx.sort((a, b) => getTxTimestamp(b.date) - getTxTimestamp(a.date));
        await dbTransactions.setItem(newTx.id, newTx);

        set({ stock: updatedStock, transactions: updatedTx });
    } else if (action === 'adjustStock') {
        const { stock, transactions } = get();
        const targetLoc = (updatedPayload.location || '').trim() || '倉庫';
        const targetFloor = (updatedPayload.floor || '').trim() || '1F';
        const targetArea = (updatedPayload.area || '').trim() || 'A區';
        const targetExpiry = updatedPayload.expiry_date || '';
        const targetSpec = updatedPayload.specification || '';
        const targetQty = Math.max(0, Number(updatedPayload.quantity) || 0);

        let existingIdx = updatedPayload.stock_id
          ? stock.findIndex(s => s.stock_id === updatedPayload.stock_id)
          : -1;
        if (existingIdx === -1 && updatedPayload.product_id) {
          existingIdx = stock.findIndex(s =>
            String(s.product_id || '').trim().toLowerCase() === cleanPid &&
            (s.location || '').trim() === targetLoc &&
            (s.floor || '').trim() === targetFloor &&
            (s.area || '').trim() === targetArea &&
            (s.expiry_date || '') === targetExpiry &&
            (s.specification || '') === targetSpec
          );
        }

        let updatedStock = [...stock];
        let originalStockId = updatedPayload.stock_id || '';
        if (existingIdx !== -1) {
            originalStockId = updatedStock[existingIdx].stock_id;
            if (targetQty <= 0) {
                // Local state aligns with cloud GAS: remove zeroed batch row
                updatedStock.splice(existingIdx, 1);
                await dbStock.removeItem(originalStockId);
            } else {
                updatedStock[existingIdx] = {
                    ...updatedStock[existingIdx],
                    name: resolvedName || updatedStock[existingIdx].name,
                    location: updatedPayload.location !== undefined ? targetLoc : updatedStock[existingIdx].location,
                    floor: updatedPayload.floor !== undefined ? targetFloor : updatedStock[existingIdx].floor,
                    area: updatedPayload.area !== undefined ? targetArea : updatedStock[existingIdx].area,
                    expiry_date: updatedPayload.expiry_date !== undefined ? targetExpiry : (updatedStock[existingIdx].expiry_date || ''),
                    specification: updatedPayload.specification !== undefined ? targetSpec : (updatedStock[existingIdx].specification || ''),
                    quantity: targetQty,
                    last_update: new Date().toISOString()
                };
                await dbStock.setItem(originalStockId, updatedStock[existingIdx]);
            }
        } else if (targetQty > 0) {
            const generatedStockId = originalStockId || `STK_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
            const newS: Stock = {
                stock_id: generatedStockId,
                product_id: updatedPayload.product_id,
                name: resolvedName,
                location: targetLoc,
                floor: targetFloor,
                area: targetArea,
                quantity: targetQty,
                expiry_date: targetExpiry,
                specification: targetSpec,
                last_update: new Date().toISOString()
            };
            originalStockId = newS.stock_id;
            updatedStock.push(newS);
            await dbStock.setItem(newS.stock_id, newS);
        }

        // Ensure queued payload carries the exact stock_id, location, expiry, spec & resolved name
        item.payload = {
          ...item.payload,
          stock_id: originalStockId,
          location: targetLoc,
          floor: targetFloor,
          area: targetArea,
          expiry_date: targetExpiry,
          specification: targetSpec,
          quantity: targetQty
        };
        await dbSyncQueue.setItem(item.id, item);

        const newTx: Transaction = {
            id: targetUniqueId,
            transaction_id: targetTxId,
            stock_id: originalStockId,
            online_order_id: updatedPayload.online_order_id || updatedPayload.order_id || '',
            platform: updatedPayload.platform || (updatedPayload.type && !['stock_in', 'stock_out', 'adjust'].includes(updatedPayload.type) ? updatedPayload.type.replace(/^stock_out\s*/, '') : '') || '',
            product_id: updatedPayload.product_id || '',
            product_name: resolvedName,
            name: resolvedName,
            type: updatedPayload.type || 'adjust',
            quantity: targetQty,
            delta: updatedPayload.delta,
            final_quantity: updatedPayload.final_quantity ?? targetQty,
            location: targetLoc,
            floor: targetFloor,
            area: targetArea,
            specification: targetSpec,
            expiry_date: targetExpiry,
            cost_price: product?.cost_price || 0,
            price: Number(updatedPayload.price) || 0,
            vendor_id: product?.vendor_id || '',
            date: formatConsistentTxDate(updatedPayload.date, getDominantDateSeparator(transactions)),
            note: updatedPayload.note || '',
            operator: get().operator
        };

        const existingTxIdx = transactions.findIndex(t => 
            t.id && newTx.id && t.id === newTx.id
        );
        let updatedTx: Transaction[];
        if (existingTxIdx >= 0) {
            updatedTx = [...transactions];
            updatedTx[existingTxIdx] = newTx;
        } else {
            updatedTx = [newTx, ...transactions];
        }
        updatedTx.sort((a, b) => getTxTimestamp(b.date) - getTxTimestamp(a.date));
        await dbTransactions.setItem(newTx.id, newTx);

        set({ stock: updatedStock, transactions: updatedTx });
    } else if (action === 'addPurchaseOrder' || action === 'editPurchaseOrder') {
        const po = updatedPayload as PurchaseOrder;
        const currentPOs = get().purchaseOrders;
        const existingIdx = currentPOs.findIndex(p => p.po_id === po.po_id);
        let updatedPOs = [...currentPOs];
        if (existingIdx !== -1) {
          updatedPOs[existingIdx] = po;
        } else {
          updatedPOs = [po, ...currentPOs];
        }
        if (po.po_id) {
          recentlyDeletedPOIds.delete(po.po_id);
          recentlyEditedPOs.set(po.po_id, { po, expiresAt: Date.now() + PO_LOCAL_EDIT_PROTECTION_MS });
        }
        await dbPurchaseOrders.setItem(po.po_id, po);
        set({ purchaseOrders: updatedPOs });
    } else if (action === 'deletePurchaseOrder') {
        const poId = updatedPayload.po_id;
        if (poId) {
          recentlyEditedPOs.delete(poId);
          recentlyDeletedPOIds.set(poId, Date.now() + PO_LOCAL_EDIT_PROTECTION_MS);
        }
        const currentPOs = get().purchaseOrders;
        const updatedPOs = currentPOs.filter(p => p.po_id !== poId);
        await dbPurchaseOrders.removeItem(poId);
        set({ purchaseOrders: updatedPOs });
    }

    set((state) => {
        const queueExists = state.syncQueue.some(q => q.id === item.id);
        return {
            syncQueue: queueExists 
                ? state.syncQueue.map(q => q.id === item.id ? item : q) 
                : [...state.syncQueue, item]
        };
    });
    
    // Try to sync immediately
    get().syncData();
  },

  clearSyncQueue: async () => {
    await dbSyncQueue.clear();
    set({ syncQueue: [], error: null, isSyncing: false, isLoading: false });
    get().showToast('🧹 已成功清空待同步佇列！');
  },

  removeFromSyncQueue: async (id: string) => {
    await dbSyncQueue.removeItem(id);
    set((state) => ({ syncQueue: state.syncQueue.filter(q => q.id !== id) }));
    get().showToast('🗑️ 已自佇列中移除該筆操作');
  },

  syncData: async () => {
    const { gasApiUrl, isSyncing } = get();
    const rawUrl = (gasApiUrl || '').trim();
    if (!rawUrl || isSyncing) return;

    const urlValidation = validateGasApiUrl(rawUrl);
    if (!urlValidation.valid) {
      set({ error: urlValidation.error || 'Google Apps Script 網址無效，請檢查設定。' });
      return;
    }
    const cleanApiUrl = urlValidation.normalizedUrl;
    if (cleanApiUrl !== gasApiUrl) {
      await dbSettings.setItem('gasApiUrl', cleanApiUrl);
      set({ gasApiUrl: cleanApiUrl });
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      set({ error: '目前處於離線狀態，資料已暫存本機，恢復連線後將自動同步。' });
      return;
    }

    set({ isSyncing: true, isLoading: true, error: null });
    
    let hasError = false;

    // Loop until queue is empty or an error occurs
    while (get().syncQueue.length > 0 && !hasError) {
      const item = get().syncQueue[0]; // Process one by one
      const actionLabel = SYNC_ACTION_LABELS[item.action] || item.action;

      try {
        // Special Handling for batchStockIn: try batch first, auto-unroll into stockIn if GAS returns error or 500
        if (item.action === 'batchStockIn') {
          let batchSuccess = false;
          let batchNetworkFailed = false;
          try {
            const res = await gasFetch(buildGasActionUrl(cleanApiUrl, 'batchStockIn'), {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify(item.payload)
            });
            if (res.ok) {
              const resText = await res.text();
              const { parsed: resJson, isHtml } = parseGasJsonText(resText);
              if (!isHtml && resJson && resJson.success === true) {
                batchSuccess = true;
              }
            }
          } catch (batchErr) {
            batchNetworkFailed = true;
            console.warn("batchStockIn request failed, checking fallback/connectivity:", batchErr);
          }

          if (batchSuccess) {
            await dbSyncQueue.removeItem(item.id);
            set((state) => ({ syncQueue: state.syncQueue.filter(q => q.id !== item.id) }));
            continue;
          } else {
            if (batchNetworkFailed) {
              const probe = await probeGasEndpoint(cleanApiUrl);
              if (!probe.getOk) {
                set({ error: `${probe.detail}（卡住項目：${actionLabel}，共 ${get().syncQueue.length} 筆待同步）` });
                hasError = true;
                continue;
              }
            }
            // Older GAS script does not support batchStockIn: decompose into standard stockIn actions
            const subItems = Array.isArray(item.payload?.items) ? item.payload.items : [];
            await dbSyncQueue.removeItem(item.id);
            const newStockInItems: SyncItem[] = subItems.map((sitm: any, sIdx: number) => {
              const sUid = sitm.id || `TX_SYNC_${Date.now()}_${sIdx}_${Math.random().toString(36).substring(2, 6)}`;
              return {
                id: sUid,
                action: 'stockIn',
                payload: { ...sitm, id: sUid },
                timestamp: new Date().toISOString()
              };
            });

            for (const sItem of newStockInItems) {
              await dbSyncQueue.setItem(sItem.id, sItem);
            }

            set((state) => {
              const remaining = state.syncQueue.filter(q => q.id !== item.id);
              return { syncQueue: [...newStockInItems, ...remaining] };
            });
            // Immediately continue loop with the unrolled standard stockIn items!
            continue;
          }
        }

        // Purchase Order actions with strict JSON verification (NO silent full-sheet overwrite fallback!)
        if (item.action === 'editPurchaseOrder' || item.action === 'addPurchaseOrder' || item.action === 'deletePurchaseOrder') {
          let poSyncSuccess = false;
          let poErrorMsg = '';

          try {
            const payloadToSend = item.action === 'deletePurchaseOrder'
              ? item.payload
              : sanitizeSinglePOForCloud(item.payload as PurchaseOrder, get().products);
            const res = await gasFetch(buildGasActionUrl(cleanApiUrl, item.action), {
              method: 'POST',
              headers: { 'Content-Type': 'text/plain;charset=utf-8' },
              body: JSON.stringify(payloadToSend)
            });

            if (res.ok) {
              const resText = await res.text();
              const { parsed: resJson, isHtml } = parseGasJsonText(resText);
              if (isHtml) {
                poErrorMsg = 'Apps Script 回傳了登入/錯誤網頁而非 JSON（請確認部署權限為「所有人」或更新腳本）';
              } else if (resJson && resJson.success === true) {
                poSyncSuccess = true;
              } else {
                poErrorMsg = resJson?.error || '伺服器未回傳成功確認';
              }
            } else {
              poErrorMsg = `HTTP ${res.status}`;
            }
          } catch (poErr: any) {
            const probe = await probeGasEndpoint(cleanApiUrl);
            poErrorMsg = probe.getOk
              ? `「${actionLabel}」寫入遭拒或腳本發生錯誤（請更新 GAS v2.6 腳本）`
              : probe.detail;
          }

          if (poSyncSuccess) {
            await dbSyncQueue.removeItem(item.id);
            set((state) => ({ syncQueue: state.syncQueue.filter(q => q.id !== item.id) }));
          } else {
            set({ error: `同步失敗： ${actionLabel} (${poErrorMsg})。為保護試算表資料安全，已停止佇列並保留該筆待重試。` });
            hasError = true;
          }
          continue;
        }

        // Cloud full-sheet overwrite repair tasks (explicitly queued when a direct cloud overwrite fails)
        if (
          item.action === 'overwriteTransactions' ||
          item.action === 'overwriteStock' ||
          item.action === 'overwritePurchaseOrders' ||
          item.action === 'overwriteProducts' ||
          item.action === 'overwriteVendors'
        ) {
          let bodyPayload: any;
          if (item.action === 'overwriteTransactions') {
            bodyPayload = sanitizeTransactionsForCloud(get().transactions, get().products);
          } else if (item.action === 'overwriteStock') {
            bodyPayload = sanitizeStockForCloud(get().stock, get().products);
          } else if (item.action === 'overwritePurchaseOrders') {
            bodyPayload = sanitizePurchaseOrdersForCloud(get().purchaseOrders, get().products);
          } else if (item.action === 'overwriteProducts') {
            bodyPayload = sanitizeProductsForCloud(get().products);
          } else {
            bodyPayload = sanitizeVendorsForCloud(get().vendors);
          }

          const ovRes = await gasFetch(buildGasActionUrl(cleanApiUrl, item.action), {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(bodyPayload)
          });

          if (ovRes.ok) {
            const ovText = await ovRes.text();
            const { parsed: ovJson, isHtml } = parseGasJsonText(ovText);
            if (!isHtml && ovJson && ovJson.success === true) {
              await dbSyncQueue.removeItem(item.id);
              set((state) => ({ syncQueue: state.syncQueue.filter(q => q.id !== item.id) }));
            } else {
              set({ error: `同步失敗： ${actionLabel} (${isHtml ? '回傳網頁非 JSON' : (ovJson?.error || '伺服器未回傳成功確認')})` });
              hasError = true;
            }
          } else {
            set({ error: `同步失敗： ${actionLabel} (HTTP ${ovRes.status})` });
            hasError = true;
          }
          continue;
        }

        // Online orders batch save action
        if (item.action === 'saveOnlineOrders') {
          const res = await gasFetch(buildGasActionUrl(cleanApiUrl, 'saveOnlineOrders'), {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(item.payload)
          });
          if (res.ok) {
            const resText = await res.text();
            const { parsed: resJson, isHtml } = parseGasJsonText(resText);
            if (isHtml) {
              set({ error: `同步失敗： ${actionLabel}（Apps Script 回傳網頁而非 JSON，請確認部署權限與腳本版本）` });
              hasError = true;
            } else if (resJson && resJson.success === false) {
              set({ error: `同步失敗： ${actionLabel} (${resJson.error || ''})` });
              hasError = true;
            } else {
              await dbSyncQueue.removeItem(item.id);
              set((state) => ({ syncQueue: state.syncQueue.filter(q => q.id !== item.id) }));
            }
          } else {
            set({ error: `同步失敗： ${actionLabel} (HTTP ${res.status})` });
            hasError = true;
          }
          continue;
        }

        // Standard actions (stockIn, editProduct, editVendor, stockOut, adjustStock, etc.)
        const res = await gasFetch(buildGasActionUrl(cleanApiUrl, item.action), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify(item.payload)
        });
        
        if (res.ok) {
          const resText = await res.text();
          const { parsed: resJson, isHtml } = parseGasJsonText(resText);

          if (isHtml) {
            set({ error: `同步失敗： ${actionLabel}（Apps Script 回傳網頁而非 JSON，請確認部署權限為「所有人」並更新 v2.6 腳本）` });
            hasError = true;
          } else if (resJson && resJson.success === false) {
            set({ error: `同步失敗： ${actionLabel} (${resJson.error || ''})` });
            hasError = true;
          } else {
            await dbSyncQueue.removeItem(item.id);
            set((state) => ({ syncQueue: state.syncQueue.filter(q => q.id !== item.id) }));
          }
        } else {
          set({ error: `同步失敗： ${actionLabel} (HTTP ${res.status})` });
          hasError = true;
        }
      } catch (e: any) {
        console.warn(`Sync network warning on [${item.action}] (queued for retry):`, e);
        const probe = await probeGasEndpoint(cleanApiUrl);
        if (probe.category === 'ok' || probe.category === 'post_only_error') {
          set({
            error: `雲端可連線，但「${actionLabel}」寫入失敗（GAS 腳本可能尚未更新至 v2.6 或執行時發生例外）。請至「後端代碼與文件」更新腳本，或於下方明細單獨移除此筆。`
          });
        } else {
          set({
            error: `${probe.detail}（卡住項目：${actionLabel}，項目已保留於待重試佇列）`
          });
        }
        hasError = true;
      }
    }
    
    if (!hasError) {
      if (remoteFetchDebounceTimer) clearTimeout(remoteFetchDebounceTimer);
      remoteFetchDebounceTimer = setTimeout(async () => {
        // Only fetch if syncQueue is completely processed so we don't clobber in-flight stock updates
        if (get().syncQueue.length === 0) {
          await get().fetchRemoteData();
        }
      }, 3000);
    }
    set({ isLoading: false, isSyncing: false });
  },

  fetchRemoteData: async () => {
    const { gasApiUrl } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) return;

    const cleanUrl = validation.normalizedUrl;
    const buildUrl = (action: string) => buildGasActionUrl(cleanUrl, action);

    set({ isLoading: true });
    try {
      // Products
      const rP = await gasFetch(buildUrl('getProducts'));
      if (rP.ok) {
        const dP = await rP.json();
        
        const normalizedList = (dP || []).map((item: any) => normalizeKeys(item));
        
        // Build maps of currently tracked states and pending sync items
        const currentProducts = get().products;
        const currentDiscontinuedMap = new Map<string, boolean>();
        const currentOutOfStockMap = new Map<string, boolean>();
        currentProducts.forEach(p => {
          if (p.product_id) {
            if (p.is_discontinued) currentDiscontinuedMap.set(p.product_id, true);
            if (p.is_out_of_stock) currentOutOfStockMap.set(p.product_id, true);
          }
        });

        // Also check if there are pending editProduct actions in syncQueue
        const pendingQueue = get().syncQueue || [];
        const pendingDiscontinuedMap = new Map<string, boolean>();
        const pendingOutOfStockMap = new Map<string, boolean>();
        pendingQueue.forEach(q => {
          if (q.action === 'editProduct' && q.payload && q.payload.product_id) {
            const pid = String(q.payload.product_id);
            if (q.payload.is_discontinued !== undefined) {
              pendingDiscontinuedMap.set(pid, Boolean(q.payload.is_discontinued));
            }
            if (q.payload.is_out_of_stock !== undefined) {
              pendingOutOfStockMap.set(pid, Boolean(q.payload.is_out_of_stock));
            }
          }
        });

        // If there are duplicate product_ids or multiple records, merge their specifications cleanly
        const productMap: Record<string, any> = {};
        normalizedList.filter((p: any) => p && p.product_id).forEach((p: any) => {
          const id = String(p.product_id).trim();

          // Determine discontinued and out of stock status with resilience:
          let isDiscontinued = false;
          if (pendingDiscontinuedMap.has(id)) {
            isDiscontinued = pendingDiscontinuedMap.get(id)!;
          } else {
            const rawDisc = p.is_discontinued !== undefined ? p.is_discontinued : (p['停產'] !== undefined ? p['停產'] : p['暫時停產']);
            if (rawDisc !== undefined && rawDisc !== null && String(rawDisc).trim() !== '') {
              const strVal = String(rawDisc).trim().toUpperCase();
              isDiscontinued = (strVal === 'TRUE' || strVal === '1' || strVal === 'YES' || rawDisc === true);
            } else if (currentDiscontinuedMap.has(id)) {
              isDiscontinued = true;
            }
          }

          let isOutOfStock = false;
          if (pendingOutOfStockMap.has(id)) {
            isOutOfStock = pendingOutOfStockMap.get(id)!;
          } else {
            const rawOos = p.is_out_of_stock !== undefined ? p.is_out_of_stock : (p['缺貨'] !== undefined ? p['缺貨'] : p['暫時缺貨']);
            if (rawOos !== undefined && rawOos !== null && String(rawOos).trim() !== '') {
              const strVal = String(rawOos).trim().toUpperCase();
              isOutOfStock = (strVal === 'TRUE' || strVal === '1' || strVal === 'YES' || rawOos === true);
            } else if (currentOutOfStockMap.has(id)) {
              isOutOfStock = true;
            }
          }

          const rawStatusStr = String(p.status || p['狀態'] || '').trim();
          if (rawStatusStr.includes('停產') || rawStatusStr.includes('缺貨')) isOutOfStock = true;

          const isReallyOutOfStock = isOutOfStock || isDiscontinued;
          const expectedDateVal = p.expected_restock_date ?? p['預計進貨日'] ?? p['預計到貨日'] ?? '';

          const cleanP = {
            ...p,
            product_id: id,
            barcode: p.barcode ? String(p.barcode).trim() : '',
            name: p.name ? String(p.name).trim() : '',
            brand: p.brand ? String(p.brand).trim() : '',
            category: p.category ? String(p.category).trim() : '',
            unit: p.unit ? String(p.unit).trim() : '',
            specification: p.specification ? String(p.specification).trim() : '',
            has_expiry: String(p.has_expiry).toUpperCase() === 'TRUE',
            is_discontinued: false,
            is_out_of_stock: isReallyOutOfStock,
            expected_restock_date: expectedDateVal ? String(expectedDateVal).trim() : undefined,
            status: isReallyOutOfStock ? (expectedDateVal ? '暫時缺貨' : '停產') : '正常',
            cost_price: Number(p.cost_price) || 0,
            min_stock: (() => {
              const raw = p.min_stock ?? p['安全庫存'] ?? p['安全庫存量'] ?? p['最低庫存'] ?? p['最低庫存量'] ?? p['警示庫存'] ?? p.minstock;
              return (raw !== undefined && raw !== null && raw !== '' && !isNaN(Number(raw))) ? Number(raw) : undefined;
            })()
          };
          if (!productMap[id]) {
            productMap[id] = cleanP;
          } else {
            // Merge specifications
            const s1 = productMap[id].specification || '';
            const s2 = cleanP.specification || '';
            const combinedSpecs = Array.from(new Set(
              [s1, s2]
                .flatMap(spec => spec ? spec.split(/[,\/，\s、]+/).map((s: any) => s.trim()).filter(Boolean) : [])
            )).join('、');
            productMap[id].specification = combinedSpecs;
            if (cleanP.is_discontinued !== undefined) {
              productMap[id].is_discontinued = cleanP.is_discontinued;
            }
            if (cleanP.is_out_of_stock !== undefined) {
              productMap[id].is_out_of_stock = cleanP.is_out_of_stock;
            }
            if (cleanP.expected_restock_date !== undefined) {
              productMap[id].expected_restock_date = cleanP.expected_restock_date;
            }
            if (cleanP.status) {
              productMap[id].status = cleanP.status;
            }
          }
        });

        const normalizedProducts = Object.values(productMap);

        await dbProducts.clear();
        for (const p of normalizedProducts) {
          await dbProducts.setItem(p.product_id, p);
        }
        set({ products: normalizedProducts });
      }

      // Stock
      const hasPendingOverwriteStock = (get().syncQueue || []).some(q => q.action === 'overwriteStock');
      const rS = hasPendingOverwriteStock ? null : await gasFetch(buildUrl('getStock'));
      if (rS && rS.ok) {
        const dS = await rS.json();
        let validS: Stock[] = (dS || []).map((item: any) => normalizeKeys(item))
          .filter((s: any) => s && (s.stock_id || s.product_id))
          .map((s: any) => {
            const generatedId = String(s.stock_id || `${s.product_id}_${s.location || '倉庫'}_${s.floor || '1F'}_${s.area || 'A區'}_${s.expiry_date || ''}_${s.specification || ''}`).replace(/_+$/, '').trim();
            return {
              ...s,
              stock_id: generatedId,
              product_id: s.product_id ? String(s.product_id).trim() : '',
              quantity: Number(s.quantity) || 0
            };
          })
          .filter((s: Stock) => Number(s.quantity) !== 0);

        // Safeguard: Protect against remote overwriting local deductions or pending adjustments
        const currentQueue = get().syncQueue || [];
        const pendingStockOuts = currentQueue.filter(q => q.action === 'stockOut' && q.payload);

        for (const item of pendingStockOuts) {
          const p = item.payload;
          const qtyToDeduct = Number(p.quantity) || 0;
          const sId = p.stock_id ? String(p.stock_id).trim() : '';
          const pId = p.product_id ? String(p.product_id).trim().toLowerCase() : '';

          let rem = qtyToDeduct;
          if (sId) {
            const idx = validS.findIndex(s => s.stock_id === sId);
            if (idx !== -1) {
              const d = Math.min(validS[idx].quantity, rem);
              validS[idx].quantity -= d;
              rem -= d;
              if (validS[idx].quantity <= 0) {
                validS.splice(idx, 1);
              }
            }
          }
          const spec = p.specification ? String(p.specification).trim() : '';
          if (rem > 0 && pId) {
            for (let i = 0; i < validS.length && rem > 0; i++) {
              if (String(validS[i].product_id).trim().toLowerCase() === pId) {
                if (spec && !isSpecificationMatch(validS[i].specification, spec)) {
                  continue;
                }
                const d = Math.min(validS[i].quantity, rem);
                validS[i].quantity -= d;
                rem -= d;
                if (validS[i].quantity <= 0) {
                  validS.splice(i, 1);
                  i--;
                }
              }
            }
          }
        }

        const pendingAdjusts = currentQueue.filter(q => q.action === 'adjustStock' && q.payload);
        for (const item of pendingAdjusts) {
          const p = item.payload;
          const targetQty = Math.max(0, Number(p.quantity) || 0);
          const sId = p.stock_id ? String(p.stock_id).trim() : '';
          const pId = p.product_id ? String(p.product_id).trim().toLowerCase() : '';
          const idx = sId
            ? validS.findIndex(s => s.stock_id === sId)
            : validS.findIndex(s =>
                String(s.product_id || '').trim().toLowerCase() === pId &&
                (s.location || '').trim() === ((p.location || '').trim() || '倉庫') &&
                (s.floor || '').trim() === ((p.floor || '').trim() || '1F') &&
                (s.area || '').trim() === ((p.area || '').trim() || 'A區') &&
                (s.expiry_date || '') === (p.expiry_date || '') &&
                (s.specification || '') === (p.specification || '')
              );
          if (idx !== -1) {
            if (targetQty <= 0) {
              validS.splice(idx, 1);
            } else {
              validS[idx] = { ...validS[idx], quantity: targetQty };
            }
          } else if (targetQty > 0 && pId) {
            validS.push({
              stock_id: sId || `STK_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
              product_id: p.product_id,
              name: p.name || p.product_name || '',
              location: p.location || '倉庫',
              floor: p.floor || '1F',
              area: p.area || 'A區',
              quantity: targetQty,
              expiry_date: p.expiry_date || '',
              specification: p.specification || '',
              last_update: new Date().toISOString()
            });
          }
        }

        await dbStock.clear();
        for (const s of validS) {
          await dbStock.setItem(s.stock_id, s);
        }
        set({ stock: validS });
      }

      // Vendors
      const rV = await gasFetch(buildUrl('getVendors'));
      if (rV.ok) {
        const dV = await rV.json();
        const validV = (dV || []).map((item: any) => normalizeKeys(item))
          .filter((v: any) => v && (v.vendor_id || v.vendor_name || v.name))
          .map((v: any) => {
            const vId = String(v.vendor_id || v.vendor_name || v.name || '').trim();
            const vName = String(v.vendor_name || v.name || v.vendor_id || '').trim();
            const remoteThreshold = Number(v.free_shipping_threshold);
            return {
              ...v,
              vendor_id: vId,
              vendor_name: vName,
              name: vName,
              contact: String(v.contact || '').trim(),
              phone: String(v.phone || '').trim(),
              address: String(v.address || '').trim(),
              note: String(v.note || '').trim(),
              tax_id: String(v.tax_id || '').trim(),
              free_shipping_threshold: Number.isFinite(remoteThreshold) && remoteThreshold > 0 ? remoteThreshold : undefined
            };
          })
          .filter((v: any) => v.vendor_id && v.vendor_name);
        const { vendors: mergedV, thresholdsMap: nextThresholds } = mergeVendorsWithThresholds(
          validV,
          get().vendorFreeShippingThresholds
        );
        await dbSettings.setItem('vendorFreeShippingThresholds', nextThresholds);
        await dbVendors.clear();
        for (const v of mergedV) {
          await dbVendors.setItem(v.vendor_id, v);
        }
        set({ vendors: mergedV, vendorFreeShippingThresholds: nextThresholds });
      }

      // Transactions
      let validT: any[] = [];
      const hasPendingOverwriteTx = (get().syncQueue || []).some(q => q.action === 'overwriteTransactions');
      const rT = hasPendingOverwriteTx ? null : await gasFetch(buildUrl('getTransactions'));
      if (rT && rT.ok) {
        const dT = await rT.json();
        const currentProds = get().products;
        const prodCostMap = new Map<string, number>();
        const prodNameMap = new Map<string, string>();
        currentProds.forEach(p => {
          if (p.product_id) {
            prodCostMap.set(p.product_id, Number(p.cost_price) || 0);
            prodNameMap.set(String(p.product_id).toLowerCase().trim(), p.name);
          }
        });

        const seenTxKeys = new Set<string>();

        for (let idx = 0; idx < (dT || []).length; idx++) {
          const item = dT[idx];
          const norm = normalizeKeys(item);
          const txId = norm.transaction_id ? String(norm.transaction_id).trim() : `TX_${Date.now()}_${idx}`;
          const id = (norm.id && String(norm.id).trim() !== '') ? `${String(norm.id).trim()}` : `${txId}_${norm.product_id || ''}_${idx}`;

          const pid = norm.product_id ? String(norm.product_id).trim() : '';
          const spec = norm.specification ? String(norm.specification).trim() : '';
          const rawDate = norm.date || norm['日期'] || norm['異動時間'] || norm['時間'] || norm['date'] || '';
          let cleanDate = String(rawDate || '').trim();
          if (cleanDate) {
            const parsed = parseToDate(cleanDate);
            if (parsed) {
              cleanDate = format(parsed, 'yyyy/M/d  HH:mm:ss');
            }
          }

          // Robust deduplication: Drop identical transaction ledger records
          const dedupeKey = (norm.id && String(norm.id).trim() !== '') 
            ? String(norm.id).trim() 
            : `${txId}___${pid}___${spec}___${norm.quantity || ''}___${norm.location || ''}___${norm.floor || ''}___${norm.area || ''}___${cleanDate}___${norm.type || ''}`;
          
          if (seenTxKeys.has(dedupeKey)) {
            continue;
          }
          seenTxKeys.add(dedupeKey);

          const online_order_id = norm.online_order_id || norm['網路訂單編號'] || norm.order_id || '';
          let poId = norm.po_id || norm['採購單號'] || norm['採購單'] || norm['PO_ID'] || '';
          if (!poId && txId.startsWith('PO_')) {
            const parts = txId.split('_');
            if (parts.length >= 3) {
              poId = `${parts[0]}_${parts[1]}_${parts[2]}`;
            } else {
              poId = txId;
            }
          }
          const platformVal = norm.platform || norm['平台'] || norm['銷售平台'] || (norm.type && !['stock_in', 'stock_out', 'adjust'].includes(norm.type) ? norm.type.replace(/^stock_out\s*/, '') : '') || '';
          const cleanPid = pid.toLowerCase().trim();
          const product_name = (
            norm.product_name ||
            norm.name ||
            norm['商品名稱'] ||
            norm['名稱'] ||
            (cleanPid ? prodNameMap.get(cleanPid) : '') ||
            pid ||
            ''
          ).trim();
          const priceVal = Number(norm.price || norm['金額'] || norm['售價']) || 0;

          // Clean cost_price: prevent date string contamination (e.g. 1899/12/30 0:00:00)
          let costPriceVal = 0;
          const rawCost = norm.cost_price || norm['進價'] || norm['成本'] || norm['進貨成本'] || norm['成本價'];
          if (rawCost !== undefined && rawCost !== null && rawCost !== '' && !String(rawCost).includes('1899')) {
            const parsed = Number(rawCost);
            if (!isNaN(parsed)) {
              costPriceVal = parsed;
            }
          }
          if (costPriceVal === 0 && pid && prodCostMap.has(pid)) {
            costPriceVal = prodCostMap.get(pid) || 0;
          }

          validT.push({
            ...norm,
            id,
            transaction_id: txId,
            po_id: String(poId).trim(),
            online_order_id: String(online_order_id).trim(),
            platform: String(platformVal).trim(),
            product_id: pid,
            product_name: product_name,
            name: product_name,
            type: norm.type ? String(norm.type).trim() : 'stock_out',
            quantity: Number(norm.quantity) || 0,
            cost_price: costPriceVal,
            price: priceVal,
            date: cleanDate
          });
        }
        await dbTransactions.clear();
        const batchT = 150;
        for (let i = 0; i < validT.length; i += batchT) {
          const chunk = validT.slice(i, i + batchT);
          await Promise.all(chunk.map(t => dbTransactions.setItem(t.id, t)));
        }
        set({ transactions: validT.sort((a: any, b: any) => getTxTimestamp(b.date) - getTxTimestamp(a.date)) });
      }

      // Online Orders
      try {
        const rO = await gasFetch(buildUrl('getOnlineOrders'));
        if (rO.ok) {
          const dO = await rO.json();
          const currentProducts = get().products;
          const resolvedO = normalizeAndFillOnlineOrders(dO || [], currentProducts);
          const currentOrders = get().onlineOrders;
          const currentTxs = (validT && validT.length > 0) ? validT : (get().transactions || []);

          const summary = analyzeOnlineOrdersDuplication(
            dO || [],
            resolvedO,
            currentOrders,
            currentTxs
          );

          await dbOnlineOrders.clear();
          for (let i = 0; i < resolvedO.length; i++) {
            const o = resolvedO[i];
            await dbOnlineOrders.setItem(`${o.order_id}_${o.product_id || 'unlinked'}_${i}`, o);
          }
          set({ 
            onlineOrders: resolvedO,
            orderFetchSummary: summary
          });
        }
      } catch (err) {
        console.warn("Failed to fetch online orders in fetchRemoteData, ignoring:", err);
      }

      // Purchase Orders (NO automatic overwritePurchaseOrders fallback — detect divergence and warn explicitly)
      try {
        const rPO = await gasFetch(buildUrl('getPurchaseOrders'));
        if (rPO.ok) {
          const dPO = await rPO.json();
          if (Array.isArray(dPO)) {
            const currentPOs = get().purchaseOrders;
            const currentQueue = get().syncQueue || [];
            const remotePoIdSet = new Set(dPO.map((r: any) => String(r?.po_id || '').trim()).filter(Boolean));
            const missingRemotePOs = (currentQueue.length === 0)
              ? currentPOs.filter(lp => lp?.po_id && !remotePoIdSet.has(lp.po_id) && !recentlyDeletedPOIds.has(lp.po_id))
              : [];

            if (missingRemotePOs.length > 0) {
              const missingMsg = `偵測到試算表缺少 ${missingRemotePOs.length} 筆本機採購單（${missingRemotePOs.slice(0, 3).map(m => m.po_id).join(', ')}${missingRemotePOs.length > 3 ? '…' : ''}），本機已自動保留；請確認資料完整後於「設定與同步」手動修復雲端採購單。`;
              set({ cloudSyncWarning: missingMsg });
              get().showToast(`⚠️ 雲端試算表缺少 ${missingRemotePOs.length} 筆採購單，本機已自動保護保留！`);
            } else {
              set({ cloudSyncWarning: null });
            }

            const mergedPOs = mergeAndProtectPurchaseOrders(dPO, currentPOs, currentQueue);
            const currentTxs = (validT && validT.length > 0) ? validT : (get().transactions || []);
            const reconciledPOs = reconcilePurchaseOrdersWithTransactions(mergedPOs, currentTxs);
            await dbPurchaseOrders.clear();
            for (const po of reconciledPOs) {
              if (po && po.po_id) {
                await dbPurchaseOrders.setItem(po.po_id, po);
              }
            }
            set({ purchaseOrders: reconciledPOs });
          }
        }
      } catch (err) {
        console.warn("Failed to fetch purchase orders in fetchRemoteData:", err);
      }

    } catch (e: any) {
      console.warn("fetchRemoteData failed:", e.message || e);
    } finally {
      set({ isLoading: false });
    }
  },

  fetchOnlineOrders: async () => {
    const { gasApiUrl, showToast, onlineOrders: currentOrders, transactions } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      showToast(validation.error ? `❌ ${validation.error}` : "❌ 請先至設定頁面設定 Google Apps Script 網址！");
      return;
    }
    set({ isLoading: true });
    try {
      const rO = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'getOnlineOrders'));
      if (rO.ok) {
        const dO = await rO.json();
        const currentProducts = get().products;
        const resolvedO = normalizeAndFillOnlineOrders(dO || [], currentProducts);

        // Analyze duplicate order IDs against local orders, transactions, and sheet internals
        const summary = analyzeOnlineOrdersDuplication(
          dO || [],
          resolvedO,
          currentOrders,
          transactions
        );

        await dbOnlineOrders.clear();
        for (let i = 0; i < resolvedO.length; i++) {
          const o = resolvedO[i];
          await dbOnlineOrders.setItem(`${o.order_id}_${o.product_id || 'unlinked'}_${i}`, o);
        }
        set({ 
          onlineOrders: resolvedO,
          orderFetchSummary: summary
        });

        const invalidNote = summary.invalidProductIdCount > 0 
          ? `，⚠️ 發現 ${summary.invalidProductIdCount} 項商品編號異常${summary.invalidProductIdFixableCount > 0 ? ` (${summary.invalidProductIdFixableCount} 項可自動修正)` : ''}`
          : '';
        if (summary.duplicateOrderCount > 0 || summary.invalidProductIdCount > 0) {
          const shippedNote = summary.alreadyShippedOrderIds.length > 0 ? `，${summary.alreadyShippedOrderIds.length} 筆為歷史已出貨` : '';
          const sheetDupNote = summary.sheetDuplicateRowCount > 0 ? `，${summary.sheetDuplicateRowCount} 行試算表內相同品項重複` : '';
          showToast(`⚠️ 讀取完成！共 ${summary.totalUniqueOrders} 筆訂單${shippedNote}${sheetDupNote}${invalidNote}。`);
        } else {
          showToast(`✨ 成功讀取 ${summary.totalUniqueOrders} 筆訂單！(商品名稱、編號與數量皆已檢驗無誤)`);
        }
      } else {
        throw new Error(`狀態碼: ${rO.status}`);
      }
    } catch (e: any) {
      console.warn("fetchOnlineOrders error:", e);
      showToast(`❌ 讀取網路訂單失敗: ${e.message}`);
    } finally {
      set({ isLoading: false });
    }
  },

  refreshProducts: async () => {
    const { gasApiUrl, showToast } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      showToast(validation.error ? `ℹ️ ${validation.error}` : "ℹ️ 尚未設定 Google Apps Script 網址");
      return false;
    }
    if ((get().syncQueue || []).some(q => q.action === 'overwriteProducts')) {
      showToast('⚠️ 尚有未同步的商品覆寫修復任務，請先完成同步後再重新整理');
      return false;
    }
    set({ isLoading: true });
    try {
      const rP = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'getProducts'));
      if (!rP.ok) throw new Error(`HTTP ${rP.status}`);
      const dP = await rP.json();
      const normalizedList = (dP || []).map((item: any) => normalizeKeys(item));
      
      const currentProducts = get().products;
      const currentDiscontinuedMap = new Map<string, boolean>();
      const currentOutOfStockMap = new Map<string, boolean>();
      currentProducts.forEach(p => {
        if (p.product_id) {
          if (p.is_discontinued) currentDiscontinuedMap.set(p.product_id, true);
          if (p.is_out_of_stock) currentOutOfStockMap.set(p.product_id, true);
        }
      });

      const pendingQueue = get().syncQueue || [];
      const pendingDiscontinuedMap = new Map<string, boolean>();
      const pendingOutOfStockMap = new Map<string, boolean>();
      pendingQueue.forEach(q => {
        if (q.action === 'editProduct' && q.payload && q.payload.product_id) {
          const pid = String(q.payload.product_id);
          if (q.payload.is_discontinued !== undefined) {
            pendingDiscontinuedMap.set(pid, Boolean(q.payload.is_discontinued));
          }
          if (q.payload.is_out_of_stock !== undefined) {
            pendingOutOfStockMap.set(pid, Boolean(q.payload.is_out_of_stock));
          }
        }
      });

      const productMap: Record<string, any> = {};
      normalizedList.filter((p: any) => p && p.product_id).forEach((p: any) => {
        const id = String(p.product_id).trim();

        let isDiscontinued = false;
        if (pendingDiscontinuedMap.has(id)) {
          isDiscontinued = pendingDiscontinuedMap.get(id)!;
        } else {
          const rawDisc = p.is_discontinued !== undefined ? p.is_discontinued : (p['停產'] !== undefined ? p['停產'] : p['暫時停產']);
          if (rawDisc !== undefined && rawDisc !== null && String(rawDisc).trim() !== '') {
            const strVal = String(rawDisc).trim().toUpperCase();
            isDiscontinued = (strVal === 'TRUE' || strVal === '1' || strVal === 'YES' || rawDisc === true);
          } else if (currentDiscontinuedMap.has(id)) {
            isDiscontinued = true;
          }
        }

        let isOutOfStock = false;
        if (pendingOutOfStockMap.has(id)) {
          isOutOfStock = pendingOutOfStockMap.get(id)!;
        } else {
          const rawOos = p.is_out_of_stock !== undefined ? p.is_out_of_stock : (p['缺貨'] !== undefined ? p['缺貨'] : p['暫時缺貨']);
          if (rawOos !== undefined && rawOos !== null && String(rawOos).trim() !== '') {
            const strVal = String(rawOos).trim().toUpperCase();
            isOutOfStock = (strVal === 'TRUE' || strVal === '1' || strVal === 'YES' || rawOos === true);
          } else if (currentOutOfStockMap.has(id)) {
            isOutOfStock = true;
          }
        }

        const rawStatusStr = String(p.status || p['狀態'] || '').trim();
        if (rawStatusStr.includes('停產') || rawStatusStr.includes('缺貨')) isOutOfStock = true;

        const isReallyOutOfStock = isOutOfStock || isDiscontinued;
        const expectedDateVal = p.expected_restock_date ?? p['預計進貨日'] ?? p['預計到貨日'] ?? '';

        const cleanP = {
          ...p,
          product_id: id,
          barcode: p.barcode ? String(p.barcode).trim() : '',
          name: p.name ? String(p.name).trim() : '',
          brand: p.brand ? String(p.brand).trim() : '',
          category: p.category ? String(p.category).trim() : '',
          unit: p.unit ? String(p.unit).trim() : '',
          specification: p.specification ? String(p.specification).trim() : '',
          has_expiry: String(p.has_expiry).toUpperCase() === 'TRUE',
          is_discontinued: false,
          is_out_of_stock: isReallyOutOfStock,
          expected_restock_date: expectedDateVal ? String(expectedDateVal).trim() : undefined,
          status: isReallyOutOfStock ? (expectedDateVal ? '暫時缺貨' : '停產') : '正常',
          cost_price: Number(p.cost_price) || 0,
          min_stock: (() => {
            const raw = p.min_stock ?? p['安全庫存'] ?? p['安全庫存量'] ?? p['最低庫存'] ?? p['最低庫存量'] ?? p['警示庫存'] ?? p.minstock;
            return (raw !== undefined && raw !== null && raw !== '' && !isNaN(Number(raw))) ? Number(raw) : undefined;
          })()
        };
        if (!productMap[id]) {
          productMap[id] = cleanP;
        } else {
          const s1 = productMap[id].specification || '';
          const s2 = cleanP.specification || '';
          const combinedSpecs = Array.from(new Set(
            [s1, s2]
              .flatMap(spec => spec ? spec.split(/[,\/，\s、]+/).map((s: any) => s.trim()).filter(Boolean) : [])
          )).join('、');
          productMap[id].specification = combinedSpecs;
          if (cleanP.is_discontinued !== undefined) productMap[id].is_discontinued = cleanP.is_discontinued;
          if (cleanP.is_out_of_stock !== undefined) productMap[id].is_out_of_stock = cleanP.is_out_of_stock;
          if (cleanP.expected_restock_date !== undefined) productMap[id].expected_restock_date = cleanP.expected_restock_date;
          if (cleanP.status) productMap[id].status = cleanP.status;
        }
      });

      const normalizedProducts = Object.values(productMap);
      await dbProducts.clear();
      for (const p of normalizedProducts) {
        await dbProducts.setItem(p.product_id, p);
      }
      set({ products: normalizedProducts });
      showToast(`✅ 商品資料庫已重新整理！(共 ${normalizedProducts.length} 筆商品)`);
      return true;
    } catch (e: any) {
      console.warn("refreshProducts error:", e);
      showToast(`❌ 重新整理商品失敗: ${e.message}`);
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  refreshStock: async () => {
    const { gasApiUrl, showToast } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      showToast(validation.error ? `ℹ️ ${validation.error}` : "ℹ️ 尚未設定 Google Apps Script 網址");
      return false;
    }
    if ((get().syncQueue || []).some(q => q.action === 'overwriteStock')) {
      showToast('⚠️ 尚有未同步的庫存覆寫修復任務，請先點擊同步完成後再重新整理');
      return false;
    }
    set({ isLoading: true });
    try {
      const rS = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'getStock'));
      if (!rS.ok) throw new Error(`HTTP ${rS.status}`);
      const dS = await rS.json();
      let validS: Stock[] = (dS || []).map((item: any) => normalizeKeys(item))
        .filter((s: any) => s && (s.stock_id || s.product_id))
        .map((s: any) => {
          const generatedId = String(s.stock_id || `${s.product_id}_${s.location || '倉庫'}_${s.floor || '1F'}_${s.area || 'A區'}_${s.expiry_date || ''}_${s.specification || ''}`).replace(/_+$/, '').trim();
          return {
            ...s,
            stock_id: generatedId,
            product_id: s.product_id ? String(s.product_id).trim() : '',
            quantity: Number(s.quantity) || 0
          };
        })
        .filter((s: Stock) => Number(s.quantity) !== 0);

      const currentQueue = get().syncQueue || [];
      const pendingStockOuts = currentQueue.filter(q => q.action === 'stockOut' && q.payload);
      for (const item of pendingStockOuts) {
        const p = item.payload;
        const qtyToDeduct = Number(p.quantity) || 0;
        const sId = p.stock_id ? String(p.stock_id).trim() : '';
        const pId = p.product_id ? String(p.product_id).trim().toLowerCase() : '';

        let rem = qtyToDeduct;
        if (sId) {
          const idx = validS.findIndex(s => s.stock_id === sId);
          if (idx !== -1) {
            const d = Math.min(validS[idx].quantity, rem);
            validS[idx].quantity -= d;
            rem -= d;
            if (validS[idx].quantity <= 0) {
              validS.splice(idx, 1);
            }
          }
        }
        const spec = p.specification ? String(p.specification).trim() : '';
        if (rem > 0 && pId) {
          for (let i = 0; i < validS.length && rem > 0; i++) {
            if (String(validS[i].product_id).trim().toLowerCase() === pId) {
              if (spec && !isSpecificationMatch(validS[i].specification, spec)) {
                continue;
              }
              const d = Math.min(validS[i].quantity, rem);
              validS[i].quantity -= d;
              rem -= d;
              if (validS[i].quantity <= 0) {
                validS.splice(i, 1);
                i--;
              }
            }
          }
        }
      }

      const pendingAdjusts = currentQueue.filter(q => q.action === 'adjustStock' && q.payload);
      for (const item of pendingAdjusts) {
        const p = item.payload;
        const targetQty = Math.max(0, Number(p.quantity) || 0);
        const sId = p.stock_id ? String(p.stock_id).trim() : '';
        const pId = p.product_id ? String(p.product_id).trim().toLowerCase() : '';
        const idx = sId
          ? validS.findIndex(s => s.stock_id === sId)
          : validS.findIndex(s =>
              String(s.product_id || '').trim().toLowerCase() === pId &&
              (s.location || '').trim() === ((p.location || '').trim() || '倉庫') &&
              (s.floor || '').trim() === ((p.floor || '').trim() || '1F') &&
              (s.area || '').trim() === ((p.area || '').trim() || 'A區') &&
              (s.expiry_date || '') === (p.expiry_date || '') &&
              (s.specification || '') === (p.specification || '')
            );
        if (idx !== -1) {
          if (targetQty <= 0) {
            validS.splice(idx, 1);
          } else {
            validS[idx] = { ...validS[idx], quantity: targetQty };
          }
        } else if (targetQty > 0 && pId) {
          validS.push({
            stock_id: sId || `STK_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
            product_id: p.product_id,
            name: p.name || p.product_name || '',
            location: p.location || '倉庫',
            floor: p.floor || '1F',
            area: p.area || 'A區',
            quantity: targetQty,
            expiry_date: p.expiry_date || '',
            specification: p.specification || '',
            last_update: new Date().toISOString()
          });
        }
      }

      await dbStock.clear();
      for (const s of validS) {
        await dbStock.setItem(s.stock_id, s);
      }
      set({ stock: validS });
      showToast(`✅ 庫存資料已重新整理！(共 ${validS.length} 筆庫存紀錄)`);
      return true;
    } catch (e: any) {
      console.warn("refreshStock error:", e);
      showToast(`❌ 重新整理庫存失敗: ${e.message}`);
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  refreshPurchaseOrders: async () => {
    const { gasApiUrl, showToast, purchaseOrders, transactions, syncQueue } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      showToast(validation.error ? `ℹ️ ${validation.error}` : "ℹ️ 尚未設定 Google Apps Script 網址");
      return false;
    }
    set({ isLoading: true });
    try {
      const res = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'getPurchaseOrders'));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (Array.isArray(data)) {
        const remotePoIdSet = new Set(data.map((r: any) => String(r?.po_id || '').trim()).filter(Boolean));
        const missingRemotePOs = (syncQueue.length === 0)
          ? purchaseOrders.filter(lp => lp?.po_id && !remotePoIdSet.has(lp.po_id) && !recentlyDeletedPOIds.has(lp.po_id))
          : [];

        if (missingRemotePOs.length > 0) {
          set({
            cloudSyncWarning: `偵測到試算表缺少 ${missingRemotePOs.length} 筆本機採購單（${missingRemotePOs.slice(0, 3).map(m => m.po_id).join(', ')}${missingRemotePOs.length > 3 ? '…' : ''}），本機已保留；可於「設定與同步」手動覆寫修復雲端採購單。`
          });
        } else {
          set({ cloudSyncWarning: null });
        }

        const mergedPOs = mergeAndProtectPurchaseOrders(data, purchaseOrders, syncQueue);
        const reconciledPOs = reconcilePurchaseOrdersWithTransactions(mergedPOs, transactions || []);
        await dbPurchaseOrders.clear();
        for (const po of reconciledPOs) {
          if (po && po.po_id) {
            await dbPurchaseOrders.setItem(po.po_id, po);
          }
        }
        set({ purchaseOrders: reconciledPOs });
        showToast(
          missingRemotePOs.length > 0
            ? `⚠️ 已整理 ${reconciledPOs.length} 筆採購單（注意：試算表缺少 ${missingRemotePOs.length} 筆，本機已自動保護保留）`
            : `✅ 採購訂單已重新整理！(共 ${reconciledPOs.length} 筆採購單)`
        );
        return true;
      }
      return false;
    } catch (e: any) {
      console.warn("refreshPurchaseOrders error:", e);
      showToast(`❌ 重新整理採購單失敗: ${e.message}`);
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  refreshOnlineOrders: async () => {
    const { fetchOnlineOrders } = get();
    await fetchOnlineOrders();
    return true;
  },

  refreshTransactions: async () => {
    const { gasApiUrl, showToast, products } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      showToast(validation.error ? `ℹ️ ${validation.error}` : "ℹ️ 尚未設定 Google Apps Script 網址");
      return false;
    }
    if ((get().syncQueue || []).some(q => q.action === 'overwriteTransactions')) {
      showToast('⚠️ 尚有未同步的交易紀錄覆寫修復任務，請先點擊同步完成後再重新整理');
      return false;
    }
    set({ isLoading: true });
    try {
      const rT = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'getTransactions'));
      if (!rT.ok) throw new Error(`HTTP ${rT.status}`);
      const dT = await rT.json();
      const prodCostMap = new Map<string, number>();
      const prodNameMap = new Map<string, string>();
      products.forEach(p => {
        if (p.product_id) {
          prodCostMap.set(p.product_id, Number(p.cost_price) || 0);
          prodNameMap.set(String(p.product_id).toLowerCase().trim(), p.name);
        }
      });

      const seenTxKeys = new Set<string>();
      const validT: any[] = [];

      for (let idx = 0; idx < (dT || []).length; idx++) {
        const item = dT[idx];
        const norm = normalizeKeys(item);
        const txId = norm.transaction_id ? String(norm.transaction_id).trim() : `TX_${Date.now()}_${idx}`;
        const id = (norm.id && String(norm.id).trim() !== '') ? `${String(norm.id).trim()}` : `${txId}_${norm.product_id || ''}_${idx}`;
        const pid = norm.product_id ? String(norm.product_id).trim() : '';
        const spec = norm.specification ? String(norm.specification).trim() : '';
        const rawDate = norm.date || norm['日期'] || norm['異動時間'] || norm['時間'] || norm['date'] || '';
        let cleanDate = String(rawDate || '').trim();
        if (cleanDate) {
          const parsed = parseToDate(cleanDate);
          if (parsed) {
            cleanDate = format(parsed, 'yyyy/M/d  HH:mm:ss');
          }
        }

        const dedupeKey = (norm.id && String(norm.id).trim() !== '') 
          ? String(norm.id).trim() 
          : `${txId}___${pid}___${spec}___${norm.quantity || ''}___${norm.location || ''}___${norm.floor || ''}___${norm.area || ''}___${cleanDate}___${norm.type || ''}`;
        
        if (seenTxKeys.has(dedupeKey)) continue;
        seenTxKeys.add(dedupeKey);

        const online_order_id = norm.online_order_id || norm['網路訂單編號'] || norm.order_id || '';
        let poId = norm.po_id || norm['採購單號'] || norm['採購單'] || norm['PO_ID'] || '';
        if (!poId && txId.startsWith('PO_')) {
          const parts = txId.split('_');
          poId = parts.length >= 3 ? `${parts[0]}_${parts[1]}_${parts[2]}` : txId;
        }
        const platformVal = norm.platform || norm['平台'] || norm['銷售平台'] || (norm.type && !['stock_in', 'stock_out', 'adjust'].includes(norm.type) ? norm.type.replace(/^stock_out\s*/, '') : '') || '';
        const cleanPid = pid.toLowerCase().trim();
        const product_name = (
          norm.product_name ||
          norm.name ||
          norm['商品名稱'] ||
          norm['名稱'] ||
          (cleanPid ? prodNameMap.get(cleanPid) : '') ||
          pid ||
          ''
        ).trim();

        const priceVal = Number(norm.price || norm['金額'] || norm['售價']) || 0;
        let costPriceVal = 0;
        const rawCost = norm.cost_price || norm['進價'] || norm['成本'] || norm['進貨成本'] || norm['成本價'];
        if (rawCost !== undefined && rawCost !== null && rawCost !== '' && !String(rawCost).includes('1899')) {
          const parsed = Number(rawCost);
          if (!isNaN(parsed)) costPriceVal = parsed;
        }
        if (costPriceVal === 0 && pid && prodCostMap.has(pid)) {
          costPriceVal = prodCostMap.get(pid) || 0;
        }

        validT.push({
          ...norm,
          id,
          transaction_id: txId,
          po_id: String(poId).trim(),
          online_order_id: String(online_order_id).trim(),
          platform: String(platformVal).trim(),
          product_id: pid,
          product_name: product_name,
          name: product_name,
          type: norm.type ? String(norm.type).trim() : 'stock_out',
          quantity: Number(norm.quantity) || 0,
          cost_price: costPriceVal,
          price: priceVal,
          date: cleanDate
        });
      }

      await dbTransactions.clear();
      const batchT = 150;
      for (let i = 0; i < validT.length; i += batchT) {
        const chunk = validT.slice(i, i + batchT);
        await Promise.all(chunk.map(t => dbTransactions.setItem(t.id, t)));
      }
      set({ transactions: validT.sort((a: any, b: any) => getTxTimestamp(b.date) - getTxTimestamp(a.date)) });
      showToast(`✅ 交易紀錄已重新整理！(共 ${validT.length} 筆明細)`);
      return true;
    } catch (e: any) {
      console.warn("refreshTransactions error:", e);
      showToast(`❌ 重新整理交易紀錄失敗: ${e.message}`);
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  refreshVendors: async () => {
    const { gasApiUrl, showToast } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      showToast(validation.error ? `ℹ️ ${validation.error}` : "ℹ️ 尚未設定 Google Apps Script 網址");
      return false;
    }
    if ((get().syncQueue || []).some(q => q.action === 'overwriteVendors')) {
      showToast('⚠️ 尚有未同步的廠商覆寫修復任務，請先完成同步後再重新整理');
      return false;
    }
    set({ isLoading: true });
    try {
      const rV = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'getVendors'));
      if (!rV.ok) throw new Error(`HTTP ${rV.status}`);
      const dV = await rV.json();
      const validV = (dV || []).map((item: any) => normalizeKeys(item))
        .filter((v: any) => v && (v.vendor_id || v.vendor_name || v.name))
        .map((v: any) => {
          const vId = String(v.vendor_id || v.vendor_name || v.name || '').trim();
          const vName = String(v.vendor_name || v.name || v.vendor_id || '').trim();
          const remoteThreshold = Number(v.free_shipping_threshold);
          return {
            ...v,
            vendor_id: vId,
            vendor_name: vName,
            name: vName,
            contact: String(v.contact || '').trim(),
            phone: String(v.phone || '').trim(),
            address: String(v.address || '').trim(),
            note: String(v.note || '').trim(),
            tax_id: String(v.tax_id || '').trim(),
            free_shipping_threshold: Number.isFinite(remoteThreshold) && remoteThreshold > 0 ? remoteThreshold : undefined
          };
        })
        .filter((v: any) => v.vendor_id && v.vendor_name);
      const { vendors: mergedV, thresholdsMap: nextThresholds } = mergeVendorsWithThresholds(
        validV,
        get().vendorFreeShippingThresholds
      );
      await dbSettings.setItem('vendorFreeShippingThresholds', nextThresholds);
      await dbVendors.clear();
      for (const v of mergedV) {
        await dbVendors.setItem(v.vendor_id, v);
      }
      set({ vendors: mergedV, vendorFreeShippingThresholds: nextThresholds });
      showToast(`✅ 廠商資料已重新整理！(共 ${mergedV.length} 家廠商)`);
      return true;
    } catch (e: any) {
      console.warn("refreshVendors error:", e);
      showToast(`❌ 重新整理廠商失敗: ${e.message}`);
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  updateOnlineOrderStatus: async (orderId: string, status: string, productId?: string) => {
    const { gasApiUrl, onlineOrders } = get();
    // Update local state first for instant responsiveness
    const updatedOrders = onlineOrders.map(o => {
      const matchOrder = o.order_id === orderId;
      const matchProduct = productId ? o.product_id === productId : true;
      if (matchOrder && matchProduct) {
        return { ...o, order_status: status, status: status };
      }
      return o;
    });
    set({ onlineOrders: updatedOrders });
    
    // Save to local cache
    await dbOnlineOrders.clear();
    for (let i = 0; i < updatedOrders.length; i++) {
      const o = updatedOrders[i];
      await dbOnlineOrders.setItem(`${o.order_id}_${o.product_id || 'unlinked'}_${i}`, o);
    }

    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) return true;

    // Send status update request to the Google Apps Script
    try {
      const response = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'updateOnlineOrder'), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ order_id: orderId, status, order_status: status, product_id: productId })
      });
      if (response.ok) {
        return true;
      }
    } catch (err) {
      console.warn("Failed to update order status on cloud:", err);
    }
    return true;
  },

  deleteOnlineOrder: async (orderId: string) => {
    const { gasApiUrl, onlineOrders } = get();
    const updatedOrders = onlineOrders.filter(o => o.order_id !== orderId);
    set({ onlineOrders: updatedOrders });

    // Save to local cache
    await dbOnlineOrders.clear();
    for (let i = 0; i < updatedOrders.length; i++) {
      const o = updatedOrders[i];
      await dbOnlineOrders.setItem(`${o.order_id}_${o.product_id || 'unlinked'}_${i}`, o);
    }

    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) return true;

    // Send delete request to the Google Apps Script
    try {
      const response = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'deleteOnlineOrder'), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ order_id: orderId })
      });
      if (response.ok) {
        return true;
      }
    } catch (err) {
      console.warn("Failed to delete online order on cloud:", err);
    }
    return true;
  },

  saveOnlineOrders: async (incomingOrders, options) => {
    const { gasApiUrl, onlineOrders, products, stock, transactions, showToast } = get();
    const overwrite = options?.overwrite !== false;
    const nowFormatted = formatConsistentTxDate(new Date(), '/');

    const cleanedInput = (incomingOrders || [])
      .map(ord => ({
        order_id: String(ord.order_id || '').trim(),
        platform: String(ord.platform || '蝦皮購物').trim() || '蝦皮購物',
        customer_name: String(ord.customer_name || '顧客').trim() || '顧客',
        shipping_deadline: String(ord.shipping_deadline || '').trim(),
        order_status: String(ord.order_status || '').trim(),
        created_at: String(ord.created_at || nowFormatted).trim(),
        shipping_method: String(ord.shipping_method || '').trim(),
        price: Number(ord.price) || 0,
        items: (Array.isArray(ord.items) ? ord.items : [])
          .filter(it => it && (String(it.product_name || '').trim() || String(it.product_id || '').trim()))
          .map(it => ({
            product_id: String(it.product_id || '').trim(),
            product_name: String(it.product_name || it.product_id || '').trim(),
            specification: String(it.specification || '').trim(),
            quantity: Math.max(1, Number(it.quantity) || 1),
            price: Number(it.price) || Number(ord.price) || 0
          }))
      }))
      .filter(ord => ord.order_id && ord.items.length > 0);

    if (cleanedInput.length === 0) {
      return { success: false, savedCount: 0, skippedCount: 0, syncedToCloud: false, queuedOffline: false };
    }

    const existingOrderIds = new Set(
      onlineOrders
        .filter(o => o.status !== '已刪除' && o.order_status !== '已刪除')
        .map(o => String(o.order_id || '').trim().toLowerCase())
    );

    const ordersToSave = overwrite
      ? cleanedInput
      : cleanedInput.filter(ord => !existingOrderIds.has(ord.order_id.toLowerCase()));

    const skippedCount = cleanedInput.length - ordersToSave.length;

    if (ordersToSave.length === 0) {
      showToast('ℹ️ 所選訂單皆已存在且設定為略過重複，未寫入新訂單');
      return { success: true, savedCount: 0, skippedCount, syncedToCloud: false, queuedOffline: false };
    }

    // Flatten into raw rows and normalize with system product validation & spec matching
    const rawNewRows: any[] = [];
    ordersToSave.forEach(ord => {
      ord.items.forEach(it => {
        rawNewRows.push({
          order_id: ord.order_id,
          platform: ord.platform,
          product_id: it.product_id,
          product_name: it.product_name,
          quantity: it.quantity,
          price: ord.price || it.price || 0,
          customer_name: ord.customer_name,
          shipping_deadline: ord.shipping_deadline,
          order_status: ord.order_status,
          created_at: ord.created_at,
          specification: it.specification,
          shipping_method: ord.shipping_method
        });
      });
    });

    const normalizedNewRows = normalizeAndFillOnlineOrders(rawNewRows, products, stock);
    const overwriteIdsSet = new Set(ordersToSave.map(o => o.order_id.toLowerCase()));
    const keptExisting = overwrite
      ? onlineOrders.filter(o => !overwriteIdsSet.has(String(o.order_id || '').trim().toLowerCase()))
      : onlineOrders;

    const mergedOrders = [...normalizedNewRows, ...keptExisting];
    set({ onlineOrders: mergedOrders });

    await dbOnlineOrders.clear();
    for (let i = 0; i < mergedOrders.length; i++) {
      const o = mergedOrders[i];
      await dbOnlineOrders.setItem(`${o.order_id}_${o.product_id || 'unlinked'}_${i}`, o);
    }

    const newSummary = analyzeOnlineOrdersDuplication(mergedOrders, mergedOrders, onlineOrders, transactions);
    set({ orderFetchSummary: newSummary });

    let syncedToCloud = false;
    let queuedOffline = false;
    const urlValidation = validateGasApiUrl(gasApiUrl);

    if (urlValidation.valid) {
      const payload = { orders: ordersToSave, overwrite };
      let syncSuccess = false;
      if (typeof navigator === 'undefined' || navigator.onLine) {
        try {
          const res = await gasFetch(buildGasActionUrl(urlValidation.normalizedUrl, 'saveOnlineOrders'), {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(payload)
          });
          if (res.ok) {
            const resText = await res.text();
            const { parsed: resJson, isHtml } = parseGasJsonText(resText);
            if (!isHtml && (!resJson || resJson.success !== false)) {
              syncSuccess = true;
              syncedToCloud = true;
            }
          }
        } catch (err) {
          console.warn('saveOnlineOrders cloud sync failed, queueing offline:', err);
        }
      }

      if (!syncSuccess) {
        const qItem: SyncItem = {
          id: `ORD_SYNC_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
          action: 'saveOnlineOrders',
          payload,
          timestamp: new Date().toISOString()
        };
        await dbSyncQueue.setItem(qItem.id, qItem);
        set(state => ({ syncQueue: [...state.syncQueue, qItem] }));
        queuedOffline = true;
      }
    }

    showToast(
      syncedToCloud
        ? `✅ 已新增 ${ordersToSave.length} 筆網路訂單並同步至試算表${skippedCount > 0 ? `（略過 ${skippedCount} 筆重複）` : ''}`
        : queuedOffline
          ? `📦 已本地儲存 ${ordersToSave.length} 筆網路訂單（待連線後自動補傳試算表）`
          : `✅ 已新增 ${ordersToSave.length} 筆網路訂單至看板`
    );

    return {
      success: true,
      savedCount: ordersToSave.length,
      skippedCount,
      syncedToCloud,
      queuedOffline
    };
  },

  updateOnlineOrderItemSpecification: async (orderId: string, itemIdx: number, newSpec: string) => {
    const { onlineOrders } = get();
    let currentIdxInOrder = 0;
    const updatedOrders = onlineOrders.map(o => {
      if (o.order_id === orderId) {
        if (currentIdxInOrder === itemIdx) {
          currentIdxInOrder++;
          return { ...o, specification: newSpec };
        }
        currentIdxInOrder++;
      }
      return o;
    });
    set({ onlineOrders: updatedOrders });
    await dbOnlineOrders.clear();
    for (let i = 0; i < updatedOrders.length; i++) {
      const o = updatedOrders[i];
      await dbOnlineOrders.setItem(`${o.order_id}_${o.product_id || 'unlinked'}_${i}`, o);
    }
  },

  updateOnlineOrderItemProductId: async (orderId: string, itemIdx: number, newProductId: string) => {
    const { onlineOrders, products, transactions, gasApiUrl, showToast } = get();
    const cleanNewPid = String(newProductId || '').trim();
    if (!cleanNewPid) return false;

    const matchedProd = products.find(p => String(p.product_id).trim().toLowerCase() === cleanNewPid.toLowerCase());
    let currentIdxInOrder = 0;
    let oldPid = '';
    let targetPName = '';

    const updatedOrders = onlineOrders.map(o => {
      if (o.order_id === orderId) {
        if (currentIdxInOrder === itemIdx) {
          oldPid = o.raw_sheet_product_id || o.product_id;
          targetPName = o.product_name;
          currentIdxInOrder++;
          return {
            ...o,
            product_id: cleanNewPid,
            raw_sheet_product_id: cleanNewPid,
            has_invalid_product_id: false,
            invalid_product_id_reason: undefined,
            suggested_product_id: undefined,
            suggested_product_name: undefined,
            price: (matchedProd && matchedProd.cost_price && !o.price) ? matchedProd.cost_price : o.price
          };
        }
        currentIdxInOrder++;
      }
      return o;
    });

    set({ onlineOrders: updatedOrders });

    // Update local cache
    await dbOnlineOrders.clear();
    for (let i = 0; i < updatedOrders.length; i++) {
      const o = updatedOrders[i];
      await dbOnlineOrders.setItem(`${o.order_id}_${o.product_id || 'unlinked'}_${i}`, o);
    }

    // Refresh duplication & validation summary
    const newSummary = analyzeOnlineOrdersDuplication(updatedOrders, updatedOrders, get().onlineOrders, transactions);
    set({ orderFetchSummary: newSummary });

    showToast(`✅ 已修正商品編號為 [${cleanNewPid}]`);

    // Synchronize to Google Apps Script in background if configured
    const validation = validateGasApiUrl(gasApiUrl);
    if (validation.valid) {
      try {
        await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'updateOnlineOrderProductId'), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({
            order_id: orderId,
            item_index: itemIdx,
            new_product_id: cleanNewPid,
            product_name: targetPName,
            old_product_id: oldPid
          })
        });
      } catch (e) {
        console.warn("Could not sync updated product_id to cloud:", e);
      }
    }
    return true;
  },

  fixAllInvalidProductIds: async () => {
    const { orderFetchSummary, updateOnlineOrderItemProductId, showToast } = get();
    const fixableItems = (orderFetchSummary.invalidProductIdItems || []).filter(item => Boolean(item.suggestedProductId));

    if (fixableItems.length === 0) {
      showToast("ℹ️ 目前沒有可自動比對品號的異常項目");
      return 0;
    }

    let successCount = 0;
    for (const item of fixableItems) {
      if (item.suggestedProductId) {
        const ok = await updateOnlineOrderItemProductId(item.orderId, item.itemIndex, item.suggestedProductId);
        if (ok) successCount++;
      }
    }

    showToast(`⚡ 批次修正完成！共自動更新 ${successCount} 項商品編號。`);
    return successCount;
  },

  deduplicateOnlineOrders: async (targetOrderId?: string) => {
    const { onlineOrders, transactions, gasApiUrl, showToast } = get();

    // Track seen fingerprints for items:
    // Fingerprint: order_id + product_id + product_name + quantity + specification
    const seenFingerprints = new Set<string>();
    const deduplicatedOrders: OnlineOrder[] = [];
    let removedRowCount = 0;
    const affectedOrderIds = new Set<string>();

    for (const order of onlineOrders) {
      if (order.status === '已刪除' || order.order_status === '已刪除') {
        deduplicatedOrders.push(order);
        continue;
      }

      // If targetOrderId is provided and does not match, keep untouched
      if (targetOrderId && order.order_id !== targetOrderId) {
        deduplicatedOrders.push(order);
        continue;
      }

      const oid = String(order.order_id || '').trim().toLowerCase();
      const pid = String(order.product_id || '').trim().toLowerCase();
      const pname = String(order.product_name || '').trim().toLowerCase();
      const qty = Number(order.quantity) || 0;
      const spec = String(order.specification || '').trim().toLowerCase();
      const fp = `${oid}:::${pid}:::${pname}:::${qty}:::${spec}`;

      if (seenFingerprints.has(fp)) {
        // It's a duplicate identical row! Drop this duplicate row.
        removedRowCount++;
        affectedOrderIds.add(order.order_id);
      } else {
        seenFingerprints.add(fp);
        deduplicatedOrders.push(order);
      }
    }

    if (removedRowCount === 0) {
      showToast("ℹ️ 目前沒有重複的商品品項行需要清理。");
      return { success: true, removedRowCount: 0, affectedOrderCount: 0 };
    }

    // Update state
    set({ onlineOrders: deduplicatedOrders });

    // Save to IndexedDB
    await dbOnlineOrders.clear();
    for (let i = 0; i < deduplicatedOrders.length; i++) {
      const o = deduplicatedOrders[i];
      await dbOnlineOrders.setItem(`${o.order_id}_${o.product_id || 'unlinked'}_${i}`, o);
    }

    // Re-run duplication analysis to update orderFetchSummary with deduplicated orders
    const newSummary = analyzeOnlineOrdersDuplication(
      deduplicatedOrders,
      deduplicatedOrders,
      [],
      transactions
    );
    set({ orderFetchSummary: newSummary });

    // Synchronize deletion with Google Spreadsheet via Google Apps Script (Option B)
    let cloudDeletedCount = 0;
    let cloudSyncSuccess = false;
    const validation = validateGasApiUrl(gasApiUrl);
    if (validation.valid) {
      try {
        const response = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'deduplicateOnlineOrders'), {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          body: JSON.stringify({ order_id: targetOrderId || '' })
        });
        if (response.ok) {
          const resJson = await response.json().catch(() => null);
          if (resJson && resJson.success) {
            cloudSyncSuccess = true;
            cloudDeletedCount = Number(resJson.deletedCount) || 0;
          }
        }
      } catch (err) {
        console.warn("Failed to sync deduplication to Google Spreadsheet:", err);
      }
    }

    if (gasApiUrl && cloudSyncSuccess) {
      showToast(`✨ APP 與 Google 試算表已同步清理！共刪除試算表 ${cloudDeletedCount} 列重複資料，每項商品均已只保留一筆。`);
    } else if (gasApiUrl) {
      showToast(`✨ APP 本地已清理 ${removedRowCount} 筆重複資料。若試算表未同步，請至「設定與同步」重新複製部署最新 GAS 腳本。`);
    } else {
      showToast(`✨ 已成功清理 ${removedRowCount} 筆重複品項行（涉及 ${affectedOrderIds.size} 筆訂單），每項商品均已只保留一筆！`);
    }

    return { success: true, removedRowCount, affectedOrderCount: affectedOrderIds.size, cloudDeletedCount };
  },

  addProduct: async (product) => {
    // Format date specifically as requested
    const d = new Date();
    const pad = (n: number) => n < 10 ? '0' + n : n;
    const formattedDate = `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;

    // If product_id is not provided, we store it with a temporary UUID locally
    const id = product.product_id || `TEMP_${uuidv4().substring(0, 8)}`;
    const newProduct: Product = { ...product, product_id: id, created_at: formattedDate };
    
    // Save to local cache optimistic update
    await dbProducts.setItem(newProduct.product_id, newProduct);
    set(state => {
      const filtered = state.products.filter(p => p.product_id !== id);
      const newProducts = [...filtered, newProduct];
      return { products: newProducts };
    });
    
    // Queue the sync to Google Sheets (Original payload if it was empty id)
    const syncPayload = { ...product, created_at: formattedDate };
    await get().enqueueAction('addProduct', syncPayload);
  },

  editProduct: async (product) => {
    // Write updated product directly to dbProducts cache
    await dbProducts.setItem(product.product_id, product);
    
    // Update state first
    set(state => ({
      products: state.products.map(p => p.product_id === product.product_id ? { ...p, ...product } : p)
    }));

    await get().enqueueAction('editProduct', product);
  },

  deleteProduct: async (productId) => {
    await dbProducts.removeItem(productId);
    set(state => ({ products: state.products.filter(p => p.product_id !== productId) }));
    await get().enqueueAction('deleteProduct', { product_id: productId });
  },

  toggleDiscontinued: async (productId: string) => {
    const { products, editProduct, showToast } = get();
    const prod = products.find(p => p.product_id === productId);
    if (!prod) return;
    const isCurrentlyOut = Boolean(prod.is_out_of_stock || prod.is_discontinued);
    const nextStatus = !isCurrentlyOut;
    const updated = {
      ...prod,
      is_discontinued: false,
      is_out_of_stock: nextStatus,
      status: nextStatus ? '暫時缺貨' : '正常'
    };
    await editProduct(updated);
    showToast(nextStatus ? `🟡 【${prod.name}】已標記為「暫時缺貨」` : `🟢 【${prod.name}】已恢復為正常供應`);
  },

  toggleOutOfStock: async (productId: string, expectedRestockDate?: string) => {
    const { products, editProduct, showToast } = get();
    const prod = products.find(p => p.product_id === productId);
    if (!prod) return;
    const isCurrentlyOut = Boolean(prod.is_out_of_stock || prod.is_discontinued);
    const nextStatus = !isCurrentlyOut;
    const expDate = nextStatus ? (expectedRestockDate !== undefined ? expectedRestockDate.trim() : (prod.expected_restock_date || '')) : undefined;
    const updated = {
      ...prod,
      is_discontinued: false,
      is_out_of_stock: nextStatus,
      expected_restock_date: expDate || undefined,
      status: nextStatus ? (expDate ? '暫時缺貨' : '停產') : '正常'
    };
    await editProduct(updated);
    if (nextStatus) {
      if (expDate) {
        showToast(`🟡 【${prod.name}】已標記為「暫時缺貨 (預計 ${expDate} 到貨)」`);
      } else {
        showToast(`🔴 【${prod.name}】未設定預計進貨日，已自動標記為「停產」`);
      }
    } else {
      showToast(`🟢 【${prod.name}】已恢復為「正常供應」`);
    }
  },

  setProductAvailability: async (productId: string, status: 'normal' | 'out_of_stock' | 'discontinued', expectedRestockDate?: string) => {
    const { products, editProduct, showToast } = get();
    const prod = products.find(p => p.product_id === productId);
    if (!prod) return;
    const isOut = status === 'out_of_stock' || status === 'discontinued';
    const expDate = isOut ? (expectedRestockDate !== undefined ? expectedRestockDate.trim() : (prod.expected_restock_date || '')) : undefined;
    const statusLabel = isOut ? (expDate ? '暫時缺貨' : '停產') : '正常';
    const updated = {
      ...prod,
      is_discontinued: false,
      is_out_of_stock: isOut,
      expected_restock_date: expDate || undefined,
      status: statusLabel
    };
    await editProduct(updated);
    if (isOut) {
      if (expDate) {
        showToast(`🟡 【${prod.name}】已設定為「暫時缺貨 (預計 ${expDate} 到貨)」`);
      } else {
        showToast(`🔴 【${prod.name}】未填寫預計進貨日，已自動認定為「停產」狀態`);
      }
    } else {
      showToast(`🟢 【${prod.name}】已恢復為「正常供應」`);
    }
  },

  addVendor: async (vendor) => {
    const thresholdNum = Number(vendor.free_shipping_threshold);
    const cleanVendor: Vendor = {
      ...vendor,
      free_shipping_threshold: Number.isFinite(thresholdNum) && thresholdNum > 0 ? Math.round(thresholdNum) : undefined
    };
    const nextMap = { ...get().vendorFreeShippingThresholds };
    const vid = String(cleanVendor.vendor_id || '').trim();
    const vname = String(cleanVendor.vendor_name || cleanVendor.name || '').trim().toLowerCase();
    if (cleanVendor.free_shipping_threshold) {
      if (vid) nextMap[vid] = cleanVendor.free_shipping_threshold;
      if (vname) nextMap[vname] = cleanVendor.free_shipping_threshold;
    }
    await dbSettings.setItem('vendorFreeShippingThresholds', nextMap);

    // Save to local cache optimistic update
    await dbVendors.setItem(cleanVendor.vendor_id, cleanVendor);
    set(state => ({ vendors: [...state.vendors, cleanVendor], vendorFreeShippingThresholds: nextMap }));
    
    // Queue the sync to Google Sheets
    await get().enqueueAction('addVendor', cleanVendor);
  },

  editVendor: async (vendor) => {
    const thresholdNum = Number(vendor.free_shipping_threshold);
    const cleanVendor: Vendor = {
      ...vendor,
      free_shipping_threshold: Number.isFinite(thresholdNum) && thresholdNum > 0 ? Math.round(thresholdNum) : undefined
    };
    const nextMap = { ...get().vendorFreeShippingThresholds };
    const vid = String(cleanVendor.vendor_id || '').trim();
    const vname = String(cleanVendor.vendor_name || cleanVendor.name || '').trim().toLowerCase();
    if (cleanVendor.free_shipping_threshold) {
      if (vid) nextMap[vid] = cleanVendor.free_shipping_threshold;
      if (vname) nextMap[vname] = cleanVendor.free_shipping_threshold;
    } else {
      if (vid) {
        delete nextMap[vid];
        delete nextMap[vid.toLowerCase()];
      }
      if (vname) delete nextMap[vname];
    }
    await dbSettings.setItem('vendorFreeShippingThresholds', nextMap);

    await dbVendors.setItem(cleanVendor.vendor_id, cleanVendor);
    set(state => ({
      vendors: state.vendors.map(v => v.vendor_id === cleanVendor.vendor_id ? cleanVendor : v),
      vendorFreeShippingThresholds: nextMap
    }));
    await get().enqueueAction('editVendor', cleanVendor);
  },

  deleteVendor: async (vendorId) => {
    await dbVendors.removeItem(vendorId);
    set(state => ({ vendors: state.vendors.filter(v => v.vendor_id !== vendorId) }));
    await get().enqueueAction('deleteVendor', { vendor_id: vendorId });
  },

  reformatDatabase: async () => {
    const { gasApiUrl } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      if (validation.error) set({ error: validation.error });
      return;
    }
    set({ isLoading: true, error: null });
    try {
      const res = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'reformatDatabase'), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({})
      });
      if (res.ok) {
        get().showToast('✅ 資料庫已重新排版、補齊最新欄位表頭並派發缺失 ID！');
        await get().fetchRemoteData();
      } else {
        throw new Error('伺服器回應異常');
      }
    } catch (e: any) {
      set({ error: `重整失敗: ${e.message}` });
    } finally {
      set({ isLoading: false });
    }
  },

  overwriteCloudStock: async () => {
    const { gasApiUrl, stock, products } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      if (validation.error) set({ error: validation.error });
      return false;
    }
    set({ isLoading: true, error: null });
    try {
      const sanitizedStock = sanitizeStockForCloud(stock, products);
      const res = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'overwriteStock'), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(sanitizedStock)
      });
      if (res.ok) {
        const text = await res.text();
        const { parsed: d, isHtml } = parseGasJsonText(text);
        if (!isHtml && d && d.success === true) {
          get().showToast(`✅ 庫存工作表已同步修復！共覆載了 ${sanitizedStock.length} 筆庫存紀錄。`);
          return true;
        }
      }
      throw new Error('伺服器回應異常，請確認 Web App 已更新為最新代碼！');
    } catch (e: any) {
      set({ error: `強行修復庫存表失敗: ${e.message}` });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  overwriteCloudTransactions: async () => {
    const { gasApiUrl, transactions, products } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      if (validation.error) set({ error: validation.error });
      return false;
    }
    set({ isLoading: true, error: null });
    try {
      const sanitized = sanitizeTransactionsForCloud(transactions, products);

      const res = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'overwriteTransactions'), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(sanitized)
      });
      if (res.ok) {
        const text = await res.text();
        const { parsed: d, isHtml } = parseGasJsonText(text);
        if (!isHtml && d && d.success === true) {
          get().showToast(`✅ 進出貨紀錄工作表已補齊！共覆載了 ${transactions.length} 筆紀錄。`);
          return true;
        }
      }
      throw new Error('伺服器回應異常，請確認 Web App 已更新為最新代碼！');
    } catch (e: any) {
      set({ error: `強行修復紀錄表失敗: ${e.message}` });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  deleteTransaction: async (targetId: string) => {
    const { stock, transactions, products, syncQueue, purchaseOrders } = get();
    const tx = transactions.find(t => t.id === targetId) || transactions.find(t => t.transaction_id === targetId);
    if (!tx) return;

    const targetIdSet = new Set<string>();
    if (tx.id) targetIdSet.add(String(tx.id));
    if (tx.transaction_id) targetIdSet.add(String(tx.transaction_id));
    if (tx.online_order_id) targetIdSet.add(String(tx.online_order_id));

    // Purge or split pending queue items (including nested batchStockIn / batchShipment items)
    const nextQueue: SyncItem[] = [];
    for (const q of syncQueue) {
      const p = q.payload;
      if (!p) {
        nextQueue.push(q);
        continue;
      }

      if ((q.action === 'batchStockIn' || q.action === 'batchShipment') && Array.isArray(p.items)) {
        const remainingItems = p.items.filter((itm: any) => {
          if (itm.id && targetIdSet.has(String(itm.id))) return false;
          if (itm.transaction_id && targetIdSet.has(String(itm.transaction_id))) return false;
          if (
            String(itm.product_id || '').trim() === String(tx.product_id || '').trim() &&
            String(itm.specification || '').trim() === String(tx.specification || '').trim() &&
            Number(itm.quantity || 0) === Number(tx.quantity || 0) &&
            (p.batch_tx_id === tx.transaction_id || p.batch_tx_id === tx.batch_tx_id || p.po_id === tx.po_id || p.order_id === tx.online_order_id)
          ) {
            return false;
          }
          return true;
        });

        if (remainingItems.length === 0) {
          await dbSyncQueue.removeItem(q.id);
          continue;
        } else if (remainingItems.length !== p.items.length) {
          const updatedItem: SyncItem = { ...q, payload: { ...p, items: remainingItems } };
          await dbSyncQueue.setItem(q.id, updatedItem);
          nextQueue.push(updatedItem);
          continue;
        }
        nextQueue.push(q);
        continue;
      }

      if (
        (p.id && targetIdSet.has(String(p.id))) ||
        (p.transaction_id && targetIdSet.has(String(p.transaction_id))) ||
        (p.online_order_id && targetIdSet.has(String(p.online_order_id))) ||
        (p.order_id && targetIdSet.has(String(p.order_id)))
      ) {
        await dbSyncQueue.removeItem(q.id);
        continue;
      }
      nextQueue.push(q);
    }

    if (nextQueue.length !== syncQueue.length || nextQueue.some((nq, idx) => nq !== syncQueue[idx])) {
      set({ syncQueue: nextQueue });
    }

    const updatedStock = await revertTransactionStockEffect(stock, tx, products);

    // Filter out ONLY the single matched item
    const updatedTx = transactions.filter(t => {
      if (tx.id && t.id) {
        return t.id !== tx.id;
      }
      if (t === tx) return false;
      if (!t.id && !tx.id && t.transaction_id === targetId) return false;
      return true;
    });

    if (tx.id) {
      await dbTransactions.removeItem(tx.id);
    }
    if (tx.transaction_id && !updatedTx.some(t => t.transaction_id === tx.transaction_id)) {
      await dbTransactions.removeItem(tx.transaction_id);
    }

    set({ stock: updatedStock, transactions: updatedTx });

    // Reconcile linked Purchase Orders if deleted transaction was a stock_in linked to a PO
    let updatedPoCount = 0;
    const posToSync: PurchaseOrder[] = [];
    if (isStockInType(tx.type) && purchaseOrders.length > 0) {
      const deletedQty = Math.abs(Number(tx.quantity) || 0);
      const nextPOs = purchaseOrders.map(po => {
        const isLinked =
          tx.po_id === po.po_id ||
          (tx.transaction_id && (tx.transaction_id === po.po_id || tx.transaction_id.startsWith(po.po_id))) ||
          (tx.batch_id && tx.batch_id === po.po_id) ||
          (tx.note && (tx.note.includes(`[採購單: ${po.po_id}]`) || tx.note.includes(`採購單號: ${po.po_id}`) || tx.note.includes(po.po_id)));

        if (!isLinked || deletedQty <= 0) return po;

        let remainingToSubtract = deletedQty;
        const nextItems = (po.items || []).map(it => {
          if (remainingToSubtract <= 0) return it;
          const matchPid = it.product_id === tx.product_id ||
            (Boolean(tx.product_name) && Boolean(it.name || it.product_name) && (tx.product_name || '').trim() === (it.name || it.product_name || '').trim());
          const matchSpec = isSpecificationMatch(it.specification, tx.specification);
          if (matchPid && matchSpec) {
            const curRec = Number(it.received_quantity || 0);
            const sub = Math.min(curRec, remainingToSubtract);
            remainingToSubtract -= sub;
            return { ...it, received_quantity: Math.max(0, curRec - sub) };
          }
          return it;
        });

        // Fallback if spec didn't match uniquely
        if (remainingToSubtract === deletedQty) {
          for (let i = 0; i < nextItems.length && remainingToSubtract > 0; i++) {
            const it = nextItems[i];
            const matchPid = it.product_id === tx.product_id ||
              (Boolean(tx.product_name) && Boolean(it.name || it.product_name) && (tx.product_name || '').trim() === (it.name || it.product_name || '').trim());
            if (matchPid) {
              const curRec = Number(it.received_quantity || 0);
              const sub = Math.min(curRec, remainingToSubtract);
              remainingToSubtract -= sub;
              nextItems[i] = { ...it, received_quantity: Math.max(0, curRec - sub) };
            }
          }
        }

        if (remainingToSubtract === deletedQty) return po;

        const totalOrd = nextItems.reduce((s, it) => s + Number(it.ordered_quantity || 0), 0);
        const totalRec = nextItems.reduce((s, it) => s + Number(it.received_quantity || 0), 0);
        let nextStatus = po.status;
        if (po.status !== 'cancelled') {
          if (totalRec <= 0) nextStatus = 'pending';
          else if (totalRec < totalOrd) nextStatus = 'partial';
          else nextStatus = 'completed';
        }

        const updatedPo: PurchaseOrder = {
          ...po,
          items: nextItems,
          status: nextStatus,
          updated_at: new Date().toISOString()
        };
        updatedPoCount++;
        posToSync.push(updatedPo);
        return updatedPo;
      });

      if (updatedPoCount > 0) {
        for (const uPo of posToSync) {
          recentlyEditedPOs.set(uPo.po_id, { po: uPo, expiresAt: Date.now() + PO_LOCAL_EDIT_PROTECTION_MS });
          await dbPurchaseOrders.setItem(uPo.po_id, uPo);
        }
        set({ purchaseOrders: nextPOs });
      }
    }

    get().showToast(
      updatedPoCount > 0
        ? `✅ 已刪除交易紀錄、還原庫存並連動重算 ${updatedPoCount} 筆採購單進度！`
        : '✅ 已成功刪除該品項交易紀錄，並已還原對應庫存！'
    );

    // Sync to cloud spreadsheet if configured, queueing durable retry tasks on failure
    if (get().gasApiUrl) {
      let txCloudOk = false;
      let stkCloudOk = false;
      try {
        txCloudOk = await get().overwriteCloudTransactions();
      } catch (e) {
        console.warn('overwriteCloudTransactions error:', e);
      }
      try {
        stkCloudOk = await get().overwriteCloudStock();
      } catch (e) {
        console.warn('overwriteCloudStock error:', e);
      }

      const retryItemsToAdd: SyncItem[] = [];
      const curQ = get().syncQueue;
      if (!txCloudOk && !curQ.some(q => q.action === 'overwriteTransactions')) {
        retryItemsToAdd.push({
          id: `RETRY_OV_TX_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          action: 'overwriteTransactions',
          payload: {},
          timestamp: new Date().toISOString()
        });
      }
      if (!stkCloudOk && !curQ.some(q => q.action === 'overwriteStock')) {
        retryItemsToAdd.push({
          id: `RETRY_OV_STK_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          action: 'overwriteStock',
          payload: {},
          timestamp: new Date().toISOString()
        });
      }
      for (const rItem of retryItemsToAdd) {
        await dbSyncQueue.setItem(rItem.id, rItem);
      }
      if (retryItemsToAdd.length > 0) {
        set(state => ({ syncQueue: [...state.syncQueue, ...retryItemsToAdd] }));
        get().showToast('⚠️ 雲端帳本或庫存寫回失敗，已排入重試佇列（請勿於同步完成前清除佇列）');
      }

      for (const uPo of posToSync) {
        await get().enqueueAction('editPurchaseOrder', uPo);
      }
    }
  },

  deleteTransactionGroup: async (groupIdOrIds: string | string[]) => {
    const { stock, transactions, products, syncQueue, purchaseOrders } = get();
    let groupTxs: Transaction[] = [];

    if (Array.isArray(groupIdOrIds)) {
      const idSet = new Set(groupIdOrIds.map(id => String(id)));
      groupTxs = transactions.filter(t => 
        (t.id && idSet.has(String(t.id))) || 
        (t.transaction_id && idSet.has(String(t.transaction_id))) ||
        (t.online_order_id && idSet.has(String(t.online_order_id))) ||
        (t.batch_id && idSet.has(String(t.batch_id))) ||
        (t.batch_tx_id && idSet.has(String(t.batch_tx_id)))
      );
    } else {
      const gid = String(groupIdOrIds);
      groupTxs = transactions.filter(t => 
        t.transaction_id === gid || 
        t.online_order_id === gid || 
        t.batch_id === gid || 
        t.batch_tx_id === gid || 
        t.id === gid ||
        (t.transaction_id && t.transaction_id.startsWith(gid))
      );
    }

    if (groupTxs.length === 0) return;

    // Purge pending syncQueue actions (including nested batchStockIn / batchShipment items)
    const targetIdSet = new Set<string>();
    groupTxs.forEach(t => {
      if (t.id) targetIdSet.add(String(t.id));
      if (t.transaction_id) targetIdSet.add(String(t.transaction_id));
      if (t.online_order_id) targetIdSet.add(String(t.online_order_id));
      if (t.batch_id) targetIdSet.add(String(t.batch_id));
      if (t.batch_tx_id) targetIdSet.add(String(t.batch_tx_id));
    });

    const nextQueue: SyncItem[] = [];
    for (const q of syncQueue) {
      const p = q.payload;
      if (!p) {
        nextQueue.push(q);
        continue;
      }

      if ((q.action === 'batchStockIn' || q.action === 'batchShipment') && Array.isArray(p.items)) {
        const batchMatched =
          (p.batch_tx_id && targetIdSet.has(String(p.batch_tx_id))) ||
          (p.po_id && targetIdSet.has(String(p.po_id))) ||
          (p.order_id && targetIdSet.has(String(p.order_id)));
        if (batchMatched) {
          await dbSyncQueue.removeItem(q.id);
          continue;
        }
        const remainingItems = p.items.filter((itm: any) => {
          if (itm.id && targetIdSet.has(String(itm.id))) return false;
          if (itm.transaction_id && targetIdSet.has(String(itm.transaction_id))) return false;
          return true;
        });
        if (remainingItems.length === 0) {
          await dbSyncQueue.removeItem(q.id);
          continue;
        } else if (remainingItems.length !== p.items.length) {
          const updatedItem: SyncItem = { ...q, payload: { ...p, items: remainingItems } };
          await dbSyncQueue.setItem(q.id, updatedItem);
          nextQueue.push(updatedItem);
          continue;
        }
        nextQueue.push(q);
        continue;
      }

      if (
        (p.id && targetIdSet.has(String(p.id))) ||
        (p.transaction_id && targetIdSet.has(String(p.transaction_id))) ||
        (p.online_order_id && targetIdSet.has(String(p.online_order_id))) ||
        (p.order_id && targetIdSet.has(String(p.order_id)))
      ) {
        await dbSyncQueue.removeItem(q.id);
        continue;
      }
      nextQueue.push(q);
    }

    if (nextQueue.length !== syncQueue.length || nextQueue.some((nq, idx) => nq !== syncQueue[idx])) {
      set({ syncQueue: nextQueue });
    }

    let updatedStock = [...stock];
    for (const tx of groupTxs) {
      updatedStock = await revertTransactionStockEffect(updatedStock, tx, products);
      if (tx.id) {
        await dbTransactions.removeItem(tx.id);
      }
      if (tx.transaction_id) {
        await dbTransactions.removeItem(tx.transaction_id);
      }
    }

    const removedIdSet = new Set(groupTxs.map(t => t.id || t.transaction_id));
    const removedTxIdSet = new Set(groupTxs.map(t => t.transaction_id));
    const updatedTx = transactions.filter(t => 
      !groupTxs.includes(t) &&
      !removedIdSet.has(t.id || t.transaction_id) && 
      !removedTxIdSet.has(t.transaction_id)
    );

    set({ stock: updatedStock, transactions: updatedTx });

    // Reconcile any POs linked to deleted stock_in transactions
    const stockInGroupTxs = groupTxs.filter(t => isStockInType(t.type) && Number(t.quantity) > 0);
    const posToSync: PurchaseOrder[] = [];
    if (stockInGroupTxs.length > 0 && purchaseOrders.length > 0) {
      const nextPOs = purchaseOrders.map(po => {
        const matchedTxs = stockInGroupTxs.filter(tx =>
          tx.po_id === po.po_id ||
          (tx.transaction_id && (tx.transaction_id === po.po_id || tx.transaction_id.startsWith(po.po_id))) ||
          (tx.batch_id && tx.batch_id === po.po_id) ||
          (tx.note && (tx.note.includes(`[採購單: ${po.po_id}]`) || tx.note.includes(`採購單號: ${po.po_id}`) || tx.note.includes(po.po_id)))
        );
        if (matchedTxs.length === 0) return po;

        const nextItems = (po.items || []).map(it => ({ ...it }));
        let anySubtracted = false;

        for (const tx of matchedTxs) {
          let remainingToSubtract = Math.abs(Number(tx.quantity) || 0);
          for (let i = 0; i < nextItems.length && remainingToSubtract > 0; i++) {
            const it = nextItems[i];
            const matchPid = it.product_id === tx.product_id ||
              (Boolean(tx.product_name) && Boolean(it.name || it.product_name) && (tx.product_name || '').trim() === (it.name || it.product_name || '').trim());
            const matchSpec = isSpecificationMatch(it.specification, tx.specification);
            if (matchPid && matchSpec) {
              const curRec = Number(it.received_quantity || 0);
              const sub = Math.min(curRec, remainingToSubtract);
              if (sub > 0) anySubtracted = true;
              remainingToSubtract -= sub;
              nextItems[i] = { ...it, received_quantity: Math.max(0, curRec - sub) };
            }
          }
          if (remainingToSubtract > 0) {
            for (let i = 0; i < nextItems.length && remainingToSubtract > 0; i++) {
              const it = nextItems[i];
              const matchPid = it.product_id === tx.product_id ||
                (Boolean(tx.product_name) && Boolean(it.name || it.product_name) && (tx.product_name || '').trim() === (it.name || it.product_name || '').trim());
              if (matchPid) {
                const curRec = Number(it.received_quantity || 0);
                const sub = Math.min(curRec, remainingToSubtract);
                if (sub > 0) anySubtracted = true;
                remainingToSubtract -= sub;
                nextItems[i] = { ...it, received_quantity: Math.max(0, curRec - sub) };
              }
            }
          }
        }

        if (!anySubtracted) return po;

        const totalOrd = nextItems.reduce((s, it) => s + Number(it.ordered_quantity || 0), 0);
        const totalRec = nextItems.reduce((s, it) => s + Number(it.received_quantity || 0), 0);
        let nextStatus = po.status;
        if (po.status !== 'cancelled') {
          if (totalRec <= 0) nextStatus = 'pending';
          else if (totalRec < totalOrd) nextStatus = 'partial';
          else nextStatus = 'completed';
        }

        const updatedPo: PurchaseOrder = {
          ...po,
          items: nextItems,
          status: nextStatus,
          updated_at: new Date().toISOString()
        };
        posToSync.push(updatedPo);
        return updatedPo;
      });

      if (posToSync.length > 0) {
        for (const uPo of posToSync) {
          recentlyEditedPOs.set(uPo.po_id, { po: uPo, expiresAt: Date.now() + PO_LOCAL_EDIT_PROTECTION_MS });
          await dbPurchaseOrders.setItem(uPo.po_id, uPo);
        }
        set({ purchaseOrders: nextPOs });
      }
    }

    get().showToast(
      posToSync.length > 0
        ? `✅ 已刪除整批交易紀錄、還原庫存並連動重算 ${posToSync.length} 筆採購單！`
        : '✅ 已成功刪除整批交易紀錄，並已還原對應庫存！'
    );

    if (get().gasApiUrl) {
      let txCloudOk = false;
      let stkCloudOk = false;
      try {
        txCloudOk = await get().overwriteCloudTransactions();
      } catch (e) {
        console.warn('overwriteCloudTransactions error:', e);
      }
      try {
        stkCloudOk = await get().overwriteCloudStock();
      } catch (e) {
        console.warn('overwriteCloudStock error:', e);
      }

      const retryItemsToAdd: SyncItem[] = [];
      const curQ = get().syncQueue;
      if (!txCloudOk && !curQ.some(q => q.action === 'overwriteTransactions')) {
        retryItemsToAdd.push({
          id: `RETRY_OV_TX_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          action: 'overwriteTransactions',
          payload: {},
          timestamp: new Date().toISOString()
        });
      }
      if (!stkCloudOk && !curQ.some(q => q.action === 'overwriteStock')) {
        retryItemsToAdd.push({
          id: `RETRY_OV_STK_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          action: 'overwriteStock',
          payload: {},
          timestamp: new Date().toISOString()
        });
      }
      for (const rItem of retryItemsToAdd) {
        await dbSyncQueue.setItem(rItem.id, rItem);
      }
      if (retryItemsToAdd.length > 0) {
        set(state => ({ syncQueue: [...state.syncQueue, ...retryItemsToAdd] }));
        get().showToast('⚠️ 雲端帳本或庫存寫回失敗，已排入重試佇列');
      }

      for (const uPo of posToSync) {
        await get().enqueueAction('editPurchaseOrder', uPo);
      }
    }
  },

  editTransaction: async (targetId: string, updatedFields: Partial<Transaction>) => {
    const { stock, transactions, products } = get();
    const oldTx = transactions.find(t => t.id === targetId) || transactions.find(t => t.transaction_id === targetId);
    if (!oldTx) return;

    const dominantSep = getDominantDateSeparator(transactions);
    const cleanedFields = { ...updatedFields };
    if (cleanedFields.date) {
      cleanedFields.date = formatConsistentTxDate(cleanedFields.date, dominantSep);
    }

    const newTx = { ...oldTx, ...cleanedFields } as Transaction;

    // Keep delta, final_quantity and note consistent when editing an adjust transaction
    if (isAdjustType(newTx.type)) {
      const oldAdj = formatAdjustQuantity(oldTx);
      const baseStockQty = oldAdj.finalQty - oldAdj.delta;
      const newFinalQty = Math.max(0, Number(newTx.quantity) || 0);
      const newDelta = newFinalQty - baseStockQty;
      const deltaStr = newDelta >= 0 ? `+${newDelta}` : `${newDelta}`;
      const strippedNote = String(newTx.note || '').replace(/^\[[+-]?\d+\s*=\s*\d+\]\s*/, '').trim();
      newTx.quantity = newFinalQty;
      newTx.delta = newDelta;
      newTx.final_quantity = newFinalQty;
      newTx.note = `[${deltaStr}=${newFinalQty}] ${strippedNote || '盤點校正'}`.trim();
    }

    // We first revert the oldTx stock effect, then apply the newTx stock effect
    let updatedStock = await revertTransactionStockEffect(stock, oldTx, products);
    updatedStock = await applyTransactionStockEffect(updatedStock, newTx, products);

    const updatedTx = transactions
      .map(t => (t.id ? t.id === oldTx.id : (t === oldTx || t.transaction_id === targetId)) ? newTx : t)
      .sort((a, b) => getTxTimestamp(b.date) - getTxTimestamp(a.date));
    await dbTransactions.setItem(newTx.id || newTx.transaction_id, newTx);

    set({ stock: updatedStock, transactions: updatedTx });
    get().showToast('✅ 紀錄已成功更新，並已對應調整本地庫存！');

    // Sync to cloud spreadsheet if configured, queueing retry on failure
    if (get().gasApiUrl) {
      let txCloudOk = false;
      let stkCloudOk = false;
      try {
        txCloudOk = await get().overwriteCloudTransactions();
      } catch (e) {
        console.warn('overwriteCloudTransactions error:', e);
      }
      try {
        stkCloudOk = await get().overwriteCloudStock();
      } catch (e) {
        console.warn('overwriteCloudStock error:', e);
      }

      const retryItemsToAdd: SyncItem[] = [];
      const curQ = get().syncQueue;
      if (!txCloudOk && !curQ.some(q => q.action === 'overwriteTransactions')) {
        retryItemsToAdd.push({
          id: `RETRY_OV_TX_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          action: 'overwriteTransactions',
          payload: {},
          timestamp: new Date().toISOString()
        });
      }
      if (!stkCloudOk && !curQ.some(q => q.action === 'overwriteStock')) {
        retryItemsToAdd.push({
          id: `RETRY_OV_STK_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          action: 'overwriteStock',
          payload: {},
          timestamp: new Date().toISOString()
        });
      }
      for (const rItem of retryItemsToAdd) {
        await dbSyncQueue.setItem(rItem.id, rItem);
      }
      if (retryItemsToAdd.length > 0) {
        set(state => ({ syncQueue: [...state.syncQueue, ...retryItemsToAdd] }));
        get().showToast('⚠️ 雲端帳本或庫存寫回失敗，已排入重試佇列');
      }
    }
  },

  fetchPurchaseOrders: async () => {
    const { gasApiUrl, showToast, purchaseOrders, transactions, syncQueue } = get();
    if (!gasApiUrl || !gasApiUrl.trim() || !gasApiUrl.trim().startsWith('http')) {
      showToast("ℹ️ 尚未設定 Google Apps Script 網址，目前使用本機離線資料");
      return;
    }
    set({ isLoading: true });
    try {
      const res = await gasFetch(buildGasActionUrl(gasApiUrl, 'getPurchaseOrders'));
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) {
          const mergedPOs = mergeAndProtectPurchaseOrders(data, purchaseOrders, syncQueue);
          const reconciledPOs = reconcilePurchaseOrdersWithTransactions(mergedPOs, transactions || []);
          await dbPurchaseOrders.clear();
          for (const po of reconciledPOs) {
            if (po && po.po_id) {
              await dbPurchaseOrders.setItem(po.po_id, po);
            }
          }
          set({ purchaseOrders: reconciledPOs });
          showToast(`✨ 成功同步 ${reconciledPOs.length} 筆採購訂貨單！`);
        }
      } else {
        throw new Error(`雲端回應狀態碼: ${res.status}`);
      }
    } catch (e: any) {
      console.warn("fetchPurchaseOrders network notice:", e.message || e);
      showToast(`⚠️ 連線至試算表失敗，已載入本機離線採購紀錄`);
    } finally {
      set({ isLoading: false });
    }
  },

  addPurchaseOrder: async (poData) => {
    const now = new Date().toISOString();
    const invNum = (poData.invoice_number || '').trim();
    let note = poData.note || '';
    if (invNum && !note.includes(`[單據: ${invNum}]`) && !note.includes(`[發票: ${invNum}]`)) {
      const cleanNote = stripInvoiceTagFromNote(note);
      note = cleanNote ? `[單據: ${invNum}] ${cleanNote}` : `[單據: ${invNum}]`;
    }

    const po: PurchaseOrder = {
      ...poData,
      po_id: poData.po_id || `PO_${format(new Date(), 'yyyyMMdd')}_${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
      invoice_number: invNum,
      note,
      created_at: now,
      updated_at: now
    };
    recentlyEditedPOs.set(po.po_id, { po, expiresAt: Date.now() + PO_LOCAL_EDIT_PROTECTION_MS });
    await dbPurchaseOrders.setItem(po.po_id, po);
    set((state) => ({ purchaseOrders: [po, ...state.purchaseOrders] }));
    await get().enqueueAction('addPurchaseOrder', po);
    get().showToast(`✅ 採購訂單 ${po.po_id} 建立成功！`);
  },

  updatePurchaseOrder: async (poId, updated, options) => {
    const currentPOs = get().purchaseOrders;
    const target = currentPOs.find(p => p.po_id === poId);
    if (!target) return;

    const nowIso = new Date().toISOString();
    const invNum = updated.invoice_number !== undefined ? (updated.invoice_number || '').trim() : (target.invoice_number || '').trim();
    let note = updated.note !== undefined ? String(updated.note || '') : String(target.note || '');

    if (invNum) {
      if (!note.includes(`[單據: ${invNum}]`) && !note.includes(`[發票: ${invNum}]`)) {
        const cleanNote = stripInvoiceTagFromNote(note);
        note = cleanNote ? `[單據: ${invNum}] ${cleanNote}` : `[單據: ${invNum}]`;
      }
    } else if (updated.invoice_number !== undefined) {
      // User explicitly cleared invoice_number: remove stale [單據: ...] tags so it doesn't resurrect
      note = stripInvoiceTagFromNote(note);
    }

    const rawItems = updated.items !== undefined ? updated.items : target.items;
    const oldNoteClean = String(target.note || '').trim();
    const newNoteClean = note.trim();
    const cleanedItems = (rawItems || []).map(it => {
      const rawItemNote = String(it.note || '').trim();
      const isStaleItemNote =
        !rawItemNote ||
        rawItemNote === oldNoteClean ||
        rawItemNote === newNoteClean ||
        /^\[(?:單據|發票|單據號|發票號)[:：]\s*[^\]]+\]$/.test(rawItemNote);
      return {
        ...it,
        note: isStaleItemNote ? '' : rawItemNote
      };
    });

    const isManualEdit = !options?.isAutoStockIn;
    const merged: PurchaseOrder = {
      ...target,
      ...updated,
      invoice_number: invNum,
      note,
      items: cleanedItems,
      updated_at: nowIso,
      ...(isManualEdit
        ? { manual_edited_at: nowIso, manual_override: true }
        : {
            manual_edited_at: options?.keepManualOverride ? (target.manual_edited_at || nowIso) : '',
            manual_override: options?.keepManualOverride ? true : false
          })
    };

    recentlyDeletedPOIds.delete(poId);
    recentlyEditedPOs.set(poId, { po: merged, expiresAt: Date.now() + PO_LOCAL_EDIT_PROTECTION_MS });

    await dbPurchaseOrders.setItem(poId, merged);
    set((state) => ({
      purchaseOrders: state.purchaseOrders.map(p => p.po_id === poId ? merged : p)
    }));
    await get().enqueueAction('editPurchaseOrder', merged);

    // If invoice_number was provided or modified, retroactively sync to linked transactions (Option A)
    // Only perform overwrite when explicitly modified by user in PO view, not during automated stock-in
    if (!options?.skipOverwriteTransactions && updated.invoice_number !== undefined && updated.invoice_number !== target.invoice_number) {
      const currentTx = get().transactions;
      let txUpdatedCount = 0;

      const newTxList = currentTx.map(t => {
        const isLinkedToPO = 
          t.po_id === poId ||
          (t.transaction_id && t.transaction_id === poId) ||
          (t.transaction_id && t.transaction_id.startsWith(poId)) ||
          (t.batch_id && t.batch_id === poId) ||
          (t.note && (t.note.includes(`[採購單: ${poId}]`) || t.note.includes(`採購單號: ${poId}`) || t.note.includes(poId)));

        if (!isLinkedToPO) return t;

        // Clean existing invoice note tags if any
        let cleanNote = (t.note || '').replace(/\[(?:單據|發票|單據號|發票號)[:：]\s*[^\]]+\]/g, '').replace(/單據號[:：]\s*[^\s/]+/g, '').trim();
        if (cleanNote.startsWith('/')) cleanNote = cleanNote.replace(/^\/\s*/, '').trim();

        let updatedNote = cleanNote;
        if (invNum) {
          updatedNote = cleanNote ? `[單據: ${invNum}] ${cleanNote}` : `[單據: ${invNum}]`;
        }

        const modifiedTx: Transaction = {
          ...t,
          po_id: poId,
          ...(invNum ? { invoice_number: invNum } : {}),
          note: updatedNote
        };

        // Persist to indexedDB
        dbTransactions.setItem(modifiedTx.id || modifiedTx.transaction_id, modifiedTx);
        txUpdatedCount++;
        return modifiedTx;
      });

      if (txUpdatedCount > 0) {
        set({ transactions: newTxList });
        if (get().gasApiUrl) {
          get().overwriteCloudTransactions();
        }
      }
    }
  },

  overwriteCloudPurchaseOrders: async () => {
    const { gasApiUrl, purchaseOrders, products, uploadInvoiceImage } = get();
    if (!gasApiUrl) return false;
    set({ isLoading: true, error: null });
    try {
      // Auto-upgrade any pending inline base64 images to Google Drive URLs before writing to Sheets
      let workingPOs = [...purchaseOrders];
      let localUpgraded = false;
      for (let idx = 0; idx < workingPOs.length; idx++) {
        const po = workingPOs[idx];
        if (!po?.invoice_image_url || !po.invoice_image_url.includes('data:image')) continue;
        const lines = po.invoice_image_url.split('\n').map(u => u.trim()).filter(Boolean);
        let changed = false;
        const nextLines: string[] = [];
        for (let li = 0; li < lines.length; li++) {
          const line = lines[li];
          if (line.startsWith('data:image')) {
            const up = await uploadInvoiceImage(line, `PO_${po.po_id}_Recover_${Date.now()}_${li + 1}.jpg`);
            if (up.success && up.url && !up.url.startsWith('data:image')) {
              nextLines.push(up.url);
              changed = true;
            } else {
              nextLines.push(line);
            }
          } else {
            nextLines.push(line);
          }
        }
        if (changed) {
          const updatedPO = { ...po, invoice_image_url: nextLines.join('\n') };
          workingPOs[idx] = updatedPO;
          await dbPurchaseOrders.setItem(po.po_id, updatedPO);
          localUpgraded = true;
        }
      }
      if (localUpgraded) {
        set({ purchaseOrders: workingPOs });
      }

      let strippedTotal = 0;
      const sanitized = workingPOs.map(po => {
        const { strippedOversizedCount } = sanitizeCellImageUrlsForCloud(po.invoice_image_url);
        strippedTotal += strippedOversizedCount;
        return sanitizeSinglePOForCloud(po, products);
      });

      const validation = validateGasApiUrl(gasApiUrl);
      if (!validation.valid) {
        throw new Error(validation.error || 'Apps Script 網址無效');
      }

      const res = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'overwritePurchaseOrders'), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(sanitized)
      });
      if (res.ok) {
        const resText = await res.text();
        const { parsed: d, isHtml } = parseGasJsonText(resText);
        if (!isHtml && d && d.success === true) {
          set({ cloudSyncWarning: null });
          if (strippedTotal > 0) {
            get().showToast(`✅ 已同步 ${workingPOs.length} 筆採購單！（另有 ${strippedTotal} 張離線大圖超過儲存格限制僅保留於本機，請視需求補傳）`);
          } else {
            get().showToast(`✅ 採購訂單工作表已同步更新！共覆載了 ${workingPOs.length} 筆採購單。`);
          }
          return true;
        }
        throw new Error(isHtml ? '伺服器回傳網頁非 JSON（請確認部署權限）' : (d?.error || '伺服器未回傳成功確認'));
      }
      throw new Error(`伺服器回應異常 (HTTP ${res.status})，請確認 Web App 已更新為最新代碼！`);
    } catch (e: any) {
      set({ error: `強行修復採購單表失敗: ${e.message}` });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  overwriteCloudProducts: async () => {
    const { gasApiUrl, products } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      if (validation.error) set({ error: validation.error });
      return false;
    }
    set({ isLoading: true, error: null });
    try {
      const sanitized = sanitizeProductsForCloud(products);
      const res = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'overwriteProducts'), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(sanitized)
      });
      if (res.ok) {
        const resText = await res.text();
        const { parsed: d, isHtml } = parseGasJsonText(resText);
        if (!isHtml && d && d.success === true) {
          get().showToast(`✅ 商品資料庫工作表已同步修復！共覆載了 ${sanitized.length} 筆商品。`);
          return true;
        }
        throw new Error(isHtml ? '伺服器回傳網頁非 JSON（請確認部署權限）' : (d?.error || '伺服器未回傳成功確認，請確認 Web App 已更新為 v2.6 最新代碼！'));
      }
      throw new Error(`伺服器回應異常 (HTTP ${res.status})，請確認 Web App 已更新為最新代碼！`);
    } catch (e: any) {
      set({ error: `強行修復商品表失敗: ${e.message}` });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  overwriteCloudVendors: async () => {
    const { gasApiUrl, vendors } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      if (validation.error) set({ error: validation.error });
      return false;
    }
    set({ isLoading: true, error: null });
    try {
      const sanitized = sanitizeVendorsForCloud(vendors);
      const res = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'overwriteVendors'), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(sanitized)
      });
      if (res.ok) {
        const resText = await res.text();
        const { parsed: d, isHtml } = parseGasJsonText(resText);
        if (!isHtml && d && d.success === true) {
          get().showToast(`✅ 供應商名錄工作表已同步修復！共覆載了 ${sanitized.length} 家廠商。`);
          return true;
        }
        throw new Error(isHtml ? '伺服器回傳網頁非 JSON（請確認部署權限）' : (d?.error || '伺服器未回傳成功確認，請確認 Web App 已更新為 v2.6 最新代碼！'));
      }
      throw new Error(`伺服器回應異常 (HTTP ${res.status})，請確認 Web App 已更新為最新代碼！`);
    } catch (e: any) {
      set({ error: `強行修復廠商表失敗: ${e.message}` });
      return false;
    } finally {
      set({ isLoading: false });
    }
  },

  exportFullBackup: () => {
    const {
      products,
      stock,
      vendors,
      transactions,
      purchaseOrders,
      onlineOrders,
      operator,
      lowStockAlertEnabled,
      expiryThreshold,
      vendorFreeShippingThresholds
    } = get();
    return {
      app: 'StockApp',
      schemaVersion: 1,
      exportedAt: new Date().toISOString(),
      operator,
      settings: {
        lowStockAlertEnabled,
        expiryThreshold,
        vendorFreeShippingThresholds: { ...vendorFreeShippingThresholds }
      },
      data: {
        products: products.map(p => ({ ...p })),
        stock: stock.map(s => ({ ...s })),
        vendors: vendors.map(v => ({ ...v })),
        transactions: transactions.map(t => ({ ...t })),
        purchaseOrders: purchaseOrders.map(po => ({ ...po, items: (po.items || []).map(it => ({ ...it })) })),
        onlineOrders: onlineOrders.map(o => ({ ...o }))
      }
    };
  },

  importFullBackup: async (rawData) => {
    const validation = validateFullBackupPayload(rawData);
    if (!validation.valid || !validation.backup) {
      return {
        success: false,
        counts: {},
        photoCount: 0,
        error: validation.error || '備份檔驗證失敗'
      };
    }

    const { backup } = validation;
    set({ isLoading: true, error: null });
    try {
      // Clear local protection windows so restored POs show immediately
      recentlyEditedPOs.clear();
      recentlyDeletedPOIds.clear();

      const nextProducts: Product[] = backup.data.products.filter(p => p && p.product_id).map(p => ({ ...p }));
      const nextStock: Stock[] = backup.data.stock.filter(s => s && (s.stock_id || s.product_id) && Number(s.quantity) !== 0).map(s => ({ ...s }));
      const nextVendors: Vendor[] = backup.data.vendors.filter(v => v && (v.vendor_id || v.vendor_name || v.name)).map(v => ({ ...v }));
      const nextTransactions: Transaction[] = backup.data.transactions.filter(Boolean).map(t => ({
        ...t,
        id: String(t.id || t.transaction_id || `TX_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`),
        transaction_id: String(t.transaction_id || t.id || `TX_${Date.now()}`),
        invoice_image_url: t.invoice_image_url ? String(t.invoice_image_url) : ''
      })).sort((a, b) => getTxTimestamp(b.date) - getTxTimestamp(a.date));

      const nextPOs: PurchaseOrder[] = backup.data.purchaseOrders.filter(po => po && po.po_id).map(po => ({
        ...po,
        invoice_image_url: po.invoice_image_url ? String(po.invoice_image_url) : '',
        items: Array.isArray(po.items) ? po.items.map(it => ({ ...it })) : []
      }));

      const nextOnlineOrders: OnlineOrder[] = backup.data.onlineOrders.filter(Boolean).map(o => ({ ...o }));

      const { vendors: mergedRestoredVendors, thresholdsMap: restoredThresholds } = mergeVendorsWithThresholds(
        nextVendors,
        backup.settings.vendorFreeShippingThresholds || {}
      );

      await Promise.all([
        dbProducts.clear(),
        dbStock.clear(),
        dbVendors.clear(),
        dbTransactions.clear(),
        dbPurchaseOrders.clear(),
        dbOnlineOrders.clear()
      ]);

      for (const p of nextProducts) await dbProducts.setItem(p.product_id, p);
      for (const s of nextStock) {
        const sid = s.stock_id || `STK_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        await dbStock.setItem(sid, { ...s, stock_id: sid });
      }
      for (const v of mergedRestoredVendors) await dbVendors.setItem(v.vendor_id, v);

      const batchSize = 150;
      for (let i = 0; i < nextTransactions.length; i += batchSize) {
        const chunk = nextTransactions.slice(i, i + batchSize);
        await Promise.all(chunk.map(t => dbTransactions.setItem(t.id, t)));
      }
      for (const po of nextPOs) await dbPurchaseOrders.setItem(po.po_id, po);
      for (let i = 0; i < nextOnlineOrders.length; i++) {
        const o = nextOnlineOrders[i];
        await dbOnlineOrders.setItem(`${o.order_id}_${o.product_id || 'unlinked'}_${i}`, o);
      }

      await dbSettings.setItem('lowStockAlertEnabled', backup.settings.lowStockAlertEnabled);
      await dbSettings.setItem('expiryThreshold', backup.settings.expiryThreshold);
      await dbSettings.setItem('vendorFreeShippingThresholds', restoredThresholds);

      set({
        products: nextProducts,
        stock: nextStock,
        vendors: mergedRestoredVendors,
        transactions: nextTransactions,
        purchaseOrders: nextPOs,
        onlineOrders: nextOnlineOrders,
        lowStockAlertEnabled: backup.settings.lowStockAlertEnabled,
        expiryThreshold: backup.settings.expiryThreshold,
        vendorFreeShippingThresholds: restoredThresholds,
        cloudSyncWarning: null
      });

      const photoCount = countBackupPhotos(nextPOs, nextTransactions);
      get().showToast(`✅ 全站 JSON 快照還原完成！（商品 ${nextProducts.length}、庫存 ${nextStock.length}、交易 ${nextTransactions.length}、採購單 ${nextPOs.length}、單據照片 ${photoCount} 張）`);
      return {
        success: true,
        counts: {
          products: nextProducts.length,
          stock: nextStock.length,
          vendors: nextVendors.length,
          transactions: nextTransactions.length,
          purchaseOrders: nextPOs.length,
          onlineOrders: nextOnlineOrders.length
        },
        photoCount
      };
    } catch (e: any) {
      set({ error: `還原 JSON 備份失敗: ${e.message}` });
      return {
        success: false,
        counts: {},
        photoCount: 0,
        error: e.message
      };
    } finally {
      set({ isLoading: false });
    }
  },

  deletePurchaseOrder: async (poId) => {
    await dbPurchaseOrders.removeItem(poId);
    set((state) => ({
      purchaseOrders: state.purchaseOrders.filter(p => p.po_id !== poId)
    }));
    await get().enqueueAction('deletePurchaseOrder', { po_id: poId });
    get().showToast('🗑️ 採購單已刪除');
  },

  uploadInvoiceImage: async (base64Data, fileName) => {
    const { gasApiUrl } = get();
    const validation = validateGasApiUrl(gasApiUrl);
    if (!validation.valid) {
      return { success: false, error: validation.error || '尚未設定 Google Apps Script 網址，無法上傳雲端硬碟' };
    }
    const cleanPayload = String(base64Data || '').trim();
    if (!cleanPayload) {
      return { success: false, error: '圖片資料為空，無法上傳' };
    }
    try {
      const res = await gasFetch(buildGasActionUrl(validation.normalizedUrl, 'uploadInvoiceImage'), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        timeoutMs: 45000,
        body: JSON.stringify({
          imageBase64: cleanPayload,
          fileName: fileName || `Invoice_${Date.now()}.jpg`
        })
      });
      if (res.ok) {
        const resText = await res.text();
        const { parsed: data, isHtml } = parseGasJsonText(resText);
        if (isHtml) {
          return {
            success: false,
            error: 'Apps Script 回傳了網頁而非 JSON（請確認部署權限為「所有人」並已重新部署最新版腳本）'
          };
        }
        if (data && data.success && (data.url || data.viewUrl)) {
          return {
            success: true,
            url: data.url || data.viewUrl,
            viewUrl: data.viewUrl || data.url,
            fileId: data.fileId
          };
        }
        const rawErr = String(data?.error || '').trim();
        if (rawErr.includes('Unknown action')) {
          return {
            success: false,
            error: '目前部署的 Google Apps Script 尚未支援單據上傳（請至「後端代碼與文件」複製最新腳本並重新部署為新版本）'
          };
        }
        if (/DriveApp|Specified permissions|You do not have permission|權限/i.test(rawErr)) {
          return {
            success: false,
            error: 'Apps Script 尚未授權「Google 雲端硬碟 (Drive)」權限（請至 Apps Script 編輯器授權後重新部署為新版本）'
          };
        }
        if (/Unauthorized/i.test(rawErr)) {
          return {
            success: false,
            error: 'Apps Script API 存取保護金鑰驗證失敗，請確認「設定與同步」中的存取金鑰設定'
          };
        }
        return { success: false, error: rawErr || '雲端硬碟未回傳有效連結' };
      }
      return { success: false, error: `圖片上傳伺服器回應異常 (HTTP ${res.status})` };
    } catch (err: any) {
      console.warn("Upload image to drive failed:", err);
      const isTimeout = err?.name === 'AbortError';
      const msg = String(err?.message || '');
      const isNetworkBlocked = /Failed to fetch|NetworkError|Load failed/i.test(msg);
      return {
        success: false,
        error: isTimeout
          ? '單據圖片上傳逾時（請檢查網路連線，或減少單次上傳照片尺寸/張數後重試）'
          : isNetworkBlocked
            ? '無法連線至 Google Apps Script 圖片上傳端點（請確認網路連線、部署權限為「所有人」，或已更新部署最新版腳本）'
            : (msg || '網路異常，無法上傳單據圖片至 Google Drive')
      };
    }
  },

  batchStockInFromInvoice: async (params) => {
    const { items, po_id, invoice_number, invoice_image_url, is_close_remaining_po } = params;
    const validItems = (items || []).filter(item => Number(item.quantity) > 0);
    const nowStr = formatConsistentTxDate(new Date(), getDominantDateSeparator(get().transactions));
    const { products, purchaseOrders, enqueueAction, updatePurchaseOrder, showToast } = get();

    // Snapshot pre-stock-in PO resolved baseline BEFORE enqueueAction('batchStockIn') mutates transactions
    const targetPO = po_id ? purchaseOrders.find(p => p.po_id === po_id) : undefined;
    const preStockInResolvedItems = targetPO ? getResolvedPoItems(targetPO, get().transactions || []) : [];

    if (validItems.length === 0) {
      if (targetPO && is_close_remaining_po) {
        const mergedPhotoUrls = mergeImageUrlStrings(targetPO.invoice_image_url, invoice_image_url);
        await updatePurchaseOrder(targetPO.po_id, {
          status: 'completed',
          invoice_image_url: mergedPhotoUrls,
          ...(invoice_number ? { invoice_number } : {})
        }, { skipOverwriteTransactions: true, isAutoStockIn: true, keepManualOverride: true });
        showToast(`✅ 採購單 ${targetPO.po_id} 已結案（無新增入庫品項）`);
      } else {
        showToast('⚠️ 本次無大於 0 的進貨數量，已略過入庫！');
      }
      return;
    }

    // If linked to a PO, use PO ID as the transaction_id!
    // If not linked to a PO, generate unified TX_IN_... batch ID
    const batchTxId = po_id 
      ? po_id 
      : `TX_IN_${format(new Date(), 'yyyyMMdd_HHmmss')}_${Math.random().toString(36).substring(2, 6).toUpperCase()}`;

    // 1. Process all positive-quantity items into inventory via batchStockIn in one single operation
    const formattedBatchItems = validItems.map((item, i) => {
      const cleanPid = String(item.product_id || '').trim().toLowerCase();
      const p = products.find(prod => String(prod.product_id || '').trim().toLowerCase() === cleanPid);
      const resolvedName = (item.product_name || (item as any).name || p?.name || item.product_id || '').trim();
      const uniqueItemId = `TX_${Date.now()}_${i}_${Math.random().toString(36).substring(2, 7)}`;
      return {
        transaction_id: batchTxId, // PO ID or batch ID for spreadsheet
        id: uniqueItemId, // Unique record key for database & sync queue
        batch_id: batchTxId,
        batch_tx_id: batchTxId,
        po_id: po_id || (batchTxId.startsWith('PO_') ? batchTxId : ''),
        invoice_number: invoice_number || '',
        product_id: item.product_id,
        product_name: resolvedName,
        name: resolvedName,
        quantity: Number(item.quantity),
        location: item.location || '倉庫',
        floor: item.floor || '1F',
        area: item.area || 'A區',
        specification: item.specification || p?.specification || '',
        cost_price: Number(item.cost_price) || p?.cost_price || 0,
        vendor_id: item.vendor_id || p?.vendor_id || '',
        invoice_image_url: invoice_image_url || '',
        date: nowStr,
        note: invoice_number ? `單據號: ${invoice_number}${item.note ? ' / ' + item.note : ''}` : (item.note || '採購到貨入庫')
      };
    });

    await enqueueAction('batchStockIn', {
      batch_tx_id: batchTxId,
      po_id: po_id || '',
      invoice_number: invoice_number || '',
      invoice_image_url: invoice_image_url || '',
      date: nowStr,
      items: formattedBatchItems
    });

    // 2. If matched with a PO, update received quantities and status using pre-stock-in baseline
    if (targetPO) {
      // Track delivered quantities per po item index
      const deliveredByIndex = new Map<number, number>();
      const unassignedIncoming = [...validItems];

      // Pass 1: Exact product_id and exact specification match
      (targetPO.items || []).forEach((poItem, pIdx) => {
        const poSpec = (poItem.specification || '').trim().toLowerCase();
        for (let i = unassignedIncoming.length - 1; i >= 0; i--) {
          const inc = unassignedIncoming[i];
          const incSpec = (inc.specification || '').trim().toLowerCase();
          const matchPid = inc.product_id === poItem.product_id || 
            (Boolean(inc.product_name) && Boolean(poItem.name || poItem.product_name) && (inc.product_name || '').trim() === (poItem.name || poItem.product_name || '').trim());
          if (matchPid && poSpec === incSpec) {
            deliveredByIndex.set(pIdx, (deliveredByIndex.get(pIdx) || 0) + Number(inc.quantity || 0));
            unassignedIncoming.splice(i, 1);
          }
        }
      });

      // Pass 2: Inclusive specification match (e.g. poItem has "黑色、白色", incoming has "白色")
      (targetPO.items || []).forEach((poItem, pIdx) => {
        for (let i = unassignedIncoming.length - 1; i >= 0; i--) {
          const inc = unassignedIncoming[i];
          const matchPid = inc.product_id === poItem.product_id || 
            (Boolean(inc.product_name) && Boolean(poItem.name || poItem.product_name) && (inc.product_name || '').trim() === (poItem.name || poItem.product_name || '').trim());
          if (matchPid && isSpecificationMatch(poItem.specification, inc.specification)) {
            deliveredByIndex.set(pIdx, (deliveredByIndex.get(pIdx) || 0) + Number(inc.quantity || 0));
            unassignedIncoming.splice(i, 1);
          }
        }
      });

      // Pass 3: If only one item in PO matches product_id
      (targetPO.items || []).forEach((poItem, pIdx) => {
        const countWithSamePid = (targetPO.items || []).filter(it => 
          it.product_id === poItem.product_id || 
          (Boolean(it.name || it.product_name) && Boolean(poItem.name || poItem.product_name) && (it.name || it.product_name || '').trim() === (poItem.name || poItem.product_name || '').trim())
        ).length;
        if (countWithSamePid === 1) {
          for (let i = unassignedIncoming.length - 1; i >= 0; i--) {
            const inc = unassignedIncoming[i];
            const matchPid = inc.product_id === poItem.product_id || 
              (Boolean(inc.product_name) && Boolean(poItem.name || poItem.product_name) && (inc.product_name || '').trim() === (poItem.name || poItem.product_name || '').trim());
            if (matchPid) {
              deliveredByIndex.set(pIdx, (deliveredByIndex.get(pIdx) || 0) + Number(inc.quantity || 0));
              unassignedIncoming.splice(i, 1);
            }
          }
        }
      });

      let allFullyReceived = true;
      let anyReceived = false;

      const updatedItems = (targetPO.items || []).map((poItem, pIdx) => {
        const deliveredQty = deliveredByIndex.get(pIdx) || 0;
        const baseReceived = preStockInResolvedItems[pIdx]?.effective_received_quantity ?? (Number(poItem.received_quantity) || 0);
        const currentReceived = baseReceived + deliveredQty;
        
        if (currentReceived > 0) anyReceived = true;
        if (currentReceived < Number(poItem.ordered_quantity || 0)) allFullyReceived = false;

        return {
          ...poItem,
          received_quantity: currentReceived
        };
      });

      let newStatus: PurchaseOrder['status'] = targetPO.status;
      if (is_close_remaining_po || allFullyReceived) {
        newStatus = 'completed';
      } else if (anyReceived) {
        newStatus = 'partial';
      }

      await updatePurchaseOrder(targetPO.po_id, {
        status: newStatus,
        items: updatedItems,
        invoice_image_url: mergeImageUrlStrings(targetPO.invoice_image_url, invoice_image_url),
        ...(invoice_number ? { invoice_number } : {})
      }, {
        skipOverwriteTransactions: true,
        isAutoStockIn: true,
        keepManualOverride: Boolean(is_close_remaining_po && !allFullyReceived)
      });
    }

    showToast(`🎉 成功完成 ${validItems.length} 項商品進貨入庫！`);
  },

  completeAndStockInAllRemainingPO: async (poId: string) => {
    const { purchaseOrders, products, transactions, batchStockInFromInvoice, updatePurchaseOrder, showToast } = get();
    const po = purchaseOrders.find(p => p.po_id === poId);
    if (!po) {
      showToast('⚠️ 找不到指定的採購訂單');
      return;
    }

    const resolvedItems = getResolvedPoItems(po, transactions || []);
    const itemsToStockIn: any[] = [];
    resolvedItems.forEach(it => {
      const remaining = Math.max(0, Number(it.ordered_quantity || 0) - Number(it.effective_received_quantity || 0));
      // Only stock in items that have a positive remaining quantity!
      if (remaining > 0) {
        const cleanPid = String(it.product_id || '').trim().toLowerCase();
        const p = products.find(prod => String(prod.product_id || '').trim().toLowerCase() === cleanPid);
        const resolvedName = (
          it.name ||
          (it as any).product_name ||
          (it as any)['商品名稱'] ||
          (it as any)['品名'] ||
          p?.name ||
          it.product_id ||
          '未命名商品'
        ).trim();

        itemsToStockIn.push({
          product_id: it.product_id,
          product_name: resolvedName,
          name: resolvedName,
          specification: it.specification || p?.specification || '',
          quantity: remaining,
          cost_price: Number(it.cost_price !== undefined ? it.cost_price : (p?.cost_price || 0)),
          vendor_id: po.vendor_id || p?.vendor_id || '',
          location: '倉庫',
          floor: '1F',
          area: 'A區',
          note: `採購單剩餘品項結案入庫 (${po.po_id})`
        });
      }
    });

    if (itemsToStockIn.length === 0) {
      // All items were already fully received! Directly complete PO without adding duplicate inventory.
      await updatePurchaseOrder(po.po_id, { status: 'completed' }, { skipOverwriteTransactions: true, isAutoStockIn: true, keepManualOverride: false });
      showToast(`✅ 採購單 ${po.po_id} 所有品項先前已全數到貨，已直接標記為結案！`);
      return;
    }

    await batchStockInFromInvoice({
      items: itemsToStockIn,
      po_id: po.po_id,
      invoice_number: po.invoice_number || '',
      invoice_image_url: po.invoice_image_url || '',
      is_close_remaining_po: true
    });
  }
}));

export const isPurchaseOrderPendingOrPartial = (status?: string): boolean => {
  if (!status) return true;
  const s = String(status).trim().toLowerCase();
  return (
    s === 'pending' ||
    s === 'partial' ||
    s === '待到貨' ||
    s === '在途中' ||
    s === '在途' ||
    s === '部分到貨' ||
    s === '處理中' ||
    s === '已下單' ||
    s === '未到貨'
  );
};

export const getOnOrderStockQty = (purchaseOrders: PurchaseOrder[], productId: string, specification?: string, transactions?: Transaction[]): number => {
  let count = 0;
  if (!purchaseOrders || !productId) return 0;

  const pos = transactions ? reconcilePurchaseOrdersWithTransactions(purchaseOrders, transactions) : purchaseOrders;
  const cleanPid = String(productId || '').trim().toLowerCase();
  const cleanTargetSpec = (specification !== undefined && specification !== null) ? String(specification).trim() : undefined;

  pos.forEach(po => {
    if (isPurchaseOrderPendingOrPartial(po.status)) {
      const itemsList = Array.isArray(po.items) && po.items.length > 0 ? po.items : [(po as any)];
      const allMatchingItems = itemsList.filter(item => {
        const itemPid = String(item.product_id || '').trim().toLowerCase();
        const itemName = String(item.name || item.product_name || (item as any)['商品名稱'] || '').trim().toLowerCase();
        return (cleanPid && (itemPid === cleanPid || itemName === cleanPid));
      });

      allMatchingItems.forEach(item => {
        const itemSpec = String(item.specification || (item as any)['規格'] || '').trim();
        let matchSpec = false;

        if (cleanTargetSpec === undefined) {
          // Caller did not filter by a specific spec -> sum all active PO items for this product
          matchSpec = true;
        } else if (cleanTargetSpec === '__UNSPECIFIED__') {
          // Explicit bucket for blank / uncategorized spec items
          matchSpec = !itemSpec || GENERIC_SPEC_LABELS.has(itemSpec.toLowerCase());
        } else if (cleanTargetSpec === '') {
          // Target has blank spec
          matchSpec = !itemSpec || allMatchingItems.length === 1 || isSpecificationMatch(itemSpec, '');
        } else {
          // Target has a specific specification
          if (isSpecificationMatch(itemSpec, cleanTargetSpec)) {
            matchSpec = true;
          } else if (!itemSpec && allMatchingItems.length === 1) {
            matchSpec = true;
          }
        }

        if (matchSpec) {
          const ordered = Number(item.ordered_quantity ?? (item as any).order_quantity ?? (item as any).quantity ?? (item as any)['採購數量'] ?? (item as any)['訂購數量'] ?? 0);
          const received = Number(item.received_quantity ?? (item as any).delivered_quantity ?? (item as any)['已到貨數量'] ?? (item as any)['已收數量'] ?? 0);
          const remaining = Math.max(0, ordered - received);
          count += remaining;
        }
      });
    }
  });
  return count;
};

export interface OnOrderLookup {
  getQty: (productId: string, specification?: string) => number;
  getActivePoCount: (productId: string) => number;
}

/**
 * Builds a single-pass pre-indexed on-order lookup so list/table views
 * reconcile PurchaseOrders x Transactions ONCE instead of N * Specs times.
 */
export const createOnOrderLookup = (
  purchaseOrders: PurchaseOrder[],
  transactions?: Transaction[]
): OnOrderLookup => {
  if (!purchaseOrders || purchaseOrders.length === 0) {
    return { getQty: () => 0, getActivePoCount: () => 0 };
  }

  const pos = transactions
    ? reconcilePurchaseOrdersWithTransactions(purchaseOrders, transactions)
    : purchaseOrders;

  type IndexedBucket = {
    poIds: Set<string>;
    entries: Array<{ poId: string; itemSpec: string; remaining: number; isSoleItemInPo: boolean }>;
  };

  const bucketsByKey = new Map<string, IndexedBucket>();

  const pushBucket = (key: string, poId: string, itemSpec: string, remaining: number, isSoleItemInPo: boolean) => {
    if (!key) return;
    let bucket = bucketsByKey.get(key);
    if (!bucket) {
      bucket = { poIds: new Set<string>(), entries: [] };
      bucketsByKey.set(key, bucket);
    }
    if (remaining > 0) {
      bucket.poIds.add(poId);
      bucket.entries.push({ poId, itemSpec, remaining, isSoleItemInPo });
    }
  };

  pos.forEach(po => {
    if (!isPurchaseOrderPendingOrPartial(po.status)) return;
    const poId = String(po.po_id || '');
    const itemsList = Array.isArray(po.items) && po.items.length > 0 ? po.items : [(po as any)];

    const countByKey = new Map<string, number>();
    itemsList.forEach(item => {
      const itemPid = String(item.product_id || '').trim().toLowerCase();
      const itemName = String(item.name || item.product_name || (item as any)['商品名稱'] || '').trim().toLowerCase();
      if (itemPid) countByKey.set(itemPid, (countByKey.get(itemPid) || 0) + 1);
      if (itemName && itemName !== itemPid) countByKey.set(itemName, (countByKey.get(itemName) || 0) + 1);
    });

    itemsList.forEach(item => {
      const itemPid = String(item.product_id || '').trim().toLowerCase();
      const itemName = String(item.name || item.product_name || (item as any)['商品名稱'] || '').trim().toLowerCase();
      const itemSpec = String(item.specification || (item as any)['規格'] || '').trim();
      const ordered = Number(
        item.ordered_quantity ?? (item as any).order_quantity ?? (item as any).quantity ?? (item as any)['採購數量'] ?? (item as any)['訂購數量'] ?? 0
      );
      const received = Number(
        item.received_quantity ?? (item as any).delivered_quantity ?? (item as any)['已到貨數量'] ?? (item as any)['已收數量'] ?? 0
      );
      const remaining = Math.max(0, ordered - received);
      if (remaining <= 0) return;

      if (itemPid) {
        pushBucket(itemPid, poId, itemSpec, remaining, (countByKey.get(itemPid) || 0) === 1);
      }
      if (itemName && itemName !== itemPid) {
        pushBucket(itemName, poId, itemSpec, remaining, (countByKey.get(itemName) || 0) === 1);
      }
    });
  });

  const getQty = (productId: string, specification?: string): number => {
    const cleanPid = String(productId || '').trim().toLowerCase();
    if (!cleanPid) return 0;
    const bucket = bucketsByKey.get(cleanPid);
    if (!bucket || bucket.entries.length === 0) return 0;

    const cleanTargetSpec =
      specification !== undefined && specification !== null ? String(specification).trim() : undefined;

    let count = 0;
    for (const entry of bucket.entries) {
      let matchSpec = false;
      if (cleanTargetSpec === undefined) {
        matchSpec = true;
      } else if (cleanTargetSpec === '__UNSPECIFIED__') {
        matchSpec = !entry.itemSpec || GENERIC_SPEC_LABELS.has(entry.itemSpec.toLowerCase());
      } else if (cleanTargetSpec === '') {
        matchSpec = !entry.itemSpec || entry.isSoleItemInPo || isSpecificationMatch(entry.itemSpec, '');
      } else {
        if (isSpecificationMatch(entry.itemSpec, cleanTargetSpec)) {
          matchSpec = true;
        } else if (!entry.itemSpec && entry.isSoleItemInPo) {
          matchSpec = true;
        }
      }
      if (matchSpec) count += entry.remaining;
    }
    return count;
  };

  const getActivePoCount = (productId: string): number => {
    const cleanPid = String(productId || '').trim().toLowerCase();
    if (!cleanPid) return 0;
    return bucketsByKey.get(cleanPid)?.poIds.size || 0;
  };

  return { getQty, getActivePoCount };
};

