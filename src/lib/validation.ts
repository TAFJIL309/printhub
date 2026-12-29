import { z } from 'zod';

export const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(4, 'Password is required'),
  rememberMe: z.boolean().optional(),
  workspaceMode: z.enum(['demo', 'production']).optional(),
  branchId: z.string().optional(),
  totpCode: z.string().optional(),
});

export const setupBusinessSchema = z.object({
  businessName: z.string().min(2).max(120),
  tagline: z.string().max(160).optional(),
  mobile: z.string().min(8).max(20),
  email: z.string().email(),
  address: z.string().min(5).max(300),
  gstin: z.string().max(20).optional().nullable(),
  gstEnabled: z.boolean().optional(),
  ownerName: z.string().min(2).max(100),
  ownerEmail: z.string().email(),
  ownerPassword: z.string().min(8, 'Use at least 8 characters'),
});

export const saleItemSchema = z.object({
  itemType: z.enum(['product', 'service']),
  itemId: z.string().nullable().optional(),
  itemName: z.string().min(1),
  hsnSac: z.string().nullable().optional(),
  pricingUnit: z.string().nullable().optional(),
  widthFt: z.number().nonnegative().nullable().optional(),
  heightFt: z.number().nonnegative().nullable().optional(),
  areaSqFt: z.number().nonnegative().nullable().optional(),
  qty: z.number().positive('Quantity must be greater than zero'),
  unitPriceRupees: z.number().nonnegative(),
  unitCostRupees: z.number().nonnegative().optional(),
  discountRupees: z.number().nonnegative().optional(),
  discountPercent: z.number().min(0).max(100).optional(),
  taxRate: z.number().min(0).max(100).optional(),
  extraChargesRupees: z.number().nonnegative().optional(),
  metadata: z.record(z.unknown()).optional(),
});

export const completeSaleSchema = z.object({
  branchId: z.string().min(1),
  customerId: z.string().min(1),
  salespersonName: z.string().optional(),
  isGstInvoice: z.boolean().default(false),
  taxInclusive: z.boolean().default(false),
  overallDiscountRupees: z.number().nonnegative().default(0),
  overallDiscountPercent: z.number().min(0).max(100).default(0),
  deliveryChargeRupees: z.number().nonnegative().default(0),
  designChargeRupees: z.number().nonnegative().default(0),
  installationChargeRupees: z.number().nonnegative().default(0),
  additionalChargesRupees: z.number().nonnegative().default(0),
  applyRoundOff: z.boolean().default(true),
  notes: z.string().max(1000).optional(),
  idempotencyKey: z.string().min(6).max(120),
  bankAccountId: z.string().nullable().optional(),
  upiAccountId: z.string().nullable().optional(),
  createPrintJob: z.boolean().default(false),
  deliveryDate: z.string().optional(),
  items: z.array(saleItemSchema).min(1, 'Add at least one item to the bill'),
  payments: z.array(
    z.object({
      method: z.string().min(1),
      amountRupees: z.number().nonnegative(),
      referenceNumber: z.string().optional(),
      bankAccountId: z.string().nullable().optional(),
      upiAccountId: z.string().nullable().optional(),
    })
  ).default([]),
});

export const editSaleSchema = completeSaleSchema
  .omit({
    branchId: true,
    idempotencyKey: true,
    createPrintJob: true,
    deliveryDate: true,
  })
  .extend({
    saleDate: z.string().optional(),
  });

