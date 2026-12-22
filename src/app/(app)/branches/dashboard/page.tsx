import { redirect } from 'next/navigation';
/** Single-branch mode: redirects cleanly to main Dashboard. */
export default function BranchDashboardRedirectPage() {
  redirect('/dashboard');
}
