// An item whose design is attended, of the given type, as a flow's tests file it.
export function buildAttendedItem(type: string) {
  return {
    key: `idea/empty-titles/${type}`,
    type,
    title: 'Refuse empty note titles',
    body: 'Saving a note with an empty title stores it with no title.',
    fields: {
      repo: 'example/notes',
      tell: false,
      designMode: 'attended',
      acceptance: [],
      waitsFor: [],
      rollout: null,
    },
  };
}

// The `attendedDesign` message of a finished design: one part in the item's repo that blocks the
// item (unless `blocksItem` is false), one part in another managed repo that waits on it, and one follow-up.
export function buildAttendedDesigned(blocksItem = true) {
  return {
    outcome: 'designed' as const,
    text: '# Empty titles\n\nRefuse the note with a message.',
    location: null,
    acceptance: ['A note with an empty title is refused with a message that says why.'],
    risks: ['A client that sends an empty title breaks.'],
    parts: [
      {
        key: 'title-check',
        title: 'Check the title in the store',
        body: '## Design\n\nThe store refuses an empty title.',
        acceptance: ['The store refuses an empty title.'],
        blocks: blocksItem ? ['item'] : [],
        blockedBy: [],
        repo: null,
      },
      {
        key: 'title-error',
        title: 'Show the refusal in the web app',
        body: '## Design\n\nThe form shows the message.',
        acceptance: ['The form shows why a title was refused.'],
        blocks: [],
        blockedBy: ['title-check'],
        repo: 'Zgeoff/Impz',
      },
    ],
    followUps: [{ title: 'Trim titles', body: 'Trim a title before it is saved.', repo: null }],
    friction: [],
  };
}
