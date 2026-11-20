export type PreviewTrack = {
  id: string
  title: string
  goal: string
  background?: string
  source?: string
  model?: string
  concepts: { name: string; state: string; evidence: string }[]
  reference: string
  misconceptions: string
  question: string
  foothold: string
  next: string
  reviewQuestion?: string
}

export const samples: PreviewTrack[] = [
  {
    id: 'markov',
    title: 'Perron–Frobenius for Markov chains',
    goal: 'Understand when repeated transitions converge to one steady distribution.',
    concepts: [
      { name: 'Transitions', state: 'Practiced', evidence: 'The sample exchange traces a transition between states.' },
      { name: 'Steady distribution', state: 'Current', evidence: 'Explore the balance of flows; no mastery has been recorded.' },
      { name: 'Convergence', state: 'Upcoming', evidence: 'This concept has not been practiced in the sample.' },
    ],
    reference: 'A transition matrix describes the probability of moving from each state to the next.',
    misconceptions: 'A steady distribution does not mean that each individual state stops changing.',
    question: 'If we start entirely in A, will the distribution stay there? What do you expect after many steps, and why?',
    foothold: 'Start with one step: if everyone starts in A, what fraction moves to B?',
    next: 'For example, consider the flow in each direction. What must be true of those flows at a steady distribution?',
  },
  {
    id: 'bayes',
    title: 'Understanding Bayes’ rule',
    goal: 'Understand how evidence changes a probability.',
    concepts: [
      { name: 'Prior probability', state: 'Current', evidence: 'The prior is the probability before the new evidence.' },
      { name: 'Likelihood', state: 'Upcoming', evidence: 'Compare how likely the evidence is under each possibility.' },
      {
        name: 'Posterior probability',
        state: 'Upcoming',
        evidence: 'The posterior incorporates the evidence; it has not yet been assessed.',
      },
    ],
    reference: 'Bayes’ rule updates a prior probability using the likelihood of the evidence under each possibility.',
    misconceptions: 'A positive test result is not the same probability as having the condition given a positive result.',
    question: 'A condition is rare and a test is positive. Why does the prior probability matter when interpreting the result?',
    foothold:
      'Start with the prior: before the test, is the condition common or rare? How might that affect the number of false positives?',
    next: 'For example, compare positive results among people with and without the condition. How would a rare condition affect those groups?',
    reviewQuestion: 'Without looking back, how would you explain the role of prior probability in Bayes’ rule?',
  },
]

export function customTrack(goal: string, background: string, source: string, model: string): PreviewTrack {
  return {
    id: crypto.randomUUID(),
    title: goal,
    goal,
    background,
    source,
    model,
    concepts: [{ name: 'Starting point', state: 'Current', evidence: 'This preview has not assessed your knowledge.' }],
    reference: source ? `Your source: ${source}. It has not been read in this preview.` : 'No source was provided.',
    misconceptions: 'No misconceptions have been assessed in this preview.',
    question: 'What can you already explain about this goal, and where would you like to begin?',
    foothold: 'Start small: name one word or example related to your goal that you would like to understand.',
    next: 'As a next step, choose one part of your goal and describe what you would like to be able to do with it.',
  }
}
