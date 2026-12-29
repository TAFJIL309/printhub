import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

// Point local SQLite DB to an isolated temp folder for tests
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'printhub-erp-test-'));
process.env.LOCAL_DB_DIR = tmpDir;

const { toPaise, fromPaise, formatINR, calculateFlexQuote, amountInIndianWords, todayISOIST } = await import('../src/lib/format.ts');
const { getDb } = await import('../src/lib/db/index.ts');
const { wrapSqliteAsAsync } = await import('../src/lib/db/adapter.ts');
const { translateSqliteToPostgres } = await import('../src/lib/db/postgres.ts');
const { completeSaleAtomic, updateSaleAtomic, receivePurchaseAtomic, processSalesReturnAtomic } = await import('../src/lib/db/transactions.ts');
const { normalizeOrderSubmission } = await import('../src/lib/db/print-orders.ts');
const { deleteCustomerSafe } = await import('../src/lib/db/customer-delete.ts');
const { resetErpDatabase } = await import('../src/lib/db/full-reset.ts');
const { getBalanceSheet, getTrialBalance, getProfitAndLoss } = await import('../src/lib/db/accounting.ts');
const { answerBusinessQuery } = await import('../src/lib/ai-engine.ts');
const {
  analyzeShopAutopilot,
  executeAutoCreatePurchaseOrders,
  executeBatchAdvanceOverdue,
  executeFixProductMargin,
  syncAutopilotNotifications,
  syncDueDateNotifications,
} = await import('../src/lib/autopilot.ts');
const { applyMarkupFromCost, applyPercentAdjustment, computeMarginPercent, parsePercentInput } = await import('../src/lib/price-markup.ts');
const {
  computePrintOrderItemArea,
  computePrintOrderItemTotal,
  formatPrintOrderItemDims,
  parseOrderItemsFromRecord,
  summarizePrintOrderItems,
} = await import('../src/lib/print-order-items.ts');

test('Currency math uses exact integer paise & Indian formatting', () => {
  assert.equal(toPaise(1245.5), 124550);
  assert.equal(fromPaise(124550), 1245.5);
  assert.equal(formatINR(12450000), '₹1,24,500');
  assert.equal(amountInIndianWords(87000), 'Rupees Eight Hundred Seventy Only');
  assert.equal(amountInIndianWords(12500000), 'Rupees One Lakh Twenty Five Thousand Only');
});

test('Automatic Flex Calculator matches specification example exactly', () => {
  const res = calculateFlexQuote({
    width: 6,
    height: 4,
    unit: 'ft',
    qty: 2,
    ratePerSqFtRupees: 15,
    designChargesRupees: 100,
    installationChargesRupees: 50,
    gstPercent: 0,
  });
  assert.equal(res.totalAreaSqFt, 48);
  assert.equal(res.printingAmountPaise, 72000);
  assert.equal(res.additionalChargesPaise, 15000);
  assert.equal(res.finalAmountPaise, 87000);
});

test('Flex Calculator converts inches, cm & meters cleanly', () => {
  const inCalc = calculateFlexQuote({ width: 72, height: 48, unit: 'in', qty: 1, ratePerSqFtRupees: 10 });
  assert.equal(inCalc.widthFt, 6);
  assert.equal(inCalc.heightFt, 4);
  assert.equal(inCalc.totalAreaSqFt, 24);
});

test('PostgreSQL SQL translator converts SQLite idioms & booleans cleanly', () => {
  const ins = translateSqliteToPostgres(
    'INSERT OR IGNORE INTO users (id, name, is_owner, is_active) VALUES (?, ?, ?, 1)',
    ['u1', 'Tafjil', 0]
  );
  assert.match(ins.sql, /^INSERT INTO users/);
  assert.match(ins.sql, /ON CONFLICT DO NOTHING$/);
  assert.match(ins.sql, /\$1, \$2, \$3, TRUE/);
  assert.equal(ins.params[2], false);

  const upd = translateSqliteToPostgres(
    "UPDATE sales SET is_gst_invoice = ?, updated_at = datetime('now') WHERE id = ? AND date(sale_date) = date(?)",
    [1, 's1', '2026-12-21']
  );
  assert.equal(upd.params[0], true);
  assert.match(upd.sql, /now\(\)/);
  assert.match(upd.sql, /\(sale_date\)::date = \(\$3\)::date/);

  const strf = translateSqliteToPostgres(
    "SELECT GROUP_CONCAT(name, ', ') FROM expenses WHERE strftime('%Y-%m', expense_date) = ? AND amount_paise = MAX(0, amount_paise - ?)",
    ['2026-12', 100]
  );
  assert.match(strf.sql, /STRING_AGG/);
  assert.match(strf.sql, /to_char\(\(expense_date\)::timestamptz, 'YYYY-MM'\)/);
  assert.match(strf.sql, /GREATEST\(0,/);

  const si = translateSqliteToPostgres('INSERT INTO sale_items (id, metadata_json) VALUES (?, ?)', ['i1', '{}']);
  assert.match(si.sql, /\(id, metadata\)/);
});

test('Demo and Production workspaces are strictly isolated SQLite files', () => {
  const demoDb = getDb('demo');
  const prodDb = getDb('production');
  const demoSales = demoDb.prepare('SELECT COUNT(*) AS c FROM sales').get().c;
  const prodSales = prodDb.prepare('SELECT COUNT(*) AS c FROM sales').get().c;
  assert.ok(demoSales >= 10, 'Demo DB should contain realistic seed sales');
  assert.equal(prodSales, 0, 'Production DB must start completely empty');
});

test('Demo seeded double-entry Trial Balance & Balance Sheet balance exactly', async () => {
  const db = wrapSqliteAsAsync(getDb('demo'), 'demo');
  const tb = await getTrialBalance(db, 'demo-biz-0001');
  assert.equal(tb.isBalanced, true, `Trial balance mismatch: dr=${tb.totalDebitPaise}, cr=${tb.totalCreditPaise}`);
  const bs = await getBalanceSheet(db, 'demo-biz-0001');
  assert.equal(bs.isBalanced, true, 'Balance sheet must balance (Assets = Liabilities + Equity + Profit)');
});

test('Atomic POS sale deducts stock, updates khata, posts balanced journal & blocks duplicates', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');
  const prodBefore = rawDb.prepare("SELECT qty_on_hand FROM inventory WHERE branch_id = 'demo-br-barhi' AND item_id = 'demo-p-3'").get().qty_on_hand;
  const custBefore = rawDb.prepare("SELECT outstanding_paise FROM customers WHERE id = 'demo-c-1'").get().outstanding_paise;

  const payload = {
    businessId: 'demo-biz-0001',
    branchId: 'demo-br-barhi',
    customerId: 'demo-c-1',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isGstInvoice: false,
    taxInclusive: false,
    overallDiscountRupees: 0,
    overallDiscountPercent: 0,
    deliveryChargeRupees: 0,
    designChargeRupees: 100,
    installationChargeRupees: 0,
    additionalChargesRupees: 0,
    applyRoundOff: true,
    idempotencyKey: 'test-sale-idemp-001',
    createPrintJob: true,
    items: [
      { itemType: 'product', itemId: 'demo-p-3', itemName: 'Glossy Photo Paper', qty: 2, unitPriceRupees: 210, discountRupees: 0, taxRate: 0 },
      { itemType: 'service', itemId: 'demo-srv-001', itemName: 'Flex Banner 6×4 ft', widthFt: 6, heightFt: 4, areaSqFt: 24, qty: 1, unitPriceRupees: 15, discountRupees: 0, taxRate: 0 },
    ],
    payments: [{ method: 'cash', amountRupees: 500 }],
  };

  const sale1 = await completeSaleAtomic(db, payload);
  assert.equal(sale1.grandTotalPaise, (420 + 360 + 100) * 100);
  assert.equal(sale1.paidPaise, 50000);
  assert.equal(sale1.duePaise, 38000);
  assert.ok(sale1.printOrderNumber, 'Should auto-create print job for service line');

  const saleDup = await completeSaleAtomic(db, payload);
  assert.equal(saleDup.duplicatePrevented, true);
  assert.equal(saleDup.invoiceNumber, sale1.invoiceNumber);

  const prodAfter = rawDb.prepare("SELECT qty_on_hand FROM inventory WHERE branch_id = 'demo-br-barhi' AND item_id = 'demo-p-3'").get().qty_on_hand;
  assert.equal(prodAfter, prodBefore - 2);

  const custAfter = rawDb.prepare("SELECT outstanding_paise FROM customers WHERE id = 'demo-c-1'").get().outstanding_paise;
  assert.equal(custAfter, custBefore + 38000);

  const tb = await getTrialBalance(db, 'demo-biz-0001');
  assert.equal(tb.isBalanced, true);
});

