import { describe, expect, it } from 'vitest';
import { getTicketAiDraftChanges } from './ticketAiDraft';

describe('AI suggestions for an open ticket form', () => {
  it('prepares both fields without requiring confirmation for an empty draft', () => {
    expect(getTicketAiDraftChanges({}, { title: '  Sự cố mạng ', description: 'Không vào được mạng.' })).toEqual({
      patch: { title: 'Sự cố mạng', description: 'Không vào được mạng.' },
      replacesExisting: false,
    });
  });

  it('requests confirmation for a replacement without mutating the current draft', () => {
    const current = Object.freeze({ title: 'Nội dung gốc', description: 'Mô tả gốc' });
    expect(getTicketAiDraftChanges(current, { title: 'Nội dung AI', description: '  ' })).toEqual({
      patch: { title: 'Nội dung AI' },
      replacesExisting: true,
    });
    expect(current).toEqual({ title: 'Nội dung gốc', description: 'Mô tả gốc' });
  });

  it('fills an empty field without touching an existing field not in the suggestion', () => {
    expect(getTicketAiDraftChanges({ title: 'Tiêu đề gốc' }, { description: 'Mô tả AI' })).toEqual({
      patch: { description: 'Mô tả AI' },
      replacesExisting: false,
    });
  });

  it('does not request confirmation for the same effective content', () => {
    expect(getTicketAiDraftChanges(
      { title: '  Giống nhau ', description: 'Giữ nguyên' },
      { title: 'Giống nhau', description: ' ' },
    )).toEqual({ patch: {}, replacesExisting: false });
  });

  it('applies the existing field length limits before comparing values', () => {
    const title = 'T'.repeat(150);
    const description = 'D'.repeat(1500);
    expect(getTicketAiDraftChanges({ title }, { title: title + '!', description: description + '!' })).toEqual({
      patch: { description },
      replacesExisting: false,
    });
  });
});
