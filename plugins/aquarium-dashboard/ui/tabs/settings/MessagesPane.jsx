import React from 'react'
import {
  CCard,
  CCardBody,
  CFormSelect,
  CFormSwitch,
  CInputGroup,
  CInputGroupText,
  CTable,
  CTableBody,
  CTableDataCell,
  CTableHead,
  CTableHeaderCell,
  CTableRow,
} from '@coreui/react'
import { roleRegistered } from '../../../../aquarium/gauges.ts'
import { kindLevels, MESSAGE_KINDS } from '../../../../aquarium/messages.ts'
import { SAFETY_RULES } from '../../../../aquarium/safety.ts'
import { TimeInput } from '../../../../aquarium/ui/fields'
import GroupTitle from '../../GroupTitle'
import { gaugeValues } from '../../gaugeModel'
import { SERVICE_NAMES } from '../../serviceModel'
import { LevelSelect, useMessageLevels } from './parts'
import { packageT } from 'src/i18n'
// the package's words (its own locales/, then the core's)
const t = packageT('aquarium-dashboard')

// Service -> Settings -> Messages (AGENTS_TO_DO.md 2026-10-14: every WEM
// level in one place): the level of each message the aquarium can raise,
// each option saying how that core Message Level sounds -
// - a value leaving its zone: the gauge settings' `wem` (one state with
//   the gauges' gear);
// - the safety rules, the equipment's faults, the supplies and the
//   reminders: the control config's `signaling.levels` (messages.ts);
// - the buzzers' quiet hours: warnings silent, errors sound from a level
//   (a higher level is more critical).
// Only what the aquarium has. Saved at once. The processes follow the
// levels in the logic step (now every message is level 1); how a level
// sounds and who gets it - the system's Settings (Message Levels,
// Message Groups).

const WARNING = '#b7791f'

// A table of message rows: [{key, name, note, warning?: {value, onChange}, error?: ...}].
const LevelsTable = ({ rows, levels, head }) => (
  <CTable small borderless className="align-middle mb-0">
    <CTableHead>
      <CTableRow>
        <CTableHeaderCell className="small">{head}</CTableHeaderCell>
        <CTableHeaderCell className="small" style={{ color: WARNING, width: '16rem' }}>
          {t('Warning')}
        </CTableHeaderCell>
        <CTableHeaderCell className="small" style={{ color: 'var(--cui-danger)', width: '16rem' }}>
          {t('Error')}
        </CTableHeaderCell>
      </CTableRow>
    </CTableHead>
    <CTableBody>
      {rows.map((r) =>
        r.group ? (
          <CTableRow key={r.key}>
            <CTableDataCell colSpan={3} className="small fw-semibold text-body-secondary pt-3">
              {r.group}
            </CTableDataCell>
          </CTableRow>
        ) : (
          <CTableRow key={r.key} className="border-top">
            <CTableDataCell>
              <div className="fw-semibold">{r.name}</div>
              {r.note && <div className="small text-body-secondary lh-sm">{r.note}</div>}
            </CTableDataCell>
            {['warning', 'error'].map((type) => (
              <CTableDataCell key={type}>
                {r[type] ? (
                  <LevelSelect
                    size="sm"
                    rows={levels}
                    type={type}
                    value={r[type].value}
                    onChange={r[type].onChange}
                    label={t('{{name}} - {{type}} level', { name: r.name, type })}
                  />
                ) : (
                  <span className="small text-body-tertiary">-</span>
                )}
              </CTableDataCell>
            ))}
          </CTableRow>
        ),
      )}
    </CTableBody>
  </CTable>
)

