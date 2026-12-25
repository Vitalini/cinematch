import { handlePublicFacts } from '../../../../../../server/public/facts.ts';
import { publicRoute } from '../../../../../../server/public/route.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = (req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> => publicRoute('facts', async (rt) => handlePublicFacts(rt, req, (await params).id))(req);
