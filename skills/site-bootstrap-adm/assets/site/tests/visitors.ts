import * as fc from 'fast-check';

const character = fc.oneof(
  { weight: 9, arbitrary: fc.string({ unit: 'grapheme', minLength: 1, maxLength: 1 }) },
  { weight: 1, arbitrary: fc.constantFrom('\n', '\r\n', '\r') },
);

/** Text of a length in the range once the spaces around it are gone. It can hold line breaks. */
export const text = (minLength: number, maxLength: number) =>
  fc
    .tuple(fc.string({ unit: character, minLength, maxLength }), fc.constantFrom('', ' ', '  '))
    .map(([inner, edge]) => `${edge}${inner.trim()}${edge}`)
    .filter((value) => value.trim().length >= minLength && value.trim().length <= maxLength);

/** Email has one kind of line break, whichever kind was typed. */
export const lines = (value: string) => value.replace(/\r\n?/g, '\n');

export const visitor = fc.record({ name: text(2, 120), email: fc.emailAddress(), message: text(1, 2000) });
