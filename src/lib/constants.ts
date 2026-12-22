export const BRAND = {
  name: 'PRINT HUB',
  fullName: 'PRINT HUB – SMART ERP PRO',
  tagline: 'All Types of Printing Solutions',
  category: 'Printing, Digital Services & Retail',
  mobile: '+91 7250016902',
  email: 'printhub725@gmail.com',
  address: 'Dhanbad Road, Opposite N.H. Office, Barhi – 825405, Jharkhand, India.',
  city: 'Barhi',
  state: 'Jharkhand',
  pincode: '825405',
  country: 'India',
  currency: 'INR',
  currencySymbol: '₹',
  timezone: 'Asia/Kolkata',
  dateFormat: 'DD-MM-YYYY',
  poweredBy: 'OrinaTech',
  poweredTagline: 'Technology Beyond Tomorrow',
} as const;

export const COLORS = {
  deepNavy: '#0F172A',
  electricBlue: '#2563EB',
  cyan: '#06B6D4',
  magenta: '#EC4899',
  goldenYellow: '#FACC15',
  emeraldGreen: '#10B981',
  purple: '#8B5CF6',
  dangerRed: '#EF4444',
  canvasBg: '#F5F7FC',
} as const;

export const PRICING_UNITS = [
  { key: 'sq_ft', label: 'Square Feet (sq ft)', short: 'sq.ft', isArea: true },
  { key: 'sq_in', label: 'Square Inch (sq in)', short: 'sq.in', isArea: true },
  { key: 'running_ft', label: 'Running Feet (rft)', short: 'rft', isArea: false },
  { key: 'sq_m', label: 'Square Meter (sq m)', short: 'sq.m', isArea: true },
  { key: 'piece', label: 'Per Piece', short: 'pc', isArea: false },
  { key: 'page', label: 'Per Page', short: 'pg', isArea: false },
  { key: 'copy', label: 'Per Copy', short: 'copy', isArea: false },
  { key: 'sheet', label: 'Per Sheet', short: 'sheet', isArea: false },
  { key: 'set', label: 'Per Set', short: 'set', isArea: false },
  { key: 'bundle', label: 'Per Bundle', short: 'bundle', isArea: false },
  { key: 'thousand', label: 'Per Thousand', short: '1000', isArea: false },
  { key: 'fixed', label: 'Fixed Price', short: 'fixed', isArea: false },
] as const;

export type PricingUnitKey = (typeof PRICING_UNITS)[number]['key'];

export const ALL_PERMISSIONS = [
  { key: 'create_bills', label: 'Create Bills', category: 'Billing' },
  { key: 'edit_bills', label: 'Edit Bills', category: 'Billing' },
  { key: 'cancel_bills', label: 'Cancel Bills', category: 'Billing' },
  { key: 'give_discounts', label: 'Give Discounts', category: 'Billing' },
  { key: 'view_purchase_prices', label: 'View Purchase Prices', category: 'Inventory' },
  { key: 'view_profit', label: 'View Profit & Margins', category: 'Finance' },
  { key: 'manage_inventory', label: 'Manage Inventory', category: 'Inventory' },
  { key: 'add_expenses', label: 'Add Expenses', category: 'Finance' },
  { key: 'access_customer_data', label: 'Access Customer Data', category: 'CRM' },
  { key: 'manage_employees', label: 'Manage Employees', category: 'HR' },
  { key: 'export_reports', label: 'Export Reports', category: 'Reports' },
  { key: 'change_settings', label: 'Change Settings', category: 'Admin' },
] as const;

export type PermissionKey = (typeof ALL_PERMISSIONS)[number]['key'];