export const productSchema = z.object({
  sku: z.string().min(1).max(60),
  barcode: z.string().max(80).optional().nullable(),
  name: z.string().min(2).max(160),
  categoryName: z.string().max(80).optional(),
  subcategory: z.string().max(80).optional(),
  brand: z.string().max(80).optional(),
  hsnCode: z.string().max(20).optional(),
  description: z.string().max(600).optional(),
  imageUrl: z.string().max(400).optional(),
  supplierId: z.string().nullable().optional(),
  purchasePriceRupees: z.number().nonnegative().default(0),
  costPriceRupees: z.number().nonnegative().optional(),
  mrpRupees: z.number().nonnegative().default(0),
  sellingPriceRupees: z.number().nonnegative().default(0),
  wholesalePriceRupees: z.number().nonnegative().default(0),
  openingStock: z.number().nonnegative().default(0),
  minStock: z.number().nonnegative().default(5),
  maxStock: z.number().nonnegative().default(500),
  unit: z.string().default('pcs'),
  gstRate: z.number().min(0).max(100).default(0),
  rackNumber: z.string().max(40).optional(),
  location: z.string().max(80).optional(),
  isActive: z.boolean().default(true),
  branchId: z.string().optional(),
});

export const customerSchema = z.object({
  name: z.string().min(2).max(140),
  mobile: z.string().max(20).optional().nullable(),
  whatsapp: z.string().max(20).optional().nullable(),
  email: z.string().email().optional().or(z.literal('')).nullable(),
  address: z.string().max(300).optional().nullable(),
  businessName: z.string().max(140).optional().nullable(),
  gstin: z.string().max(20).optional().nullable(),
  category: z.enum(['walkin', 'retail', 'corporate', 'school', 'agency', 'wholesale']).default('retail'),
  creditLimitRupees: z.number().nonnegative().default(0),
  openingBalanceRupees: z.number().default(0),
  dueDate: z.string().optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
});

export const supplierSchema = z.object({
  name: z.string().min(2).max(140),
  companyName: z.string().max(140).optional().nullable(),
  mobile: z.string().max(20).optional().nullable(),
  whatsapp: z.string().max(20).optional().nullable(),
  email: z.string().email().optional().or(z.literal('')).nullable(),
  address: z.string().max(300).optional().nullable(),
  gstin: z.string().max(20).optional().nullable(),
  bankDetails: z.string().max(300).optional().nullable(),
  paymentTerms: z.string().max(100).optional().nullable(),
  openingBalanceRupees: z.number().default(0),
  notes: z.string().max(500).optional().nullable(),
});

export const serviceSchema = z.object({
  code: z.string().min(1).max(40).optional(),
  name: z.string().min(2).max(140),
  category: z.string().min(1).max(80),
  materialType: z.string().max(100).optional(),
  printQuality: z.string().max(100).optional(),
  imageUrl: z.string().max(400).optional(),
  sacCode: z.string().max(20).optional(),
  pricingUnit: z.enum(['sq_ft', 'sq_in', 'running_ft', 'sq_m', 'piece', 'page', 'copy', 'sheet', 'set', 'bundle', 'thousand', 'fixed']),
  costPriceRupees: z.number().nonnegative().default(0),
  sellingPriceRupees: z.number().nonnegative().default(0),
  minChargeRupees: z.number().nonnegative().default(0),
  gstRate: z.number().min(0).max(100).default(0),
  estProductionMins: z.number().int().nonnegative().default(60),
  designChargeRupees: z.number().nonnegative().default(0),
  labourChargeRupees: z.number().nonnegative().default(0),
  wastagePercent: z.number().min(0).max(100).default(5),
  rawMaterialId: z.string().nullable().optional(),
  rawMaterialPerUnit: z.number().nonnegative().default(0),
  isAreaBased: z.boolean().default(false),
});

export const expenseSchema = z.object({
  branchId: z.string().min(1),
  categoryName: z.string().min(1).max(80),
  expenseDate: z.string().min(8),
  amountRupees: z.number().positive(),
  paymentMode: z.string().default('cash'),
  bankAccountId: z.string().nullable().optional(),
  paidBy: z.string().max(100).optional(),
  description: z.string().max(500).optional(),
  isRecurring: z.boolean().default(false),
});

