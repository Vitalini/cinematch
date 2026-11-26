import { cookies, headers } from 'next/headers';
import { accessOf, ADMIN_COOKIE, type Access } from './access.ts';
import { accessConfig } from './http.ts';

/** The admin access of the page request being rendered: the same rules as `adminRoute`. */
export async function pageAccess(): Promise<Access> {
  return accessOf(await headers(), (await cookies()).get(ADMIN_COOKIE)?.value, accessConfig());
}
