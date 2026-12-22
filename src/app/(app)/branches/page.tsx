import { redirect } from 'next/navigation';
/** Single-branch mode: redirects cleanly to Shop Settings. */
export default function BranchesRedirectPage() {
  redirect('/settings');
}