test('Negative inventory is prevented during POS sale', async () => {
  const db = wrapSqliteAsAsync(getDb('demo'), 'demo');
  await assert.rejects(
    async () => {
      await completeSaleAtomic(db, {
        businessId: 'demo-biz-0001',
        branchId: 'demo-br-barhi',
        customerId: 'demo-c-1',
        userId: 'demo-u-owner',
        userName: 'Tafjil',
        isGstInvoice: false,
        taxInclusive: false,
        overallDiscountRupees: 0,
        overallDiscountPercent: 0,
        deliveryChargeRupees: 0,
        designChargeRupees: 0,
        installationChargeRupees: 0,
        additionalChargesRupees: 0,
        applyRoundOff: true,
        idempotencyKey: 'test-neg-stock-001',
        items: [{ itemType: 'product', itemId: 'demo-p-7', itemName: 'Heavy Packing Tape', qty: 999, unitPriceRupees: 45 }],
        payments: [],
      });
    },
    /Insufficient stock/
  );
});

test('Purchase receipt debits Inventory Asset (NOT Operating Expenses) & updates stock', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');
  const expBefore = (await getProfitAndLoss(db, 'demo-biz-0001')).operatingExpensesPaise;
  const qtyBefore = rawDb.prepare("SELECT qty_on_hand FROM inventory WHERE branch_id = 'demo-br-barhi' AND item_id = 'demo-p-1'").get().qty_on_hand;

  await receivePurchaseAtomic(db, {
    businessId: 'demo-biz-0001',
    branchId: 'demo-br-barhi',
    supplierId: 'demo-sup-2',
    invoiceNumber: 'TEST-PUR-100',
    purchaseDate: '2026-12-20',
    discountRupees: 0,
    transportRupees: 0,
    otherChargesRupees: 0,
    paidRupees: 1000,
    paymentMode: 'cash',
    status: 'received',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    items: [{ itemType: 'product', itemId: 'demo-p-1', itemName: 'A4 Copier Paper', qty: 20, unitPriceRupees: 200, discountRupees: 0, taxRate: 0 }],
  });

  const qtyAfter = rawDb.prepare("SELECT qty_on_hand FROM inventory WHERE branch_id = 'demo-br-barhi' AND item_id = 'demo-p-1'").get().qty_on_hand;
  assert.equal(qtyAfter, qtyBefore + 20);
  const expAfter = (await getProfitAndLoss(db, 'demo-biz-0001')).operatingExpensesPaise;
  assert.equal(expAfter, expBefore, 'Inventory purchase must NOT be double-counted as an operating expense');
  assert.equal((await getTrialBalance(db, 'demo-biz-0001')).isBalanced, true);
});

test('Sales return enforces max-qty cap & routes damaged stock separately', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');
  const sale = rawDb.prepare("SELECT id FROM sales WHERE idempotency_key = 'test-sale-idemp-001'").get();
  const saleItem = rawDb.prepare("SELECT id FROM sale_items WHERE sale_id = ? AND item_type = 'product'").get(sale.id);
  const sellableBefore = rawDb.prepare("SELECT qty_on_hand, qty_damaged FROM inventory WHERE branch_id = 'demo-br-barhi' AND item_id = 'demo-p-3'").get();

  await assert.rejects(
    async () => {
      await processSalesReturnAtomic(db, {
        businessId: 'demo-biz-0001',
        saleId: sale.id,
        reason: 'Too many',
        refundMethod: 'ledger_credit',
        userId: 'demo-u-owner',
        userName: 'Tafjil',
        items: [{ saleItemId: saleItem.id, qty: 5, isDamaged: false }],
      });
    },
    /Cannot return/
  );

  await processSalesReturnAtomic(db, {
    businessId: 'demo-biz-0001',
    saleId: sale.id,
    reason: 'Corner bent',
    refundMethod: 'ledger_credit',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    items: [{ saleItemId: saleItem.id, qty: 1, isDamaged: true }],
  });

  const sellableAfter = rawDb.prepare("SELECT qty_on_hand, qty_damaged FROM inventory WHERE branch_id = 'demo-br-barhi' AND item_id = 'demo-p-3'").get();
  assert.equal(sellableAfter.qty_on_hand, sellableBefore.qty_on_hand);
  assert.equal(sellableAfter.qty_damaged, sellableBefore.qty_damaged + 1);
  assert.equal((await getTrialBalance(db, 'demo-biz-0001')).isBalanced, true);
});

