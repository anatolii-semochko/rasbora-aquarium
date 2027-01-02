import React, { useMemo, useState } from 'react'
import { CAlert, CSpinner } from '@coreui/react'
import { usePersistedState } from 'src/hooks/usePersistedState'
import { api, request } from 'src/api/client'
import { SETTING_KEYS } from '../../aquarium/gauges.ts'
import AquariumView from './AquariumView'
import { LiveSeriesProvider } from './seriesSource'
import { useAquariumLive } from './useAquariumLive'
import { packageT } from 'src/i18n'
// the package's words (its own locales/, then the core's)
const t = packageT('aquarium-dashboard')

// Aquarium Dashboard (AGENTS_TO_DO.md 2026-09-29, live since 2026-10-09,
// layout AQUARIUM V5.png 2026-10-11): the chosen aquarium, live -
// useAquariumLive (modules found by id, values through the shared gauge
// definitions), drawn by AquariumView. A gauge's limits / target / WEM
// levels (its gear, GaugeConfigModal.jsx, and Service -> Settings) are
// saved into the aquarium's base process config `gauges`, where the
// process takes them from. Live only (2026-10-16, tech debt 16): the demo
// is its own package (plugins/aquarium-demo - the "Aquarium demo"
// Dashboard component, for videos and the site).

// `aquariumId` - this aquarium only (a Dashboard card of one aquarium,
// 2026-10-16): no chooser; without it the aquarium chosen on the
// nameplate. `part` - "all" or "scene" (the tank scene alone - its own card
// and the dashboard's preview).
const AquariumDashboard = ({ aquariumId: fixedId = null, part = 'all' }) => {
  const [prefs, setPrefs] = useDashboardPrefs()
  const live = useAquariumLive(fixedId ?? prefs.aquariumId)
  return <LiveDashboard live={live} fixed={Boolean(fixedId)} part={part} prefs={prefs} setPrefs={setPrefs} />
}

export const useDashboardPrefs = () =>
  // `lightPanel` - the light panel shown; `<popup>Tab` - a popup's open tab
  usePersistedState('aquarium.dashboard', {
    aquariumId: null,
    lightPanel: true,
    historyTab: 'parameters',
    serviceTab: 'control',
  })

/**
 * The dashboard over one aquarium's data (`live` - useAquariumLive.js; a remote system's - `live.remote` {url}: its state
 * comes with its reports, its settings go to its queue; what only its own system keeps - the curves, photos, records -
 * isn't offered). `fixed` - no chooser. `popup` - only this popup of it ('service' | 'history'), nothing drawn (the park).
 */
export const LiveDashboard = ({ live, fixed, part = 'all', prefs, setPrefs, popup = null, onPopupClose }) => {
  // gauge settings saved but not yet back from the next reload
  const [pendingGauges, setPendingGauges] = useState({})
  const [saveError, setSaveError] = useState(null)

  const elements = useMemo(() => {
    if (!live.elements) return []
    // overlay settings saved but not reloaded yet
    return live.elements.map((e) => {
      if (e.kind !== 'gauge') return e
      const over = (key, v) => ({ ...v, ...(pendingGauges[`${e.id}.${key}`] ?? {}) })
      const main = over('main', Object.fromEntries(SETTING_KEYS.map((k) => [k, e[k]])))
      return { ...e, ...main, extra: e.extra.map((x) => over(x.key, x)) }
    })
  }, [live.elements, pendingGauges])

  // One value of a gauge (gaugeModel.js) - the gear popup and Service ->
  // Settings: the aquarium's base-process config `gauges["<gauge>.<value>"]`,
  // this value alone, stamped with its author by the server.
  const patchValue = (id, key, changes) => {
    const e = elements.find((x) => x.id === id)
    const v = key === 'main' ? e : e.extra.find((x) => x.key === key)
    const entry = { ...Object.fromEntries(SETTING_KEYS.map((k) => [k, v[k] ?? null])), ...changes }
    const gaugeKey = `${id}.${key}`
    setPendingGauges((p) => ({ ...p, [gaugeKey]: entry }))
    setSaveError(null)
    const saved = live.remote
      ? api.setProcessConfig(live.control.id, { gauges: { ...(live.control.config?.gauges ?? {}), [gaugeKey]: entry } })
      : request(`/aquarium-gauges/${live.control.id}`, { method: 'PUT', body: JSON.stringify({ key: gaugeKey, entry }) })
    saved
      .then(() => live.refresh())
      .catch((err) => setSaveError(err.message))
  }

  if (live.loading) return <CSpinner size="sm" />
  if (!live.aquarium)
    return fixed ? (
      <div className="text-body-secondary small">{t('This aquarium is not there.')}</div>
    ) : (
      <CAlert color="info">{t('No aquarium yet. Its demo is the "Aquarium demo" component (Service -> Config -> Dashboard).')}</CAlert>
    )

  const Series = live.remote ? React.Fragment : LiveSeriesProvider
  const seriesProps = live.remote ? {} : { aquariumNodeId: live.aquarium.id }
  return (
    <>
      {saveError && <div className="text-danger small mb-2">{t('Gauge settings not saved:')} {saveError}</div>}
      {live.error && <div className="text-danger small mb-2">{live.error}</div>}
      <Series {...seriesProps}>
        <AquariumView
          elements={elements}
          live={live}
          name={live.aquarium.name}
          storageKey={`aquarium.${live.remote ? live.control?.id : live.aquarium.id}`}
          part={part}
          onlyPopup={popup}
          onPopupClose={onPopupClose}
          prefs={prefs}
          setPrefs={setPrefs}
          onSelectAquarium={fixed ? null : (aquariumId) => setPrefs({ aquariumId })}
          onValueChange={patchValue}
          lightAvailable={Boolean(live.light) && !live.remote}
        />
      </Series>
    </>
  )
}

export default AquariumDashboard
