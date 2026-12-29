export interface PrintOrderItemEntry {
  serviceId?: string | null;
  serviceType: string;
  material?: string;
  printQuality?: string;
  widthFt: number;
  heightFt: number;
  qty: number;
  ratePerUnit: number;
  isAreaMode: boolean;
  designChargeRupees: number;
  extraChargeRupees: number;
  lineTotalRupees?: number;
  dimensions?: string;
  isCustomService?: boolean;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computePrintOrderItemArea(item: Pick<PrintOrderItemEntry, 'widthFt' | 'heightFt' | 'qty' | 'isAreaMode'>): number {
  if (!item.isAreaMode || item.widthFt <= 0 || item.heightFt <= 0) return 0;
  const q = item.qty > 0 ? item.qty : 1;
  return round2(item.widthFt * item.heightFt * q);
}

export function computePrintOrderItemTotal(item: PrintOrderItemEntry): number {
  const safeQty = item.qty > 0 ? item.qty : item.isAreaMode && item.widthFt > 0 && item.heightFt > 0 ? 1 : 0;
  const area = computePrintOrderItemArea({ ...item, qty: safeQty });
  const base = item.isAreaMode
    ? item.widthFt > 0 && item.heightFt > 0
      ? area * Math.max(0, item.ratePerUnit)
      : 0
    : safeQty * Math.max(0, item.ratePerUnit);
  const design = Math.max(0, Number(item.designChargeRupees || 0));
  const extra = Math.max(0, Number(item.extraChargeRupees || 0));
  return round2(base + design + extra);
}

export function formatPrintOrderItemDims(item: PrintOrderItemEntry): string {
  const q = item.qty > 0 ? item.qty : 1;
  if (item.isAreaMode) {
    if (item.widthFt > 0 && item.heightFt > 0) {
      const area = round2(item.widthFt * item.heightFt * q);
      return `${item.widthFt} × ${item.heightFt} ft (${area} sq.ft)`;
    }
    return item.dimensions?.trim() || '';
  }
  return item.dimensions?.trim() || `${q} unit${q === 1 ? '' : 's'}`;
}

export function summarizePrintOrderItems(items: PrintOrderItemEntry[]): {
  primaryServiceType: string;
  summaryDimensions: string;
  totalQty: number;
  totalAreaSqFt: number;
  totalAmountRupees: number;
} {
  const normalized = items.map((it) => {
    const lineTotal = typeof it.lineTotalRupees === 'number' && it.lineTotalRupees >= 0
      ? round2(it.lineTotalRupees)
      : computePrintOrderItemTotal(it);
    return { ...it, lineTotalRupees: lineTotal };
  });

  if (normalized.length === 0) {
    return {
      primaryServiceType: 'Flex Banner Printing',
      summaryDimensions: '',
      totalQty: 1,
      totalAreaSqFt: 0,
      totalAmountRupees: 0,
    };
  }

  const first = normalized[0];
  const totalQty = normalized.reduce((sum, it) => sum + Math.max(1, Number(it.qty || 1)), 0);
  const totalAreaSqFt = round2(normalized.reduce((sum, it) => sum + computePrintOrderItemArea(it), 0));
  const totalAmountRupees = round2(normalized.reduce((sum, it) => sum + Number(it.lineTotalRupees || 0), 0));

  if (normalized.length === 1) {
    return {
      primaryServiceType: first.serviceType,
      summaryDimensions: first.dimensions?.trim() || formatPrintOrderItemDims(first),
      totalQty: Math.max(1, Number(first.qty || 1)),
      totalAreaSqFt,
      totalAmountRupees,
    };
  }

  return {
    primaryServiceType: `${first.serviceType} (+${normalized.length - 1} more)`,
    summaryDimensions: totalAreaSqFt > 0 ? `${normalized.length} items · ${totalAreaSqFt} sq.ft` : `${normalized.length} items`,
    totalQty,
    totalAreaSqFt,
    totalAmountRupees,
  };
}

export function parseOrderItemsFromRecord(order: Record<string, unknown>): PrintOrderItemEntry[] {
  const raw = order.items_json;
  let parsedList: unknown = null;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      parsedList = JSON.parse(raw);
    } catch {
      parsedList = null;
    }
  } else if (Array.isArray(raw)) {
    parsedList = raw;
  }

  if (Array.isArray(parsedList) && parsedList.length > 0) {
    return parsedList.map((entry) => {
      const it = (entry || {}) as Record<string, unknown>;
      const widthFt = Number(it.widthFt || 0);
      const heightFt = Number(it.heightFt || 0);
      const qty = Math.max(1, Number(it.qty || 1));
      const isAreaMode = it.isAreaMode !== undefined ? Boolean(it.isAreaMode) : widthFt > 0 && heightFt > 0;
      const ratePerUnit = Number(it.ratePerUnit || 0);
      const designChargeRupees = Number(it.designChargeRupees || 0);
      const extraChargeRupees = Number(it.extraChargeRupees || 0);
      const normalized: PrintOrderItemEntry = {
        serviceId: it.serviceId ? String(it.serviceId) : null,
        serviceType: String(it.serviceType || order.service_type || 'Flex Banner Printing'),
        material: it.material ? String(it.material) : undefined,
        printQuality: it.printQuality ? String(it.printQuality) : undefined,
        widthFt,
        heightFt,
        qty,
        ratePerUnit,
        isAreaMode,
        designChargeRupees,
        extraChargeRupees,
        lineTotalRupees:
          it.lineTotalRupees !== undefined
            ? Number(it.lineTotalRupees)
            : computePrintOrderItemTotal({
                serviceType: String(it.serviceType || ''),
                widthFt,
                heightFt,
                qty,
                ratePerUnit,
                isAreaMode,
                designChargeRupees,
                extraChargeRupees,
              }),
        dimensions: it.dimensions ? String(it.dimensions) : undefined,
        isCustomService: Boolean(it.isCustomService),
      };
      return normalized;
    });
  }

  // Fallback for legacy single-item print_orders rows
  const w = Number(order.width_ft || 0);
  const h = Number(order.height_ft || 0);
  const q = Math.max(1, Number(order.qty || 1));
  const totalRupees = round2(Number(order.order_amount_paise || 0) / 100);
  const isArea = w > 0 && h > 0;
  const area = isArea ? round2(w * h * q) : 0;
  const unitRate = isArea && area > 0 ? round2(totalRupees / area) : round2(totalRupees / q);
  return [
    {
      serviceId: order.service_id ? String(order.service_id) : null,
      serviceType: String(order.service_type || 'Flex Banner Printing'),
      material: order.material ? String(order.material) : undefined,
      widthFt: w,
      heightFt: h,
      qty: q,
      ratePerUnit: unitRate,
      isAreaMode: isArea,
      designChargeRupees: 0,
      extraChargeRupees: 0,
      lineTotalRupees: totalRupees,
      dimensions: order.dimensions ? String(order.dimensions) : undefined,
    },
  ];
}
