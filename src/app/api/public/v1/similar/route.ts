import { publicRoute } from '../../../../../server/public/route.ts';
import { handlePublicSimilar } from '../../../../../server/public/similar.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = publicRoute('similar', handlePublicSimilar);
