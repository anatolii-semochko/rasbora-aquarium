import React, { useEffect, useRef, useState } from 'react'
import {
  CAlert,
  CButton,
  CFormInput,
  CInputGroup,
  CSpinner,
  CTable,
  CTableBody,
  CTableDataCell,
  CTableHead,
  CTableHeaderCell,
  CTableRow,
} from '@coreui/react'
import { api, request } from 'src/api/client'
import { formatBytes, formatSmartDateTime } from 'src/utils/format'
import AuthorAvatar, { authorOf } from '../../../aquarium/ui/AuthorAvatar'
import NestedDialog from '../NestedDialog'
import { FormCard } from './formParts'
import { packageT } from 'src/i18n'
// the package's words (its own locales/, then the core's)
const t = packageT('aquarium-dashboard')

// Service -> Backup (AGENTS_TO_DO.md 2026-10-13; like Rasbora ->
// Service -> Database, but for one aquarium): snapshots of its
// configuration - the configs of its processes (control, CO2, dosing,
// water quality, light) and its profile; calibrations and history are
// data, not in it. Save the current one, upload a file (downloaded
// before, from another aquarium), download, apply, delete. Built and
// stored by the aquarium plugin's API (migrations/033); applied here
// through the core config route - process by process, as any edit (each
// top-level section of a config is replaced; a section the backup lacks
// stays). Applying warns about the device roles the backup had and this
// aquarium hasn't.

const DATE_STAMP = () => new Date().toISOString().slice(0, 16).replace('T', ' ')

// What applying a backup changes here: its processes found / missing, roles missing.
const applyPlan = (content, live) => {
  const kinds = Object.keys(content.processes ?? {})
  const found = kinds.filter((k) => live.processes.some((p) => p.kind === k))
  const roles = live.snap.installedRoles ?? []
  return {
    found,
    missing: kinds.filter((k) => !found.includes(k)),
    rolesMissing: (content.roles ?? []).filter((r) => !roles.includes(r)),
  }
}

const KIND_NAMES = {
  'aquarium-control': t('Aquarium control'),
  'aquarium-co2-control': 'CO2',
  'aquarium-nutrient-dosing': t('Fertilizer dosing'),
  'aquarium-water-quality': t('Water quality'),
  'aquarium-light-control': t('Light'),
}

