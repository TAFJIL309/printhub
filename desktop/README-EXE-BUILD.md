# PRINT HUB – Live Deploy (Vercel) + Safe Windows `.exe` Guide

Ye setup **Option 2 (Safe Cloud Wrapper)** hai:
- Saare database keys (`DATABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`) **sirf Vercel server** par safe rehte hain.
- Windows `.exe` (~75–90 MB) ke andar **koi secret key nahi** hoti.
- Koi bhi naya update Vercel par deploy karte hi sabhi shop PCs mein turant update mil jata hai (dobara `.exe` install nahi karna padta).

---

## Step 1: App ko Vercel par Deploy Karo (HTTPS Link Lena)

1. Apne GitHub account par ek **private repository** banao aur `c:\project` push karo (`.gitignore` already `.env.local`, `data/`, `uploads/`, `desktop/dist` ignore karta hai — koi secret push nahi hoga).
2. [vercel.com](https://vercel.com) par jao → **Add New → Project** → apna GitHub repo select karo.
   - Framework Preset: **Next.js** (auto-detected)
   - Region: **`bom1` (Mumbai)** (`vercel.json` mein pehle se set hai!)
3. **Environment Variables** mein `.env.local` se ye values add karo (Production scope):
   - `DATABASE_BACKEND=supabase`
   - `SESSION_SECRET=<strong 64-char random hex>`
   - `NEXT_PUBLIC_SUPABASE_URL=<your url>`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<your publishable key>`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY=<your anon key>`
   - `DATABASE_URL=<your session/transaction pooler URL>`
   - `SUPABASE_SERVICE_ROLE_KEY=<your service role key>`
   - *(Optional later: Razorpay, Cashfree, WhatsApp Cloud API, SMTP, SMS OTP)*
4. **Deploy** click karo → Deploy complete hone par aapko live HTTPS URL milega, jaise:
   `https://print-hub-smart-erp.vercel.app`
5. Live URL browser mein khol kar Login verify karo.

> **Tip:** Vercel par local filesystem temporary hota hai, isliye `/backup` page se backup banane ke baad **Download** icon se `.json` file apne PC/Google Drive par zaroor save karo. (Uploaded design files & product images already private cloud Storage buckets mein safe rehte hain!)

---

## Step 2: Safe Windows `.exe` Installer Banao

*(Optional)* Agar aap chahte ho `.exe` open karte hi seedha aapka Vercel URL khule, to **`desktop/config.json`** mein daal do:
```json
{
  "appUrl": "https://print-hub-smart-erp.vercel.app"
}
```
*(Agar khali `""` chhodoge, to pehli baar `.exe` kholte hi Sundar URL Setup Screen khulegi jahan aap ek baar URL paste kar sakte ho — baad mein `Ctrl+Shift+U` se kabhi bhi change kar sakte ho!)*

PowerShell mein ye 3 commands chalao:
```powershell
cd c:\project\desktop
npm.cmd install
npm.cmd run build:exe
```

Installer ready ho jayega yahan:
```
c:\project\desktop\dist\PRINT-HUB-ERP-Setup-1.0.0.exe
```

*(Portable bina-install wala `.exe` chahiye to `npm.cmd run build:portable` chalao.)*

---

## Features Built into `PRINT-HUB-ERP-Setup.exe`
- Native Windows window + Desktop & Start Menu shortcuts + clean Uninstall
- Single-instance lock (icon dobara click karne par wahi window focus hoti hai)
- Print support (`window.print()` A4 / A5 / 58mm / 80mm thermal printers)
- `wa.me`, `tel:`, `mailto:` aur external links seedha OS browser/WhatsApp mein khulte hain
- Offline/disconnect retry screen + `Ctrl+R` / `Ctrl+Shift+R` refresh + `Ctrl+Shift+U` change server URL
- Zero secrets inside `.exe` (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`)