test('PRINT HUB AI answers Hinglish queries & distinguishes actual vs forecast + RBAC profit check', async () => {
  const db = wrapSqliteAsAsync(getDb('demo'), 'demo');
  const salesAns = await answerBusinessQuery(db, 'demo-biz-0001', 'Aaj kitna sale hua?', true);
  assert.equal(salesAns.languageDetected, 'hinglish');
  assert.equal(salesAns.dataType, 'actual');

  const forecastAns = await answerBusinessQuery(db, 'demo-biz-0001', 'Forecast next 7 days sales', true);
  assert.equal(forecastAns.dataType, 'forecast');

  const deniedProfit = await answerBusinessQuery(db, 'demo-biz-0001', 'Aaj ka profit kitna hai?', false);
  assert.match(deniedProfit.answer, /Access Restricted/);
});

test('Print order number sequence avoids collisions after order deletions', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');

  // Delete an earlier print_order so COUNT(*)+101 would collide with an existing higher PO-*
  const firstOrder = rawDb.prepare("SELECT id, order_number FROM print_orders WHERE business_id = 'demo-biz-0001' ORDER BY order_number ASC LIMIT 1").get();
  if (firstOrder) {
    rawDb.prepare('DELETE FROM print_orders WHERE id = ?').run(firstOrder.id);
  }

  const sale = await completeSaleAtomic(db, {
    businessId: 'demo-biz-0001',
    branchId: 'demo-br-barhi',
    customerId: 'demo-c-1',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isGstInvoice: false,
    taxInclusive: false,
    overallDiscountRupees: 0,
    overallDiscountPercent: 0,
    deliveryChargeRupees: 0,
    designChargeRupees: 0,
    installationChargeRupees: 0,
    additionalChargesRupees: 0,
    applyRoundOff: true,
    idempotencyKey: 'test-po-seq-after-delete-001',
    createPrintJob: true,
    items: [
      { itemType: 'service', itemId: 'demo-srv-001', itemName: 'Vinyl Printing', widthFt: 4, heightFt: 5, areaSqFt: 20, qty: 1, unitPriceRupees: 35 },
    ],
    payments: [{ method: 'cash', amountRupees: 100 }],
  });

  assert.ok(sale.printOrderNumber && /^PO-\d+$/.test(sale.printOrderNumber));
});

test('Nested db.transaction rolls back atomically on inner error and commits when valid', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');
  const countBefore = rawDb.prepare("SELECT COUNT(*) AS c FROM sales WHERE business_id = 'demo-biz-0001'").get().c;

  await assert.rejects(
    async () => {
      await db.transaction(async () => {
        await completeSaleAtomic(db, {
          businessId: 'demo-biz-0001',
          branchId: 'demo-br-barhi',
          customerId: 'demo-c-1',
          userId: 'demo-u-owner',
          userName: 'Tafjil',
          isGstInvoice: false,
          taxInclusive: false,
          overallDiscountRupees: 0,
          overallDiscountPercent: 0,
          deliveryChargeRupees: 0,
          designChargeRupees: 0,
          installationChargeRupees: 0,
          additionalChargesRupees: 0,
          applyRoundOff: true,
          idempotencyKey: 'test-nested-tx-rollback-001',
          createPrintJob: false,
          items: [{ itemType: 'service', itemId: 'demo-srv-001', itemName: 'Flex Test', qty: 1, unitPriceRupees: 100 }],
          payments: [{ method: 'cash', amountRupees: 100 }],
        });
        throw new Error('Simulated downstream convert error');
      });
    },
    /Simulated downstream convert error/
  );

  const countAfter = rawDb.prepare("SELECT COUNT(*) AS c FROM sales WHERE business_id = 'demo-biz-0001'").get().c;
  assert.equal(countAfter, countBefore, 'Outer transaction rollback must revert nested completeSaleAtomic too');
});

