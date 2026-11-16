import { handleReactionDelete, handleReactionPost, route } from '../../../../server/api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = route(handleReactionPost);
export const DELETE = route(handleReactionDelete);