export const purchaseSchema = z.object({
  branchId: z.string().min(1),
  supplierId: z.string().min(1),
  invoiceNumber: z.string().min(1).max(80),
  purchaseDate: z.string().min(8),
  discountRupees: z.number().nonnegative().default(0),
  transportRupees: z.number().nonnegative().default(0),
  otherChargesRupees: z.number().nonnegative().default(0),
  paidRupees: z.number().nonnegative().default(0),
  paymentMode: z.string().default('credit'),
  status: z.enum(['pending_receipt', 'partial', 'received']).default('received'),
  billFileUrl: z.string().max(600).nullable().optional(),
  notes: z.string().max(500).optional(),
  items: z.array(
    z.object({
      itemType: z.enum(['product', 'raw_material']),
      itemId: z.string().min(1),
      itemName: z.string().min(1),
      qty: z.number().positive(),
      unitPriceRupees: z.number().nonnegative(),
      sellingPriceRupees: z.number().nonnegative().optional(),
      mrpRupees: z.number().nonnegative().optional(),
      discountRupees: z.number().nonnegative().default(0),
      taxRate: z.number().min(0).max(100).default(0),
    })
  ).min(1),
});

export const printOrderSchema = z
  .object({
    branchId: z.string().optional().nullable(),
    customerId: z.string().optional().nullable(),
    customerName: z.string().max(140).optional().nullable(),
    customerMobile: z.string().max(20).optional().nullable(),
    customerAddress: z.string().max(300).optional().nullable(),
    serviceId: z.string().nullable().optional(),
    serviceType: z.string().min(2),
    dimensions: z.string().optional(),
    widthFt: z.number().nonnegative().optional().nullable(),
    heightFt: z.number().nonnegative().optional().nullable(),
    qty: z.number().positive().default(1),
    deliveryDate: z.string().optional().nullable(),
    deliveryTime: z.string().optional().nullable(),
    priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
    material: z.string().optional(),
    instructions: z.string().max(1000).optional(),
    orderAmountRupees: z.number().nonnegative(),
    advanceRupees: z.number().nonnegative().default(0),
    advanceMethod: z.string().default('cash'),
    advancePayments: z
      .array(
        z.object({
          method: z.string().min(1),
          amountRupees: z.number().nonnegative(),
        })
      )
      .optional(),
    assignedDesignerId: z.string().nullable().optional(),
    assignedOperatorId: z.string().nullable().optional(),
    machineId: z.string().nullable().optional(),
    items: z
      .array(
        z.object({
          serviceId: z.string().nullable().optional(),
          serviceType: z.string().min(1),
          material: z.string().optional(),
          printQuality: z.string().optional(),
          widthFt: z.number().nonnegative().default(0),
          heightFt: z.number().nonnegative().default(0),
          qty: z.number().positive().default(1),
          ratePerUnit: z.number().nonnegative().default(0),
          isAreaMode: z.boolean().default(true),
          designChargeRupees: z.number().nonnegative().default(0),
          extraChargeRupees: z.number().nonnegative().default(0),
          lineTotalRupees: z.number().nonnegative().optional(),
          dimensions: z.string().optional(),
          isCustomService: z.boolean().optional(),
        })
      )
      .optional(),
  })
  .refine(
    (d) => Boolean((d.customerId && d.customerId.trim()) || (d.customerName && d.customerName.trim().length >= 2)),
    { message: 'Please enter Customer Name (2+ characters) or select an existing customer.' }
  );

export const quotationSchema = z.object({
  branchId: z.string().min(1),
  customerId: z.string().min(1),
  validUntil: z.string().optional().nullable(),
  discountRupees: z.number().nonnegative().default(0),
  terms: z.string().max(1000).optional(),
  notes: z.string().max(1000).optional(),
  items: z.array(
    z.object({
      itemType: z.enum(['product', 'service']),
      itemId: z.string().nullable().optional(),
      itemName: z.string().min(1),
      widthFt: z.number().nonnegative().nullable().optional(),
      heightFt: z.number().nonnegative().nullable().optional(),
      qty: z.number().positive(),
      unitPriceRupees: z.number().nonnegative(),
      sellingPriceRupees: z.number().nonnegative().optional(),
      mrpRupees: z.number().nonnegative().optional(),
      discountRupees: z.number().nonnegative().default(0),
      taxRate: z.number().min(0).max(100).default(0),
    })
  ).min(1),
});