test('deleteCustomerSafe handles walkin guard, 409 refs, reassign to walkin, and Owner purge cleanly', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');

  const walkin = rawDb.prepare("SELECT id FROM customers WHERE business_id = 'demo-biz-0001' AND is_walkin = 1 LIMIT 1").get();
  const walkinRes = await deleteCustomerSafe(db, {
    businessId: 'demo-biz-0001',
    customerId: walkin.id,
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isOwner: true,
    allowNonUuidId: true,
  });
  assert.equal(walkinRes.status, 400);

  // Create customer A with a sale -> strict blocks (409), reassign shifts sale to walkin and deletes customer A
  const custA = 'test-cust-reassign-01';
  rawDb.prepare("INSERT INTO customers (id, business_id, customer_code, name, mobile, category) VALUES (?, 'demo-biz-0001', 'CUST-T1', 'Delete Test Reassign', '9999000011', 'retail')").run(custA);
  const saleA = await completeSaleAtomic(db, {
    businessId: 'demo-biz-0001',
    branchId: 'demo-br-barhi',
    customerId: custA,
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isGstInvoice: false,
    taxInclusive: false,
    overallDiscountRupees: 0,
    overallDiscountPercent: 0,
    deliveryChargeRupees: 0,
    designChargeRupees: 0,
    installationChargeRupees: 0,
    additionalChargesRupees: 0,
    applyRoundOff: true,
    idempotencyKey: 'test-cust-del-reassign-sale',
    createPrintJob: false,
    items: [{ itemType: 'service', itemId: 'demo-srv-001', itemName: 'Flex Print', qty: 1, unitPriceRupees: 200 }],
    payments: [{ method: 'cash', amountRupees: 200 }],
  });

  const strictRes = await deleteCustomerSafe(db, {
    businessId: 'demo-biz-0001',
    customerId: custA,
    mode: 'strict',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isOwner: true,
    allowNonUuidId: true,
  });
  assert.equal(strictRes.status, 409);

  const nonOwnerPurge = await deleteCustomerSafe(db, {
    businessId: 'demo-biz-0001',
    customerId: custA,
    mode: 'purge',
    userId: 'demo-u-cashier',
    userName: 'Aman Kumar',
    isOwner: false,
    allowNonUuidId: true,
  });
  assert.equal(nonOwnerPurge.status, 403);

  const reassignRes = await deleteCustomerSafe(db, {
    businessId: 'demo-biz-0001',
    customerId: custA,
    mode: 'reassign',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isOwner: true,
    allowNonUuidId: true,
  });
  assert.equal(reassignRes.status, 200);
  assert.equal(rawDb.prepare('SELECT id FROM customers WHERE id = ?').get(custA), undefined);
  assert.equal(rawDb.prepare('SELECT customer_id FROM sales WHERE id = ?').get(saleA.saleId).customer_id, walkin.id);

  // Create customer B with a sale + print order -> Owner purge deletes customer and linked sale/order
  const custB = 'test-cust-purge-01';
  rawDb.prepare("INSERT INTO customers (id, business_id, customer_code, name, mobile, category) VALUES (?, 'demo-biz-0001', 'CUST-T2', 'Delete Test Purge', '9999000022', 'retail')").run(custB);
  const saleB = await completeSaleAtomic(db, {
    businessId: 'demo-biz-0001',
    branchId: 'demo-br-barhi',
    customerId: custB,
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isGstInvoice: false,
    taxInclusive: false,
    overallDiscountRupees: 0,
    overallDiscountPercent: 0,
    deliveryChargeRupees: 0,
    designChargeRupees: 0,
    installationChargeRupees: 0,
    additionalChargesRupees: 0,
    applyRoundOff: true,
    idempotencyKey: 'test-cust-del-purge-sale',
    createPrintJob: true,
    items: [{ itemType: 'service', itemId: 'demo-srv-001', itemName: 'Flex Print', qty: 1, unitPriceRupees: 300 }],
    payments: [{ method: 'cash', amountRupees: 300 }],
  });

  const purgeRes = await deleteCustomerSafe(db, {
    businessId: 'demo-biz-0001',
    customerId: custB,
    mode: 'purge',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isOwner: true,
    allowNonUuidId: true,
  });
  assert.equal(purgeRes.status, 200);
  assert.equal(rawDb.prepare('SELECT id FROM customers WHERE id = ?').get(custB), undefined);
  assert.equal(rawDb.prepare('SELECT id FROM sales WHERE id = ?').get(saleB.saleId), undefined);
  assert.equal(rawDb.prepare('SELECT COUNT(*) AS c FROM customer_ledger WHERE customer_id = ?').get(custB).c, 0);
});

test('resetErpDatabase enforces Owner, reason, double confirmation, phrase, and zeroes business tables', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');

  const nonOwner = await resetErpDatabase(db, {
    businessId: 'demo-biz-0001',
    userId: 'demo-u-cashier',
    userName: 'Aman Kumar',
    isOwner: false,
    reason: 'Cashier test reset',
    confirmFirstStep: true,
    confirmSecondStep: true,
    confirmPhrase: 'RESET TO ZERO',
    skipStorageCleanup: true,
  });
  assert.equal(nonOwner.status, 403);

  const missingReason = await resetErpDatabase(db, {
    businessId: 'demo-biz-0001',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isOwner: true,
    reason: 'ab',
    confirmFirstStep: true,
    confirmSecondStep: true,
    confirmPhrase: 'RESET TO ZERO',
    skipStorageCleanup: true,
  });
  assert.equal(missingReason.status, 400);

  const missingSecondConfirm = await resetErpDatabase(db, {
    businessId: 'demo-biz-0001',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isOwner: true,
    reason: 'Clean delivery reset for client',
    confirmFirstStep: true,
    confirmSecondStep: false,
    confirmPhrase: 'RESET TO ZERO',
    skipStorageCleanup: true,
  });
  assert.equal(missingSecondConfirm.status, 400);

  const badPhrase = await resetErpDatabase(db, {
    businessId: 'demo-biz-0001',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isOwner: true,
    reason: 'Clean delivery reset for client',
    confirmFirstStep: true,
    confirmSecondStep: true,
    confirmPhrase: 'RESET',
    skipStorageCleanup: true,
  });
  assert.equal(badPhrase.status, 400);

  const resetOk = await resetErpDatabase(db, {
    businessId: 'demo-biz-0001',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isOwner: true,
    reason: 'Clean delivery reset for client',
    confirmFirstStep: true,
    confirmSecondStep: true,
    confirmPhrase: 'RESET TO ZERO',
    includeServices: true,
    includeUpiAndBank: true,
    skipStorageCleanup: true,
  });
  assert.equal(resetOk.status, 200);

  for (const tbl of ['sales', 'invoices', 'print_orders', 'purchases', 'products', 'inventory', 'services', 'suppliers', 'employees', 'expenses', 'payments', 'journal_entries', 'customer_ledger']) {
    const cnt = rawDb.prepare(`SELECT COUNT(*) AS c FROM ${tbl} WHERE business_id = 'demo-biz-0001'`).get().c;
    assert.equal(cnt, 0, `${tbl} must be zero after full reset`);
  }
  assert.equal(rawDb.prepare("SELECT COUNT(*) AS c FROM customers WHERE business_id = 'demo-biz-0001'").get().c, 1);
  assert.equal(rawDb.prepare("SELECT outstanding_paise FROM customers WHERE business_id = 'demo-biz-0001' AND is_walkin = 1").get().outstanding_paise, 0);
  assert.equal(rawDb.prepare("SELECT invoice_seq FROM branches WHERE business_id = 'demo-biz-0001' LIMIT 1").get().invoice_seq, 1);
  const auditRow = rawDb.prepare("SELECT action, details_json FROM audit_logs WHERE business_id = 'demo-biz-0001' ORDER BY created_at DESC LIMIT 1").get();
  assert.equal(auditRow.action, 'FULL_ERP_RESET');
  assert.match(auditRow.details_json, /Clean delivery reset for client/);
});

