import { z } from 'zod'

export const LimitsRefreshMinutes = z.number().int().min(0).max(1440)
export const MoxySettingsBody = z.object({ limitsRefreshMinutes: LimitsRefreshMinutes })
