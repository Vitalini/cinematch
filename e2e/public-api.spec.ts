import { expect, test } from '@playwright/test';
import { documentedCalls, readDocument } from '../src/server/public/__tests__/document.ts';

test('the server gives the committed description, and every documented call finds something', async ({ request }) => {
  const base = '/api/public/v1/';
  expect(await (await request.get(`${base}openapi.json`)).json()).toEqual(readDocument());
  for (const { from, path, body } of documentedCalls()) {
    const res = body ? await request.post(base + path, { data: body }) : await request.get(base + path);
    const answer = await res.json();
    expect(res.status(), `${from}: ${JSON.stringify(answer)}`).toBe(200);
    expect(answer.items?.length ?? 1, from).toBeGreaterThan(0);
  }
});