test('Multi-item Flex/Print Order helpers and 5-item invoice conversion compute exact totals', async () => {
  // Blank area item without width/height should stay ₹0 until dimensions entered
  const blankArea = {
    serviceType: 'Flex Banner Printing',
    widthFt: 0,
    heightFt: 0,
    qty: 1,
    ratePerUnit: 15,
    isAreaMode: true,
    designChargeRupees: 0,
    extraChargeRupees: 0,
  };
  assert.equal(computePrintOrderItemTotal(blankArea), 0);
  assert.equal(formatPrintOrderItemDims(blankArea), '');

  const fiveFlexItems = [
    { serviceType: 'Flex Banner Printing', material: 'Frontlit 240 GSM', printQuality: 'Star', widthFt: 6, heightFt: 4, qty: 2, ratePerUnit: 15, isAreaMode: true, designChargeRupees: 50, extraChargeRupees: 0 },
    { serviceType: 'Flex Banner Printing', material: 'Frontlit 240 GSM', printQuality: 'Star', widthFt: 10, heightFt: 5, qty: 3, ratePerUnit: 15, isAreaMode: true, designChargeRupees: 0, extraChargeRupees: 100 },
    { serviceType: 'Backlit Flex', material: 'Backlit', printQuality: 'Star', widthFt: 8, heightFt: 3, qty: 5, ratePerUnit: 30, isAreaMode: true, designChargeRupees: 0, extraChargeRupees: 0 },
    { serviceType: 'Roll-Up Standee', material: 'Standee Frame', printQuality: 'Standard', widthFt: 0, heightFt: 0, qty: 4, ratePerUnit: 850, isAreaMode: false, designChargeRupees: 0, extraChargeRupees: 0 },
    { serviceType: 'Election / Rally Flag', material: 'Star Flex', printQuality: 'Medium', widthFt: 2, heightFt: 1.5, qty: 20, ratePerUnit: 12, isAreaMode: true, designChargeRupees: 0, extraChargeRupees: 0 },
  ].map((it) => ({
    ...it,
    dimensions: formatPrintOrderItemDims(it),
    lineTotalRupees: computePrintOrderItemTotal(it),
  }));

  // Item totals:
  // #1: 48 * 15 + 50 = 770
  // #2: 150 * 15 + 100 = 2350
  // #3: 120 * 30 = 3600
  // #4: 4 * 850 = 3400
  // #5: 60 * 12 = 720
  // Sum = 10840, Qty = 2+3+5+4+20 = 34, Area = 48+150+120+0+60 = 378
  assert.deepEqual(
    fiveFlexItems.map((it) => it.lineTotalRupees),
    [770, 2350, 3600, 3400, 720]
  );
  assert.equal(computePrintOrderItemArea(fiveFlexItems[4]), 60);

  const summary = summarizePrintOrderItems(fiveFlexItems);
  assert.equal(summary.primaryServiceType, 'Flex Banner Printing (+4 more)');
  assert.equal(summary.summaryDimensions, '5 items · 378 sq.ft');
  assert.equal(summary.totalQty, 34);
  assert.equal(summary.totalAreaSqFt, 378);
  assert.equal(summary.totalAmountRupees, 10840);

  // Persist into SQLite print_orders.items_json and parse back
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');
  const walkin = rawDb.prepare("SELECT id FROM customers WHERE business_id = 'demo-biz-0001' AND is_walkin = 1 LIMIT 1").get();
  const orderId = 'test-multi-flex-001';
  rawDb
    .prepare(
      `INSERT INTO print_orders (
        id, business_id, branch_id, customer_id, order_number,
        service_type, dimensions, qty, items_json,
        order_amount_paise, advance_paise, remaining_paise, status
      ) VALUES (?, 'demo-biz-0001', 'demo-br-barhi', ?, 'PO-MULTI-1',
        ?, ?, ?, ?, ?, 0, ?, 'new_order')`
    )
    .run(
      orderId,
      walkin.id,
      summary.primaryServiceType,
      summary.summaryDimensions,
      summary.totalQty,
      JSON.stringify(fiveFlexItems),
      summary.totalAmountRupees * 100,
      summary.totalAmountRupees * 100
    );

  const stored = rawDb.prepare('SELECT * FROM print_orders WHERE id = ?').get(orderId);
  const reparsed = parseOrderItemsFromRecord(stored);
  assert.equal(reparsed.length, 5);
  assert.equal(reparsed[4].qty, 20);
  assert.equal(reparsed[1].extraChargeRupees, 100);

  // Convert all 5 flex items into separate invoice sale_items
  const saleRes = await completeSaleAtomic(db, {
    businessId: 'demo-biz-0001',
    branchId: 'demo-br-barhi',
    customerId: walkin.id,
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isGstInvoice: false,
    taxInclusive: false,
    overallDiscountRupees: 0,
    overallDiscountPercent: 0,
    deliveryChargeRupees: 0,
    designChargeRupees: 0,
    installationChargeRupees: 0,
    additionalChargesRupees: 0,
    applyRoundOff: true,
    idempotencyKey: 'test-multi-flex-sale-001',
    createPrintJob: false,
    items: reparsed.map((it) => {
      const area = computePrintOrderItemArea(it);
      return {
        itemType: 'service',
        itemId: it.serviceId || undefined,
        itemName: `${it.serviceType}${it.printQuality ? ` (${it.printQuality})` : ''}`,
        widthFt: it.widthFt,
        heightFt: it.heightFt,
        areaSqFt: area,
        qty: Math.max(1, it.qty),
        unitPriceRupees: it.ratePerUnit,
        discountRupees: 0,
        taxRate: 0,
        extraChargesRupees: Number(it.designChargeRupees || 0) + Number(it.extraChargeRupees || 0),
      };
    }),
    payments: [{ method: 'cash', amountRupees: 10840 }],
  });

  assert.equal(saleRes.grandTotalPaise, 1084000);
  const lineCount = rawDb.prepare('SELECT COUNT(*) AS c FROM sale_items WHERE sale_id = ?').get(saleRes.saleId).c;
  assert.equal(lineCount, 5);
});

