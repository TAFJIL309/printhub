# PRINT HUB – SMART ERP PRO

> **All Types of Printing Solutions** · Barhi – 825405, Jharkhand, India  
> *Powered by **OrinaTech** — Technology Beyond Tomorrow*

![Next.js](https://img.shields.io/badge/Next.js-15.5-0F172A?logo=next.js)
![React](https://img.shields.io/badge/React-19-06B6D4?logo=react)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-2563EB?logo=typescript)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Supabase-10B981?logo=postgresql)
![Desktop](https://img.shields.io/badge/Windows-.EXE%20Electron-EC4899)
![Currency](https://img.shields.io/badge/Currency-INR%20%E2%82%B9-FACC15)

A complete, production-ready, full-stack **ERP, POS Billing, Print Order Production & Shop Management System** built specifically for Indian printing presses, flex/signage shops, digital service centers, and stationery retail businesses.

---

## Live Links & Downloads

| Resource | Link |
| --- | --- |
| **Live Web App (Vercel)** | https://printhub-ashen.vercel.app |
| **Windows Installer (`.exe`)** | [Releases → Latest (`PRINT-HUB-ERP-Setup-*.exe`)](https://github.com/TAFJIL309/printhub/releases/latest) |
| **Windows Portable (`.exe`)** | [Releases → Latest (`PRINT-HUB-ERP-Portable-*.exe`)](https://github.com/TAFJIL309/printhub/releases/latest) |
| **Cloud Build Workflow** | [`.github/workflows/build-windows-exe.yml`](.github/workflows/build-windows-exe.yml) |

> Note: Repository is private — sign in to GitHub (`TAFJIL309`) to download release assets.

---

## Key Features & Modules

### 1. Fast POS Counter Billing & Big UPI QR Popup
- **Unified Cart:** Mix retail products and printing services (sq.ft flex banners, visiting cards, lamination, stationery) in a single atomic invoice.
- **Smart Auto Split Payment:** Enter less than Grand Total → second payment selector automatically opens (strictly excluding primary mode — Cash on top defaults to UPI below and vice versa).
- **Big 240×240 px UPI QR Popup:** Clicking **Complete Sale** with UPI opens a large scannable QR popup with exact payable amount, payee name, UPI ID, split breakdown, and UTR reference field before generating the invoice.
- **Duplicate-Click Merging:** Repeatedly tapping a product/service auto-increments quantity (`+1 → +2 → +3`).
- **Offline Billing Queue:** Saves bills locally if internet drops and automatically syncs with idempotency keys when connection returns.
- **Atomic Post-Sale Automation:** Generates invoice, deducts stock, updates customer khata, records cash/bank/UPI ledger, calculates tax & COGS, creates production job card, and prepares WhatsApp bill sharing.

### 2. Automatic Flex & Banner Calculator + 44+ Printing Services
- Pre-seeded with **44 Indian print-shop services** (Flex, Backlit/Frontlit, Vinyl, One Way Vision, Sunboard, Acrylic/Glow/LED Sign, Visiting/Wedding Cards, Bill Book, Letterhead, Standee, PVC Card, Mug/T-Shirt, Stamp, Lamination, Binding, Xerox, Passport Photo, Document Scan & more).
- Live dimension conversion (**ft / in / cm / m**), visual size preview, wastage/design/eyelet/pasting/installation charges, and persistent DB-synced master rates.

### 3. Smart Purchase Bill Scanner (PDF / Excel / CSV / Photo OCR)
- Upload any **Supplier Invoice PDF**, **Excel/CSV sheet**, or **Bill Photo** (browser OCR via `tesseract.js` + `unpdf` + `xlsx`).
- Automatically extracts **Supplier Name, Mobile, GSTIN, Address, Invoice #, Date, and ALL line items**.
- Automatically matches existing suppliers/products — or **creates missing Suppliers & Products automatically** — and updates **Inventory stock, Weighted Cost, Supplier Ledger, Purchase Accounts, and double-entry Journal Entries** in one transaction.

### 4. Retail Products & Automatic Product Photo Generator
- Full SKU, barcode (`CODE39` / `CODE128`), HSN, Cost/MRP/Retail/Wholesale pricing, variants, rack location, and bulk stock updates.
- **1-Click Auto Photo Generation:** Click the ✨ **Auto Photo** button on any product (e.g., `mug`, `A4 Paper`, `Wedding Card`) to generate a clean studio product photo and store it permanently in private cloud storage — instantly shown across Products and POS Billing cards.

### 5. Print Orders, Job Cards & Quotations
- Full production workflow (`New Order → Design Pending → Designing → Approved → Printing → Finishing → QC → Ready → Delivered`) with printable QR job cards and 1-click **Convert Order to Bill**.
- **Quotations & Estimates** with built-in sq.ft calculator, live preview, crisp **A4 / A5 WYSIWYG PDF**, **WhatsApp PNG Photo**, solid black PRINT HUB logo for white paper, and 1-click convert to invoice.

### 6. Full CRUD (Edit & Delete) Everywhere
- Safe **Edit & Delete** with custom confirmation modals (no native browser alerts) across:
  - Customers (Walk-in safe-locked) · Suppliers · Products · Raw Materials · Expenses (auto ledger reversal) · Staff · Quotations · Print Orders · Services · Authorized Google Accounts · UPI & Bank Accounts.
- Posted invoices use **accounting reversal (Cancel with reason)** to preserve audit integrity.

### 7. Accounting, Cash Closing, Staff & GST
- True **Double-Entry Accounting**: Chart of Accounts, Cash Book, Bank Book, UPI Ledger, Journal Entries, Trial Balance, P&L Statement, Balance Sheet.
- **Daily Cash Closing** with shortage/excess calculation and authorized reopen log.
- **Digital Khata** (Customer & Supplier ledgers), multi-invoice payment allocation, WhatsApp reminders.
- **Staff, Attendance & Payroll** with overtime, incentives, advance deductions & salary slips.
- **GST Ready:** CGST / SGST / IGST, tax-inclusive/exclusive pricing, HSN/SAC, GSTR-1 & GSTR-3B summaries.

### 8. Google Sign-In, Permanent Session & Self-Service RBAC
- Clean **Continue with Google** login screen (OAuth via Supabase Auth).
- **Strict Allowlist:** Only authorized emails listed in **`/permissions`** can sign in.
- **Self-Service Management:** Owner can **Add, Edit Name/Role, Pause/Activate, or Remove** any Google email right from **More & Admin → Permissions** (`/permissions`).
- **Permanent 365-Day Sliding Session:** Stays signed in across browser/PC restarts until you manually click **Logout**. Transient DB errors never clear your cookie.
- Full **RBAC Permission Matrix** enforced on every server API route.

### 9. Windows Desktop `.exe` + PWA + Auto-Update
- **Safe Cloud Wrapper Architecture:** Zero database keys or secrets stored inside the `.exe`.
- Built automatically in the cloud via **GitHub Actions (`windows-latest`)**:
  - `PRINT-HUB-ERP-Setup-*.exe` (NSIS installer with Desktop & Start Menu shortcuts + Uninstall)
  - `PRINT-HUB-ERP-Portable-*.exe` (no installation needed)
- **Auto-Update:** Web/PWA updates silently via Service Worker (`v7`) on every Vercel deploy; `.exe` checks `/api/desktop/version` every 30 min and prompts when a newer desktop shell is released.
- **Offline + Online:** Service Worker caches visited pages and read-only catalog APIs (`/api/products`, `/api/services`, `/api/customers`, `/api/payments`), while POS bills queue offline and auto-sync when internet returns.
- Desktop shortcut: **`Ctrl + Shift + U`** to change server URL anytime.

---

## System Architecture

```mermaid
flowchart LR
  User["Browser / PWA / Windows .EXE"] -->|HTTPS| Vercel["Vercel Next.js 15 App (bom1 Mumbai)"]
  User -->|OAuth| Google["Google OAuth 2.0"]
  Google --> SupaAuth["Supabase Auth"]
  SupaAuth --> Callback["/auth/callback (Allowlist Check)"]
  Callback --> Vercel
  Vercel -->|Pooled TLS| PG["Supabase PostgreSQL (ap-south-1)"]
  Vercel -->|Service Role| Storage["Supabase Storage (5 Private Buckets)"]
  GH["GitHub main"] -->|Auto Deploy| Vercel
  GH -->|Actions windows-latest| Exe["GitHub Releases (.exe)"]
  User -.->|Offline Queue| Local["LocalStorage + Service Worker v7"]
```

---

## Tech Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | Next.js 15.5 (App Router), React 19, TypeScript, Tailwind CSS 3.4, Lucide Icons, Framer Motion, Recharts |
| **Backend** | Next.js Route Handlers (REST API), Zod Validation, Server-Side RBAC, Atomic DB Transactions |
| **Database** | PostgreSQL (Supabase Cloud `ap-south-1`) + SQLite fallback for isolated local dev/demo |
| **Storage** | Supabase Storage (private buckets for product images, design files, receipts & invoice PDFs) |
| **Auth** | Supabase Auth (Google OAuth PKCE) + HMAC-signed `httpOnly` 365-day sliding sessions |
| **Documents & OCR** | `jspdf`, `jspdf-autotable`, `html2canvas`, `qrcode`, `jsqr`, `xlsx`, `unpdf`, `tesseract.js` |
| **Desktop** | Electron 35 + electron-builder 26 (NSIS & Portable x64) |
| **Hosting & CI/CD** | Vercel (`bom1` Mumbai region) + GitHub Actions |

---

## Environment Variables

Copy `.env.example` to `.env.local` (never commit `.env.local` or secrets!):

```env
# Database Mode ("supabase" or "local")
DATABASE_BACKEND=supabase

# Session signing secret (on Vercel, SUPABASE_JWT_SECRET is also supported as fallback)
SESSION_SECRET=your-strong-random-secret

# Supabase Cloud (automatically injected on Vercel by the Supabase Marketplace integration)
NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
DATABASE_URL=<postgres-pooler-url>      # Vercel POSTGRES_URL also supported automatically
SUPABASE_SERVICE_ROLE_KEY=<server-only-service-role-key>

# Canonical App URL
NEXT_PUBLIC_APP_URL=https://printhub-ashen.vercel.app
NEXT_PUBLIC_DEFAULT_TIMEZONE=Asia/Kolkata

# Optional Integrations (graceful fallback when omitted)
# RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, RAZORPAY_WEBHOOK_SECRET
# CASHFREE_APP_ID, CASHFREE_SECRET_KEY, CASHFREE_WEBHOOK_SECRET, CASHFREE_ENV
# WHATSAPP_API_URL, WHATSAPP_PHONE_NUMBER_ID, WHATSAPP_ACCESS_TOKEN
# OTP_PROVIDER, SMS_API_KEY, SMS_SENDER_ID
# SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM
```

---

## Local Development

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env.local

# 3. Run typecheck & development server
npm run typecheck
npm run dev
# Open http://localhost:3000

# 4. Production build
npm run build
npm run start
```

---

## Google Sign-In Setup (One-Time)

1. In **Google Cloud Console** → Credentials → Create **OAuth 2.0 Client ID (Web application)**:
   - Authorized redirect URI: `https://<your-project-ref>.supabase.co/auth/v1/callback`
2. In **Supabase Dashboard** → **Authentication → Providers → Google**:
   - Enable Google and paste Client ID & Client Secret.
3. In **Supabase Dashboard** → **Authentication → URL Configuration**:
   - Site URL: `https://printhub-ashen.vercel.app`
   - Redirect URLs:
     - `https://printhub-ashen.vercel.app/auth/callback`
     - `http://localhost:3000/auth/callback`
4. Authorize staff/owner emails in **`/permissions`** (`More & Admin → Permissions`).

---

## Building the Windows `.exe`

### Option A: Cloud Build via GitHub Actions (Recommended)
1. Go to **GitHub → Actions → Build Windows EXE → Run workflow**.
2. Optionally specify `app_url` (defaults to `https://printhub-ashen.vercel.app`) and `release_tag` (e.g., `v1.2.0`).
3. Download `PRINT-HUB-ERP-Setup-<version>.exe` or `PRINT-HUB-ERP-Portable-<version>.exe` from **Releases**.

### Option B: Build Locally on Windows
```powershell
cd desktop
npm install
npm run build:exe       # NSIS Installer
npm run build:portable  # Portable EXE
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl + K` | Global Search (Invoices, Customers, Products, Orders) |
| `F1` / `?` | Keyboard Shortcuts Guide |
| `F2` | Focus POS Search / Barcode Scanner |
| `F4` | Open Flex & Banner Calculator |
| `F7` | Hold Current Bill |
| `F9` / `Ctrl + Enter` | Complete Sale (opens Big QR Popup if UPI selected) |
| `Alt + H / B / O / I / C / K / P / E / R` | Quick navigation across core modules |
| `Ctrl + Shift + U` *(Desktop `.exe`)* | Change connected server URL |

---

## Security & Data Integrity

- **Zero hardcoded secrets** — `.env*`, `*.db*`, `data/backups/*`, and `uploads/*` are strictly gitignored.
- **Strict Google OAuth allowlist** — unauthorized emails are rejected at `/auth/callback`.
- **Server-side RBAC** enforced across all API routes (`requireAuth`, `requirePermission`).
- **Atomic PostgreSQL transactions** for sales, purchases, returns, expense reversals, and payments.
- **No fake payment confirmations** — manual UPI QR always prompts staff verification; automated webhook verification activates only when Razorpay/Cashfree credentials are configured.
- **Non-destructive Backup & Restore** preserving user accounts, roles, audit logs, and historical financial integrity.

---

## Folder Structure

```text
├── .github/workflows/      # Cloud Windows .exe CI/CD workflow
├── desktop/                # Safe Electron Windows wrapper + build config & icon
├── docs/                   # Additional documentation & Hindi guides
├── public/                 # PWA manifest, Service Worker (v7), icons, images
├── src/
│   ├── app/
│   │   ├── (app)/          # Authenticated ERP screens (POS, Orders, Products, Purchases, Accounting...)
│   │   ├── api/            # REST API routes (auth, pos, products, purchases, admin, reports...)
│   │   ├── auth/callback/  # Google OAuth PKCE callback & allowlist handler
│   │   ├── login/          # Clean Google Sign-In screen
│   │   └── setup/          # First-time shop initialization
│   ├── components/         # AppShell, PrintHubLogo, FlexCalculator, QR, UI primitives
│   └── lib/                # Auth, DB adapter, accounting, document/bill parser, exports, offline queue
├── supabase/migrations/    # PostgreSQL schema & RLS migrations
├── tests/                  # Automated ERP tests
└── vercel.json             # Vercel Mumbai (bom1) config & function timeout
```

---

## Branding & Contact

**PRINT HUB – SMART ERP PRO**  
*All Types of Printing Solutions*  
Dhanbad Road, Opposite N.H. Office, Barhi – 825405, Jharkhand, India  
📱 `+91 7250016902` · ✉️ `printhub725@gmail.com`

*Powered by **OrinaTech** — Technology Beyond Tomorrow*
