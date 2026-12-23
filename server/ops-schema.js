// The shape of an answer, in the one place both providers that constrain decoding
// can read it.
//
// This lived inside providers/anthropic.js, which was right while it was the only
// provider that could hand a model a schema. It stopped being right the moment a
// second one could: two copies of an op vocabulary are two ways to disagree about
// what an op is, and the vocabulary is already written down twice — here, and in
// prose in skills/build-in-marble/SKILL.md. Two is the floor. Three is a bug
// waiting for someone to add a seventh op type to one of them.
//
// The vocabulary itself is argued for in SPEC.md: every edit is a minimal op
// against an addressed node, because the op is the unit of undo, merge, review,
// live reconcile, and a diff a person can read.

export const OP_TYPES = ['setText', 'setInner', 'setAttr', 'insert', 'move', 'remove'];

export const OP = {
  type: 'object',
  required: ['type'],
  properties: {
    type: { type: 'string', enum: OP_TYPES },
    id: { type: 'string' },
    text: { type: 'string' },
    html: { type: 'string' },
    name: { type: 'string' },
    value: { type: ['string', 'null'] },
    parentId: { type: 'string' },
    beforeId: { type: ['string', 'null'] },
  },
};

export const TOOL_NAME = 'emit_ops';

export const TOOL_DESCRIPTION =
  'Apply a change to the document as a minimal sequence of operations.';

// The arguments, without the wrapper. Each API spells the envelope differently —
// Anthropic wants `input_schema`, the OpenAI shape wants `parameters` under a
// `function` — so the envelope belongs to the provider and this does not.
export const TOOL_PARAMETERS = {
  type: 'object',
  required: ['note', 'ops'],
  properties: {
    note: {
      type: 'string',
      description: 'One sentence in plain language: what you decided, and why.',
    },
    ops: { type: 'array', items: OP },
  },
};
