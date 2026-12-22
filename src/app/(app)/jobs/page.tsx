import { redirect } from 'next/navigation';

/**
 * Production Job Kanban Board has been removed per owner preference.
 * Redirects cleanly to Print Orders where status is managed inline.
 */
export default function JobsRedirectPage() {
  redirect('/orders');
}