export const DEFAULT_ROLES: Array<{
  slug: string;
  name: string;
  description: string;
  permissions: PermissionKey[];
}> = [
  {
    slug: 'owner',
    name: 'Owner',
    description: 'Full unrestricted control over the shop, finances, and settings.',
    permissions: ALL_PERMISSIONS.map((p) => p.key),
  },
  {
    slug: 'admin',
    name: 'Admin',
    description: 'Administrative control over daily operations, staff, inventory, and reports.',
    permissions: [
      'create_bills', 'edit_bills', 'cancel_bills', 'give_discounts',
      'view_purchase_prices', 'view_profit', 'manage_inventory', 'add_expenses',
      'access_customer_data', 'manage_employees', 'export_reports',
    ],
  },
  {
    slug: 'manager',
    name: 'Manager',
    description: 'Shop manager handling billing, stock, orders, expenses, and staff attendance.',
    permissions: [
      'create_bills', 'edit_bills', 'give_discounts', 'manage_inventory',
      'add_expenses', 'access_customer_data', 'export_reports',
    ],
  },
  {
    slug: 'accountant',
    name: 'Accountant',
    description: 'Accounting, GST, expenses, reports, and profit verification.',
    permissions: ['view_purchase_prices', 'view_profit', 'add_expenses', 'access_customer_data', 'export_reports'],
  },
  {
    slug: 'cashier',
    name: 'Cashier',
    description: 'Counter POS billing, payment collection, and customer lookup.',
    permissions: ['create_bills', 'give_discounts', 'access_customer_data'],
  },
  {
    slug: 'designer',
    name: 'Designer',
    description: 'Design files, print order queue, and proof approvals.',
    permissions: ['access_customer_data'],
  },
  {
    slug: 'operator',
    name: 'Printing Operator',
    description: 'Production job queue, machines, and raw material consumption.',
    permissions: ['manage_inventory'],
  },
  {
    slug: 'sales_staff',
    name: 'Sales Staff',
    description: 'Quotations, retail billing, and customer follow-ups.',
    permissions: ['create_bills', 'access_customer_data'],
  },
];

