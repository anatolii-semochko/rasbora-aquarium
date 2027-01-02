import React, { useLayoutEffect, useRef, useState } from 'react'
import { CInputGroup, CInputGroupText } from '@coreui/react'
import { FertilizerBottle, WaterFilter } from '../../panelEquipment'
import { Co2Cylinder, CO2_SIZE } from '../../panelIcons'
import { ScheduleIcon } from '../../serviceIcons'
import { GAUGE_PX, limitsValid, nonNegative, NumberCell, RowLabel, SmallIcon } from './parts'
import { packageT } from 'src/i18n'
// the package's words (its own locales/, then the core's)
const t = packageT('aquarium-dashboard')

// The supplies' rows of Service -> Settings -> Parameters (AGENTS_TO_DO.md
// 2026-10-14/15; were their own Supplies pane): what runs out and is
// replaced / refilled - the fertilizer bottles' reserve, the fresh-water
// filter's cartridges (thresholds per cartridge), the CO2 cylinder's
// pressure zones - and the manual tests' reminder intervals. Each row's
// drawing is the scene's own, without its live values (names only). A
// field is saved when it is left.

const WARNING = '#b7791f'
// the drawings show their supplies full - a look, not a reading
const FULL = { level: 100, limits: { min: 0, max: 100, errLow: null, warnLow: null, warnHigh: null, errHigh: null } }

