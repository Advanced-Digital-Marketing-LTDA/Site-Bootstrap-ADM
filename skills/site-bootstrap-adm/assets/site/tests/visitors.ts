import * as fc from 'fast-check';

/** Text of a length in the range once the spaces around it are gone. */
export const text = (minLength: number, maxLength: number) =>
  fc
    .tuple(fc.string({ unit: 'grapheme', minLength, maxLength }), fc.constantFrom('', ' ', '  '))
    .map(([inner, edge]) => `${edge}${inner.trim()}${edge}`)
    .filter((value) => value.trim().length >= minLength && value.trim().length <= maxLength);

export const visitor = fc.record({ name: text(2, 120), email: fc.emailAddress(), message: text(1, 2000) });
