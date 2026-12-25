import { filmImagesOn } from '../../../../../../../server/film-images/layer.ts';
import { filmImageRoute } from '../../../../../../../server/film-images/route.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = filmImageRoute({ on: filmImagesOn });
