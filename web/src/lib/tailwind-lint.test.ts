import { describe, expect, it } from 'vitest'

import { findDisallowedTailwindTokens } from '../../../scripts/eslint-tailwind.js'

describe('no-arbitrary-tailwind rule helper', () => {
  it('flags arbitrary values, arbitrary properties, off-scale text sizes and extra radii', () => {
    expect(findDisallowedTailwindTokens('text-[13px] rounded-[6px] p-[7px] w-[123px]', true)).toHaveLength(4)
    expect(findDisallowedTailwindTokens('md:flex-[0_1_auto] max-h-[48%] after:border-[1.5px]', true)).toHaveLength(3)
    expect(findDisallowedTailwindTokens('motion-safe:after:[animation-duration:1.1s]', true)).toHaveLength(1)
    expect(findDisallowedTailwindTokens('text-3xs text-lg rounded-sm rounded-lg rounded', true)).toHaveLength(5)
  })

  it('allows scale tokens, approved radii and selector variants', () => {
    const valid =
      'text-2xs text-xs text-sm text-base rounded-md rounded-xl rounded-full rounded-none max-w-4/5 max-h-1/2 md:flex-initial [&_svg]:size-4 data-[state=open]:animate-in'
    expect(findDisallowedTailwindTokens(valid, true)).toEqual([])
    expect(findDisallowedTailwindTokens('rounded corners in prose', false)).toEqual([])
  })
})
