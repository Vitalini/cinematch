import { handleSeriesWatchDelete, handleSeriesWatchPut, route } from '../../../../../server/api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const PUT = route(handleSeriesWatchPut);
export const DELETE = route(handleSeriesWatchDelete);
