import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Plus, X } from 'lucide-react'
import type { Category } from './domain/profile'
import { ACCOUNT_COLORS } from './domain/finance'
import { createCategory } from './application/finance'

export interface PickerOption {
  value: string
  label: string
  secondary?: string
  color?: string
}
export interface PickerGroup {
  label?: string
  options: PickerOption[]
}

/** Seletor próprio (bottom sheet) no visual do Grana Clara — substitui o <select> nativo. */
export function OptionPicker({
  label,
  title,
  value,
  groups,
  placeholder = 'Escolha…',
  onChange,
  footer,
  compact = false,
}: {
  label: string
  title?: string
  value: string
  groups: PickerGroup[]
  placeholder?: string
  onChange: (value: string) => void
  footer?: React.ReactNode | ((close: () => void) => React.ReactNode)
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const selected = groups.flatMap((g) => g.options).find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  function choose(next: string) {
    onChange(next)
    setOpen(false)
    buttonRef.current?.focus()
  }

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
        className={`gc-input flex w-full items-center gap-2 text-left ${compact ? 'px-2 text-sm' : ''}`}
      >
        {selected?.color && (
          <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ background: selected.color }} />
        )}
        <span className="min-w-0 flex-1 truncate">{selected?.label ?? placeholder}</span>
        <ChevronDown aria-hidden size={18} className="shrink-0" style={{ color: 'var(--gc-muted)' }} />
      </button>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label={title ?? label}
          style={{ background: 'rgb(5 8 20 / 0.6)' }}
          onClick={() => setOpen(false)}
        >
          <div
            className="max-h-[86dvh] w-full max-w-md overflow-y-auto rounded-t-3xl p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl"
            style={{ background: 'var(--gc-surface)', color: 'var(--gc-text)' }}
            onClick={(event) => event.stopPropagation()}
          >
            <div aria-hidden className="mx-auto mb-3 h-1.5 w-12 rounded-full" style={{ background: 'var(--gc-border)' }} />
            <div className="mb-3 flex items-center gap-2">
              <h3 className="flex-1 text-lg font-black">{title ?? label}</h3>
              <button type="button" aria-label="Fechar" onClick={() => setOpen(false)} className="rounded-full p-2" style={{ background: 'var(--gc-surface-2)' }}>
                <X aria-hidden size={20} />
              </button>
            </div>
            {groups.map((group, groupIndex) => (
              <div key={group.label ?? groupIndex} role="group" aria-label={group.label}>
                {group.label && (
                  <p className="mt-4 mb-2 text-xs font-black tracking-wide uppercase" style={{ color: 'var(--gc-muted)' }}>
                    {group.label}
                  </p>
                )}
                <div className="space-y-2">
                  {group.options.map((option) => {
                    const isSelected = option.value === value
                    return (
                      <button
                        key={option.value || '__empty__'}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => choose(option.value)}
                        className="flex min-h-[54px] w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left"
                        style={{
                          borderColor: isSelected ? '#8b5cf6' : 'var(--gc-border)',
                          background: isSelected ? 'rgb(139 92 246 / 0.16)' : 'var(--gc-surface-2)',
                        }}
                      >
                        {option.color && <span aria-hidden className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: option.color }} />}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-bold">{option.label}</span>
                          {option.secondary && (
                            <span className="block truncate text-sm" style={{ color: 'var(--gc-muted)' }}>{option.secondary}</span>
                          )}
                        </span>
                        {isSelected && <Check aria-hidden size={20} className="shrink-0 text-[#8b5cf6]" />}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
            {typeof footer === 'function' ? footer(() => setOpen(false)) : footer}
          </div>
        </div>
      )}
    </>
  )
}

/**
 * Escolha de categoria no padrão novo, com "＋ Nova categoria" ali mesmo:
 * cria na base do perfil e já deixa selecionada, sem sair da tela.
 * Nome duplicado seleciona a existente em vez de duplicar.
 */