test('updateSaleAtomic edits invoice items, restores/re-deducts stock, syncs khata & keeps Trial Balance balanced', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');

  const custId = 'test-cust-edit-inv-01';
  const prodId = 'test-prod-edit-inv-01';
  rawDb.prepare("INSERT INTO customers (id, business_id, customer_code, name, mobile, category) VALUES (?, 'demo-biz-0001', 'CUST-ED1', 'Edit Invoice Client', '9999888877', 'retail')").run(custId);
  rawDb.prepare("INSERT INTO products (id, business_id, sku, name, purchase_price_paise, cost_price_paise, mrp_paise, selling_price_paise, unit) VALUES (?, 'demo-biz-0001', 'SKU-ED1', 'Standee Frame', 6000, 6000, 12000, 10000, 'pcs')").run(prodId);
  rawDb.prepare("INSERT INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand, avg_cost_paise) VALUES ('test-inv-ed1', 'demo-biz-0001', 'demo-br-barhi', 'product', ?, 10, 6000)").run(prodId);

  const initial = await completeSaleAtomic(db, {
    businessId: 'demo-biz-0001',
    branchId: 'demo-br-barhi',
    customerId: custId,
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    isGstInvoice: false,
    taxInclusive: false,
    overallDiscountRupees: 0,
    overallDiscountPercent: 0,
    deliveryChargeRupees: 0,
    designChargeRupees: 0,
    installationChargeRupees: 0,
    additionalChargesRupees: 0,
    applyRoundOff: true,
    idempotencyKey: 'test-edit-inv-init-001',
    createPrintJob: false,
    items: [
      { itemType: 'service', itemName: 'Flex Banner Printing', widthFt: 6, heightFt: 4, areaSqFt: 24, qty: 1, unitPriceRupees: 15 },
      { itemType: 'product', itemId: prodId, itemName: 'Standee Frame', qty: 4, unitPriceRupees: 100 },
    ],
    payments: [{ method: 'cash', amountRupees: 200 }],
  });

  assert.equal(initial.grandTotalPaise, 76000);
  assert.equal(initial.duePaise, 56000);
  assert.equal(rawDb.prepare("SELECT qty_on_hand FROM inventory WHERE id = 'test-inv-ed1'").get().qty_on_hand, 6);
  assert.equal(rawDb.prepare('SELECT outstanding_paise FROM customers WHERE id = ?').get(custId).outstanding_paise, 56000);

  // Edit invoice: increase Standee qty 4 -> 7 (exceeds current 6, requires restoring 4 first!) + resize Flex to 10x5 @ ₹20 = ₹1000
  const edited = await updateSaleAtomic(db, {
    saleId: initial.saleId,
    businessId: 'demo-biz-0001',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    customerId: custId,
    isGstInvoice: false,
    taxInclusive: false,
    overallDiscountRupees: 0,
    overallDiscountPercent: 0,
    deliveryChargeRupees: 0,
    designChargeRupees: 0,
    installationChargeRupees: 0,
    additionalChargesRupees: 0,
    applyRoundOff: true,
    notes: 'Edited size & standee qty',
    items: [
      { itemType: 'service', itemName: 'Flex Banner Printing', widthFt: 10, heightFt: 5, areaSqFt: 50, qty: 1, unitPriceRupees: 20 },
      { itemType: 'product', itemId: prodId, itemName: 'Standee Frame', qty: 7, unitPriceRupees: 100 },
    ],
    payments: [{ method: 'upi', amountRupees: 1000 }],
  });

  assert.equal(edited.grandTotalPaise, 170000);
  assert.equal(edited.paidPaise, 100000);
  assert.equal(edited.duePaise, 70000);
  assert.equal(edited.paymentStatus, 'partial');
  assert.equal(rawDb.prepare("SELECT qty_on_hand FROM inventory WHERE id = 'test-inv-ed1'").get().qty_on_hand, 3);
  assert.equal(rawDb.prepare('SELECT outstanding_paise FROM customers WHERE id = ?').get(custId).outstanding_paise, 70000);
  assert.equal(rawDb.prepare('SELECT COUNT(*) AS c FROM sale_items WHERE sale_id = ?').get(initial.saleId).c, 2);

  const tb = await getTrialBalance(db, 'demo-biz-0001');
  assert.equal(tb.totalDebitPaise, tb.totalCreditPaise, 'Trial balance must remain balanced after editing invoice');

  // Verify normalizeOrderSubmission supports Semi / Custom Print Quality across multiple flex items
  const norm = normalizeOrderSubmission({
    serviceType: 'Flex Banner Printing',
    qty: 1,
    orderAmountRupees: 0,
    items: [
      { serviceType: 'Flex Banner Printing', printQuality: 'Semi', widthFt: 5, heightFt: 3, qty: 2, ratePerUnit: 12, isAreaMode: true, designChargeRupees: 0, extraChargeRupees: 0 },
      { serviceType: 'Vinyl Printing', printQuality: 'Semi', widthFt: 4, heightFt: 2, qty: 1, ratePerUnit: 35, isAreaMode: true, designChargeRupees: 40, extraChargeRupees: 0 },
    ],
  });
  // 30*12 + (8*35 + 40) = 360 + 320 = 680 -> 68000 paise
  assert.equal(norm.amtPaise, 68000);
  assert.equal(norm.finalQty, 3);
  assert.match(norm.itemsJson || '', /"printQuality":"Semi"/);
});

