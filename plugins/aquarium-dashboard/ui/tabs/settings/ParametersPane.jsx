import React from 'react'
import { CCard, CCardBody, CFormSelect, CFormSwitch, CInputGroup, CInputGroupText } from '@coreui/react'
import { formatSmartDateTime } from 'src/utils/format'
import AuthorAvatar from '../../../../aquarium/ui/AuthorAvatar'
import { roleRegistered } from '../../../../aquarium/gauges.ts'
import { bandToTarget, targetOf, targetToBand } from '../../../../aquarium/targets.ts'
import { gaugeValues } from '../../gaugeModel'
import { CaliperIcon, DAILY_LIGHT_VIEW, DailyLightDrawing, ScheduleIcon } from '../../serviceIcons'
import SimpleRoundGauge from '../../SimpleRoundGauge'
import { GAUGE_PX, limitsValid, nonNegative, NumberCell, optionalPositive, positive, REQUIRED, ROW_CSS, RowLabel, SmallIcon } from './parts'
import { BottlesRow, CartridgesRow, CylinderRow, ManualTestsRow, SupplyRow } from './supplies'
import { packageT } from 'src/i18n'
// the package's words (its own locales/, then the core's)
const tr = packageT('aquarium-dashboard')

// Service -> Settings -> Parameters (AGENTS_TO_DO.md 2026-10-12 ...
// 2026-10-14): what is good for the aquarium - the user's choice. A card
// per function (GROUPS), a row per measured value: left - a double analog
// gauge (big - the target, small - the reading, on the value's zones);
// right - its settings:
// - target +/- hysteresis - only while a service holds the value
//   (targets.ts): they ARE that service's controller settings (the
//   heater's on/off points, the aeration's O2 band in AUTO, the pump's
//   flow, the CO2 mode's pH band / drop / mg/L), so this edits the real
//   behaviour; a value no service holds has no target;
// - the scale (min / max, required) and the warning / error zones (the
//   gauge settings, one state with the gauges' gear); their WEM levels -
//   the Messages pane;
// - alerts: a reading older than "stale after" counts as a failed sensor;
//   "off target" - a warning when the value stays outside target +/-
//   hysteresis longer than its time;
// - a probe's calibration interval and its tolerance against a manual test.
// Besides: the CO2 dosing mode (with pH), the TDS factor, the light's
// daily energy target. Only what the aquarium has. A field is saved when
// it is left (or on Enter); an invalid one is shown red and not saved.
// The order (AGENTS_TO_DO.md 2026-10-15): the manual tests, the light, the
// supplies (the fertilizer bottles, the fresh-water filter, the CO2
// cylinder - supplies.jsx; were their own pane), then the measured values.

// The measured values' cards by function: gauge ids (gauges.ts) -
// heating, filtration, aeration, CO2, the water exchange, water quality.
const GROUPS = [
  { gauges: ['temp', 'roomTemp'] },
  { gauges: ['flow', 'clogging'] },
  { gauges: ['o2'] },
  { gauges: ['ph', 'co2Days'], head: 'co2Mode' },
  { gauges: ['supply'] },
  { gauges: ['ec', 'no3', 'nh4'] },
]
// values shown as supplies, not in their gauge's card
const CYLINDER = { gauge: 'co2Days', key: 'pressure' }
// the probe behind a gauge (calibration.intervalDays) and its manual test (manualTests.tolerance)
const PROBES = {
  ph: { probe: 'ph', test: 'pH' },
  ec: { probe: 'ec' },
  o2: { probe: 'do' },
  no3: { probe: 'no3', test: 'NO3' },
  nh4: { probe: 'nh4', test: 'NH4' },
}
const CO2_MODES = [
  ['phDrop', tr('pH drop from the morning baseline (recommended)')],
  ['ph', tr('pH band')],
  ['co2', tr('CO2 target, mg/L (via the latest KH test)')],
  ['schedule', tr('No dosing - open for the whole window')],
]

