# PRINT HUB – SMART ERP PRO | API Documentation

All endpoints are served under `/api/**` as Next.js Server Route Handlers with Zod server-side validation, HttpOnly HMAC-signed session cookies, and server-side RBAC permission checks.

## Authentication & Workspace
| Method | Endpoint | Permission | Description |
| --- | --- | --- | --- |
| POST | `/api/auth/login` | Public | Email/password login (`workspaceMode: "demo" \| "production"`). Enforces 5-attempt lockout & logs device history. |
| POST | `/api/auth/logout` | Session | Revokes active session & clears cookie. |
| GET | `/api/auth/me` | Public | Returns active user, permissions, business profile, branches & external integration status. |
| POST | `/api/auth/setup` | Public | Initializes isolated empty Production Workspace (`print_hub_prod.db`). |
| POST | `/api/auth/forgot-password` | Public | Checks configured SMTP / Supabase Auth provider (never fakes email delivery). |
| GET / DELETE | `/api/auth/sessions` | Session | Lists active devices & login history; revokes remote sessions. |
| POST | `/api/auth/switch-workspace` | Public | Switches to isolated Demo Mode or flags Production login requirement. |

## Core ERP & POS
| Method | Endpoint | Permission | Description |
| --- | --- | --- | --- |
| GET | `/api/dashboard` | Session | Returns all 24 live KPIs, chart datasets, date-range filters (`today`, `yesterday`, `7d`, `30d`, `this_month`, `last_month`, `this_year`, `custom`), low stock & delivery queue. |
| POST | `/api/pos/sale` | `create_bills` (`give_discounts` if discounted) | **Atomic ACID transaction**: idempotency key check, invoice numbering, negative-stock guard, stock deduction, invoice snapshot, customer ledger, payments, GST record, double-entry journal + COGS, optional print order & low-stock alert. |
| GET / POST / DELETE | `/api/pos/hold` | `create_bills` | Hold & resume draft counter bills. |
| GET / DELETE | `/api/invoices` | Session / `cancel_bills` | Search invoice history; cancel invoice with reason & reversal journal entry. |
| GET | `/api/invoices/[id]` | Session | Full invoice detail + items + business + default bank + default UPI + preferences. |
| GET / POST | `/api/products` | Session / `manage_inventory` | Lists products (hides cost prices unless `view_purchase_prices`); creates SKU + barcode + opening stock. |
| GET / PATCH / DELETE | `/api/products/[id]` | Session / `manage_inventory` | Product details, branch stock, movement history, edit & soft archive. |
| POST | `/api/products/import` | `manage_inventory` | Bulk CSV/Excel product import. |
| GET / POST | `/api/services` | Session / `change_settings` | Lists/creates printing services across all 12 pricing units. |
| GET / POST | `/api/inventory` | Session / `manage_inventory` (`transfer_stock`) | Branch stock view, physical stock adjustments & inter-branch transfers. |
| GET / POST | `/api/raw-materials` | Session / `manage_inventory` | Roll width/length/sq.ft tracking, wastage & offcuts. |
| GET / POST | `/api/customers` | `access_customer_data` | CRM list, mobile lookup & customer creation. |
| GET | `/api/customers/[id]` | `access_customer_data` | Full customer profile, digital khata ledger, invoices, orders & files. |
| GET / POST | `/api/suppliers` | Session / `manage_inventory` | Suppliers list, ledger & creation. |
| GET / POST | `/api/purchases` | Session / `manage_inventory` | Atomic purchase receipt (stock, weighted avg cost, Inventory Asset debit, supplier ledger), POs & purchase returns. |
| GET / POST | `/api/orders` | Session | Print orders & auto-generated QR job cards. |
| GET / PATCH | `/api/orders/[id]` | Session | Order detail, Kanban stage move, approval & raw material consumption deduction. |
| GET / POST / PATCH | `/api/design-files` | Session | Secure private upload/download/approval for JPG, PNG, PDF, SVG, CDR, PSD, AI files. |
| GET / POST | `/api/quotations` | Session | Quotations (no stock deduction) & one-click conversion to invoice + print job. |
| GET / POST | `/api/payments` | Session | Payments, multi-invoice allocations, bank accounts, UPI IDs & gateway readiness. |
| GET / POST | `/api/expenses` | Session / `add_expenses` | Expenses & double-entry operating expense postings. |
| GET / POST | `/api/accounting` | `view_profit` / `change_settings` | Trial Balance, P&L, Balance Sheet, Cash Book & manual balanced journal entries. |
| GET / POST | `/api/cash-closing` | Session / `change_settings` | Daily cash closing variance calc & authorized day reopen with audit log. |
| GET / POST | `/api/staff` | Session / `manage_employees` | Employees, daily attendance & attendance-linked payroll posting. |
| GET / POST | `/api/returns` | Session / `edit_bills` | Sales returns with max-qty validation & damaged vs resellable stock routing. |
| GET / POST | `/api/branches` | Session / `manage_branches` | Multi-branch overview & branch CRUD. |
| GET / POST | `/api/machines` | Session / `manage_inventory` | Machines registry & maintenance logs. |
| POST | `/api/ai` | Session | **PRINT HUB AI** authorized EN/HI/Hinglish business query engine. |
| GET / POST | `/api/reports` | `export_reports` | Sales, inventory, financial, dues, production & GST reports. |
| GET / POST | `/api/admin` | Session / Owner | Global search, notifications, templates, RBAC toggles, audit logs, settings & backup creation. |
| POST | `/api/admin/restore` | Owner | Creates pre-restore safety snapshot & restores backup atomically. |
