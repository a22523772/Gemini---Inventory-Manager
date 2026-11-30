import { format } from 'date-fns';
import { OnlineOrder, Product, PurchaseOrder, Stock, Transaction } from './db';
import {
  calculateOrderStatus,
  doesProductNameContainSpec,
  getOnOrderStockQty,
  getProductStatusInfo,
  isSpecificationMatch,
  normalizeDateToYMD,
  parseSpecifications,
  resolveStandardProductSpecification
} from '../store/useStore';

export type GroupedOnlineOrder = {
  order_id: string;
  platform: string;
  customer_name: string;
  shipping_deadline: string;
  order_status: string;
  raw_order_status: string;
  created_at: string;
  shipping_method: string;
  price: number;
  items: OnlineOrder[];
};

export type OrderPresetFormat = 'auto' | 'shopee' | 'momo' | 'standard';

export interface ExcelOrderColumnMapping {
  startRowIndex: number;
  orderIdCol: number;
  platformCol: number;
  customerCol: number;
  deadlineCol: number;
  shippingCol: number;
  statusCol: number;
  createdAtCol: number;
  skuCol: number;
  nameCol: number;
  specCol: number;
  qtyCol: number;
  priceCol: number;
  detailCol: number;
}

export interface DraftOrderItem {
  temp_id: string;
  product_id: string;
  product_name: string;
  specification: string;
  quantity: number;
  price: number;
  is_matched: boolean;
  matched_product?: Product;
}

export interface DraftOnlineOrder {
  temp_id: string;
  order_id: string;
  platform: string;
  customer_name: string;
  shipping_deadline: string;
  shipping_method: string;
  order_status: string;
  price: number;
  items: DraftOrderItem[];
  selected?: boolean;
}

export const COMMON_PLATFORMS = ['蝦皮購物', 'MOMO購物網', '露天拍賣', 'PChome', '官網自訂', 'LINE接單'];
export const COMMON_SHIPPING_METHODS = ['蝦皮店到店', '7-ELEVEN', '全家', '萊爾富', 'OK超商', '宅配通 / 黑貓', '面交自取'];