// The double gauge: big - the target, small - the reading, one scale; a
// value without a target - the reading alone.
const TargetGauge = ({ element, v, target, hasTarget }) => {
  const now = { key: 'now', title: tr('Now'), unit: v.unit, decimals: v.decimals, value: v.value, limits: v.limits }
  const gauge = {
    id: `${element.id}.${v.key}.settings`,
    name: element.name,
    label: hasTarget ? tr('Target') : tr('Now'),
    state: element.state === 'absent' ? 'absent' : 'active',
    unit: v.unit,
    decimals: v.decimals,
    value: hasTarget ? (target ?? null) : v.value,
    limits: v.limits,
    extra: hasTarget ? [now] : [],
    modes: { analog: hasTarget ? ['main', 'now'] : ['main'] },
  }
  const drawable = limitsValid(v.limits ?? {})
  return (
    <svg
      viewBox="-100 -100 200 200"
      width={GAUGE_PX}
      height={GAUGE_PX}
      className="flex-shrink-0"
      aria-label={tr('{{name}} - target and now', { name: element.name })}
    >
      {drawable ? (
        <SimpleRoundGauge x={0} y={0} r={95} element={gauge} mode="analog" />
      ) : (
        <>
          <circle r={95} fill="none" stroke="var(--cui-border-color)" strokeWidth={8} />
          <text textAnchor="middle" y={6} fontSize={18} fill="var(--cui-secondary-color)">
            {tr('Set min and max')}
          </text>
        </>
      )}
    </svg>
  )
}

// A value's target and hysteresis as numbers and how they are saved -
// from its service's controller (targets.ts) or the gauge settings.
const targetModel = (def, v, edits, co2Metrics, onChange) => {
  if (!def) return null
  if (def.kind === 'band') {
    const low = edits.value(def.low)
    const high = edits.value(def.high)
    const { target, hysteresis } = bandToTarget(low, high, def.step)
    const save = (t, h) => {
      const band = targetToBand(t, h, def.step)
      edits.commitMany(def.low.owner, [
        [def.low.path, band.low],
        [def.high.path, band.high],
      ])
    }
    return {
      ...def,
      target,
      hysteresis,
      shown: target,
      setTarget: (t) => save(t, hysteresis),
      setHysteresis: (h) => save(target, h),
      hint: tr('On/off at {{low}} / {{high}}', { low, high }),
    }
  }
  if (def.kind === 'point') {
    const target = edits.value(def.point)
    const own = def.hysteresis ? edits.value(def.hysteresis) : (v.hysteresis ?? null)
    // a relative target (pH drop, CO2 mg/L) is drawn as the pH it means now
    const relative = def.unit !== undefined
    const now = co2Metrics?.target
    return {
      ...def,
      target,
      hysteresis: own,
      shown: relative ? (now ? (now.open + now.close) / 2 : null) : target,
      setTarget: (t) => edits.commit(def.point, t),
      setHysteresis: (h) => (def.hysteresis ? edits.commit(def.hysteresis, h) : onChange({ hysteresis: h })),
      tolerance: !def.hysteresis,
      hint: relative ? (now ? tr('pH now held at {{close}} - {{open}}', { close: now.close, open: now.open }) : tr('The pH it means is known after the morning baseline')) : null,
    }
  }
  return {
    ...def,
    target: v.target ?? null,
    hysteresis: v.hysteresis ?? null,
    shown: v.target ?? null,
    setTarget: (target) => onChange({ target }),
    setHysteresis: (hysteresis) => onChange({ hysteresis }),
    tolerance: true,
  }
}