// `live` - useAquariumLive's result (a real aquarium only).
const BackupTab = ({ live }) => {
  const root = useRef(null)
  const fileInput = useRef(null)
  const nodeId = live.aquarium.id
  const [rows, setRows] = useState(null)
  const [reload, setReload] = useState(0)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const [confirm, setConfirm] = useState(null) // {action: 'apply' | 'delete', row, content?}

  useEffect(() => {
    request(`/aquarium-backups?aquariumNodeId=${nodeId}`)
      .then(setRows)
      .catch((err) => setError(err.message))
  }, [nodeId, reload])

  const run = async (work, message) => {
    setBusy(true)
    setError(null)
    setDone(null)
    try {
      await work()
      setDone(message)
      setReload((r) => r + 1)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }
  const save = () =>
    run(async () => {
      await request('/aquarium-backups', {
        method: 'POST',
        body: JSON.stringify({ aquariumNodeId: nodeId, name: name.trim() || `${live.aquarium.name} ${DATE_STAMP()}` }),
      })
      setName('')
    }, t('Backup saved'))
  const upload = (file) =>
    run(async () => {
      let content
      try {
        content = JSON.parse(await file.text())
      } catch {
        throw new Error('The file is not a backup (not JSON)')
      }
      await request('/aquarium-backups/upload', {
        method: 'POST',
        body: JSON.stringify({ aquariumNodeId: nodeId, name: file.name.replace(/\.json$/i, ''), content }),
      })
    }, t('Backup uploaded'))
  const download = (row) =>
    run(async () => {
      const full = await request(`/aquarium-backups/${row.id}`)
      const url = URL.createObjectURL(new Blob([JSON.stringify(full.content, null, 2)], { type: 'application/json' }))
      const a = document.createElement('a')
      a.href = url
      a.download = `${row.name}.json`
      a.click()
      URL.revokeObjectURL(url)
    }, null)
  const askApply = (row) =>
    run(async () => {
      const full = await request(`/aquarium-backups/${row.id}`)
      setConfirm({ action: 'apply', row, content: full.content })
    }, null)
  const apply = ({ content }) =>
    run(async () => {
      // the backup holds configuration only (the API leaves commands and running states out)
      for (const p of live.processes.filter((x) => content.processes?.[x.kind])) await api.setProcessConfig(p.id, content.processes[p.kind])
      if (content.profile) await request(`/aquarium-profiles/${nodeId}`, { method: 'PUT', body: JSON.stringify(content.profile) })
      live.refresh()
    }, t('Backup applied'))
  const remove = ({ row }) => run(() => request(`/aquarium-backups/${row.id}`, { method: 'DELETE' }), t('Backup deleted'))

  const container = root.current?.closest('.modal') ?? null
  const plan = confirm?.action === 'apply' ? applyPlan(confirm.content, live) : null

  return (
    <div ref={root} className="d-flex flex-column gap-3">
      {error && <CAlert color="danger">{error}</CAlert>}
      {done && <CAlert color="success">{done}</CAlert>}
      <FormCard
        title={t('Backup')}
        note={t('The aquarium\'s configuration: its processes\' settings (control, CO2, dosing, water quality, light) and its profile. Calibrations and history are not in it.')}
      >
        <div className="d-flex flex-wrap gap-2">
          <CInputGroup style={{ flex: '1 1 20rem' }}>
            <CFormInput
              value={name}
              placeholder={`${live.aquarium.name} ${DATE_STAMP()}`}
              onChange={(e) => setName(e.target.value)}
              aria-label={t('Backup name')}
            />
            <CButton color="primary" disabled={busy} onClick={save} title={t('Save the configuration as it is now')}>
              {t('Save current')}
            </CButton>
          </CInputGroup>
          <CButton
            color="secondary"
            variant="outline"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
            title={t('Upload a backup file')}
          >
            {t('Upload file')}
          </CButton>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            className="d-none"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) upload(file)
            }}
          />
        </div>
        {rows === null ? (
          <CSpinner size="sm" />
        ) : rows.length === 0 ? (
          <div className="small text-body-secondary">{t('No backups yet.')}</div>
        ) : (
          <CTable small hover responsive className="align-middle mb-0">
            <CTableHead>
              <CTableRow>
                <CTableHeaderCell>{t('Name')}</CTableHeaderCell>
                <CTableHeaderCell>{t('From')}</CTableHeaderCell>
                <CTableHeaderCell>{t('Created')}</CTableHeaderCell>
                <CTableHeaderCell className="text-end">{t('Size')}</CTableHeaderCell>
                <CTableHeaderCell />
              </CTableRow>
            </CTableHead>
            <CTableBody>
              {rows.map((row) => (
                <CTableRow key={row.id}>
                  <CTableDataCell className="fw-semibold">{row.name}</CTableDataCell>
                  <CTableDataCell className="small">{row.aquarium_name}</CTableDataCell>
                  <CTableDataCell className="small text-nowrap">
                    <span className="d-inline-flex align-items-center gap-2">
                      <AuthorAvatar user={authorOf(row)} />
                      {formatSmartDateTime(row.created_at)}
                    </span>
                  </CTableDataCell>
                  <CTableDataCell className="small text-end text-nowrap">{formatBytes(Number(row.bytes))}</CTableDataCell>
                  <CTableDataCell className="text-end text-nowrap">
                    <div className="d-inline-flex gap-1">
                      <CButton size="sm" color="secondary" variant="outline" disabled={busy} onClick={() => download(row)}>
                        {t('Download')}
                      </CButton>
                      <CButton size="sm" color="primary" variant="outline" disabled={busy} onClick={() => askApply(row)}>
                        {t('Apply')}
                      </CButton>
                      <CButton
                        size="sm"
                        color="danger"
                        variant="outline"
                        disabled={busy}
                        onClick={() => setConfirm({ action: 'delete', row })}
                      >
                        {t('Delete')}
                      </CButton>
                    </div>
                  </CTableDataCell>
                </CTableRow>
              ))}
            </CTableBody>
          </CTable>
        )}
      </FormCard>

      {confirm && (
        <NestedDialog
          container={container}
          title={confirm.action === 'apply' ? t('Apply "{{name}}"', { name: confirm.row.name }) : t('Delete "{{name}}"', { name: confirm.row.name })}
          onClose={() => setConfirm(null)}
          footer={
            <>
              <CButton color="secondary" variant="outline" onClick={() => setConfirm(null)}>
                {t('Cancel')}
              </CButton>
              <CButton
                color={confirm.action === 'apply' ? 'primary' : 'danger'}
                disabled={busy}
                onClick={() => {
                  const c = confirm
                  setConfirm(null)
                  if (c.action === 'apply') apply(c)
                  else remove(c)
                }}
              >
                {confirm.action === 'apply' ? t('Apply') : t('Delete')}
              </CButton>
            </>
          }
        >
          {confirm.action === 'delete' ? (
            <div className="small">{t('The backup is deleted for good.')}</div>
          ) : (
            <div className="small d-flex flex-column gap-2">
              <div>
                {t('Replaces the settings of:')} <b>{plan.found.map((k) => KIND_NAMES[k] ?? k).join(', ') || t('nothing')}</b>
                {confirm.content.profile ? t('and the profile') : ''} {t('of')} {live.aquarium.name}.
              </div>
              {plan.missing.length > 0 && (
                <div className="text-body-secondary">{t('Not here, skipped:')} {plan.missing.map((k) => KIND_NAMES[k] ?? k).join(', ')}.</div>
              )}
              {plan.rolesMissing.length > 0 && (
                <CAlert color="warning" className="mb-0 py-2">
                  {t("The backup's aquarium had devices this one hasn't ({{devices}}) - their settings are kept but unused.", { devices: plan.rolesMissing.join(', ') })}
                </CAlert>
              )}
            </div>
          )}
        </NestedDialog>
      )}
    </div>
  )
}

export default BackupTab
