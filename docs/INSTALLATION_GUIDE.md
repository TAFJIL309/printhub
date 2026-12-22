# PRINT HUB – SMART ERP PRO | Installation Guide

## Prerequisites
- **Node.js** 22+ (tested on Node v26.15.1; built-in `node:sqlite` requires Node 22.5+)
- **npm** 10+

## Quick Local Setup (Zero External Cloud Required)
```bash
# 1. Unzip or open the project folder
cd print-hub-smart-erp-pro

# 2. Install dependencies
npm install --legacy-peer-deps

# 3. Copy environment template
copy .env.example .env.local   # Windows
# cp .env.example .env.local   # macOS / Linux

# 4. Run automated verification tests
npm test

# 5. Start development server
npm run dev
```

Open `http://localhost:3000`.

### Default Isolated Workspaces
1. **Demo Mode (`data/print_hub_demo.db`)** — Pre-loaded with realistic Barhi shop demo data:
   - Owner: `owner@printhub.in` / `PrintHub@123`
   - Cashier: `cashier@printhub.in` / `Cashier@123`
   - Designer: `designer@printhub.in` / `Design@123`
   - Operator: `operator@printhub.in` / `Print@123`
   - Accountant: `accountant@printhub.in` / `Accounts@123`
2. **Production Shop Mode (`data/print_hub_prod.db`)** — Strictly empty isolated workspace. Visit `/setup` to enter your real shop name, GSTIN (optional), address, and Owner password. Demo records NEVER mix with production data.