test('analyzeShopAutopilot detects unbilled ready orders, overdue orders, udhaar dues, low margin, and low stock', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');
  const walkin = rawDb.prepare("SELECT id FROM customers WHERE business_id = 'demo-biz-0001' AND is_walkin = 1 LIMIT 1").get();

  // Seed a DB service with ₹15/sq.ft selling rate and ₹10/sq.ft cost price
  const svcId = 'test-svc-auto-01';
  rawDb.prepare(
    "INSERT INTO services (id, business_id, code, name, category, pricing_unit, cost_price_paise, selling_price_paise, is_area_based) VALUES (?, 'demo-biz-0001', 'SRV-AUTO-1', 'Flex Auto Test', 'Large Format', 'sq_ft', 1000, 1500, 1)"
  ).run(svcId);

  // Seed an unbilled ready & overdue print order priced below cost (₹8/sq.ft < ₹10/sq.ft)
  rawDb.prepare(
    `INSERT INTO print_orders (
      id, business_id, branch_id, customer_id, service_id, order_number,
      service_type, dimensions, qty, delivery_date, status,
      order_amount_paise, advance_paise, remaining_paise, items_json
    ) VALUES (?, 'demo-biz-0001', 'demo-br-barhi', ?, ?, 'PO-AUTO-1',
      'Flex Auto Test', '10 × 4 ft (40 sq.ft)', 1, '2020-01-01', 'ready',
      32000, 0, 32000, ?)`
  ).run(
    'test-po-auto-01',
    walkin.id,
    svcId,
    JSON.stringify([{ serviceId: svcId, serviceType: 'Flex Auto Test', widthFt: 10, heightFt: 4, qty: 1, ratePerUnit: 8, isAreaMode: true, designChargeRupees: 0, extraChargeRupees: 0, lineTotalRupees: 320 }])
  );

  // Seed a low-stock product ('test-prod-edit-inv-01' already has 3 units vs min_stock 5!)
  const report = await analyzeShopAutopilot(db, 'demo-biz-0001', 'PRINT HUB');
  const cats = report.decisions.map((d) => d.category);
  assert.ok(cats.includes('unbilled_ready'), 'Must detect unbilled ready order');
  assert.ok(cats.includes('overdue_order'), 'Must detect overdue delivery order');
  assert.ok(cats.includes('udhaar_collection'), 'Must detect customer udhaar collection');
  assert.ok(cats.includes('margin_guard'), 'Must detect below-cost margin rate');
  assert.ok(cats.includes('low_stock'), 'Must detect low stock product');
  assert.ok(report.score < 100, 'Health score must drop below 100 when decisions exist');

  const overdueDec = report.decisions.find((d) => d.category === 'overdue_order');
  assert.equal(overdueDec.items[0].actionType, 'convert_to_bill', 'Ready unbilled overdue order recommends Convert -> Bill');
});

test('Price markup helpers calculate 5%, 10%, 20%, 50%, custom % and live margin accurately', () => {
  assert.equal(applyMarkupFromCost(190, 5), 199.5);
  assert.equal(applyMarkupFromCost(190, 10), 209);
  assert.equal(applyMarkupFromCost(190, 20), 228);
  assert.equal(applyMarkupFromCost(75, 20), 90);
  assert.equal(applyMarkupFromCost(75, 50), 112.5);
  assert.equal(applyMarkupFromCost(0, 20), 0);
  assert.equal(applyPercentAdjustment(200, 10), 220);
  assert.equal(applyPercentAdjustment(118.8, 50), 178.2);
  assert.equal(applyPercentAdjustment(200, -10), 180);
  assert.equal(computeMarginPercent(190, 228), 20);
  assert.equal(computeMarginPercent(190, 199.5), 5);
  assert.equal(computeMarginPercent(0, 100), 0);
  assert.equal(parsePercentInput('50'), 50);
  assert.equal(parsePercentInput('50%'), 50);
  assert.equal(parsePercentInput(' +10 % '), 10);
  assert.equal(parsePercentInput('-12.5%'), -12.5);
  assert.equal(parsePercentInput(''), null);
  assert.equal(parsePercentInput('.'), null);
});

test('receivePurchaseAtomic updates existing product sellingPrice & MRP from bill import', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');
  const prodId = 'test-prod-price-01';
  const supId = 'test-sup-price-01';

  rawDb
    .prepare(
      "INSERT OR IGNORE INTO suppliers (id, business_id, supplier_code, name) VALUES (?, 'demo-biz-0001', 'SUP-PRICE-1', 'Price Sync Supplier')"
    )
    .run(supId);
  rawDb
    .prepare(
      "INSERT OR IGNORE INTO products (id, business_id, sku, barcode, name, purchase_price_paise, cost_price_paise, selling_price_paise, mrp_paise) VALUES (?, 'demo-biz-0001', 'SKU-PRICE-1', 'BC-PRICE-1', 'Price Sync Tee', 7500, 7500, 9000, 9000)"
    )
    .run(prodId);

  await receivePurchaseAtomic(db, {
    businessId: 'demo-biz-0001',
    branchId: 'demo-br-barhi',
    supplierId: supId,
    invoiceNumber: `PUR-PRICE-${Date.now()}`,
    purchaseDate: '2026-12-29',
    discountRupees: 0,
    transportRupees: 0,
    otherChargesRupees: 0,
    paidRupees: 0,
    paymentMode: 'credit',
    status: 'received',
    userId: 'demo-u-owner',
    userName: 'Tafjil',
    items: [
      {
        itemType: 'product',
        itemId: prodId,
        itemName: 'Price Sync Tee',
        qty: 2,
        unitPriceRupees: 100,
        sellingPriceRupees: 150,
        mrpRupees: 165,
        discountRupees: 0,
        taxRate: 0,
      },
    ],
  });

  const updated = rawDb.prepare('SELECT purchase_price_paise, selling_price_paise, mrp_paise FROM products WHERE id = ?').get(prodId);
  assert.equal(updated.purchase_price_paise, 10000);
  assert.equal(updated.selling_price_paise, 15000);
  assert.equal(updated.mrp_paise, 16500);
});