// One value's gauge and settings - a row of its group's card.
const ParameterRow = ({ element, v, first, users, onChange, target, probe, edits, extraRows }) => {
  const limits = v.limits ?? {}
  const offTarget = v.offTarget ?? { notify: true, afterMin: 60 }
  const setLimit = (field) => (n) => onChange({ limits: { ...limits, [field]: n } })
  const checkLimit = (field) => (n) => (REQUIRED.has(field) ? n !== null : true) && limitsValid({ ...limits, [field]: n })
  const title = first ? element.name : `${element.name} - ${v.title}`
  return (
    <div className="aq-parameter-row d-flex flex-wrap align-items-center gap-4">
      <TargetGauge element={element} v={v} target={target?.shown} hasTarget={Boolean(target)} />
      <div className="d-flex flex-column gap-2" style={{ flex: '1 1 20rem', minWidth: 0 }}>
        <div className="d-flex align-items-center gap-2">
          <div className="fw-semibold fs-4 me-auto">
            {title}
            {v.unit && <span className="text-body-secondary fw-normal">, {v.unit}</span>}
          </div>
          <span className="small text-body-secondary">{v.updatedAt ? formatSmartDateTime(v.updatedAt) : tr('Default')}</span>
          <AuthorAvatar user={users[v.updatedBy] ?? null} emptyTitle={tr('Default settings - not changed yet')} />
        </div>
        {target && (
          <CInputGroup title={target.hint ?? undefined}>
            <RowLabel color="var(--cui-success)">{target.label}</RowLabel>
            <NumberCell
              value={target.target}
              onCommit={target.setTarget}
              check={target.kind === 'gauge' ? () => true : nonNegative}
              placeholder={tr('not set')}
              label={`${title} ${target.label.toLowerCase()}`}
              step={target.step}
            />
            {target.unit && <CInputGroupText>{target.unit}</CInputGroupText>}
            <CInputGroupText title={target.tolerance ? tr('Tolerance - for the "off target" alert only') : tr('Hysteresis of the controller')}>
              ±
            </CInputGroupText>
            <NumberCell
              value={target.hysteresis}
              onCommit={target.setHysteresis}
              check={target.tolerance ? optionalPositive : positive}
              placeholder={target.tolerance ? tr('none') : ''}
              label={`${title} ${target.tolerance ? 'tolerance' : 'hysteresis'}`}
              step={target.step}
            />
            {target.hysteresisUnit && <CInputGroupText>{target.hysteresisUnit}</CInputGroupText>}
          </CInputGroup>
        )}
        {/* a scale fixed by the equipment (Service -> Profile) is not a setting */}
        {!v.scaleFixed && (
          <CInputGroup>
            <RowLabel>{tr('Scale')}</RowLabel>
            <CInputGroupText>min</CInputGroupText>
            <NumberCell value={limits.min} onCommit={setLimit('min')} check={checkLimit('min')} label={tr('{{title}} scale min', { title })} />
            <CInputGroupText>{tr('max')}</CInputGroupText>
            <NumberCell value={limits.max} onCommit={setLimit('max')} check={checkLimit('max')} label={tr('{{title}} scale max', { title })} />
          </CInputGroup>
        )}
        <CInputGroup>
          <RowLabel color="#b7791f">{tr('Warning')}</RowLabel>
          <CInputGroupText>{tr('below')}</CInputGroupText>
          <NumberCell
            value={limits.warnLow}
            onCommit={setLimit('warnLow')}
            check={checkLimit('warnLow')}
            placeholder={tr('none')}
            label={tr('{{title}} warning below', { title })}
          />
          <CInputGroupText>{tr('above')}</CInputGroupText>
          <NumberCell
            value={limits.warnHigh}
            onCommit={setLimit('warnHigh')}
            check={checkLimit('warnHigh')}
            placeholder={tr('none')}
            label={tr('{{title}} warning above', { title })}
          />
        </CInputGroup>
        <CInputGroup>
          <RowLabel color="var(--cui-danger)">{tr('Error')}</RowLabel>
          <CInputGroupText>{tr('below')}</CInputGroupText>
          <NumberCell
            value={limits.errLow}
            onCommit={setLimit('errLow')}
            check={checkLimit('errLow')}
            placeholder={tr('none')}
            label={tr('{{title}} error below', { title })}
          />
          <CInputGroupText>{tr('above')}</CInputGroupText>
          <NumberCell
            value={limits.errHigh}
            onCommit={setLimit('errHigh')}
            check={checkLimit('errHigh')}
            placeholder={tr('none')}
            label={tr('{{title}} error above', { title })}
          />
        </CInputGroup>
        <CInputGroup>
          <RowLabel title={tr('When a reading counts as stale, when the value is too long off its target')}>{tr('Alerts')}</RowLabel>
          <CInputGroupText title={tr('A reading older than this counts as a failed sensor (empty - not checked)')}>{tr('stale after')}</CInputGroupText>
          <NumberCell
            value={v.staleMin ?? null}
            onCommit={(staleMin) => onChange({ staleMin })}
            check={optionalPositive}
            placeholder={tr('never')}
            label={tr('{{title}} stale after, min', { title })}
            step={1}
          />
          <CInputGroupText>min</CInputGroupText>
          {target && (
            <>
              <CInputGroupText title={tr('A warning when the value stays outside target ± hysteresis longer than this')}>
                <CFormSwitch
                  className="mb-0"
                  checked={offTarget.notify}
                  onChange={(e) => onChange({ offTarget: { ...offTarget, notify: e.target.checked } })}
                  label={tr('off target after')}
                  aria-label={tr('{{title}} - off target alert', { title })}
                />
              </CInputGroupText>
              <NumberCell
                value={offTarget.afterMin}
                onCommit={(afterMin) => onChange({ offTarget: { ...offTarget, afterMin } })}
                check={positive}
                disabled={!offTarget.notify}
                label={tr('{{title}} off target after, min', { title })}
                step={1}
              />
              <CInputGroupText>min</CInputGroupText>
            </>
          )}
        </CInputGroup>
        {probe && (
          <CInputGroup>
            <RowLabel title={tr('The probe\'s calibration interval and how far it may differ from a manual test')}>{tr('Probe')}</RowLabel>
            <CInputGroupText title={tr('Calibrate the probe every (0 - no reminder)')}>
              <SmallIcon>
                <ScheduleIcon />
              </SmallIcon>
              {tr('every')}
            </CInputGroupText>
            <NumberCell
              value={edits.value(probe.interval)}
              onCommit={(n) => edits.commit(probe.interval, n)}
              check={nonNegative}
              label={tr('{{title}} calibration interval, days', { title })}
              step={1}
            />
            <CInputGroupText>{tr('days')}</CInputGroupText>
            {probe.tolerance && (
              <>
                <CInputGroupText title={tr('How far the probe may differ from a fresh manual test - more asks for a calibration')}>
                  <SmallIcon>
                    <CaliperIcon />
                  </SmallIcon>
                  {tr('vs test ±')}
                </CInputGroupText>
                <NumberCell
                  value={edits.value(probe.tolerance)}
                  onCommit={(n) => edits.commit(probe.tolerance, n)}
                  check={positive}
                  label={tr('{{title}} tolerance against a manual test', { title })}
                />
                {v.unit && <CInputGroupText>{v.unit}</CInputGroupText>}
              </>
            )}
          </CInputGroup>
        )}
        {extraRows}
      </div>
    </div>
  )
}

