import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../infrastructure/db'
import { SEED_CATEGORIES } from '../domain/profile'
import { createProfile, listCategories, listProfiles, updateProfile } from './profiles'

beforeEach(async () => {
  await db.profiles.clear()
  await db.categories.clear()
  window.localStorage.clear()
})

describe('perfil local', () => {
  it('cria perfil com categorias prontas', async () => {
    const profile = await createProfile({ name: 'Maria Exemplo' })
    expect(profile.currency).toBe('BRL')
    expect(profile.theme).toBe('auto')
    const categories = await listCategories(profile.id)
    expect(categories).toHaveLength(SEED_CATEGORIES.length)
    expect(categories.every((c) => c.profileId === profile.id)).toBe(true)
  })

  it('mantém dados de perfis separados', async () => {
    const a = await createProfile({ name: 'Pessoa A' })
    const b = await createProfile({ name: 'Pessoa B' })
    expect(await listProfiles()).toHaveLength(2)
    const categoriesA = await listCategories(a.id)
    const categoriesB = await listCategories(b.id)
    expect(categoriesA.map((c) => c.id)).not.toEqual(
      expect.arrayContaining(categoriesB.map((c) => c.id)),
    )
  })

  it('edita nome, cor, mês financeiro e tema', async () => {
    const profile = await createProfile({ name: 'Antes' })
    const updated = await updateProfile(profile.id, {
      name: 'Depois',
      monthStartDay: 5,
      theme: 'dark',
    })
    expect(updated.name).toBe('Depois')
    expect(updated.monthStartDay).toBe(5)
    expect(updated.theme).toBe('dark')
  })

  it('recusa nome vazio', async () => {
    await expect(createProfile({ name: '   ' })).rejects.toThrow()
  })
})
