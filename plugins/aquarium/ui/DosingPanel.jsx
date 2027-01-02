import React, { useEffect, useState } from 'react'
import {
  CAlert,
  CBadge,
  CButton,
  CFormCheck,
  CProgress,
  CTable,
  CTableBody,
  CTableDataCell,
  CTableHead,
  CTableHeaderCell,
  CTableRow,
} from '@coreui/react'
import { api, request } from 'src/api/client'
import { useProcessLiveState } from 'src/api/useLiveProcess'
import { withDosingDefaults } from '../dosingConfig.ts'
import { PanelFrame, NumberField, sendAction } from './fields'
import { packageT } from 'src/i18n'
// the package's words (its own locales/, then the core's)
const t = packageT('aquarium')

/**
 * Expandable-row panel of "aquarium-nutrient-dosing" (AGENTS_TO_DO.md
 * 2026-10-09): channels (bottle ml / %, days left, pump rate, current),
 * today's run, the last days. The two batch calibration wizards (answer
 * 20; exported - the aquarium's Service -> Calibration runs them, the
 * panel doesn't repeat them since 2026-10-15):
 * - bottle levels: empty the bottles -> Start (point 0) -> pour a portion
 *   -> Next (point portion, 2 portions, ...) -> Finish;
 * - pumps: fill the bottles to 100 % -> Start -> pulses until empty.
 * The process trusts the person; for a SIMULATED dosing node the wizard
 * also does the person's step in the aquarium model (the aquarium's
 * simulation process) and waits for the sensors to publish it.
 * Calibrations use water (answer 20) - refill the bottles with fertilizer
 * afterwards (Simulation tab for a simulated node).
 */

const SENSOR_SETTLE_MS = 7000 // the simulation publishes analog sensors every 5 s
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// same local YYYY-MM-DD the process keys its days by
const localDate = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const fmt = (v, d = 0) => (typeof v === 'number' ? v.toFixed(d) : '-')

const ChannelPicker = ({ channels, selected, onChange, disabled }) => (
  <div className="d-flex flex-wrap gap-3 mb-2">
    {channels.map((c, i) => (
      <CFormCheck
        key={i}
        id={`dosing-ch-${i}`}
        label={c.name}
        checked={selected.includes(i)}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked ? [...selected, i].sort() : selected.filter((x) => x !== i))}
      />
    ))}
  </div>
)

/**
 * The state of the two calibration wizards of one dosing process - shared
 * by this panel and the dashboard's Service -> Calibration popups.
 */
export const useDosingCalibration = (process) => {
  const live = useProcessLiveState(process.id)
  const m = live.metrics ?? process.metrics ?? {}
  const cfg = withDosingDefaults(process.config ?? {})
  const channels = m.channels ?? cfg.channels.map((c) => ({ name: c.name }))
  const [sim, setSim] = useState(null) // { processId } when this node is simulated
  const [selected, setSelected] = useState([0, 1, 2, 3, 4])
  const [portion, setPortion] = useState(cfg.levelCalibration.portionMl)
  // the pump calibration's pulse / pause, s - set for each run (2026-10-13)
  const [pulse, setPulse] = useState(cfg.pumpCalibration.pulseSeconds)
  const [pause, setPause] = useState(cfg.pumpCalibration.pauseSeconds)
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const node = await request(`/nodes/${process.node_id}`)
      if (!node?.simulated || !node.parent_id) return
      const procs = await api.listProcesses()
      const simProcess = procs.find((p) => p.kind === 'aquarium-simulation' && p.node_id === node.parent_id)
      if (!cancelled && simProcess) setSim({ processId: simProcess.id })
    })().catch(() => {})
    return () => {
      cancelled = true
    }
  }, [process.node_id])

  // the person's step: done in the model for a simulated node
  const physical = async (action, extra) => {
    if (!sim) return
    await sendAction(sim.processId, action, { channels: selected, ...extra })
    await sleep(SENSOR_SETTLE_MS)
  }
  const step = (label, fn) => async () => {
    setBusy(label)
    setError(null)
    try {
      await fn()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(null)
    }
  }
  const levelCal = m.levelCal
  // a step asked for and not recorded yet (dosing.ts stepLevelCalibration) - or not even taken yet: the
  // process reads commands on its tick, `asked` grows when it has
  const [waitAsked, setWaitAsked] = useState(null)
  const recording =
    (levelCal?.pending ?? []).some((n) => n > 0) || (waitAsked !== null && (levelCal?.asked ?? 0) < waitAsked)
  const pumpCal = m.pumpCal
  const calibrating = Boolean(levelCal || pumpCal)
  const simNote = sim ? t('(simulated: done in the model)') : ''
  return {
    process,
    m,
    cfg,
    channels,
    sim,
    selected,
    setSelected,
    portion,
    pulse,
    setPulse,
    pause,
    setPause,
    setPortion,
    busy,
    error,
    step,
    physical,
    levelCal,
    pumpCal,
    calibrating,
    simNote,
  }
}