// A supply row: the drawing left, its fields right. The drawing is exactly
// as tall as the fields' block - from the title's top to the last field's
// bottom (AQUARIUM V14.png) - measured, so it follows the fonts and the
// wrapping. `view` - the drawing's tight bounds {x, y, w, h}; `fit` - a
// drawing too wide for that (a lying cylinder) fits the gauges' column
// instead, centered.
export const SupplyRow = ({ view, label, fit, drawing, children }) => {
  const fields = useRef(null)
  const [height, setHeight] = useState(null)
  useLayoutEffect(() => {
    const el = fields.current
    if (!el) return undefined
    const measure = () => setHeight(el.getBoundingClientRect().height)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const h = fit ? (GAUGE_PX * view.h) / view.w : (height ?? GAUGE_PX / 2)
  const w = fit ? GAUGE_PX : (h * view.w) / view.h
  return (
    <div className={`aq-parameter-row d-flex flex-wrap gap-4 ${fit ? 'align-items-center' : 'align-items-start'}`}>
      <div className="flex-shrink-0 d-flex justify-content-center" style={{ width: Math.max(GAUGE_PX, w) }}>
        <svg viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`} width={w} height={h} aria-label={label}>
          {drawing}
        </svg>
      </div>
      <div ref={fields} className="d-flex flex-column gap-2" style={{ flex: '1 1 20rem', minWidth: 0 }}>
        {children}
      </div>
    </div>
  )
}

const Title = ({ children, unit }) => (
  <div className="fw-semibold fs-4 lh-sm">
    {children}
    {unit && <span className="text-body-secondary fw-normal">, {unit}</span>}
  </div>
)

// the bottles: 66 wide (stroke 2.5) every 76, 0..160 high
const BOTTLE_PITCH = 76
const bottlesView = (n) => ({ x: -1.25, y: -0.75, w: (Math.max(1, n) - 1) * BOTTLE_PITCH + 68.5, h: 162 })
// the filter: the back plate's top to the housings' bottom (stroke 3)
const FILTER_VIEW = { x: 0.5, y: 2.5, w: 211, h: 182 }

// The fertilizer bottles: the reserve thresholds.
export const BottlesRow = ({ elements, edits }) => {
  const bottles = elements.filter((e) => e.kind === 'bottle' && e.state !== 'absent')
  const bind = (field) => ({ owner: 'dosing', path: ['reserve', field] })
  const warn = edits.value(bind('warnPercent'))
  const error = edits.value(bind('errorPercent'))
  return (
    <SupplyRow
      view={bottlesView(bottles.length)}
      label={t('Fertilizer bottles')}
      drawing={bottles.map((b, i) => (
        <FertilizerBottle
          key={b.id}
          x={i * BOTTLE_PITCH}
          y={0}
          state="active"
          level={FULL.level}
          limits={FULL.limits}
          capColor={b.capColor}
          fertilizer={b.fertilizer}
        />
      ))}
    >
      <Title>{t('Fertilizer bottles')}</Title>
      <CInputGroup>
        <RowLabel color={WARNING}>{t('Warning')}</RowLabel>
        <CInputGroupText>{t('left below')}</CInputGroupText>
        <NumberCell
          value={warn}
          onCommit={(n) => edits.commit(bind('warnPercent'), n)}
          check={(n) => n !== null && n > (error ?? 0) && n < 100}
          label={t('Bottle refill warning below, %')}
        />
        <CInputGroupText>{t('% - refill')}</CInputGroupText>
      </CInputGroup>
      <CInputGroup>
        <RowLabel color="var(--cui-danger)">{t('Error')}</RowLabel>
        <CInputGroupText>{t('left below')}</CInputGroupText>
        <NumberCell
          value={error}
          onCommit={(n) => edits.commit(bind('errorPercent'), n)}
          check={(n) => n !== null && n >= 0 && n < (warn ?? 100)}
          label={t('Bottle empty error below, %')}
        />
        <CInputGroupText>{t('% - almost empty')}</CInputGroupText>
      </CInputGroup>
    </SupplyRow>
  )
}

// The fresh-water filter: a threshold row per cartridge (its name from
// Service -> Profile).
export const CartridgesRow = ({ elements, edits }) => {
  const cartridges = [1, 2, 3].map((n) => {
    const c = elements.find((e) => e.id === `cartridge${n}`)
    return c && { name: c.name, state: c.state === 'absent' ? 'absent' : 'active', value: FULL.level, limits: FULL.limits }
  })
  const list = edits.value({ owner: 'control', path: ['cartridge', 'list'] }) ?? []
  const shared = edits.config('control')?.cartridge ?? {}
  const bind = (i, field) => ({ owner: 'control', path: ['cartridge', 'list', String(i), field] })
  return (
    <SupplyRow view={FILTER_VIEW} label={t('Fresh-water filter')} drawing={<WaterFilter x={0} y={0} state="active" cartridges={cartridges} />}>
      <Title>{t('Fresh-water filter')}</Title>
      {list.map((c, i) => {
        const warn = c.warnPercent ?? shared.warnPercent
        const error = c.errorPercent ?? shared.errorPercent
        const name = c.name || t('Cartridge {{v0}}', { v0: i + 1 })
        return (
          <CInputGroup key={i}>
            <RowLabel title={t('{{capacityL}} L when new', { capacityL: c.capacityL })}>{name}</RowLabel>
            <CInputGroupText style={{ color: WARNING }}>{t('warning below')}</CInputGroupText>
            <NumberCell
              value={warn}
              onCommit={(n) => edits.commit(bind(i, 'warnPercent'), n)}
              check={(n) => n !== null && n > error && n < 100}
              label={t('{{name}} cartridge warning below, %', { name })}
            />
            <CInputGroupText>%</CInputGroupText>
            <CInputGroupText style={{ color: 'var(--cui-danger)' }}>{t('error below')}</CInputGroupText>
            <NumberCell
              value={error}
              onCommit={(n) => edits.commit(bind(i, 'errorPercent'), n)}
              check={(n) => n !== null && n >= 0 && n < warn}
              label={t('{{name}} cartridge error below, %', { name })}
            />
            <CInputGroupText>%</CInputGroupText>
          </CInputGroup>
        )
      })}
    </SupplyRow>
  )
}

// The CO2 cylinder (the CO2 gauge's "Cylinder" value): its pressure zones.
// The scale is the cylinder's own - the minimum and the full working
// pressure of Service -> Profile -> CO2 (gauges.ts `scale`).
// `v` - the value (gaugeValues), `onChange(changes)` - its gauge settings.
export const CylinderRow = ({ v, onChange }) => {
  const limits = v.limits ?? {}
  const set = (field) => (n) => onChange({ limits: { ...limits, [field]: n } })
  const check = (field) => (n) => limitsValid({ ...limits, [field]: n })
  return (
    <SupplyRow view={{ x: 0, y: 0, ...CO2_SIZE }} fit label={t('CO2 cylinder')} drawing={<Co2Cylinder x={0} y={0} state="active" />}>
      <Title unit={v.unit}>{t('CO2 cylinder')}</Title>
      <CInputGroup>
        <RowLabel color={WARNING}>{t('Warning')}</RowLabel>
        <CInputGroupText>{t('below')}</CInputGroupText>
        <NumberCell
          value={limits.warnLow}
          onCommit={set('warnLow')}
          check={check('warnLow')}
          placeholder={t('none')}
          label={t('CO2 cylinder warning below')}
        />
        <CInputGroupText>{v.unit} {t('- refill soon')}</CInputGroupText>
      </CInputGroup>
      <CInputGroup>
        <RowLabel color="var(--cui-danger)">{t('Error')}</RowLabel>
        <CInputGroupText>{t('below')}</CInputGroupText>
        <NumberCell
          value={limits.errLow}
          onCommit={set('errLow')}
          check={check('errLow')}
          placeholder={t('none')}
          label={t('CO2 cylinder error below')}
        />
        <CInputGroupText>{v.unit} {t('- almost empty')}</CInputGroupText>
      </CInputGroup>
      <div className="form-text mt-0">
        {t("The scale: {{min}} - {{max}} {{unit}}, the cylinder's working pressures (Service -> Profile -> CO2).", { min: limits.min, max: limits.max, unit: v.unit })}
      </div>
    </SupplyRow>
  )
}

// The manual tests' reminder intervals.
export const ManualTestsRow = ({ edits }) => {
  const intervals = edits.value({ owner: 'control', path: ['manualTests', 'intervalDays'] }) ?? {}
  return (
    <div className="aq-parameter-row d-flex flex-column gap-2">
      <Title>{t('Manual tests')}</Title>
      <div className="form-text mt-0">{t('How often each water test is due (0 - no reminder).')}</div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(13rem, 1fr))', gap: '0.5rem' }}>
        {Object.keys(intervals).map((test) => {
          const bind = { owner: 'control', path: ['manualTests', 'intervalDays', test] }
          return (
            <CInputGroup key={test}>
              <CInputGroupText className="fw-semibold" style={{ width: '5.5rem' }}>
                <SmallIcon>
                  <ScheduleIcon />
                </SmallIcon>
                {test}
              </CInputGroupText>
              <NumberCell
                value={intervals[test]}
                onCommit={(n) => edits.commit(bind, n)}
                check={nonNegative}
                label={t('{{test}} test every, days', { test })}
                step={1}
              />
              <CInputGroupText>{t('days')}</CInputGroupText>
            </CInputGroup>
          )
        })}
      </div>
    </div>
  )
}
