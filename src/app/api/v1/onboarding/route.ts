import { handleOnboardingGet, handleOnboardingPost, route } from '../../../../server/api.ts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route(handleOnboardingGet);
export const POST = route(handleOnboardingPost);