// The CO2 dosing mode - what the pH row's target means.
const Co2ModeRow = ({ edits }) => {
  const mode = edits.value({ owner: 'co2', path: ['mode'] })
  return (
    <div className="aq-parameter-row d-flex flex-column gap-2">
      <div className="fw-semibold fs-4">{tr('CO2 dosing')}</div>
      <CInputGroup>
        <RowLabel>{tr('By')}</RowLabel>
        <CFormSelect
          value={mode}
          onChange={(e) => edits.commit({ owner: 'co2', path: ['mode'] }, e.target.value)}
          aria-label={tr('CO2 dosing mode')}
        >
          {CO2_MODES.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </CFormSelect>
        {mode === 'co2' && (
          <>
            <CInputGroupText title={tr('Used while there is no KH test yet')}>{tr('KH without a test')}</CInputGroupText>
            <NumberCell
              value={edits.value({ owner: 'co2', path: ['co2', 'khFallback'] })}
              onCommit={(n) => edits.commit({ owner: 'co2', path: ['co2', 'khFallback'] }, n)}
              check={positive}
              label={tr('KH without a test')}
              step={0.5}
              width="6rem"
            />
            <CInputGroupText>dKH</CInputGroupText>
          </>
        )}
      </CInputGroup>
      <div className="form-text">
        {mode === 'schedule'
          ? tr('The valve is open for the whole CO2 window - pH has no target.')
          : tr('The target of the pH row below:') +
            (mode === 'phDrop'
              ? tr('the drop from the morning pH (1.0 is about 30 mg/L CO2).')
              : mode === 'ph'
                ? tr('the pH band itself.')
                : tr('CO2 in mg/L, turned into pH with the latest KH test.'))}
      </div>
    </div>
  )
}

// The light's target: its daily energy (the light process's `whDay`); its
// drawing as tall as the fields, like the supplies' (SupplyRow).
const LightTargetRow = ({ edits }) => (
  <SupplyRow view={DAILY_LIGHT_VIEW} label={tr('Daily light')} drawing={<DailyLightDrawing />}>
    <div className="fw-semibold fs-4 lh-sm">
      {tr('Light')}<span className="text-body-secondary fw-normal">{tr(', Wh a day')}</span>
    </div>
    <CInputGroup>
      <RowLabel color="var(--cui-success)">{tr('Target')}</RowLabel>
      <NumberCell
        value={edits.value({ owner: 'light', path: ['whDay'] })}
        onCommit={(n) => edits.commit({ owner: 'light', path: ['whDay'] }, n)}
        check={positive}
        label={tr('Light - daily energy target, Wh')}
        step={10}
      />
      <CInputGroupText>{tr('Wh a day')}</CInputGroupText>
    </CInputGroup>
    <div className="form-text mt-0">{tr("The light's program is scaled to it (Main Light shows when its template can't reach it).")}</div>
  </SupplyRow>
)

// `elements` - the gauges (a demo frame included); `onValueChange(elementId,
// valueKey, changes)` - a gauge setting; `live` - useAquariumLive's result
// (null in the demo - the gauge settings only); `edits` - useConfigEdits;
// `services` - servicesView; `users` - id -> user (the authors).
const ParametersPane = ({ elements, onValueChange, live, edits, services, users }) => {
  const snap = live?.snap
  const registered = (role) => Boolean(snap) && roleRegistered(snap, role)
  const ctx = {
    control: edits.config('control'),
    co2: edits.config('co2'),
    installed: (id) => services.some((s) => s.id === id && s.installed),
  }
  const probes = new Set(live?.control?.metrics?.services?.probes ?? [])
  const probeOf = (gaugeId) => {
    const p = PROBES[gaugeId]
    if (!p || !probes.has(p.probe) || !edits.has('control')) return null
    return {
      interval: { owner: 'control', path: ['calibration', 'intervalDays', p.probe] },
      tolerance: p.test ? { owner: 'control', path: ['manualTests', 'tolerance', p.test] } : null,
    }
  }
  const extraAvailable = {
    co2Mode: Boolean(live?.co2) && Boolean(snap?.co2) && registered('ph'),
    light: edits.has('light'),
  }
  const tdsRow = edits.has('waterQuality') && (
    <CInputGroup>
      <RowLabel title={tr('TDS = EC x factor - depends on the water and the method')}>{tr('Factor')}</RowLabel>
      <CInputGroupText>{tr('TDS = EC x')}</CInputGroupText>
      <NumberCell
        value={edits.value({ owner: 'waterQuality', path: ['tdsFactor'] })}
        onCommit={(n) => edits.commit({ owner: 'waterQuality', path: ['tdsFactor'] }, n)}
        check={(n) => n !== null && n > 0 && n <= 1}
        label={tr('TDS factor')}
        step={0.01}
      />
    </CInputGroup>
  )

  // only what the aquarium has: its installed gauges, their measured values
  const all = elements
    .filter((e) => e.kind === 'gauge' && e.state !== 'absent')
    .flatMap((e) =>
      gaugeValues(e)
        .filter((v) => !v.onoff && v.installed !== false)
        .map((v, i) => ({ e, v, first: i === 0 })),
    )
  const isCylinder = (r) => r.e.id === CYLINDER.gauge && r.v.key === CYLINDER.key
  const cylinder = all.find(isCylinder)
  const rows = all.filter((r) => !isCylinder(r))
  const groups = GROUPS.map((g, i) => ({ ...g, key: `g${i}`, rows: rows.filter((r) => g.gauges.includes(r.e.id)) }))
  // a gauge in no group gets its own card, after them
  rows
    .filter((r) => !GROUPS.some((g) => g.gauges.includes(r.e.id)))
    .forEach((r) => groups.push({ key: r.e.id, gauges: [r.e.id], rows: [r] }))

  const supplies = [
    Boolean(live?.dosing) && Boolean(snap?.dosing) && elements.some((e) => e.kind === 'bottle' && e.state !== 'absent') && (
      <BottlesRow key="bottles" elements={elements} edits={edits} />
    ),
    edits.has('control') && elements.some((e) => e.kind === 'cartridge' && e.state !== 'absent') && (
      <CartridgesRow key="cartridges" elements={elements} edits={edits} />
    ),
    cylinder && <CylinderRow key="cylinder" v={cylinder.v} onChange={(changes) => onValueChange(cylinder.e.id, cylinder.v.key, changes)} />,
  ].filter(Boolean)
  const card = (key, children) => (
    <CCard key={key} className="shadow-sm">
      <CCardBody className="aq-settings-card d-flex flex-column gap-3 p-3">{children}</CCardBody>
    </CCard>
  )

  return (
    <div className="d-flex flex-column gap-3">
      <style>{ROW_CSS}</style>
      {edits.has('control') && card('tests', <ManualTestsRow edits={edits} />)}
      {extraAvailable.light && card('light', <LightTargetRow edits={edits} />)}
      {supplies.length > 0 && card('supplies', supplies)}
      {groups
        .filter((g) => g.rows.length > 0)
        .map((group) => (
          <CCard key={group.key} className="shadow-sm">
            <CCardBody className="aq-settings-card d-flex flex-column gap-3 p-3">
              {group.head === 'co2Mode' && extraAvailable.co2Mode && group.rows.length > 0 && <Co2ModeRow edits={edits} />}
              {group.rows.map(({ e, v, first }) => {
                const onChange = (changes) => onValueChange(e.id, v.key, changes)
                return (
                  <ParameterRow
                    key={`${e.id}:${v.key}`}
                    element={e}
                    v={v}
                    first={first}
                    users={users}
                    onChange={onChange}
                    target={targetModel(targetOf(`${e.id}.${v.key}`, ctx), v, edits, live?.co2?.metrics, onChange)}
                    probe={first ? probeOf(e.id) : null}
                    edits={edits}
                    extraRows={e.id === 'ec' && v.key === 'tds' ? tdsRow : null}
                  />
                )
              })}
            </CCardBody>
          </CCard>
        ))}
    </div>
  )
}

export default ParametersPane
