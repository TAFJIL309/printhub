# PRINT HUB – SMART ERP PRO | UI & Design System

- **Canvas:** `#F5F7FC` (Light) / `#0B1326` (Dark)
- **Elevated Card:** `#FFFFFF` (Light) / `#131D33` (Dark), `18px` rounded corners (`rounded-card`), soft ambient shadow.
- **Primary Brand & CMYK Palette:**
  - Deep Navy: `#0F172A`
  - Electric Blue: `#2563EB`
  - Cyan: `#06B6D4`
  - Magenta: `#EC4899`
  - Golden Yellow: `#FACC15`
  - Emerald Green: `#10B981`
  - Purple: `#8B5CF6`
  - Danger Red: `#EF4444`
- **Typography:** `Plus Jakarta Sans` (Headings), `Inter` (Body), `Noto Sans Devanagari` (Hindi), `Red Hat Mono` (Invoice IDs, HSN/SAC, Dimensions, Tabular Numbers).
- **Signature Brand Mark:** Isometric CMYK ribbon logo (`src/components/brand/PrintHubLogo.tsx`) faithfully recreating the original `PRINT HUB` brand mark + CMYK hairline underline bar.
- **Desktop:** Collapsible 258px sidebar rail, sticky glass top header, Ctrl+K global search, multi-column responsive dashboard, split POS billing.
- **Mobile (Android-style):** Fixed bottom navigation bar (`Home`, `Billing`, floating gradient `Quick Add FAB`, `Manage`, `More`), slide-out full module drawer, floating checkout cart bar.
- **Themes:** Light Mode, Dark Mode, System Theme.
- **Print Styles:** `@media print` stylesheets for A4, A5, 58mm Thermal, 80mm Thermal, Barcode Labels, and QR Job Cards.
