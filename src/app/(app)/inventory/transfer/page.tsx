import { redirect } from 'next/navigation';
/** Single-branch mode: stock transfer removed; redirects to Inventory. */
export default function StockTransferRedirectPage() {
  redirect('/inventory');
}
