import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { db } from './infrastructure/db'
import { createProfile, listCategories } from './application/profiles'
import type { Category, Profile } from './domain/profile'
import { CategoryPicker } from './picker-ui'

afterEach(() => cleanup())
beforeEach(async () => {
  await db.categories.clear()
  await db.profiles.clear()
})

function Harness({ profile, initial }: { profile: Profile; initial: Category[] }) {
  const [categories, setCategories] = useState(initial)
  const [value, setValue] = useState('')
  return (
    <div>
      <CategoryPicker
        profileId={profile.id}
        categories={categories}
        kind="expense"
        value={value}
        onChange={setValue}
        onCreated={async () => setCategories(await listCategories(profile.id))}
      />
      <p>Selecionada: {categories.find((c) => c.id === value)?.name ?? 'nenhuma'}</p>
    </div>
  )
}

describe('seletor de categoria', () => {
  it('abre bottom sheet, seleciona e fechar sem selecionar mantém anterior', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const categories = await listCategories(profile.id)
    render(<Harness profile={profile} initial={categories} />)
    fireEvent.click(screen.getByRole('button', { name: 'Categoria' }))
    expect(screen.getByRole('dialog', { name: 'Escolha a categoria' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Moradia/ }))
    expect(screen.getByText('Selecionada: Moradia')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Categoria' }))
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }))
    expect(screen.getByText('Selecionada: Moradia')).toBeTruthy()
  })

  it('cria categoria ali mesmo, fica selecionada e persistida; duplicada não duplica', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const categories = await listCategories(profile.id)
    render(<Harness profile={profile} initial={categories} />)
    fireEvent.click(screen.getByRole('button', { name: 'Categoria' }))
    fireEvent.click(screen.getByRole('button', { name: /Nova categoria/ }))
    fireEvent.change(screen.getByLabelText('Nome da nova categoria'), {
      target: { value: 'Pet exemplo' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Criar e selecionar' }))
    await waitFor(() => expect(screen.getByText('Selecionada: Pet exemplo')).toBeTruthy())
    expect(screen.getByText(/criada e selecionada/)).toBeTruthy()
    const after = await listCategories(profile.id)
    expect(after.filter((c) => c.name === 'Pet exemplo')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: 'Categoria' }))
    fireEvent.click(screen.getByRole('button', { name: /Nova categoria/ }))
    fireEvent.change(screen.getByLabelText('Nome da nova categoria'), {
      target: { value: 'pet exemplo' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Criar e selecionar' }))
    await waitFor(() => expect(screen.getByText(/Já existe/)).toBeTruthy())
    expect((await listCategories(profile.id)).filter((c) => c.name.toLowerCase() === 'pet exemplo')).toHaveLength(1)
  })
})