export function CategoryPicker({
  profileId,
  categories,
  value,
  onChange,
  kind,
  label = 'Categoria',
  placeholder = 'Escolha a categoria…',
  emptyOption,
  allowCreate = true,
  onCreated,
  compact = false,
}: {
  profileId: string
  categories: Category[]
  value: string
  onChange: (categoryId: string) => void
  /** Restringe a entrada/saída; sem kind mostra as duas, agrupadas. */
  kind?: Category['kind']
  label?: string
  placeholder?: string
  /** Opção vazia no topo (ex.: "Categoria: todas", "Sem categoria"). */
  emptyOption?: string
  allowCreate?: boolean
  /** Recarrega os dados do app após criar (categoria passa a existir na base). */
  onCreated?: () => Promise<void> | void
  compact?: boolean
}) {
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [newKind, setNewKind] = useState<Category['kind']>(kind ?? 'expense')
  const [color, setColor] = useState<string>(ACCOUNT_COLORS[1])
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const visible = categories.filter((c) => !c.archived && (!kind || c.kind === kind))
  const toOption = (c: Category): PickerOption => ({
    value: c.id,
    label: c.name,
    secondary: c.kind === 'income' ? 'Entrada' : 'Saída',
    color: c.color,
  })
  const groups: PickerGroup[] = []
  if (emptyOption !== undefined) groups.push({ options: [{ value: '', label: emptyOption }] })
  if (kind) {
    groups.push({ options: visible.map(toOption) })
  } else {
    const expense = visible.filter((c) => c.kind === 'expense')
    const income = visible.filter((c) => c.kind === 'income')
    if (expense.length) groups.push({ label: 'Saídas', options: expense.map(toOption) })
    if (income.length) groups.push({ label: 'Entradas', options: income.map(toOption) })
  }

  async function create(close?: () => void) {
    const trimmed = name.trim()
    if (!trimmed) {
      setError('Informe um nome para a categoria.')
      return
    }
    const effectiveKind = kind ?? newKind
    const existing = categories.find(
      (c) => !c.archived && c.kind === effectiveKind && c.name.toLowerCase() === trimmed.toLowerCase(),
    )
    if (existing) {
      setNotice(`Já existe “${existing.name}” — selecionei ela para você.`)
      onChange(existing.id)
      setCreating(false)
      setName('')
      close?.()
      return
    }
    setSaving(true)
    setError(null)
    try {
      const created = await createCategory(profileId, { name: trimmed, kind: effectiveKind, color })
      await onCreated?.()
      onChange(created.id)
      setCreating(false)
      setName('')
      setNotice(`Categoria “${created.name}” criada e selecionada.`)
      close?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar a categoria.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <OptionPicker
        label={label}
        title="Escolha a categoria"
        value={value}
        groups={groups}
        placeholder={placeholder}
        compact={compact}
        onChange={(next) => {
          setNotice(null)
          onChange(next)
        }}
        footer={(close) =>
          allowCreate ? (
            <div className="mt-4 border-t pt-4" style={{ borderColor: 'var(--gc-border)' }}>
              {!creating ? (
                <button
                  type="button"
                  onClick={() => setCreating(true)}
                  className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-3 font-black text-[#8b5cf6]"
                  style={{ borderColor: '#8b5cf6' }}
                >
                  <Plus aria-hidden size={20} /> Nova categoria
                </button>
              ) : (
                <div className="space-y-3">
                  <p className="font-black">Nova categoria</p>
                  <input
                    className="gc-input"
                    aria-label="Nome da nova categoria"
                    placeholder="Nome da categoria"
                    value={name}
                    autoFocus
                    onChange={(event) => setName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') void create(close)
                    }}
                  />
                  {!kind && (
                    <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo da categoria">
                      {(['expense', 'income'] as const).map((option) => (
                        <button
                          key={option}
                          type="button"
                          aria-pressed={newKind === option}
                          onClick={() => setNewKind(option)}
                          className="rounded-2xl border px-3 py-2.5 font-bold"
                          style={{
                            borderColor: newKind === option ? '#8b5cf6' : 'var(--gc-border)',
                            background: newKind === option ? 'rgb(139 92 246 / 0.16)' : 'var(--gc-surface-2)',
                          }}
                        >
                          {option === 'expense' ? 'Saída' : 'Entrada'}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cor da categoria">
                    {ACCOUNT_COLORS.map((option) => (
                      <button
                        key={option}
                        type="button"
                        aria-label={`Cor ${option}`}
                        aria-pressed={color === option}
                        onClick={() => setColor(option)}
                        className="h-9 w-9 rounded-full border-2"
                        style={{ background: option, borderColor: color === option ? 'var(--gc-text)' : 'transparent' }}
                      />
                    ))}
                  </div>
                  {error && <p role="alert" className="text-sm font-semibold text-[#fb7185]">{error}</p>}
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => setCreating(false)} className="rounded-2xl border px-4 py-3 font-bold" style={{ borderColor: 'var(--gc-border)' }}>
                      Cancelar
                    </button>
                    <button type="button" disabled={saving} onClick={() => void create(close)} className="rounded-2xl bg-[#8b5cf6] px-4 py-3 font-black text-white disabled:opacity-60">
                      Criar e selecionar
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : undefined
        }
      />
      {notice && (
        <p className="mt-1 text-xs font-semibold" style={{ color: 'var(--gc-muted)' }}>{notice}</p>
      )}
    </div>
  )
}
