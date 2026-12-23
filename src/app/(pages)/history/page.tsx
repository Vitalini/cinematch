import { redirect } from 'next/navigation';

/** History is a view of My list; this keeps the old address working. */
export default function HistoryPage() {
  redirect('/list?view=history');
}
