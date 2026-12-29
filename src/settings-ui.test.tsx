import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { db } from './infrastructure/db'
import { createProfile } from './application/profiles'
import { createBackup } from './application/backup'
import { BackupSection, GuideSection, PrivacySection } from './settings-ui'

afterEach(() => cleanup())

beforeEach(async () => {
  await Promise.all([
    db.profiles.clear(),
    db.categories.clear(),
    db.accounts.clear(),
    db.transactions.clear(),
    db.imports.clear(),
    db.categoryRules.clear(),
    db.recurrences.clear(),
    db.goals.clear(),
    db.goalContributions.clear(),
  ])
  window.localStorage.clear()
})

describe('aba Mais — Etapa 6', () => {
  it('backup: prévia do arquivo, modos de restauração e confirmação', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const backup = await createBackup('all')
    const onRestored = vi.fn()
    render(<BackupSection profile={profile} onRestored={onRestored} />)

    expect(screen.getByText(/não é criptografado/)).toBeTruthy()
    expect(
      screen.getByRole('button', { name: /Baixar backup de todos os perfis/ }),
    ).toBeTruthy()

    const input = screen.getByLabelText(/Arquivo de backup/)
    const file = new File([JSON.stringify(backup)], 'backup.grana', {
      type: 'application/json',
    })
    fireEvent.change(input, { target: { files: [file] } })

    await waitFor(() =>
      expect(screen.getByText(/Conferir antes de restaurar/)).toBeTruthy(),
    )
    expect(screen.getAllByText(/Pessoa Exemplo/).length).toBeGreaterThan(0)
    expect(screen.getByText(/Substituir tudo neste aparelho/)).toBeTruthy()
    expect(screen.getByText(/Importar como perfil novo/)).toBeTruthy()

    // Substituir exige a confirmação explícita.
    const restoreButton = screen.getByRole('button', { name: /Restaurar agora/ })
    expect((restoreButton as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox'))
    expect((restoreButton as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(restoreButton)
    await waitFor(() => expect(onRestored).toHaveBeenCalled())
    expect(screen.getByText(/Backup restaurado/)).toBeTruthy()
  })

  it('backup: arquivo inválido mostra erro claro', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    render(<BackupSection profile={profile} onRestored={vi.fn()} />)
    const input = screen.getByLabelText(/Arquivo de backup/)
    fireEvent.change(input, {
      target: { files: [new File(['lixo'], 'x.grana')] },
    })
    await waitFor(() =>
      expect(screen.getByRole('alert').textContent).toMatch(/backup \.grana/),
    )
  })

  it('privacidade: aviso datado, baixar dados e apagar com confirmação forte', async () => {
    const profile = await createProfile({ name: 'Pessoa Exemplo' })
    const onErased = vi.fn()
    render(<PrivacySection profile={profile} onErased={onErased} />)

    expect(screen.getByText(/Privacidade e LGPD/)).toBeTruthy()
    expect(screen.getByText(/29 de dezembro de 2026/)).toBeTruthy()
    expect(screen.getByText(/não é uma garantia jurídica/)).toBeTruthy()
    expect(
      screen.getByRole('link', { name: /github\.com\/nasc007\/Grana-Clara\/issues/ }),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', { name: /Baixar meus dados/ }),
    ).toBeTruthy()

    const eraseButton = screen.getByRole('button', {
      name: /Apagar tudo deste aparelho/,
    }) as HTMLButtonElement
    expect(eraseButton.disabled).toBe(true)
    fireEvent.change(screen.getByPlaceholderText('APAGAR'), {
      target: { value: 'APAGAR' },
    })
    expect(eraseButton.disabled).toBe(false)
    fireEvent.click(eraseButton)
    await waitFor(() => expect(onErased).toHaveBeenCalled())
    expect(await db.profiles.count()).toBe(0)
  })

  it('guia rápido de uso e instalação', () => {
    render(<GuideSection />)
    expect(screen.getByText(/Como começar/)).toBeTruthy()
    expect(screen.getByText(/Importe o extrato do banco/)).toBeTruthy()
    expect(screen.getByText(/Faça backup de vez em quando/)).toBeTruthy()
    expect(screen.getByText(/Instalar no celular/)).toBeTruthy()
  })
})
