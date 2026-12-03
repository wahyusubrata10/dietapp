import { calculateTarget, type DailyTarget } from '../domain/tdee'
import type { UserProfile } from '../domain/types'
import { kvGet, kvSet } from './db'

export const PROFILE = 'profile'

export const getProfile = () => kvGet<UserProfile>(PROFILE)
export const saveProfile = (p: UserProfile) => kvSet(PROFILE, p)

/** Target harian dari profil (rumus; TDEE adaptif belum di versi web). */
export async function getTarget(): Promise<DailyTarget | null> {
  const p = await getProfile()
  return p ? calculateTarget(p) : null
}