export const generateOrderTempId = () =>
  `TMP_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

export const generateAutoOrderId = (seq = 1) => {
  const datePart = format(new Date(), 'yyyyMMdd');
  const randPart = Math.random().toString(36).substring(2, 6).toUpperCase();
  return `ORD_${datePart}_${String(seq).padStart(2, '0')}${randPart}`;
};

export const cleanNumber = (val: any, fallback = 0): number => {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'number') return isNaN(val) ? fallback : val;
  let str = String(val).trim();
  str = str.replace(/[\uff10-\uff19]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
  str = str.replace(/[$,¥NTnt元件個箱組套包支把袋盒PCSkgKGpcs\s]/g, '');
  const num = parseFloat(str);
  return isNaN(num) ? fallback : num;
};

export const getOrderPrice = (order: any): number => {
  if (!order) return 0;
  const parseNum = (v: any) => {
    if (typeof v === 'number' && !isNaN(v)) return v;
    if (typeof v === 'string') {
      const cleaned = v.replace(/[^0-9.]/g, '');
      const parsed = parseFloat(cleaned);
      return !isNaN(parsed) ? parsed : 0;
    }
    return 0;
  };

  const directPrice =
    parseNum(order.price) ||
    parseNum(order.total_amount) ||
    parseNum(order.order_amount) ||
    parseNum(order.amount);
  if (directPrice > 0) return directPrice;

  if (Array.isArray(order.items) && order.items.length > 0) {
    const itemPrices = order.items
      .map((i: any) => parseNum(i?.price) || parseNum(i?.total_amount) || parseNum(i?.amount))
      .filter((p: number) => p > 0);
    if (itemPrices.length > 0) {
      if (itemPrices.every((p: number) => p === itemPrices[0]) && itemPrices.length > 1) {
        return itemPrices[0];
      }
      return itemPrices.reduce((sum: number, p: number) => sum + p, 0);
    }
  }
  return 0;
};

export const getStatusBadgeStyle = (statusText: string) => {
  if (!statusText) {
    return {
      text: '待出貨',
      color: 'text-emerald-300 border border-emerald-500/35 bg-emerald-500/15'
    };
  }
  if (statusText.includes('逾期')) {
    return {
      text: statusText.replace(/^⚠️\s*/, ''),
      color: 'text-rose-200 border border-rose-500/60 bg-rose-500/20 font-bold'
    };
  }
  if (statusText.includes('即將到期')) {
    return {
      text: statusText.replace(/^⏰\s*/, ''),
      color: 'text-amber-200 border border-amber-500/50 bg-amber-500/20 font-bold'
    };
  }
  if (statusText.includes('待出貨') || statusText === '正常') {
    return {
      text: statusText.replace(/^✅\s*/, ''),
      color: 'text-emerald-300 border border-emerald-500/35 bg-emerald-500/15'
    };
  }
  if (statusText.includes('已包裝')) {
    return {
      text: statusText.replace(/^📦\s*/, ''),
      color: 'text-indigo-200 border border-indigo-500/40 bg-indigo-500/20'
    };
  }
  if (statusText.includes('處理中')) {
    return {
      text: statusText.replace(/^⏳\s*/, ''),
      color: 'text-sky-200 border border-sky-500/40 bg-sky-500/15'
    };
  }
  if (statusText.includes('暫緩')) {
    return {
      text: statusText.replace(/^⏸️\s*/, ''),
      color: 'text-purple-200 border border-purple-500/40 bg-purple-500/20'
    };
  }
  return {
    text: statusText,
    color: 'text-slate-200 border border-white/15 bg-white/5'
  };
};

export const getItemInventoryStatus = (
  item: any,
  products: Product[],
  stock: Stock[],
  purchaseOrders: PurchaseOrder[],
  transactions: Transaction[]
) => {
  const itemPid = String(item.product_id || '').trim().toLowerCase();
  const itemName = String(item.product_name || '').trim().toLowerCase();
  const product = products.find(
    p =>
      (itemPid && String(p.product_id || '').trim().toLowerCase() === itemPid) ||
      (itemName && String(p.name || '').trim().toLowerCase() === itemName) ||
      (itemName && String(p.product_id || '').trim().toLowerCase() === itemName)
  );

  const matchedPid = product?.product_id || item.product_id || '';
  const itemSpec = item.specification ? String(item.specification).trim() : (product?.specification || '');

  const isExpired = (expiryStr?: string) => {
    if (!expiryStr) return false;
    const exp = new Date(expiryStr);
    if (isNaN(exp.getTime())) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return exp < today;
  };

  const productStockAll = stock.filter(s => {
    const sPid = String(s.product_id || '').trim().toLowerCase();
    const sName = String((s as any).name || '').trim().toLowerCase();
    return (
      (itemPid && sPid === itemPid) ||
      (matchedPid && sPid === matchedPid.toLowerCase()) ||
      (itemName && sName === itemName)
    );
  });

  const prodDisplayName = product?.name || itemName || '';
  const isMultiSpecProduct = parseSpecifications(product?.specification).length > 1;
  let productStock = productStockAll.filter(s => {
    if (itemSpec) {
      return isSpecificationMatch(s.specification, itemSpec, isMultiSpecProduct ? undefined : prodDisplayName);
    }
    return true;
  });

  if (productStock.length === 0 && itemSpec && productStockAll.length > 0 && !isMultiSpecProduct) {
    const unspecifiedStocks = productStockAll.filter(
      s => !s.specification || ['-', '無', '預設', '單一規格', '標準'].includes(String(s.specification).trim())
    );
    const nameHasSpec = prodDisplayName ? doesProductNameContainSpec(prodDisplayName, itemSpec) : false;
    const isSingleSpecProduct = unspecifiedStocks.length === productStockAll.length;
    if (unspecifiedStocks.length > 0 && (nameHasSpec || isSingleSpecProduct)) {
      productStock = unspecifiedStocks;
    }
  }

  const totalStock = productStock.reduce((acc, curr) => acc + curr.quantity, 0);
  const validStock = productStock.filter(s => !isExpired(s.expiry_date)).reduce((acc, curr) => acc + curr.quantity, 0);
  const expiredStock = totalStock - validStock;
  const onOrderQty = getOnOrderStockQty(purchaseOrders, matchedPid || itemPid || itemName, itemSpec, transactions);
  const reqQty = Number(item.quantity) || 1;
  const shortfall = Math.max(0, reqQty - totalStock);
  const isShortage = totalStock < reqQty || validStock < reqQty;
  const statusInfo = product
    ? getProductStatusInfo(product)
    : { isPaused: false, isDiscontinued: false, expectedDate: undefined };

  return {
    product,
    matchedPid,
    itemSpec,
    reqQty,
    totalStock,
    validStock,
    expiredStock,
    onOrderQty,
    shortfall,
    isShortage,
    statusInfo
  };
};

export const checkItemHealth = (
  item: any,
  products: Product[],
  stock: Stock[],
  purchaseOrders: PurchaseOrder[],
  transactions: Transaction[]
) => {
  const inv = getItemInventoryStatus(item, products, stock, purchaseOrders, transactions);
  if (!inv.product) return { ok: false, message: '系統找不到此商品的資料，請先新增商品。' };

  if (inv.statusInfo.isPaused) {
    if (inv.statusInfo.isDiscontinued) {
      return { ok: false, message: '出貨安全阻擋！此商品已被系統標註為「停產」，禁止出貨！' };
    }
    return {
      ok: false,
      message: `出貨安全阻擋！此商品目前為「暫時缺貨」狀態${
        inv.statusInfo.expectedDate ? ` (預計 ${inv.statusInfo.expectedDate} 到貨)` : ''
      }，禁止出貨！`
    };
  }

  const specLabel = inv.itemSpec ? ` [規格: ${inv.itemSpec}]` : '';
  if (inv.totalStock < inv.reqQty) {
    const poNote =
      inv.onOrderQty > 0 ? ` (在途採購有 ${inv.onOrderQty} 件未到貨)` : ' (目前無在途採購)';
    return {
      ok: false,
      message: `庫存量不足！需要 ${inv.reqQty}${specLabel}，但目前在席庫存僅剩 ${inv.totalStock} (短缺 ${inv.shortfall} 件)${poNote}。`
    };
  }

  if (inv.validStock < inv.reqQty) {
    return {
      ok: false,
      message: `出貨安全阻擋！雖有庫存 ${inv.totalStock}${specLabel}，但皆已過期！可用健康庫存僅剩 ${inv.validStock}。`
    };
  }

  return { ok: true, message: '正常' };
};

export const checkOrderHealth = (
  order: GroupedOnlineOrder,
  products: Product[],
  stock: Stock[],
  purchaseOrders: PurchaseOrder[],
  transactions: Transaction[]
) => {
  const errors: string[] = [];
  const totalOrderCost = order.items.reduce((sum: number, item: any) => {
    const p = products.find(prod => prod.product_id === item.product_id);
    const cp = p ? Number(p.cost_price) || 0 : 0;
    return sum + cp * (Number(item.quantity) || 1);
  }, 0);

  const price = getOrderPrice(order);
  if (price > 0 && totalOrderCost > price) {
    errors.push(
      `成本警示：訂單總進貨成本 ($${totalOrderCost.toLocaleString()}) 高於 訂單成交總價 ($${price.toLocaleString()})！`
    );
  }

  order.items.forEach((item: any) => {
    const itemHealth = checkItemHealth(item, products, stock, purchaseOrders, transactions);
    if (!itemHealth.ok) {
      errors.push(`${item.product_name}: ${itemHealth.message}`);
    }
  });

  return { ok: errors.length === 0, errors };
};

export const groupOnlineOrders = (onlineOrders: OnlineOrder[]): GroupedOnlineOrder[] => {
  const displayOrders = (onlineOrders || []).filter(
    o => o.status !== '已刪除' && o.order_status !== '已刪除'
  );
  const groupedMap: Record<string, GroupedOnlineOrder> = {};

  displayOrders.forEach(o => {
    const oid = o.order_id;
    if (!groupedMap[oid]) {
      const deadlineStr = o.shipping_deadline || o.status || '';
      const calcStatus = calculateOrderStatus(deadlineStr, o.order_status);
      groupedMap[oid] = {
        order_id: oid,
        platform: o.platform || '蝦皮購物',
        customer_name: o.customer_name || '顧客',
        shipping_deadline: deadlineStr,
        order_status: calcStatus,
        raw_order_status: o.order_status || '',
        created_at: o.created_at || '',
        shipping_method: o.shipping_method || '',
        price: Number(o.price) || 0,
        items: []
      };
    } else if (!groupedMap[oid].price && Number(o.price) > 0) {
      groupedMap[oid].price = Number(o.price);
    }
    groupedMap[oid].items.push(o);
  });

  return Object.values(groupedMap);
};

export const matchProductFromSystem = (
  rawName: string,
  rawSpec: string,
  rawSku: string,
  products: Product[]
): Product | undefined => {
  if (!products || products.length === 0) return undefined;
  const cleanSku = String(rawSku || '').trim();
  const cleanName = String(rawName || '').trim();
  const cleanSpec = String(rawSpec || '').trim();

  // 1. SKU / Product ID / Barcode exact match
  if (cleanSku) {
    const skuLower = cleanSku.toLowerCase();
    const p = products.find(
      prod =>
        String(prod.product_id || '').trim().toLowerCase() === skuLower ||
        (prod.barcode && String(prod.barcode).trim().toLowerCase() === skuLower)
    );
    if (p) return p;
  }

  if (!cleanName) return undefined;

  const cleanText = (s: string) =>
    s
      .replace(/【[^】]*】|\[[^\]]*\]|\([^\)]*\)|（[^）]*）/g, '')
      .replace(/[\s\-_、,，.。/／]/g, '')
      .toLowerCase();

  const targetLower = cleanName.toLowerCase();
  const targetClean = cleanText(cleanName);

  // 2. Exact name match
  let match = products.find(p => String(p.name || '').trim().toLowerCase() === targetLower);
  if (match) return match;

  // 3. Cleaned name match
  if (targetClean.length >= 2) {
    match = products.find(p => cleanText(p.name || '') === targetClean);
    if (match) return match;
  }

  // 4. Token & substring fuzzy match
  const candidates: Array<{ product: Product; score: number }> = [];
  for (const prod of products) {
    const pName = String(prod.name || '').trim();
    const pClean = cleanText(pName);
    if (!pClean) continue;
    let score = 0;

    if (pClean.includes(targetClean) && targetClean.length >= 3) {
      score += 50 + (targetClean.length / pClean.length) * 30;
    } else if (targetClean.includes(pClean) && pClean.length >= 3) {
      score += 40 + (pClean.length / targetClean.length) * 30;
    } else {
      const tokens = cleanName
        .replace(/【[^】]*】|\[[^\]]*\]|\([^\)]*\)|（[^）]*）/g, ' ')
        .split(/[\s,，、/]+/)
        .filter(t => t.length >= 2);
      if (tokens.length > 0) {
        let hit = 0;
        for (const t of tokens) {
          if (pName.toLowerCase().includes(t.toLowerCase())) hit++;
        }
        if (hit > 0) {
          score += (hit / tokens.length) * 45;
        }
      }
    }

    if (score > 0 && cleanSpec && prod.specification) {
      if (prod.specification.toLowerCase().includes(cleanSpec.toLowerCase())) {
        score += 15;
      }
    }

    if (score >= 30) {
      candidates.push({ product: prod, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.product;
};

// Parse single detail line into item info (name, spec, qty, optional sku)
const parseItemLineDetail = (rawLine: string) => {
  let line = rawLine
    .replace(/^\s*(?:\d+[\.\)、]|[-•·*]\s+)/, '')
    .trim();
  if (!line) return null;

  let qty = 1;
  const starQtyMatch = line.match(/[*xX×]\s*(\d+)(?:\s*[個件台支入組袋箱套把包盒雙本條塊份PCSpcs])?/i);
  if (starQtyMatch && starQtyMatch[1]) {
    qty = Math.max(1, parseInt(starQtyMatch[1], 10) || 1);
    line = line.replace(starQtyMatch[0], ' ').trim();
  } else {
    const endQtyMatch = line.match(/\s+(\d+)\s*[個件台支入組袋箱套把包盒雙本條塊份PCSpcs]$/i);
    if (endQtyMatch && endQtyMatch[1]) {
      qty = Math.max(1, parseInt(endQtyMatch[1], 10) || 1);
      line = line.slice(0, line.lastIndexOf(endQtyMatch[0])).trim();
    } else {
      const trailingNumMatch = line.match(/\s+(\d+)$/);
      if (trailingNumMatch && trailingNumMatch[1]) {
        const possibleQty = parseInt(trailingNumMatch[1], 10);
        if (possibleQty > 0 && possibleQty <= 999) {
          qty = possibleQty;
          line = line.slice(0, line.lastIndexOf(trailingNumMatch[0])).trim();
        }
      }
    }
  }

  let sku = '';
  const skuPrefixMatch = line.match(/^(?:\[?([A-Za-z]\d{3,}[A-Za-z0-9_-]*)\]?)\s+(.+)$/);
  if (skuPrefixMatch) {
    sku = skuPrefixMatch[1].trim();
    line = skuPrefixMatch[2].trim();
  }

  let spec = '';
  const bracketMatch = line.match(/【([^】]+)】|\[([^\]]+)\]|\(([^\)]+)\)|（([^）]+)）/);
  if (bracketMatch) {
    spec = (bracketMatch[1] || bracketMatch[2] || bracketMatch[3] || bracketMatch[4] || '').trim();
  }

  // Inline explicit spec token e.g. "規格:白色" or "規格：M"
  const explicitSpecMatch = line.match(/(?:規格|款式|顏色|尺寸)[:：]\s*([^\s,，;]+)/);
  if (!spec && explicitSpecMatch && explicitSpecMatch[1]) {
    spec = explicitSpecMatch[1].trim();
    line = line.replace(explicitSpecMatch[0], ' ').trim();
  }

  const cleanName = line.trim();
  if (!cleanName && !sku) return null;
  return { name: cleanName || sku, spec, qty, sku };
};

export const detectExcelPresetAndMapping = (
  rows: any[][],
  preset: OrderPresetFormat
): ExcelOrderColumnMapping => {
  const maxHeaderScan = Math.min(rows.length, 8);
  let headerRowIdx = 0;

  const ORDER_ID_KWS = ['訂單編號', 'orderid', 'order_id', '訂單id', '訂單號碼', '單號'];
  const NAME_KWS = ['商品名稱', '品名', '產品名稱', 'productname', 'product_name', '商品', '品項'];
  const DETAIL_KWS = ['出貨明細', '商品明細', '訂購明細', '訂單明細', '明細'];

  for (let r = 0; r < maxHeaderScan; r++) {
    const row = rows[r] || [];
    const joined = row.map(c => String(c || '').toLowerCase()).join('|');
    const hasOrderKw = ORDER_ID_KWS.some(k => joined.includes(k.toLowerCase()));
    const hasItemKw =
      NAME_KWS.some(k => joined.includes(k.toLowerCase())) ||
      DETAIL_KWS.some(k => joined.includes(k.toLowerCase()));
    if (hasOrderKw || hasItemKw) {
      headerRowIdx = r;
      break;
    }
  }

  const headers = (rows[headerRowIdx] || []).map(h => String(h || '').trim());

  const findCol = (keywords: string[]) => {
    // 1. Exact stripped match first
    for (const kw of keywords) {
      const cleanKw = kw.toLowerCase().replace(/[\s_\-():：]/g, '');
      const exactIdx = headers.findIndex(
        h => h.toLowerCase().replace(/[\s_\-():：]/g, '') === cleanKw
      );
      if (exactIdx !== -1) return exactIdx;
    }
    // 2. Partial match
    for (const kw of keywords) {
      const cleanKw = kw.toLowerCase().replace(/[\s_\-():：]/g, '');
      const idx = headers.findIndex(h => {
        const cleanH = h.toLowerCase().replace(/[\s_\-():：]/g, '');
        return cleanH && (cleanH.includes(cleanKw) || cleanKw.includes(cleanH));
      });
      if (idx !== -1) return idx;
    }
    return -1;
  };

  if (preset === 'shopee') {
    return {
      startRowIndex: headerRowIdx + 1,
      orderIdCol: findCol(['訂單編號', 'order_id', '單號']),
      platformCol: findCol(['來源平台', '平台', 'platform']),
      customerCol: findCol(['買家帳號', '收件者姓名', '收件人', '買家', '顧客']),
      deadlineCol: findCol(['最晚出貨時間', '預計出貨日', '最晚出貨期限', '出貨期限', '備貨時間']),
      shippingCol: findCol(['寄送方式', '物流方式', '配送方式', '超商名稱']),
      statusCol: findCol(['訂單狀態', 'status']),
      createdAtCol: findCol(['訂單成立日期', '下單時間', '下單日期', 'created_at']),
      skuCol: findCol(['商品選項貨號', '主商品貨號', '商品活動貨號', '商品貨號', 'sku', 'product_id', '貨號']),
      nameCol: findCol(['商品名稱', '品名', 'product_name']),
      specCol: findCol(['商品選項名稱', '規格', 'specification', '款式']),
      qtyCol: findCol(['數量', '購買數量', 'quantity', 'qty']),
      priceCol: findCol(['買家總支付金額', '訂單總金額', '買家支付金額', '商品活動價格', '商品原價', '金額', 'price']),
      detailCol: findCol(['出貨明細', '商品明細', '明細'])
    };
  }

  if (preset === 'momo') {
    return {
      startRowIndex: headerRowIdx + 1,
      orderIdCol: findCol(['訂單編號', '子訂單編號', 'order_id', '單號']),
      platformCol: findCol(['來源平台', '平台', 'platform']),
      customerCol: findCol(['收件人姓名', '收件人', '訂購人', '買家', '顧客']),
      deadlineCol: findCol(['應出貨日', '最晚出貨日', '出貨期限', '最晚出貨期限', '交貨日期']),
      shippingCol: findCol(['配送方式', '物流方式', '貨運公司', '物流']),
      statusCol: findCol(['訂單狀態', '配送狀態', '狀態']),
      createdAtCol: findCol(['轉單日期', '訂購日期', '下單時間', '下單日期']),
      skuCol: findCol(['廠商商品編號', '廠商貨號', '商品編號', '品號', '單品編號', 'sku', 'product_id']),
      nameCol: findCol(['商品名稱', '品名', 'product_name']),
      specCol: findCol(['單品規格', '規格', '顏色款式', '款式', 'specification']),
      qtyCol: findCol(['訂購數量', '數量', '件數', 'qty', 'quantity']),
      priceCol: findCol(['訂單金額', '實付金額', '商品總金額', '金額', '售價', 'price']),
      detailCol: findCol(['出貨明細', '商品明細', '明細'])
    };
  }

  return {
    startRowIndex: headerRowIdx + 1,
    orderIdCol: findCol(['訂單編號', 'order_id', '訂單id', '單號']),
    platformCol: findCol(['來源平台', '平台', 'platform']),
    customerCol: findCol(['買家帳號', '收件者姓名', '收件人姓名', '收件人', '買家', '顧客姓名', 'customer_name']),
    deadlineCol: findCol(['最晚出貨期限', '最晚出貨時間', '應出貨日', '預計出貨日', '出貨期限', 'shipping_deadline', 'deadline']),
    shippingCol: findCol(['物流方式', '寄送方式', '配送方式', 'shipping_method', '物流']),
    statusCol: findCol(['訂單狀態', 'order_status', '狀態']),
    createdAtCol: findCol(['下單時間', '訂單成立日期', '下單日期', '訂購日期', 'created_at']),
    skuCol: findCol(['商品編號', '主商品貨號', '商品選項貨號', '廠商商品編號', '商品貨號', '品號', '貨號', '條碼', 'product_id', 'sku', 'barcode']),
    nameCol: findCol(['商品名稱', '品名', '產品名稱', 'product_name', '名稱', 'name']),
    specCol: findCol(['規格', '商品選項名稱', '單品規格', '規格名稱', '款式', 'specification', 'spec']),
    qtyCol: findCol(['數量', '訂購數量', '購買數量', '件數', 'quantity', 'qty']),
    priceCol: findCol(['訂單金額', '買家總支付金額', '實付金額', '金額', '售價', '總金額', 'price', 'amount']),
    detailCol: findCol(['出貨明細', '商品明細', '訂購明細', '訂單明細', '明細'])
  };
};

export const buildDraftOrdersFromSheetRows = (
  rows: any[][],
  mapping: ExcelOrderColumnMapping,
  preset: OrderPresetFormat,
  defaults: { platform: string; deadline: string; shippingMethod: string },
  products: Product[],
  stock: Stock[]
): DraftOnlineOrder[] => {
  if (!rows || rows.length <= mapping.startRowIndex) return [];

  const defaultPlatform =
    preset === 'shopee' ? '蝦皮購物' : preset === 'momo' ? 'MOMO購物網' : defaults.platform || '蝦皮購物';

  const orderMap = new Map<string, DraftOnlineOrder>();
  let lastOrderId = '';

  const cell = (row: any[], idx: number) => (idx >= 0 && idx < row.length ? row[idx] : '');

  for (let r = mapping.startRowIndex; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every(c => c === undefined || c === null || String(c).trim() === '')) continue;

    let rawOrderId = String(cell(row, mapping.orderIdCol) || '').trim();
    if (!rawOrderId && lastOrderId) {
      rawOrderId = lastOrderId;
    }
    if (!rawOrderId) {
      rawOrderId = generateAutoOrderId(orderMap.size + 1);
    }
    lastOrderId = rawOrderId;

    const rawPlatform = String(cell(row, mapping.platformCol) || '').trim() || defaultPlatform;
    const rawCustomer = String(cell(row, mapping.customerCol) || '').trim() || '顧客';
    const rawDeadlineVal = cell(row, mapping.deadlineCol);
    const parsedDeadline = normalizeDateToYMD(rawDeadlineVal) || String(rawDeadlineVal || '').trim() || defaults.deadline || '';
    const rawShipping = String(cell(row, mapping.shippingCol) || '').trim() || defaults.shippingMethod || '';
    const rawStatus = String(cell(row, mapping.statusCol) || '').trim();
    const rawPrice = cleanNumber(cell(row, mapping.priceCol), 0);

    // Ensure order entry exists
    if (!orderMap.has(rawOrderId)) {
      orderMap.set(rawOrderId, {
        temp_id: generateOrderTempId(),
        order_id: rawOrderId,
        platform: rawPlatform,
        customer_name: rawCustomer,
        shipping_deadline: parsedDeadline,
        shipping_method: rawShipping,
        order_status: rawStatus,
        price: rawPrice,
        items: [],
        selected: true
      });
    } else {
      const existing = orderMap.get(rawOrderId)!;
      if (!existing.price && rawPrice > 0) existing.price = rawPrice;
      if (existing.customer_name === '顧客' && rawCustomer !== '顧客') existing.customer_name = rawCustomer;
      if (!existing.shipping_deadline && parsedDeadline) existing.shipping_deadline = parsedDeadline;
      if (!existing.shipping_method && rawShipping) existing.shipping_method = rawShipping;
    }

    const targetOrder = orderMap.get(rawOrderId)!;

    // Case A: Detail column contains multi-line product text
    const detailText = String(cell(row, mapping.detailCol) || '').trim();
    const directName = String(cell(row, mapping.nameCol) || '').trim();
    const directSku = String(cell(row, mapping.skuCol) || '').trim();
    const directSpec = String(cell(row, mapping.specCol) || '').trim();
    const directQty = Math.max(1, cleanNumber(cell(row, mapping.qtyCol), 1));

    if (detailText && !directName) {
      const lines = detailText.split(/\r?\n|;/).map(s => s.trim()).filter(Boolean);
      for (const ln of lines) {
        const parsed = parseItemLineDetail(ln);
        if (!parsed) continue;
        const matchedProd = matchProductFromSystem(parsed.name, parsed.spec, parsed.sku || directSku, products);
        const resolvedSpec = resolveStandardProductSpecification(
          parsed.spec || directSpec,
          matchedProd?.product_id || parsed.name,
          products,
          stock
        );
        targetOrder.items.push({
          temp_id: generateOrderTempId(),
          product_id: matchedProd?.product_id || parsed.sku || '',
          product_name: matchedProd?.name || parsed.name,
          specification: resolvedSpec || parsed.spec || '',
          quantity: parsed.qty,
          price: rawPrice,
          is_matched: Boolean(matchedProd),
          matched_product: matchedProd
        });
      }
    } else if (directName || directSku) {
      const matchedProd = matchProductFromSystem(directName, directSpec, directSku, products);
      const resolvedSpec = resolveStandardProductSpecification(
        directSpec,
        matchedProd?.product_id || directName,
        products,
        stock
      );
      targetOrder.items.push({
        temp_id: generateOrderTempId(),
        product_id: matchedProd?.product_id || directSku || '',
        product_name: matchedProd?.name || directName || directSku,
        specification: resolvedSpec || directSpec || '',
        quantity: directQty,
        price: rawPrice,
        is_matched: Boolean(matchedProd),
        matched_product: matchedProd
      });
    }
  }

  return Array.from(orderMap.values()).filter(o => o.items.length > 0);
};

export const parseOrderTextBlocks = (
  rawText: string,
  defaults: { platform: string; deadline: string; shippingMethod: string },
  products: Product[],
  stock: Stock[]
): DraftOnlineOrder[] => {
  const text = (rawText || '').trim();
  if (!text) return [];

  const lines = text.split(/\r?\n/);

  // Detect tab-delimited pasted table (2+ lines with tabs)
  const tabLines = lines.filter(l => l.trim() && l.includes('\t'));
  if (tabLines.length >= 2 && tabLines.length >= Math.floor(lines.filter(l => l.trim()).length * 0.6)) {
    const matrix = tabLines.map(l => l.split('\t').map(c => c.trim()));
    const firstRowJoined = matrix[0].join('|').toLowerCase();
    const looksLikeHeader = ['訂單', 'order', '品名', '商品', '數量', 'qty', '規格'].some(k =>
      firstRowJoined.includes(k)
    );
    if (looksLikeHeader) {
      const mapping = detectExcelPresetAndMapping(matrix, 'auto');
      return buildDraftOrdersFromSheetRows(matrix, mapping, 'auto', defaults, products, stock);
    }
  }

  // Split into order blocks by explicit separators (--- / ===) or repeated Order ID headers
  const blocks: string[][] = [];
  let currentBlock: string[] = [];

  const isOrderHeaderLine = (line: string) =>
    /^(?:訂單編號|訂單號|單號|order[_\s]?id)\s*[:：#]?/i.test(line) ||
    /^#\s*[A-Za-z0-9_-]{5,}/.test(line);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      if (currentBlock.length > 0 && currentBlock[currentBlock.length - 1] !== '') {
        currentBlock.push('');
      }
      continue;
    }

    if (/^[-=─━]{3,}$/.test(line)) {
      if (currentBlock.some(l => l !== '')) {
        blocks.push(currentBlock.filter(Boolean));
      }
      currentBlock = [];
      continue;
    }

    if (
      isOrderHeaderLine(line) &&
      currentBlock.some(l => isOrderHeaderLine(l) || (l !== '' && !/^(?:來源平台|平台|買家|收件人|物流|最晚出貨|出貨期限|金額|總金額|狀態)/.test(l)))
    ) {
      if (currentBlock.some(Boolean)) {
        blocks.push(currentBlock.filter(Boolean));
      }
      currentBlock = [line];
      continue;
    }

    currentBlock.push(line);
  }

  if (currentBlock.some(Boolean)) {
    blocks.push(currentBlock.filter(Boolean));
  }

  // If blank lines separate distinct blocks with metadata, split further cleanly
  const normalizedBlocks: string[][] = [];
  for (const blk of blocks) {
    if (blk.length > 0) normalizedBlocks.push(blk);
  }

  const parsedOrders: DraftOnlineOrder[] = [];

  normalizedBlocks.forEach((blkLines, blkIdx) => {
    let orderId = '';
    let platform = defaults.platform || '蝦皮購物';
    let customerName = '';
    let deadline = defaults.deadline || '';
    let shippingMethod = defaults.shippingMethod || '';
    let price = 0;
    const items: DraftOrderItem[] = [];

    for (const line of blkLines) {
      // Ignore decorative header lines
      if (/^(?:出貨明細|商品明細|訂購明細|訂單資訊|商品清單)\s*[:：]?$/i.test(line)) continue;

      // Order ID
      const oidMatch = line.match(/^(?:訂單編號|訂單號|單號|order[_\s]?id)\s*[:：]?\s*#?([A-Za-z0-9_-]+)/i);
      if (oidMatch && oidMatch[1]) {
        orderId = oidMatch[1].trim();
        continue;
      }
      const hashOidMatch = line.match(/^#\s*([A-Za-z0-9_-]{4,})$/);
      if (hashOidMatch && hashOidMatch[1] && !orderId) {
        orderId = hashOidMatch[1].trim();
        continue;
      }

      // Platform
      const platMatch = line.match(/^(?:來源平台|平台|通路|platform)\s*[:：]\s*(.+)$/i);
      if (platMatch && platMatch[1]) {
        const val = platMatch[1].trim();
        if (val.includes('蝦皮')) platform = '蝦皮購物';
        else if (val.toUpperCase().includes('MOMO')) platform = 'MOMO購物網';
        else platform = val;
        continue;
      }

      // Customer
      const custMatch = line.match(/^(?:買家帳號|買家姓名|買家|收件人|收件者|顧客姓名|顧客|姓名)\s*[:：]\s*(.+)$/i);
      if (custMatch && custMatch[1]) {
        customerName = custMatch[1].trim();
        continue;
      }

      // Deadline
      const dlMatch = line.match(/^(?:最晚出貨期限|最晚出貨日|最晚出貨|出貨期限|應出貨日|期限)\s*[:：]\s*(.+)$/i);
      if (dlMatch && dlMatch[1]) {
        deadline = normalizeDateToYMD(dlMatch[1].trim()) || dlMatch[1].trim();
        continue;
      }

      // Shipping method
      const shipMatch = line.match(/^(?:物流方式|寄送方式|配送方式|物流|取貨方式)\s*[:：]\s*(.+)$/i);
      if (shipMatch && shipMatch[1]) {
        shippingMethod = shipMatch[1].trim();
        continue;
      }

      // Total Amount / Price
      const priceMatch = line.match(/^(?:訂單總金額|訂單金額|總金額|實付金額|成交金額|金額|總計)\s*[:：]\s*(.+)$/i);
      if (priceMatch && priceMatch[1]) {
        price = cleanNumber(priceMatch[1], 0);
        continue;
      }

      // Inline order metadata snippet before items (e.g. "蝦皮購物 | 買家:王小明")
      if (/^(?:蝦皮|momo|露天|pchome)/i.test(line) && !line.includes('*') && line.length < 30) {
        if (line.includes('蝦皮')) platform = '蝦皮購物';
        else if (line.toUpperCase().includes('MOMO')) platform = 'MOMO購物網';
        continue;
      }

      // Otherwise parse as product line!
      const parsedItem = parseItemLineDetail(line);
      if (parsedItem) {
        const matchedProd = matchProductFromSystem(
          parsedItem.name,
          parsedItem.spec,
          parsedItem.sku,
          products
        );
        const resolvedSpec = resolveStandardProductSpecification(
          parsedItem.spec,
          matchedProd?.product_id || parsedItem.name,
          products,
          stock
        );
        items.push({
          temp_id: generateOrderTempId(),
          product_id: matchedProd?.product_id || parsedItem.sku || '',
          product_name: matchedProd?.name || parsedItem.name,
          specification: resolvedSpec || parsedItem.spec || '',
          quantity: parsedItem.qty,
          price: 0,
          is_matched: Boolean(matchedProd),
          matched_product: matchedProd
        });
      }
    }

    if (items.length > 0) {
      parsedOrders.push({
        temp_id: generateOrderTempId(),
        order_id: orderId || generateAutoOrderId(blkIdx + 1),
        platform,
        customer_name: customerName || '顧客',
        shipping_deadline: deadline,
        shipping_method: shippingMethod,
        order_status: '',
        price,
        items,
        selected: true
      });
    }
  });

  return parsedOrders;
};
