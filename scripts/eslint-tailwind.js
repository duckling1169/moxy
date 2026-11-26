const ARBITRARY_VALUE = /^-?[a-z][a-z0-9-]*-\[[^\]]+\]!?$/
const ARBITRARY_PROPERTY = /^\[[a-z-]+:[^\]]+\]!?$/
const OFF_SCALE_TEXT = /^text-(?:3xs|lg|xl|[2-9]xl)$/
const OFF_SCALE_RADIUS = /^rounded(?:-(?:xs|sm|lg|[2-9]xl))?$/

function stripVariants(token) {
  let rest = token
  let depth = 0
  let lastColon = -1
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i]
    if (ch === '[') depth++
    else if (ch === ']' && depth > 0) depth--
    else if (ch === ':' && depth === 0) lastColon = i
  }
  return lastColon === -1 ? rest : rest.slice(lastColon + 1)
}

export function findDisallowedTailwindTokens(text, checkBareRounded = false) {
  const problems = []
  for (const token of text.split(/\s+/)) {
    if (!token) continue
    const utility = stripVariants(token)
    if (ARBITRARY_VALUE.test(utility)) {
      problems.push(`Arbitrary Tailwind value "${token}" is not allowed; use a design scale token.`)
    } else if (ARBITRARY_PROPERTY.test(utility)) {
      problems.push(`Arbitrary Tailwind property "${token}" is not allowed; use a design scale token.`)
    } else if (OFF_SCALE_TEXT.test(utility)) {
      problems.push(`Font size "${token}" is outside the 2xs/xs/sm/base type scale.`)
    } else if (OFF_SCALE_RADIUS.test(utility) && (checkBareRounded || utility !== 'rounded')) {
      problems.push(`Corner radius "${token}" is not allowed; use rounded-md, rounded-xl, rounded-composer, rounded-full, or rounded-none.`)
    }
  }
  return problems
}

function isClassContext(node) {
  let current = node.parent
  while (current) {
    if (current.type === 'JSXAttribute' && current.name?.name === 'className') return true
    if (current.type === 'CallExpression' && current.callee?.type === 'Identifier' && ['cn', 'cva'].includes(current.callee.name)) {
      return true
    }
    current = current.parent
  }
  return false
}

export const tailwindPlugin = {
  rules: {
    'no-arbitrary-tailwind': {
      meta: {
        type: 'problem',
        docs: { description: 'Disallow arbitrary Tailwind values, off-scale font sizes, and extra corner radii.' },
        schema: [],
      },
      create(context) {
        const inStyles = context.filename.replaceAll('\\', '/').endsWith('/lib/styles.ts')
        const check = (node, value) => {
          const checkBareRounded = inStyles || isClassContext(node)
          for (const message of findDisallowedTailwindTokens(value, checkBareRounded)) {
            context.report({ node, message })
          }
        }
        return {
          Literal(node) {
            if (typeof node.value === 'string') check(node, node.value)
          },
          TemplateElement(node) {
            check(node, node.value.raw)
          },
        }
      },
    },
  },
}
