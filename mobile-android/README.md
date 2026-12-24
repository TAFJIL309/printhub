# PRINT HUB – Smart ERP Pro (Online Android App `.apk`)

Official Android wrapper for the **live online ERP (`https://printhub-ashen.vercel.app`)** — exact Android counterpart of the Windows Desktop `.exe` (`desktop/` `v1.2.2`).

## Key Details
- **App ID:** `in.printhub.erp.mobile` (completely separate, never conflicts with anything).
- **Live Cloud Sync:** Connects straight to `https://printhub-ashen.vercel.app` & your Supabase database — every Vercel update appears automatically inside the app!
- **Persistent Login:** Cookies flushed immediately on pause/stop so you stay logged in permanently.
- **Native Integrations:** Hardware Back button navigation, WhatsApp (`wa.me`), `tel:`, and `mailto:` open directly in native phone apps, plus automatic offline retry screen if internet drops.
- **Safe Login Note:** Inside Android WebView, Google OAuth may block sign-in with `disallowed_useragent`. Use your **Owner Email + Password** drawer on `/login` inside the APK for instant permanent login (or use Chrome → *Add to Home screen* if you prefer 1-tap Google login).
- **Zero Secrets:** Contains zero database keys, passwords, or `.env` values.
