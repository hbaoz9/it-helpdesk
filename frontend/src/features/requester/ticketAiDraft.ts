const ticketDraftLimits = { title: 150, description: 1500 } as const;
const draftFields = ['title', 'description'] as const;

export type TicketAiDraft = Partial<Record<(typeof draftFields)[number], string>>;

export function getTicketAiDraftChanges(current: TicketAiDraft, suggestion: TicketAiDraft) {
  const patch: TicketAiDraft = {};
  let replacesExisting = false;

  for (const field of draftFields) {
    const suggestedValue = suggestion[field];
    if (typeof suggestedValue !== 'string') continue;

    const nextValue = suggestedValue.trim().slice(0, ticketDraftLimits[field]).trimEnd();
    const currentValue = current[field]?.trim();
    if (!nextValue || nextValue === currentValue) continue;

    patch[field] = nextValue;
    if (currentValue) replacesExisting = true;
  }

  return { patch, replacesExisting };
}
