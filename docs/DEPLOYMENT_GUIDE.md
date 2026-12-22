# PRINT HUB – SMART ERP PRO | Production Deployment Guide

## 1. Supabase PostgreSQL Setup
1. Create a new project in [Supabase Cloud](https://supabase.com/dashboard).
2. Run the migrations in order via Supabase CLI (`supabase db push`) or SQL Editor:
   - `supabase/migrations/0001_initial_schema.sql` (65 core + 6 support tables)
   - `supabase/migrations/0002_rls_policies.sql` (Row Level Security + private helper functions)
   - `supabase/migrations/0003_functions_triggers.sql` (triggers, balanced-journal constraint & security-invoker views)
   - `supabase/migrations/0004_storage_buckets.sql` (private buckets + scoped INSERT/SELECT/UPDATE policies)
   - *(Optional, Demo ONLY)* `supabase/migrations/0005_seed_demo.sql` — DO NOT run in production!
3. Run Supabase Security Advisors (`supabase db advisors`) to verify zero RLS issues.

## 2. Vercel Deployment
1. Push source code to a private GitHub repository.
2. Import into Vercel and configure Environment Variables (from `.env.example`):
   - `DATABASE_BACKEND=supabase`
   - `SESSION_SECRET=<64-char random hex>`
   - `NEXT_PUBLIC_SUPABASE_URL=<project url>`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon/publishable key>`
   - `SUPABASE_SERVICE_ROLE_KEY=<server-only secret key — NEVER prefix with NEXT_PUBLIC_>`
3. Optional integrations (leave blank until credentials are provisioned):
   - Razorpay (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`)
   - Cashfree (`CASHFREE_APP_ID`, `CASHFREE_SECRET_KEY`, `CASHFREE_WEBHOOK_SECRET`)
   - WhatsApp Business Cloud API (`WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`)
   - Mobile OTP SMS (`OTP_PROVIDER`, `SMS_API_KEY`, `SMS_SENDER_ID`)
   - SMTP Email (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`)
4. Attach your custom domain with HTTPS enabled.

## 3. PWA & Android Install
On Android Chrome / Desktop Edge/Chrome, open the HTTPS site and tap **Install App / Add to Home Screen**. The service worker (`public/sw.js`) caches core assets and POS queues bills locally during brief internet drops.

## 4. Security & GST Checklist
- Change default passwords before live use.
- Verify GSTIN, HSN/SAC codes, and tax slabs with your Chartered Accountant before enabling GST invoicing.
- Never commit `.env.local` or backup JSON files to public Git repos.