export const PRINT_ORDER_STATUSES = [
  { key: 'new_order', label: 'New Order', color: '#2563EB', bg: 'bg-blue-500/10 text-blue-700 dark:text-blue-300' },
  { key: 'design_pending', label: 'Design Pending', color: '#8B5CF6', bg: 'bg-purple-500/10 text-purple-700 dark:text-purple-300' },
  { key: 'designing', label: 'Designing', color: '#EC4899', bg: 'bg-pink-500/10 text-pink-700 dark:text-pink-300' },
  { key: 'waiting_approval', label: 'Waiting Approval', color: '#D97706', bg: 'bg-amber-500/10 text-amber-700 dark:text-amber-300' },
  { key: 'approved', label: 'Approved', color: '#06B6D4', bg: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300' },
  { key: 'printing', label: 'Printing', color: '#2563EB', bg: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' },
  { key: 'finishing', label: 'Finishing', color: '#7C3AED', bg: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
  { key: 'quality_check', label: 'Quality Check', color: '#0891B2', bg: 'bg-sky-500/10 text-sky-700 dark:text-sky-300' },
  { key: 'ready', label: 'Ready', color: '#10B981', bg: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  { key: 'out_for_delivery', label: 'Out for Delivery', color: '#0D9488', bg: 'bg-teal-500/10 text-teal-700 dark:text-teal-300' },
  { key: 'delivered', label: 'Delivered', color: '#059669', bg: 'bg-green-500/10 text-green-700 dark:text-green-300' },
  { key: 'cancelled', label: 'Cancelled', color: '#EF4444', bg: 'bg-red-500/10 text-red-700 dark:text-red-300' },
  { key: 'returned', label: 'Returned', color: '#F97316', bg: 'bg-orange-500/10 text-orange-700 dark:text-orange-300' },
] as const;

export const EXPENSE_CATEGORIES = [
  'Shop Rent',
  'Electricity',
  'Internet',
  'Employee Salary',
  'Transportation',
  'Printing Maintenance',
  'Machine Repair',
  'Fuel',
  'Packaging',
  'Advertising',
  'Tea and Food',
  'Office Supplies',
  'Miscellaneous',
] as const;

export const PAYMENT_METHODS = [
  { code: 'cash', label: 'Cash' },
  { code: 'upi', label: 'UPI' },
  { code: 'qr', label: 'QR Code' },
  { code: 'bank_transfer', label: 'Bank Transfer' },
  { code: 'debit_card', label: 'Debit Card' },
  { code: 'credit_card', label: 'Credit Card' },
  { code: 'cheque', label: 'Cheque' },
  { code: 'credit', label: 'Credit Sale (Udhaar)' },
  { code: 'advance', label: 'Advance Payment' },
] as const;

export const DEFAULT_PRINTING_SERVICES: Array<{
  code: string;
  name: string;
  category: string;
  unit: PricingUnitKey;
  cost: number;
  price: number;
  minCharge: number;
  isArea: boolean;
  material?: string;
  quality?: string;
  image?: string;
}> = [
  { code: 'SRV-001', name: 'Flex Banner Printing', category: 'Large Format', unit: 'sq_ft', cost: 7, price: 15, minCharge: 120, isArea: true, material: 'Frontlit Flex 240 GSM', quality: 'High-Res Eco Solvent', image: '/images/flex-roll.png' },
  { code: 'SRV-002', name: 'Backlit Flex', category: 'Large Format', unit: 'sq_ft', cost: 16, price: 32, minCharge: 250, isArea: true, material: 'Backlit Star Flex', quality: 'UV Rich Print', image: '/images/flex-roll.png' },
  { code: 'SRV-003', name: 'Frontlit Flex', category: 'Large Format', unit: 'sq_ft', cost: 6, price: 12, minCharge: 100, isArea: true, material: 'Normal Frontlit Flex', quality: 'Standard 720 DPI', image: '/images/flex-roll.png' },
  { code: 'SRV-004', name: 'Vinyl Printing', category: 'Large Format', unit: 'sq_ft', cost: 18, price: 35, minCharge: 150, isArea: true, material: 'Self-Adhesive Vinyl', quality: '1440 DPI Eco Solvent', image: '/images/flex-roll.png' },
  { code: 'SRV-005', name: 'One Way Vision', category: 'Large Format', unit: 'sq_ft', cost: 28, price: 55, minCharge: 300, isArea: true, material: 'Perforated Glass Vinyl', quality: '1440 DPI' },
  { code: 'SRV-006', name: 'Sunboard Printing', category: 'Signage', unit: 'sq_ft', cost: 45, price: 85, minCharge: 350, isArea: true, material: '3mm/5mm Sunboard + Vinyl', quality: 'Matte Finish', image: '/images/glow-sign.jpg' },
  { code: 'SRV-007', name: 'Acrylic Board', category: 'Signage', unit: 'sq_ft', cost: 140, price: 240, minCharge: 800, isArea: true, material: 'Cast Acrylic Sheet', quality: 'UV Flatbed', image: '/images/glow-sign.jpg' },
  { code: 'SRV-008', name: 'Glow Sign Board', category: 'Signage', unit: 'sq_ft', cost: 180, price: 310, minCharge: 1500, isArea: true, material: 'MS Frame + Backlit + LED', quality: 'Commercial Grade', image: '/images/glow-sign.jpg' },
  { code: 'SRV-009', name: 'LED Sign Board', category: 'Signage', unit: 'sq_ft', cost: 320, price: 520, minCharge: 2500, isArea: true, material: '3D Acrylic Letter + LED', quality: 'Outdoor Waterproof', image: '/images/glow-sign.jpg' },
  { code: 'SRV-010', name: 'Visiting Cards', category: 'Cards & Stationery', unit: 'thousand', cost: 220, price: 450, minCharge: 250, isArea: false, material: '300 GSM Matte Art Card', quality: 'Double Side CMYK', image: '/images/visiting-cards.png' },
  { code: 'SRV-011', name: 'Wedding Cards', category: 'Cards & Stationery', unit: 'piece', cost: 12, price: 25, minCharge: 500, isArea: false, material: 'Designer Textured Card', quality: 'Gold Foil / Screen', image: '/images/wedding-card.png' },
  { code: 'SRV-012', name: 'Invitation Cards', category: 'Cards & Stationery', unit: 'piece', cost: 8, price: 18, minCharge: 300, isArea: false, material: '250 GSM Ivory', quality: 'Digital CMYK', image: '/images/wedding-card.png' },
  { code: 'SRV-013', name: 'Business Cards', category: 'Cards & Stationery', unit: 'set', cost: 90, price: 180, minCharge: 180, isArea: false, material: '350 GSM Velvet Lamination', quality: 'Spot UV', image: '/images/visiting-cards.png' },
  { code: 'SRV-014', name: 'Pamphlet Printing', category: 'Commercial Print', unit: 'thousand', cost: 480, price: 950, minCharge: 600, isArea: false, material: '90 GSM Art Paper A5', quality: 'Offset CMYK' },
  { code: 'SRV-015', name: 'Brochure Printing', category: 'Commercial Print', unit: 'piece', cost: 9, price: 20, minCharge: 400, isArea: false, material: '170 GSM Glossy Tri-fold', quality: 'Digital HD' },
  { code: 'SRV-016', name: 'Poster Printing', category: 'Commercial Print', unit: 'sheet', cost: 18, price: 40, minCharge: 40, isArea: false, material: '130 GSM Glossy A3', quality: 'Laser HD' },
  { code: 'SRV-017', name: 'Sticker Printing', category: 'Commercial Print', unit: 'sheet', cost: 22, price: 50, minCharge: 50, isArea: false, material: 'Chromos / Vinyl Sheet', quality: 'Kiss-cut Ready' },
  { code: 'SRV-018', name: 'Label Printing', category: 'Commercial Print', unit: 'thousand', cost: 350, price: 750, minCharge: 400, isArea: false, material: 'Adhesive Paper/Vinyl', quality: 'Roll/Sheet' },
  { code: 'SRV-019', name: 'Digital Printing', category: 'Commercial Print', unit: 'sheet', cost: 10, price: 25, minCharge: 25, isArea: false, material: '12×18 300 GSM Sheet', quality: 'Production Press' },
  { code: 'SRV-020', name: 'Offset Printing', category: 'Commercial Print', unit: 'thousand', cost: 650, price: 1200, minCharge: 1000, isArea: false, material: 'Single/Multi Color', quality: 'Bulk Run' },
  { code: 'SRV-021', name: 'Black and White Photocopy', category: 'Copy & Digital', unit: 'page', cost: 0.6, price: 2, minCharge: 2, isArea: false, material: '70 GSM A4', quality: 'Standard Laser', image: '/images/a4-paper.jpg' },
  { code: 'SRV-022', name: 'Colour Photocopy', category: 'Copy & Digital', unit: 'page', cost: 4, price: 10, minCharge: 10, isArea: false, material: '75/100 GSM A4', quality: 'Color Laser', image: '/images/a4-paper.jpg' },
  { code: 'SRV-023', name: 'Passport Size Photo', category: 'Photo Services', unit: 'set', cost: 10, price: 50, minCharge: 50, isArea: false, material: 'Glossy Photo Paper', quality: '8/12 Copies Set', image: '/images/photo-printer.png' },
  { code: 'SRV-024', name: 'Photo Printing', category: 'Photo Services', unit: 'piece', cost: 8, price: 25, minCharge: 25, isArea: false, material: '4×6 / A4 RC Glossy', quality: '6-Color Inkjet', image: '/images/photo-printer.png' },
  { code: 'SRV-025', name: 'Photo Frame', category: 'Photo Services', unit: 'piece', cost: 90, price: 220, minCharge: 150, isArea: false, material: 'Wooden/Synthetic Frame + Glass', quality: 'Wall Ready', image: '/images/photo-printer.png' },
  { code: 'SRV-026', name: 'Lamination', category: 'Finishing', unit: 'piece', cost: 5, price: 20, minCharge: 20, isArea: false, material: '125 Micron A4/ID Pouch', quality: 'Hot Thermal' },
  { code: 'SRV-027', name: 'Spiral Binding', category: 'Finishing', unit: 'piece', cost: 12, price: 40, minCharge: 40, isArea: false, material: 'Plastic Spiral + Covers', quality: 'Up to 150 Pages' },
  { code: 'SRV-028', name: 'Book Binding', category: 'Finishing', unit: 'piece', cost: 35, price: 110, minCharge: 80, isArea: false, material: 'Hardbound / Perfect', quality: 'Gold Emboss Option' },
  { code: 'SRV-029', name: 'ID Card Printing', category: 'Corporate & Gift', unit: 'piece', cost: 20, price: 60, minCharge: 60, isArea: false, material: 'PVC CR80 + Lanyard', quality: 'Edge-to-Edge' },
  { code: 'SRV-030', name: 'Certificate Printing', category: 'Corporate & Gift', unit: 'piece', cost: 12, price: 30, minCharge: 30, isArea: false, material: '300 GSM Matte A4', quality: 'High Resolution' },
  { code: 'SRV-031', name: 'T-Shirt Printing', category: 'Corporate & Gift', unit: 'piece', cost: 110, price: 250, minCharge: 250, isArea: false, material: 'Sublimation / DTF Print', quality: 'Wash Durable' },
  { code: 'SRV-032', name: 'Mug Printing', category: 'Corporate & Gift', unit: 'piece', cost: 65, price: 180, minCharge: 180, isArea: false, material: '11oz Ceramic Mug', quality: 'HD Sublimation' },
  { code: 'SRV-033', name: 'Rubber Stamp', category: 'Corporate & Gift', unit: 'piece', cost: 45, price: 150, minCharge: 120, isArea: false, material: 'Self-Inking / Polymer', quality: 'Crisp Text' },
  { code: 'SRV-034', name: 'Graphic Designing', category: 'Design Studio', unit: 'fixed', cost: 50, price: 200, minCharge: 100, isArea: false, material: 'Digital File (CDR/PDF/PNG)', quality: '2 Revisions' },
  { code: 'SRV-035', name: 'Logo Designing', category: 'Design Studio', unit: 'fixed', cost: 200, price: 1500, minCharge: 500, isArea: false, material: 'Vector Source + PNG', quality: '3 Concepts' },
  { code: 'SRV-036', name: 'Custom Printing', category: 'Custom', unit: 'fixed', cost: 0, price: 100, minCharge: 50, isArea: false, material: 'As Specified', quality: 'Custom Job' },
  { code: 'SRV-037', name: 'Standee / Roll-Up Banner', category: 'Large Format', unit: 'piece', cost: 650, price: 1200, minCharge: 1000, isArea: false, material: 'Roll-Up Stand + Star Flex (6×3 ft)', quality: 'High-Res Eco Solvent', image: '/images/flex-roll.png' },
  { code: 'SRV-038', name: 'Star Flex Banner', category: 'Large Format', unit: 'sq_ft', cost: 10, price: 22, minCharge: 150, isArea: true, material: 'Heavy Star Flex 340 GSM', quality: '1440 DPI Rich Color', image: '/images/flex-roll.png' },
  { code: 'SRV-039', name: 'Bill Book / Cash Memo', category: 'Commercial Print', unit: 'piece', cost: 80, price: 180, minCharge: 180, isArea: false, material: 'NCR / Carbonless 100 Pages', quality: 'Numbered Duplicate/Triplicate' },
  { code: 'SRV-040', name: 'Letterhead Printing', category: 'Cards & Stationery', unit: 'thousand', cost: 950, price: 1800, minCharge: 900, isArea: false, material: '100 GSM Executive Bond A4', quality: 'Offset CMYK' },
  { code: 'SRV-041', name: 'Envelope Printing', category: 'Cards & Stationery', unit: 'thousand', cost: 700, price: 1400, minCharge: 700, isArea: false, material: 'Office / Window / Wedding Envelope', quality: 'Crisp CMYK / Single Color' },
  { code: 'SRV-042', name: 'Calendar Printing', category: 'Commercial Print', unit: 'piece', cost: 35, price: 85, minCharge: 500, isArea: false, material: 'Wall / Desk Multi-Sheet Art Paper', quality: 'Spiral + Glossy Finish' },
  { code: 'SRV-043', name: 'Document Scanning (PDF)', category: 'Copy & Digital', unit: 'page', cost: 1, price: 5, minCharge: 5, isArea: false, material: 'Flatbed / ADF Color Scan', quality: '300 DPI PDF / JPG' },
  { code: 'SRV-044', name: 'PVC ID / Card Print', category: 'Corporate & Gift', unit: 'piece', cost: 15, price: 50, minCharge: 50, isArea: false, material: 'Glossy Waterproof PVC Card', quality: 'Thermal Edge-to-Edge' },
];

export const NAV_GROUPS = [
  {
    id: 'core',
    labelKey: 'nav.group.core',
    items: [
      { href: '/dashboard', labelKey: 'nav.dashboard', icon: 'LayoutDashboard' },
      { href: '/pos', labelKey: 'nav.pos', icon: 'ShoppingCart', badge: 'FAST' },
      { href: '/orders', labelKey: 'nav.orders', icon: 'ClipboardList' },
      { href: '/flex-calculator', labelKey: 'nav.flexCalc', icon: 'Ruler' },
      { href: '/invoices', labelKey: 'nav.invoices', icon: 'ReceiptIndianRupee' },
      { href: '/quotations', labelKey: 'nav.quotations', icon: 'FileText' },
    ],
  },
  {
    id: 'production',
    labelKey: 'nav.group.production',
    items: [
      { href: '/production', labelKey: 'nav.production', icon: 'Factory' },
      { href: '/calendar', labelKey: 'nav.calendar', icon: 'Calendar' },
      { href: '/design-files', labelKey: 'nav.designFiles', icon: 'FolderKanban' },
      { href: '/services', labelKey: 'nav.services', icon: 'Printer' },
    ],
  },
  {
    id: 'catalog',
    labelKey: 'nav.group.catalog',
    items: [
      { href: '/products', labelKey: 'nav.products', icon: 'Package' },
      { href: '/inventory', labelKey: 'nav.inventory', icon: 'Boxes' },
      { href: '/raw-materials', labelKey: 'nav.rawMaterials', icon: 'Layers' },
      { href: '/inventory/adjust', labelKey: 'nav.stockAdjust', icon: 'SlidersHorizontal' },
      { href: '/barcodes', labelKey: 'nav.barcodes', icon: 'Barcode' },
    ],
  },
  {
    id: 'parties',
    labelKey: 'nav.group.parties',
    items: [
      { href: '/customers', labelKey: 'nav.customers', icon: 'Users' },
      { href: '/khata', labelKey: 'nav.khata', icon: 'BookOpen' },
      { href: '/suppliers', labelKey: 'nav.suppliers', icon: 'Truck' },
      { href: '/purchases', labelKey: 'nav.purchases', icon: 'ShoppingBag' },
      { href: '/purchases/orders', labelKey: 'nav.purchaseOrders', icon: 'FileSpreadsheet' },
      { href: '/returns', labelKey: 'nav.returns', icon: 'RotateCcw' },
    ],
  },
  {
    id: 'finance',
    labelKey: 'nav.group.finance',
    items: [
      { href: '/payments', labelKey: 'nav.payments', icon: 'Wallet' },
      { href: '/bank-accounts', labelKey: 'nav.bankAccounts', icon: 'Landmark' },
      { href: '/upi-settings', labelKey: 'nav.upiSettings', icon: 'QrCode' },
      { href: '/expenses', labelKey: 'nav.expenses', icon: 'TrendingDown' },
      { href: '/accounting', labelKey: 'nav.accounting', icon: 'Scale' },
      { href: '/cash-closing', labelKey: 'nav.cashClosing', icon: 'Calculator' },
      { href: '/gst', labelKey: 'nav.gst', icon: 'FileCheck2' },
    ],
  },
  {
    id: 'team',
    labelKey: 'nav.group.team',
    items: [
      { href: '/staff', labelKey: 'nav.staff', icon: 'UserCog' },
      { href: '/attendance', labelKey: 'nav.attendance', icon: 'CalendarCheck' },
      { href: '/payroll', labelKey: 'nav.payroll', icon: 'BadgeIndianRupee' },
    ],
  },
  {
    id: 'intel',
    labelKey: 'nav.group.intel',
    items: [
      { href: '/ai', labelKey: 'nav.ai', icon: 'Sparkles', badge: 'AI' },
      { href: '/analytics', labelKey: 'nav.analytics', icon: 'BarChart3' },
      { href: '/reports', labelKey: 'nav.reports', icon: 'FileBarChart' },
      { href: '/notifications', labelKey: 'nav.notifications', icon: 'Bell' },
    ],
  },
  {
    id: 'system',
    labelKey: 'nav.group.system',
    items: [
      { href: '/permissions', labelKey: 'nav.permissions', icon: 'ShieldCheck' },
      { href: '/activity-logs', labelKey: 'nav.activityLogs', icon: 'History' },
      { href: '/settings', labelKey: 'nav.settings', icon: 'Settings' },
      { href: '/backup', labelKey: 'nav.backup', icon: 'DatabaseBackup' },
      { href: '/profile', labelKey: 'nav.profile', icon: 'UserCircle' },
      { href: '/help', labelKey: 'nav.help', icon: 'HelpCircle' },
    ],
  },
] as const;

export const SCREEN_REGISTRY = [
  { num: '01', name: 'Splash Screen', href: '/splash' },
  { num: '02', name: 'Login', href: '/login' },
  { num: '03', name: 'Forgot Password', href: '/forgot-password' },
  { num: '04', name: 'Business Setup', href: '/setup' },
  { num: '05', name: 'Dashboard', href: '/dashboard' },
  { num: '06', name: 'POS Billing', href: '/pos' },
  { num: '07', name: 'Shopping Cart', href: '/pos/cart' },
  { num: '08', name: 'Payment Checkout', href: '/pos/checkout' },
  { num: '09', name: 'Invoice Preview', href: '/invoices' },
  { num: '10', name: 'Invoice History', href: '/invoices' },
  { num: '11', name: 'Products', href: '/products' },
  { num: '12', name: 'Add Product', href: '/products/new' },
  { num: '13', name: 'Product Details', href: '/products' },
  { num: '14', name: 'Inventory', href: '/inventory' },
  { num: '15', name: 'Raw Materials', href: '/raw-materials' },
  { num: '16', name: 'Stock Adjustment', href: '/inventory/adjust' },
  { num: '17', name: 'Bulk Stock Update', href: '/inventory/bulk' },
  { num: '18', name: 'Barcode Generator', href: '/barcodes' },
  { num: '19', name: 'Printing Services', href: '/services' },
  { num: '20', name: 'Flex Calculator', href: '/flex-calculator' },
  { num: '21', name: 'Customer List', href: '/customers' },
  { num: '22', name: 'Customer Profile', href: '/customers' },
  { num: '23', name: 'Customer Khata', href: '/khata' },
  { num: '24', name: 'Receive Payment', href: '/payments/receive' },
  { num: '25', name: 'Supplier List', href: '/suppliers' },
  { num: '26', name: 'Supplier Ledger', href: '/suppliers' },
  { num: '27', name: 'Purchase Orders', href: '/purchases/orders' },
  { num: '28', name: 'New Purchase', href: '/purchases/new' },
  { num: '29', name: 'Purchase History', href: '/purchases' },
  { num: '30', name: 'Purchase Return', href: '/purchases/returns' },
  { num: '31', name: 'Print Orders', href: '/orders' },
  { num: '32', name: 'Production Dashboard', href: '/production' },
  { num: '33', name: 'Photo/PDF Stock Import', href: '/inventory/import' },
  { num: '34', name: 'Job Card', href: '/orders' },
  { num: '35', name: 'Delivery Calendar', href: '/calendar' },
  { num: '36', name: 'Design File Manager', href: '/design-files' },
  { num: '37', name: 'Quotations', href: '/quotations' },
  { num: '38', name: 'Create Quotation', href: '/quotations/new' },
  { num: '39', name: 'Payment Management', href: '/payments' },
  { num: '40', name: 'Bank Accounts', href: '/bank-accounts' },
  { num: '41', name: 'UPI and QR Settings', href: '/upi-settings' },
  { num: '42', name: 'Expense Management', href: '/expenses' },
  { num: '43', name: 'Accounting Dashboard', href: '/accounting' },
  { num: '44', name: 'Cash Book', href: '/accounting/cash-book' },
  { num: '45', name: 'Profit and Loss', href: '/accounting/profit-loss' },
  { num: '46', name: 'Balance Sheet', href: '/accounting/balance-sheet' },
  { num: '47', name: 'Daily Cash Closing', href: '/cash-closing' },
  { num: '48', name: 'Employee Management', href: '/staff' },
  { num: '49', name: 'Attendance', href: '/attendance' },
  { num: '50', name: 'Payroll', href: '/payroll' },
  { num: '51', name: 'Returns and Refunds', href: '/returns' },
  { num: '52', name: 'GST Reports', href: '/gst' },
  { num: '53', name: 'Business Analytics', href: '/analytics' },
  { num: '54', name: 'Business Settings', href: '/settings' },
  { num: '55', name: 'Shop Profile', href: '/settings' },
  { num: '57', name: 'AI Assistant', href: '/ai' },
  { num: '58', name: 'Notification Center', href: '/notifications' },
  { num: '59', name: 'Reports Center', href: '/reports' },
  { num: '60', name: 'User Permissions', href: '/permissions' },
  { num: '61', name: 'Activity Logs', href: '/activity-logs' },
  { num: '62', name: 'Business Settings', href: '/settings' },
  { num: '63', name: 'Backup and Restore', href: '/backup' },
  { num: '64', name: 'Profile', href: '/profile' },
  { num: '65', name: 'Help and Support', href: '/help' },
] as const;
