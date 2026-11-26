import { describe, expect, it } from 'vitest';
import { previewMarks } from '../admin/marks-import.ts';

const file = { format: 'cinematch-profile-marks', version: 1, exportedAt: '2026-01-01T00:00:00.123456Z', label: null, reactions: [], series: [] };

describe('marks import preview', () => {
  it('previews counts without changing the payload or timestamps', () => {
    const payload = { ...file, reactions: [{ filmId: 'Q1', createdAt: file.exportedAt }], series: [{ seriesId: 'Q2' }] };
    expect(previewMarks(JSON.stringify(payload))).toEqual({ payload, films: 1, series: 1, label: null });
  });
  it('accepts an empty export', () => {
    expect(previewMarks(JSON.stringify(file))).toMatchObject({ films: 0, series: 0 });
  });
  it('rejects invalid JSON, formats and envelopes', () => {
    for (const text of ['{', 'null', '[]', JSON.stringify({ ...file, version: 2 }), JSON.stringify({ ...file, reactions: {} }), JSON.stringify({ ...file, exportedAt: 'bad' }), JSON.stringify({ ...file, label: '' }), JSON.stringify({ ...file, series: [null] })]) expect(previewMarks(text)).toBeNull();
  });
  it('rejects more than 100,000 combined marks', () => {
    expect(previewMarks(JSON.stringify({ ...file, reactions: Array(50001).fill({}), series: Array(50000).fill({}) }))).toBeNull();
  });
  it('enforces the byte limit, including multibyte text', () => {
    expect(previewMarks(JSON.stringify({ ...file, padding: 'é'.repeat(3 * 1024 * 1024) }))).toBeNull();
  });
});