// `elements` - the gauges; `onValueChange(elementId, valueKey, changes)`;
// `live` - useAquariumLive's result (null in the demo - the values only);
// `edits` - useConfigEdits; `services` - servicesView.
const MessagesPane = ({ elements, onValueChange, live, edits, services }) => {
  const levels = useMessageLevels()
  const snap = live?.snap
  const registered = (role) => Boolean(snap) && roleRegistered(snap, role)
  // "aquarium" - the aquarium as a whole (reminders, the water level)
  const installed = (id) => id === 'aquarium' || services.some((s) => s.id === id && s.installed)

  // a value leaving its zone
  const valueRows = elements
    .filter((e) => e.kind === 'gauge' && e.state !== 'absent')
    .flatMap((e) =>
      gaugeValues(e)
        .filter((v) => !v.onoff && v.installed !== false)
        .map((v, i) => {
          const wem = v.wem ?? { warning: 1, error: 1 }
          const set = (type) => (level) => onValueChange(e.id, v.key, { wem: { ...wem, [type]: level } })
          return {
            key: `${e.id}.${v.key}`,
            name: i === 0 ? e.name : `${e.name} - ${v.title}`,
            note: t('Outside its yellow / red zone (Parameters)'),
            warning: { value: wem.warning, onChange: set('warning') },
            error: { value: wem.error, onChange: set('error') },
          }
        }),
    )

  // the other kinds, by service
  const signaling = edits.config('control')?.signaling ?? {}
  const visibleRule = (id) => {
    const rule = SAFETY_RULES.find((r) => r.id === id)
    return rule && registered(rule.role) && rule.cells.some((c) => installed(c.service))
  }
  const kinds = MESSAGE_KINDS.filter((k) => installed(k.service) && (!k.role || registered(k.role)) && (!k.rule || visibleRule(k.rule)))
  const kindRow = (k) => {
    const lv = kindLevels(signaling.levels, k)
    const set = (type) => (level) => edits.commit({ owner: 'control', path: ['signaling', 'levels', k.id, type] }, level)
    return {
      key: k.id,
      // messages.ts keeps the names in English
      name: t(k.name),
      warning: k.types.includes('warning') ? { value: lv.warning, onChange: set('warning') } : null,
      error: k.types.includes('error') ? { value: lv.error, onChange: set('error') } : null,
    }
  }
  const rules = kinds.filter((k) => k.rule).map(kindRow)
  // the light first, as in every list; then the aquarium as a whole
  const others = [...services.filter((s) => s.id === 'light'), { id: 'aquarium' }, ...services.filter((s) => s.id !== 'light')]
    .filter((s) => kinds.some((k) => !k.rule && k.service === s.id))
    .flatMap((s) => [
      { key: `g-${s.id}`, group: SERVICE_NAMES[s.id] ?? t('Aquarium') },
      ...kinds.filter((k) => !k.rule && k.service === s.id).map(kindRow),
    ])

  const quiet = signaling.quietHours ?? {}
  const setQuiet = (changes) => edits.commit({ owner: 'control', path: ['signaling', 'quietHours'] }, { ...quiet, ...changes })

  return (
    <div className="d-flex flex-column gap-3">
      <div className="form-text mt-0">
        {t("The level of each message. How a level sounds and who gets it - the system's Settings -> Message Levels and Message Groups.")}
      </div>
      <CCard className="shadow-sm">
        <CCardBody className="p-3">
          <GroupTitle>{t('Values')}</GroupTitle>
          <LevelsTable rows={valueRows} levels={levels} head={t('Value')} />
        </CCardBody>
      </CCard>
      {rules.length > 0 && (
        <CCard className="shadow-sm">
          <CCardBody className="p-3">
            <GroupTitle>{t('Safety rules')}</GroupTitle>
            <LevelsTable rows={rules} levels={levels} head={t('Rule (System)')} />
          </CCardBody>
        </CCard>
      )}
      {others.length > 0 && (
        <CCard className="shadow-sm">
          <CCardBody className="p-3">
            <GroupTitle>{t('Equipment, supplies, reminders')}</GroupTitle>
            <LevelsTable rows={others} levels={levels} head={t('Message')} />
          </CCardBody>
        </CCard>
      )}
      {edits.has('control') && (
        <CCard className="shadow-sm">
          <CCardBody className="p-3 d-flex flex-column gap-2">
            <GroupTitle>{t('Quiet hours')}</GroupTitle>
            <div className="form-text mt-0">
              {t("The modules' buzzers: warnings silent, errors sound from the level (a higher one is more critical).")}
            </div>
            <CInputGroup size="sm" className="flex-wrap" style={{ maxWidth: '44rem' }}>
              <CInputGroupText>
                <CFormSwitch
                  className="mb-0"
                  label={t('Quiet hours')}
                  checked={Boolean(quiet.enabled)}
                  onChange={(e) => setQuiet({ enabled: e.target.checked })}
                  aria-label={t('Quiet hours')}
                />
              </CInputGroupText>
              <CInputGroupText>{t('from')}</CInputGroupText>
              <TimeInput value={quiet.on} onChange={(on) => setQuiet({ on })} disabled={!quiet.enabled} aria-label={t('Quiet from')} />
              <CInputGroupText>{t('to')}</CInputGroupText>
              <TimeInput value={quiet.off} onChange={(off) => setQuiet({ off })} disabled={!quiet.enabled} aria-label={t('Quiet to')} />
              <CInputGroupText>{t('errors sound from')}</CInputGroupText>
              <CFormSelect
                size="sm"
                value={quiet.errorsFromLevel ?? 1}
                disabled={!quiet.enabled}
                onChange={(e) => setQuiet({ errorsFromLevel: Number(e.target.value) })}
                aria-label={t('Errors sound from level')}
                style={{ maxWidth: '8rem' }}
              >
                {levels
                  .filter((r) => r.type === 'error')
                  .sort((a, b) => a.level - b.level)
                  .map((r) => (
                    <option key={r.level} value={r.level}>
                      {t('Level')} {r.level}
                    </option>
                  ))}
              </CFormSelect>
            </CInputGroup>
          </CCardBody>
        </CCard>
      )}
    </div>
  )
}

export default MessagesPane
