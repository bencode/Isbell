// The landing page's opening picture: every agent on three machines at work, one at a time rising to
// ask you something, answered here with a click or, if you wait, from the iPhone. Made-up agents, in
// English like the screenshots: it shows the app, not the page's language.

import { useEffect, useReducer } from 'react'
import styles from './landing.module.scss'

type Agent = {
  name: string
  kind: string
  machine: string
  work: readonly [string, string, string]
  ask: { question: string; options: readonly [string, string] }
}

const AGENTS: readonly Agent[] = [
  {
    name: 'Euler',
    kind: 'claude',
    machine: 'studio',
    work: ['Reading checkout/charge.ts', 'Editing 6 files', 'Running npm test · 214 passed'],
    ask: {
      question: 'Merge into main, or open a pull request?',
      options: ['Open a pull request', 'Merge into main'],
    },
  },
  {
    name: 'Noether',
    kind: 'codex',
    machine: 'studio',
    work: ['Writing a migration', 'Running migrations on a copy', 'Checking 1.2M orders'],
    ask: {
      question: 'The migration drops orders.legacy_id. Go ahead?',
      options: ['Go ahead', 'Keep the column'],
    },
  },
  {
    name: 'Ada',
    kind: 'claude',
    machine: 'mini',
    work: ['Reading 38 merged PRs', 'Drafting release notes', 'Checking links in docs/'],
    ask: { question: 'Call it 2.4 or 3.0?', options: ['2.4', '3.0'] },
  },
  {
    name: 'Gauss',
    kind: 'pi',
    machine: 'mini',
    work: ['Profiling the importer', 'Batching inserts by 500', 'Importing 40k rows · 48s'],
    ask: {
      question: 'Batching reports errors per batch, not per row. Fine?',
      options: ['Fine', 'Keep per row'],
    },
  },
  {
    name: 'Turing',
    kind: 'claude',
    machine: 'air',
    work: ['Reading the flaky test log', 'Re-running e2e 20 times', 'Found it: a timer in cart.spec'],
    ask: { question: 'Fix the test, or the timer in the app?', options: ['The app', 'The test'] },
  },
]

const MACHINES = ['studio', 'mini', 'air'] as const

type Answered = { agent: number; choice: string; where: 'here' | 'phone' }

type Board = {
  /** Which of its three lines of work each agent is on. */
  steps: readonly number[]
  asking: number | null
  answered: Answered | null
  /** Who asked last, for the next question to come from someone else. */
  last: number
}

type Move =
  | { type: 'tick'; advance: readonly boolean[] }
  | { type: 'ask'; agent: number }
  | { type: 'answer'; choice: string; where: Answered['where'] }
  | { type: 'clear' }

const next = (step: number) => (step + 1) % 3

const play = (board: Board, move: Move): Board => {
  if (move.type === 'tick')
    return {
      ...board,
      steps: board.steps.map((s, i) => (move.advance[i] && i !== board.asking ? next(s) : s)),
    }
  if (move.type === 'ask') return { ...board, asking: move.agent, answered: null }
  if (move.type === 'clear') return { ...board, answered: null }
  const agent = board.asking
  if (agent === null) return board
  return {
    steps: board.steps.map((s, i) => (i === agent ? next(s) : s)),
    asking: null,
    answered: { agent, choice: move.choice, where: move.where },
    last: agent,
  }
}

/** Without motion, one still moment: Euler asking, and nothing moving until you answer. */
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches

const START: Board = {
  steps: AGENTS.map((_, i) => i % 3),
  asking: REDUCED ? 0 : null,
  answered: null,
  last: -1,
}

const randomOther = (exclude: number) => {
  const free = AGENTS.map((_, i) => i).filter(i => i !== exclude)
  return free[Math.floor(Math.random() * free.length)] ?? 0
}

export function Switchboard() {
  const [board, dispatch] = useReducer(play, START)

  // The agents' work moves on by itself, each now and then.
  useEffect(() => {
    if (REDUCED) return
    let timer: number
    const tick = () => {
      timer = window.setTimeout(() => {
        dispatch({ type: 'tick', advance: AGENTS.map(() => Math.random() < 0.35) })
        tick()
      }, 1700)
    }
    tick()
    return () => clearTimeout(timer)
  }, [])

  // One question at a time: asked, answered from the phone if no one clicks, cleared, then the next.
  const { asking, answered, last } = board
  useEffect(() => {
    if (REDUCED) return
    const timer =
      asking !== null
        ? window.setTimeout(
            () => dispatch({ type: 'answer', choice: AGENTS[asking]?.ask.options[0] ?? '', where: 'phone' }),
            5200,
          )
        : answered
          ? window.setTimeout(() => dispatch({ type: 'clear' }), 2200)
          : window.setTimeout(() => dispatch({ type: 'ask', agent: randomOther(last) }), 1600)
    return () => clearTimeout(timer)
  }, [asking, answered, last])

  const asks = asking === null ? 0 : 1
  return (
    <section className={styles.board} aria-label="Agents on three machines, the one asking you on top">
      <div className={styles.boardHead}>
        <b>Agents</b>
        <span>3 machines</span>
        <span className={styles.count}>
          {asks} asking · {AGENTS.length - asks} running
        </span>
      </div>
      <div className={styles.lane} aria-live="polite">
        <div className={styles.laneLabel}>ASKING YOU</div>
        <Lane board={board} onAnswer={choice => dispatch({ type: 'answer', choice, where: 'here' })} />
      </div>
      <div className={styles.machines}>
        {MACHINES.map(machine => (
          <div key={machine} className={styles.mrow}>
            <div className={styles.mname}>{machine}</div>
            {AGENTS.map((agent, i) =>
              agent.machine === machine ? (
                <div key={agent.name} className={`${styles.ag} ${i === asking ? styles.asking : ''}`}>
                  <span className={`${styles.dot} ${i === asking ? styles.ask : styles.run}`} />
                  <span className={styles.nm}>{agent.name}</span>
                  <span className={styles.doing}>
                    {i === asking ? 'Asks you' : agent.work[board.steps[i] ?? 0]}
                  </span>
                  <span className={styles.kind}>{agent.kind}</span>
                </div>
              ) : null,
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

function Lane({ board, onAnswer }: { board: Board; onAnswer: (choice: string) => void }) {
  const asking = board.asking === null ? undefined : AGENTS[board.asking]
  if (asking)
    return (
      <div key={asking.name} className={styles.askcard}>
        <div className={styles.who}>
          <b>{asking.name}</b>
          <span>
            {asking.machine} · {asking.kind}
          </span>
        </div>
        <div className={styles.q}>{asking.ask.question}</div>
        <div className={styles.opts}>
          {asking.ask.options.map(option => (
            <button key={option} type="button" onClick={() => onAnswer(option)}>
              {option}
            </button>
          ))}
        </div>
      </div>
    )
  const done = board.answered
  const answered = done ? AGENTS[done.agent] : undefined
  if (done && answered)
    return (
      <div className={styles.askcard}>
        <div className={styles.who}>
          <b>{answered.name}</b>
        </div>
        <div className={styles.q}>{answered.ask.question}</div>
        <div className={styles.answered}>
          ✓ {done.choice} · answered {done.where === 'here' ? 'here' : 'from iPhone'}
        </div>
      </div>
    )
  return <div className={styles.laneEmpty}>Nothing waits for you. Your agents are at work.</div>
}