/** Bottle level calibration: empty -> start -> pour portions -> finish. `cal` - useDosingCalibration(). */
export const BottleLevelCalibration = ({ cal, title = true }) => {
  const { process, channels, sim, selected, setSelected, portion, setPortion, busy, step, physical, levelCal, calibrating, simNote } = cal
  return (
    <>
      {title && <div className="fw-semibold mb-2">{t('Bottle level calibration')}</div>}
      <ChannelPicker channels={channels} selected={levelCal ? levelCal.channels : selected} onChange={setSelected} disabled={calibrating} />
      {!levelCal ? (
        <>
          <NumberField label={t('Portion')} unit="ml" min={1} value={portion} onChange={setPortion} />
          <div className="small mb-2">{t('1. Empty the selected bottles')}{simNote}{t('. 2. Start - the empty point is stored.')}</div>
          <CButton
            size="sm"
            color="primary"
            disabled={Boolean(busy) || calibrating || selected.length === 0}
            onClick={step('level-start', async () => {
              await physical('emptyBottle')
              await sendAction(process.id, 'levelCalStart', { channels: selected, portionMl: portion })
            })}
          >
            {busy === 'level-start' ? t('Waiting for the sensors...') : t('Bottles are empty - start')}
          </CButton>
        </>
      ) : (
        <>
          <div className="small mb-2">
            {t('Points stored:')} {levelCal.points.join(' / ')} ({levelCal.portionMl} {t('ml each). Pour')} {levelCal.portionMl} {t('ml into each selected bottle')}
            {simNote}{t(', then Next. Finish when the bottles are full.')}
          </div>
          <div className="d-flex gap-1">
            <CButton
              size="sm"
              color="primary"
              // the next portion only after the last point is recorded (the process waits for the level
              // to rise and settle - two portions under one point would bend the table)
              disabled={Boolean(busy) || recording}
              onClick={step('level-step', async () => {
                if (sim) {
                  await sendAction(sim.processId, 'addToBottle', { channels: levelCal.channels, ml: levelCal.portionMl, water: true })
                  await sleep(SENSOR_SETTLE_MS)
                }
                setWaitAsked((levelCal.asked ?? 0) + 1)
                await sendAction(process.id, 'levelCalStep')
              })}
            >
              {busy === 'level-step' ? t('Waiting for the sensors...') : recording ? t('Recording the point...') : t('Poured {{portionMl}} ml - next', { portionMl: levelCal.portionMl })}
            </CButton>
            <CButton
              size="sm"
              color="success"
              disabled={Boolean(busy)}
              onClick={step('level-finish', () => sendAction(process.id, 'levelCalFinish'))}
            >
              {t('Finish')}
            </CButton>
            <CButton
              size="sm"
              color="secondary"
              variant="outline"
              disabled={Boolean(busy)}
              onClick={step('level-cancel', () => sendAction(process.id, 'levelCalCancel'))}
            >
              {t('Cancel')}
            </CButton>
          </div>
        </>
      )}
    </>
  )
}

/** Pump calibration: full bottles -> pulses until empty. `cal` - useDosingCalibration(). */
export const PumpCalibration = ({ cal, title = true }) => {
  const {
    process,
    channels,
    selected,
    setSelected,
    busy,
    step,
    physical,
    pumpCal,
    calibrating,
    simNote,
    pulse,
    setPulse,
    pause,
    setPause,
  } = cal
  return (
    <>
      {title && <div className="fw-semibold mb-2">{t('Pump calibration')}</div>}
      <ChannelPicker channels={channels} selected={pumpCal ? pumpCal.channels : selected} onChange={setSelected} disabled={calibrating} />
      {!pumpCal ? (
        <>
          <div className="d-flex gap-2">
            <NumberField label={t('Pulse')} unit="s" min={1} value={pulse} onChange={setPulse} />
            <NumberField label={t('Pause')} unit="s" min={0} value={pause} onChange={setPause} />
          </div>
          <div className="small mb-2">
            {t('Pulses of')} {pulse} {t('s with')} {pause} {t('s pauses until the level sensor shows each bottle empty. Calibrate the level sensors first. Fill the selected bottles to 100 % with water (it goes into the aquarium)')}
            {simNote}.
          </div>
          {channels.some((c, i) => selected.includes(i) && !c.levelCalibrated) && (
            <CAlert color="warning" className="py-1 small">
              {t('Some selected bottles have no level calibration - recommended first.')}
            </CAlert>
          )}
          <CButton
            size="sm"
            color="primary"
            disabled={Boolean(busy) || calibrating || selected.length === 0}
            onClick={step('pump-start', async () => {
              await physical('refillBottle', { water: true })
              await sendAction(process.id, 'pumpCalStart', { channels: selected, pulseSeconds: pulse, pauseSeconds: pause })
            })}
          >
            {busy === 'pump-start' ? t('Waiting for the sensors...') : t('Bottles are full - start')}
          </CButton>
        </>
      ) : (
        <>
          {pumpCal.channels.map((c, k) => (
            <div key={c} className="small mb-1">
              {channels[c]?.name}: {pumpCal.done[k] ? t('done') : t('{{k}} s pumped', { k: pumpCal.pumpSeconds[k] })}
              <CProgress value={pumpCal.done[k] ? 100 : Math.min(95, 100 - (channels[c]?.percent ?? 0))} height={4} />
            </div>
          ))}
          <CButton
            size="sm"
            color="secondary"
            variant="outline"
            className="mt-2"
            disabled={Boolean(busy)}
            onClick={step('pump-cancel', () => sendAction(process.id, 'pumpCalCancel'))}
          >
            {t('Cancel')}
          </CButton>
        </>
      )}
    </>
  )
}

const DosingPanel = ({ process }) => {
  const cal = useDosingCalibration(process)
  const { m, channels, error } = cal

  return (
    <PanelFrame>
      {error && <CAlert color="danger">{error}</CAlert>}
      <CTable small hover className="align-middle">
        <CTableHead>
          <CTableRow>
            <CTableHeaderCell>{t('Channel')}</CTableHeaderCell>
            <CTableHeaderCell className="text-end">{t('Daily, ml')}</CTableHeaderCell>
            <CTableHeaderCell className="text-end">{t('Bottle')}</CTableHeaderCell>
            <CTableHeaderCell className="text-end">{t('Days left')}</CTableHeaderCell>
            <CTableHeaderCell className="text-end">{t('Pump, ml/s')}</CTableHeaderCell>
            <CTableHeaderCell className="text-end">{t('Current, mA')}</CTableHeaderCell>
            <CTableHeaderCell>{t('Status')}</CTableHeaderCell>
          </CTableRow>
        </CTableHead>
        <CTableBody>
          {channels.map((c, i) => (
            <CTableRow key={i}>
              <CTableDataCell className="fw-semibold">{c.name}</CTableDataCell>
              <CTableDataCell className="text-end">{c.enabled === false ? t('off') : c.dailyMl}
                {c.mode === 'freshWater' && <div className="small text-body-secondary">{t('by the fresh water')}</div>}
              </CTableDataCell>
              <CTableDataCell className="text-end">
                {c.ml === null || c.ml === undefined ? (
                  <span className="text-body-secondary">{t('raw')} {c.raw ?? '-'}</span>
                ) : (
                  t('{{ml}} ml ({{percent}} %)', { ml: c.ml, percent: c.percent })
                )}
              </CTableDataCell>
              <CTableDataCell className="text-end">{c.daysLeft ?? '-'}</CTableDataCell>
              <CTableDataCell className="text-end">{fmt(c.mlPerSec, 3)}</CTableDataCell>
              <CTableDataCell className="text-end">{fmt(c.current)}</CTableDataCell>
              <CTableDataCell>
                {m.running?.channel === i && <CBadge color="info">{t('dosing')} {fmt(m.running.ml, 1)} ml</CBadge>}
                {!c.levelCalibrated && (
                  <CBadge color="warning" className="me-1">
                    {t('level uncal.')}
                  </CBadge>
                )}
                {!c.mlPerSec && <CBadge color="warning">{t('pump uncal.')}</CBadge>}
              </CTableDataCell>
            </CTableRow>
          ))}
        </CTableBody>
      </CTable>
      <div className="small text-body-secondary mb-3">
        {t('Today:')} {m.lastDoseDate === localDate() ? t('dosed') : t('not yet')}
        {m.queue?.length > 0 && t(', queue: {{join}}', { join: m.queue.map((i) => channels[i]?.name).join(', ') })}
        {(m.daily ?? []).length > 0 &&
          t(' | last days, ml: {{join}}', { join: (m.daily ?? [])
            .slice(-5)
            .map((d) => `${d.date.slice(5)} ${d.ml.reduce((a, b) => a + b, 0).toFixed(0)}`)
            .join(', ') })}
      </div>
      <div className="small text-body-secondary">
        {t("The bottle levels and the pumps are calibrated in the aquarium's Service -> Calibration.")}
      </div>
    </PanelFrame>
  )
}

export default DosingPanel