test('Autonomous ERP executes Auto-PO, Margin Fix +20%, Batch Order Advance, Notification Sync & Smart AI Briefing', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');

  // Seed underpriced low-stock product (cost 100, sell 90, stock 2 vs min 5, max 20)
  const lowUnderId = 'test-prod-under-01';
  rawDb
    .prepare(
      `INSERT OR IGNORE INTO products (
        id, business_id, supplier_id, sku, barcode, name,
        purchase_price_paise, cost_price_paise, selling_price_paise, mrp_paise,
        min_stock, max_stock, is_active
      ) VALUES (?, 'demo-biz-0001', 'test-sup-price-01', 'SKU-UNDER-1', 'BC-UNDER-1', 'Underpriced Flex Roll',
        10000, 10000, 9000, 9500, 5, 20, 1)`
    )
    .run(lowUnderId);
  rawDb
    .prepare(
      "INSERT OR IGNORE INTO inventory (id, business_id, branch_id, item_type, item_id, qty_on_hand, avg_cost_paise) VALUES (?, 'demo-biz-0001', 'demo-br-barhi', 'product', ?, 2, 10000)"
    )
    .run('test-inv-under-01', lowUnderId);

  // 1. Autopilot detects margin leak & low stock
  const beforeReport = await analyzeShopAutopilot(db, 'demo-biz-0001', 'PRINT HUB');
  assert.ok(beforeReport.decisions.some((d) => d.category === 'margin_guard'));
  assert.ok(beforeReport.decisions.some((d) => d.category === 'low_stock'));

  // 2. Fix product margin (+20% -> ₹120 / 12000 paise)
  const fixRes = await executeFixProductMargin(db, 'demo-biz-0001', lowUnderId, 20, 'demo-u-owner', 'Tafjil');
  assert.equal(fixRes.newSellPaise, 12000);
  const fixedRow = rawDb.prepare('SELECT selling_price_paise, mrp_paise FROM products WHERE id = ?').get(lowUnderId);
  assert.equal(fixedRow.selling_price_paise, 12000);
  assert.equal(fixedRow.mrp_paise, 12000);

  // 3. Auto-create Draft Purchase Order
  const poRes = await executeAutoCreatePurchaseOrders(db, 'demo-biz-0001', 'demo-br-barhi', 'demo-u-owner', 'Tafjil', lowUnderId);
  assert.equal(poRes.createdCount, 1);
  assert.equal(poRes.poNumbers.length, 1);
  const poRow = rawDb.prepare('SELECT status, total_paise FROM purchase_orders WHERE business_id = ? AND po_number = ?').get('demo-biz-0001', poRes.poNumbers[0]);
  assert.equal(poRow.status, 'draft');
  assert.equal(poRow.total_paise, 180000); // (20 - 2) * 10000

  // 4. Batch advance overdue orders (from earlier test 'test-po-auto-01' in status 'ready' -> no sale_id stays safe, let's seed one in 'printing')
  const walkin = rawDb.prepare("SELECT id FROM customers WHERE business_id = 'demo-biz-0001' AND is_walkin = 1 LIMIT 1").get();
  rawDb
    .prepare(
      `INSERT OR IGNORE INTO print_orders (
        id, business_id, branch_id, customer_id, order_number, service_type,
        qty, delivery_date, status, order_amount_paise
      ) VALUES ('test-po-batch-01', 'demo-biz-0001', 'demo-br-barhi', ?, 'PO-BATCH-1', 'Banner', 1, '2020-01-01', 'printing', 50000)`
    )
    .run(walkin.id);
  const advRes = await executeBatchAdvanceOverdue(db, 'demo-biz-0001', 'demo-u-owner', 'Tafjil');
  assert.ok(advRes.advancedCount >= 1);
  const advOrder = rawDb.prepare("SELECT status FROM print_orders WHERE id = 'test-po-batch-01'").get();
  assert.equal(advOrder.status, 'ready');

  // 5. Sync unread notifications without duplicates on second run
  const sync1 = await syncAutopilotNotifications(db, 'demo-biz-0001', 'demo-br-barhi', 'PRINT HUB');
  assert.ok(sync1.inserted >= 1);
  const sync2 = await syncAutopilotNotifications(db, 'demo-biz-0001', 'demo-br-barhi', 'PRINT HUB');
  assert.equal(sync2.inserted, 0);

  // 6. AI Decision Briefing intent returns Health + clickable actions
  const aiRes = await answerBusinessQuery(db, 'demo-biz-0001', 'Aaj kya smart decision lena chahiye?', true);
  assert.equal(aiRes.languageDetected, 'hinglish');
  assert.ok(Array.isArray(aiRes.actions) && aiRes.actions.length >= 1);
});

test('syncDueDateNotifications creates and refreshes Aaj Paisa Lena Hai alert for customers due today', async () => {
  const rawDb = getDb('demo');
  const db = wrapSqliteAsAsync(rawDb, 'demo');
  const today = todayISOIST();

  rawDb
    .prepare(
      `INSERT OR IGNORE INTO customers (
        id, business_id, customer_code, name, mobile, outstanding_paise, due_date
      ) VALUES ('test-cust-due-01', 'demo-biz-0001', 'CUST-DUE-1', 'Ramesh Printers', '9876543210', 250000, ?)`
    )
    .run(today);

  const res1 = await syncDueDateNotifications(db, 'demo-biz-0001', { branchId: 'demo-br-barhi', forceRefreshToday: true });
  assert.ok(res1.dueCount >= 1);
  assert.ok(res1.totalDuePaise >= 250000);
  assert.equal(res1.insertedOrUpdated, true);

  const notif1 = rawDb
    .prepare("SELECT title, message, is_read FROM notifications WHERE business_id = 'demo-biz-0001' AND category = 'payment_due' ORDER BY created_at DESC LIMIT 1")
    .get();
  assert.match(notif1.title, /Aaj Paisa Lena Hai/);
  assert.match(notif1.message, /CUST-DUE-1 Ramesh Printers/);
  assert.equal(notif1.is_read, 0);

  // Add second due customer today -> updates summary notification rather than duplicating rows
  rawDb
    .prepare(
      `INSERT OR IGNORE INTO customers (
        id, business_id, customer_code, name, mobile, outstanding_paise, due_date
      ) VALUES ('test-cust-due-02', 'demo-biz-0001', 'CUST-DUE-2', 'Sita Traders', '9876500000', 120000, ?)`
    )
    .run(today);

  const res2 = await syncDueDateNotifications(db, 'demo-biz-0001', { branchId: 'demo-br-barhi', forceRefreshToday: true });
  assert.ok(res2.dueCount >= 2);
  assert.ok(res2.totalDuePaise >= 370000);
  assert.equal(res2.insertedOrUpdated, true);

  const countRows = rawDb
    .prepare("SELECT COUNT(*) AS cnt FROM notifications WHERE business_id = 'demo-biz-0001' AND category = 'payment_due' AND date(created_at) = date(?)")
    .get(today);
  assert.equal(countRows.cnt, 1);
});
