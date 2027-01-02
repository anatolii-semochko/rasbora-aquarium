import React, { useState } from 'react'
import { SignalingField } from './fields'
import { packageT } from 'src/i18n'
// the package's words (its own locales/, then the core's)
const t = packageT('aquarium')

/**
 * The process settings of an aquarium module (Processes -> settings,
 * AGENTS_TO_DO.md 2026-10-14): only what the aquarium dashboard doesn't
 * have - the technical part: who gets the process's messages (Message
 * Groups) and its node's signal LEDs / buzzer. Everything else - the
 * equipment, targets, schedules, safety, dosing, calibration - is in the
 * dashboard's Service popup, one place (AGENTS.md: "Where each setting
 * lives"). Stages `messageGroupIds` only ('*' in register.js).
 */
export const makeModuleSignalingSection = ({ hasLeds = true } = {}) => {
  const Section = ({ process, groups, extraConfigRef }) => {
    const [ids, setIds] = useState(() => process.config?.messageGroupIds ?? [])
    return (
      <>
        <div className="small text-body-secondary mb-3">
          {t("The aquarium's settings - equipment, targets, schedules, safety, dosing and calibration - are in the Service popup of its dashboard. Here: who gets this process's messages.")}
        </div>
        <SignalingField
          groups={groups}
          hasLeds={hasLeds}
          value={ids}
          onChange={(v) => {
            setIds(v)
            extraConfigRef.current = { messageGroupIds: v }
          }}
        />
      </>
    )
  }
  return Section
}
