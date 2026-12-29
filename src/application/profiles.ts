import {
  AVATAR_COLORS,
  SEED_CATEGORIES,
  type Profile,
  type ThemePreference,
} from '../domain/profile'
import { db } from '../infrastructure/db'

const ACTIVE_PROFILE_KEY = 'grana-clara:active-profile'

function newId(): string {
  return crypto.randomUUID()
}

export async function listProfiles(): Promise<Profile[]> {
  return db.profiles.orderBy('createdAt').toArray()
}

export async function createProfile(input: {
  name: string
  avatarColor?: string
  monthStartDay?: number
  theme?: ThemePreference
}): Promise<Profile> {
  const name = input.name.trim()
  if (!name) throw new Error('Informe um nome para o perfil.')
  const now = new Date().toISOString()
  const count = await db.profiles.count()
  const profile: Profile = {
    id: newId(),
    name,
    avatarColor:
      input.avatarColor ?? AVATAR_COLORS[count % AVATAR_COLORS.length],
    currency: 'BRL',
    monthStartDay: Math.min(28, Math.max(1, input.monthStartDay ?? 1)),
    theme: input.theme ?? 'auto',
    createdAt: now,
    updatedAt: now,
  }
  await db.transaction('rw', db.profiles, db.categories, async () => {
    await db.profiles.add(profile)
    await db.categories.bulkAdd(
      SEED_CATEGORIES.map((seed) => ({
        id: newId(),
        profileId: profile.id,
        name: seed.name,
        kind: seed.kind,
        color: seed.color,
        archived: false,
        createdAt: now,
      })),
    )
  })
  setActiveProfileId(profile.id)
  return profile
}

export async function updateProfile(
  id: string,
  changes: Partial<
    Pick<Profile, 'name' | 'avatarColor' | 'monthStartDay' | 'theme'>
  >,
): Promise<Profile> {
  const current = await db.profiles.get(id)
  if (!current) throw new Error('Perfil não encontrado.')
  const next: Profile = {
    ...current,
    ...changes,
    name: (changes.name ?? current.name).trim() || current.name,
    monthStartDay: Math.min(
      28,
      Math.max(1, changes.monthStartDay ?? current.monthStartDay),
    ),
    updatedAt: new Date().toISOString(),
  }
  await db.profiles.put(next)
  return next
}

export async function listCategories(profileId: string) {
  const categories = await db.categories
    .where('profileId')
    .equals(profileId)
    .toArray()
  return categories.sort((a, b) =>
    a.kind === b.kind
      ? a.name.localeCompare(b.name, 'pt-BR')
      : a.kind === 'expense'
        ? -1
        : 1,
  )
}

export function getActiveProfileId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_PROFILE_KEY)
  } catch {
    return null
  }
}

export function setActiveProfileId(id: string | null): void {
  try {
    if (id) window.localStorage.setItem(ACTIVE_PROFILE_KEY, id)
    else window.localStorage.removeItem(ACTIVE_PROFILE_KEY)
  } catch {
    // Sem armazenamento disponível, o perfil ativo vale só na sessão.
  }
}
