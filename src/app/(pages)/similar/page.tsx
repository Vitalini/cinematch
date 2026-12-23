import { redirect } from 'next/navigation';

/** "Films like this" starts from a film in Search; this keeps the old address working. */
export default function SimilarPage() {
  redirect('/search');
}
