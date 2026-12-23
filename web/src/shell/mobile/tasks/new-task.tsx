// A new task on a phone: a line of work handed to one of the roles agents run, a lead by default. It
// is sent to that agent as said under it, for the agent to add the task and see to it as isbell-tools
// says; the page then opens its chat, to follow how it goes, so back leads to the tasks.

import { ChevronLeft } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { SkillPicker } from '../../../components/skill-picker'
import { TargetPicker } from '../../../components/target-picker'
import { useRunningRoles } from '../../../core/books'
import { useChoiceDispatch } from '../../../core/choices'
import { errorText, useI18n } from '../../../core/i18n'
import { useMachineSkills } from '../../../core/skills'
import { newTask } from '../../../model/roles'
import { skillsForDispatch } from '../../../model/skills'
import { sessionHref } from '../../../utils/hrefs'
import { PhoneBar, TAP, useBack } from '../bar'
import { Said } from '../role-picker'

const LABEL = 'm-0 px-4 pt-3.5 pb-1.5 text-[12.5px] font-semibold text-muted'

export function PhoneNewTask() {
  const t = useI18n()
  const navigate = useNavigate()
  const back = useBack()
  const dispatch = useChoiceDispatch()
  const hasRunningRoles = useRunningRoles().size > 0
  // Named, online, non-blocked roles (one asking the user would take the line for an answer).
  const targets = dispatch.allCandidates.filter(c => c.role !== undefined)
  const [picked, setPicked] = useState<string>()
  const [text, setText] = useState('')
  const [selectedSkills, setSelectedSkills] = useState<string[]>([])
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string>()

  const to = targets.find(c => c.key === picked) ?? targets.find(c => c.isLead) ?? targets[0]
  const toProject = to?.placed.project.path
  const { skills } = useMachineSkills(to?.placed.session.mid, toProject ? [toProject] : [], Boolean(to))
  const availableSkills = skillsForDispatch(skills, toProject)
  const availableNames = new Set(availableSkills.map(s => s.name))
  const validSkills = selectedSkills.filter(name => availableNames.has(name))
  const said = newTask(text, validSkills)
  const ready = !!to && !!text.trim() && !sending

  const send = async () => {
    if (!to || !ready) return
    setSending(true)
    setError(undefined)
    const { mid, paneId } = to.placed.session
    try {
      await dispatch.send(to, said)
      navigate(sessionHref(mid, paneId), { replace: true })
    } catch (err) {
      setError(errorText(t, err))
      setSending(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <PhoneBar>
        <button type="button" onClick={back} disabled={sending} aria-label={t('mobile.back')} className={TAP}>
          <ChevronLeft size={22} />
        </button>
        <b className="min-w-0 flex-1 truncate text-base font-semibold">{t('mobile.newTask')}</b>
      </PhoneBar>
      <main className="min-w-0 flex-1 pb-3">
        <h2 className={LABEL}>{t('mobile.handTo')}</h2>
        {targets.length ? (
          <TargetPicker
            targets={targets}
            selectedKey={to?.key}
            onSelect={setPicked}
            disabled={sending}
            presentation="sheet"
            triggerVariant="card"
            labels={{
              ariaLabel: t('mobile.handTo'),
              filterPlaceholder: t('choices.filter'),
              clearFilter: t('choices.clearFilter'),
              noMatch: t('choices.noMatch'),
              sheetTitle: t('mobile.handTo'),
              cancel: t('cancel'),
              expandTeam: name => t('choices.expandTeam', { name }),
              collapseTeam: name => t('choices.collapseTeam', { name }),
            }}
          />
        ) : (
          <p className="m-0 px-4 py-2 text-muted">
            {hasRunningRoles ? t('choices.noTarget') : t('mobile.noRole')}
          </p>
        )}
        <h2 className={LABEL}>{t('mobile.whatToDo')}</h2>
        <div className="px-3">
          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            disabled={sending}
            rows={4}
            className="block w-full resize-none rounded-[10px] border border-line bg-raised px-3 py-2.5 text-[15px] text-text outline-none focus:border-accent"
          />
          {availableSkills.length ? (
            <div className="mt-2.5">
              <SkillPicker
                skills={availableSkills}
                selected={validSkills}
                onChange={setSelectedSkills}
                disabled={sending}
                presentation="sheet"
                labels={{
                  add: t('skills.add'),
                  search: t('skills.search'),
                  project: t('skills.project'),
                  global: t('skills.global'),
                  noMatch: t('skills.noMatch'),
                  remove: name => t('skills.remove', { name }),
                  recommended: t('skills.recommended'),
                  sheetTitle: t('skills.sheetTitle'),
                  done: t('skills.done'),
                }}
              />
            </div>
          ) : null}
        </div>
        {to ? <Said label={t('mobile.sentTo', { name: to.label })} text={said} /> : null}
      </main>
      <div className="sticky bottom-0 z-10 border-t border-line bg-bg px-3 pt-2 pb-[calc(env(safe-area-inset-bottom)+8px)]">
        {error ? <p className="m-0 pb-2 text-[13px] text-danger">{error}</p> : null}
        <button
          type="button"
          onClick={() => void send()}
          disabled={!ready}
          className="h-12 w-full cursor-pointer truncate rounded-[10px] border-0 bg-accent px-3 text-[15px] font-semibold text-accent-ink active:opacity-85 disabled:cursor-default disabled:opacity-50"
        >
          {sending
            ? t('mobile.handing')
            : to
              ? t('mobile.handToName', { name: to.label })
              : t('mobile.newTask')}
        </button>
      </div>
    </div>
  )
}
