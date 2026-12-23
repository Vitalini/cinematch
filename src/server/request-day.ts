import { loadEnv } from '../config/env.ts';

/** The day of the request in UTC. */
export const requestDay = () => loadEnv().CINEMATCH_TODAY ?? new Date().toISOString().slice(0, 10);
