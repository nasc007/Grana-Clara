import { useCallback, useEffect, useState } from 'react'
import {
  ArrowLeftRight,
  ChevronRight,
  FileUp,
  Home,
  ListPlus,
  BarChart3,
  Moon,
  MoreHorizontal,
  Pencil,
  Plus,
  Sun,
  SunMoon,
  UserRound,
} from 'lucide-react'
import {
  AVATAR_COLORS,
  initialsOf,
  type Category,
  type Profile,
  type ThemePreference,
} from './domain/profile'
import {
  createProfile,
  getActiveProfileId,
  listCategories,
  listProfiles,
  setActiveProfileId,
  updateProfile,
} from './application/profiles'
import { applyTheme } from './theme'
import {
  financialMonthOf,
  shiftFinancialMonth,
  todayISO,
  type FinancialMonth,
  type Transaction,
  type TransactionType,
} from './domain/finance'
import {
  getLastAccountId,
  listAccounts,
  listTransactions,
} from './application/finance'
import {
  AccountsSection,
  CategoriesSection,
  TransactionFormSheet,
  TransactionsScreen,
  type FinanceData,
} from './finance-ui'
import { Dashboard, ReportsScreen } from './reports-ui'
import { greetingForHour } from './domain/reports'
import { ImportScreen } from './import-ui'
import { GoalsSection, RecurrencesSection } from './planning-ui'
import {
  BackupSection,
  GuideSection,
  PrivacySection,
  WelcomeInstall,
} from './settings-ui'
import { registerServiceWorker, type ApplyUpdate } from './pwa/register'
import {
  ensureRecurringOccurrences,
  listGoalContributions,
  listGoals,
  listRecurrences,
} from './application/planning'

type Tab = 'inicio' | 'lancamentos' | 'relatorios' | 'importar' | 'mais'

const TABS: Array<{ id: Tab; label: string; icon: typeof Home }> = [
  { id: 'inicio', label: 'Início', icon: Home },
  { id: 'lancamentos', label: 'Lançamentos', icon: ArrowLeftRight },
  { id: 'relatorios', label: 'Relatórios', icon: BarChart3 },
  { id: 'importar', label: 'Importar', icon: FileUp },
  { id: 'mais', label: 'Mais', icon: MoreHorizontal },
]

function Avatar({ profile, size = 44 }: { profile: Profile; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold text-[#0b1020]"
      style={{
        width: size,
        height: size,
        background: profile.avatarColor,
        fontSize: size * 0.38,
      }}
    >
      {initialsOf(profile.name)}
    </span>
  )
}

function ProfileForm({
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial?: Profile
  submitLabel: string
  onSubmit: (input: {
    name: string
    avatarColor: string
    monthStartDay: number
  }) => Promise<void>
  onCancel?: () => void
}) {
  const [name, setName] = useState(initial?.name ?? '')
  const [color, setColor] = useState<string>(
    initial?.avatarColor ?? AVATAR_COLORS[0],
  )
  const [monthStartDay, setMonthStartDay] = useState(
    initial?.monthStartDay ?? 1,
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      setError('Informe um nome para o perfil.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await onSubmit({ name, avatarColor: color, monthStartDay })
    } catch {
      setError('Não foi possível salvar. Tente de novo.')
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="inline-flex h-14 w-14 items-center justify-center rounded-full text-xl font-bold text-[#0b1020]"
          style={{ background: color }}
        >
          {initialsOf(name || '?')}
        </span>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cor do avatar">
          {AVATAR_COLORS.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={color === option}
              aria-label={`Cor ${option}`}
              onClick={() => setColor(option)}
              className="h-9 w-9 rounded-full border-2"
              style={{
                background: option,
                borderColor:
                  color === option ? 'var(--gc-text)' : 'transparent',
              }}
            />
          ))}
        </div>
      </div>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">Nome do perfil</span>
        <input
          className="gc-input"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ex.: Maria"
          autoComplete="off"
          maxLength={40}
        />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium">
          Dia em que começa seu mês financeiro
        </span>
        <input
          className="gc-input"
          type="number"
          min={1}
          max={28}
          value={monthStartDay}
          onChange={(event) =>
            setMonthStartDay(Number(event.target.value) || 1)
          }
        />
        <span className="mt-1 block text-xs" style={{ color: 'var(--gc-muted)' }}>
          Pode ser o dia 1 ou o dia do salário. Moeda: Real (R$).
        </span>
      </label>
      {error && (
        <p role="alert" className="text-sm font-medium text-[#fb7185]">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-2xl border px-4 py-3 font-semibold"
            style={{ borderColor: 'var(--gc-border)' }}
          >
            Cancelar
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="flex-1 rounded-2xl bg-[#8b5cf6] px-4 py-3 font-bold text-white disabled:opacity-60"
        >
          {saving ? 'Salvando…' : submitLabel}
        </button>
      </div>
    </form>
  )
}

export default function App() {
  const [profiles, setProfiles] = useState<Profile[] | null>(null)
  const [active, setActive] = useState<Profile | null>(null)
  const [choosing, setChoosing] = useState(false)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState(false)
  const [tab, setTab] = useState<Tab>('inicio')
  const [categories, setCategories] = useState<Category[]>([])
  const [finance, setFinance] = useState<FinanceData>({
    accounts: [],
    transactions: [],
    categories: [],
  })
  const [month, setMonth] = useState<FinancialMonth>(() =>
    financialMonthOf(todayISO(), 1),
  )
  const [txSheet, setTxSheet] = useState<
    { kind: 'new'; type?: TransactionType } | Transaction | null
  >(null)
  // Busca/categoria vindas da tela inicial para a aba Lançamentos.
  const [txFilter, setTxFilter] = useState<{
    search: string
    categoryId: string
    nonce: number
  }>({ search: '', categoryId: '', nonce: 0 })
  const [applyUpdate, setApplyUpdate] = useState<ApplyUpdate | null>(null)

  // Etapa 6: service worker (offline) + aviso de nova versão.
  useEffect(() => {
    registerServiceWorker((apply) => setApplyUpdate(() => apply))
  }, [])

  const refresh = useCallback(async () => {
    const all = await listProfiles()
    setProfiles(all)
    const activeId = getActiveProfileId()
    const found = all.find((profile) => profile.id === activeId) ?? null
    setActive(found)
    if (found) applyTheme(found.theme)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const loadFinance = useCallback(async () => {
    if (!active) return
    // Etapa 5: gera ocorrências de recorrência que faltam (idempotente).
    await ensureRecurringOccurrences(active.id)
    const [accounts, transactions, cats, recurrences, goals, goalContributions] =
      await Promise.all([
        listAccounts(active.id),
        listTransactions(active.id),
        listCategories(active.id),
        listRecurrences(active.id),
        listGoals(active.id),
        listGoalContributions(active.id),
      ])
    setCategories(cats)
    setFinance({
      accounts,
      transactions,
      categories: cats,
      recurrences,
      goals,
      goalContributions,
    })
  }, [active])

  useEffect(() => {
    if (!active) return
    setMonth(financialMonthOf(todayISO(), active.monthStartDay))
    void loadFinance()
  }, [active, loadFinance])

  function openNewTransaction(type?: TransactionType) {
    if (finance.accounts.every((account) => account.archived)) {
      setTab('mais')
      return
    }
    setTxSheet({ kind: 'new', type })
  }

  function seeTransactions(filter?: { search?: string; categoryId?: string }) {
    setTxFilter((current) => ({
      search: filter?.search ?? '',
      categoryId: filter?.categoryId ?? '',
      nonce: current.nonce + 1,
    }))
    setTab('lancamentos')
  }

  function seeGoals() {
    setTab('mais')
    window.setTimeout(() => {
      document
        .getElementById('metas')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }

  useEffect(() => {
    if (!active || active.theme !== 'auto') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const listener = () => applyTheme('auto')
    media.addEventListener('change', listener)
    return () => media.removeEventListener('change', listener)
  }, [active])

  function choose(profile: Profile) {
    setActiveProfileId(profile.id)
    setActive(profile)
    applyTheme(profile.theme)
    setChoosing(false)
    setTab('inicio')
  }

  async function changeTheme(theme: ThemePreference) {
    if (!active) return
    const updated = await updateProfile(active.id, { theme })
    setActive(updated)
    setProfiles((current) =>
      current?.map((profile) => (profile.id === updated.id ? updated : profile)) ?? null,
    )
    applyTheme(theme)
  }

  if (profiles === null) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md items-center justify-center p-6">
        <p style={{ color: 'var(--gc-muted)' }}>Carregando o Grana Clara…</p>
      </main>
    )
  }

  if (!active || choosing) {
    const firstUse = profiles.length === 0
    return (
      <main className="mx-auto min-h-dvh w-full max-w-md px-5 py-10">
        <WelcomeInstall />
        <div className="mb-8 text-center">
          <p className="text-4xl" aria-hidden>💚</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight">
            Grana <span className="text-[#a3e635]">Clara</span>
          </h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
            Seu dinheiro, claro — com os dados guardados só neste aparelho.
          </p>
        </div>

        {creating || firstUse ? (
          <section className="gc-card p-5">
            <h2 className="mb-1 text-lg font-bold">
              {firstUse ? 'Crie seu perfil' : 'Novo perfil'}
            </h2>
            <p className="mb-4 text-sm" style={{ color: 'var(--gc-muted)' }}>
              Sem login e sem senha: o perfil só organiza seus dados neste
              aparelho. A proteção é o bloqueio de tela do seu celular.
            </p>
            <ProfileForm
              submitLabel="Criar perfil"
              onCancel={firstUse ? undefined : () => setCreating(false)}
              onSubmit={async (input) => {
                const profile = await createProfile(input)
                setCreating(false)
                await refresh()
                choose(profile)
              }}
            />
          </section>
        ) : (
          <section className="space-y-3">
            <h2 className="text-lg font-bold">Quem vai usar agora?</h2>
            {profiles.map((profile) => (
              <button
                key={profile.id}
                type="button"
                onClick={() => choose(profile)}
                className="gc-card flex w-full items-center gap-3 p-4 text-left"
              >
                <Avatar profile={profile} />
                <span className="flex-1">
                  <span className="block font-bold">{profile.name}</span>
                  <span className="block text-xs" style={{ color: 'var(--gc-muted)' }}>
                    Mês financeiro a partir do dia {profile.monthStartDay} · R$
                  </span>
                </span>
                <ChevronRight aria-hidden size={20} />
              </button>
            ))}
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-4 font-semibold"
              style={{ borderColor: 'var(--gc-border)' }}
            >
              <Plus aria-hidden size={20} /> Criar outro perfil
            </button>
            {active && (
              <button
                type="button"
                onClick={() => setChoosing(false)}
                className="w-full py-2 text-sm font-semibold text-[#8b5cf6]"
              >
                Voltar para {active.name}
              </button>
            )}
          </section>
        )}
      </main>
    )
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col">
      <WelcomeInstall />
      <header className="flex items-center gap-3 px-5 pt-6 pb-2">
        <Avatar profile={active} size={40} />
        <div className="flex-1">
          <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
            {greetingForHour(new Date().getHours())},
          </p>
          <p className="leading-tight text-lg font-black">{active.name}</p>
        </div>
        <span className="rounded-full bg-[#a3e635]/20 px-3 py-1 text-xs font-bold text-[#65a30d] dark:text-[#a3e635]">
          v1
        </span>
      </header>

      <main className="flex-1 space-y-4 px-5 py-4 pb-40">
        {tab === 'inicio' && (
          <Dashboard
            profile={active}
            data={finance}
            month={month}
            onShiftMonth={(delta) =>
              setMonth((current) =>
                shiftFinancialMonth(current, active.monthStartDay, delta),
              )
            }
            onNewTransaction={openNewTransaction}
            onManageAccounts={() => setTab('mais')}
            onSeeTransactions={seeTransactions}
            onSeeReports={() => setTab('relatorios')}
            onEditTransaction={(tx) => setTxSheet(tx)}
            onChanged={loadFinance}
            onManagePlanning={seeGoals}
          />
        )}

        {tab === 'lancamentos' && (
          <TransactionsScreen
            key={txFilter.nonce}
            initialSearch={txFilter.search}
            initialCategoryId={txFilter.categoryId}
            profile={active}
            data={finance}
            month={month}
            onShiftMonth={(delta) =>
              setMonth((current) =>
                shiftFinancialMonth(current, active.monthStartDay, delta),
              )
            }
            onChanged={loadFinance}
            onNew={() => openNewTransaction()}
            onEdit={(tx) => setTxSheet(tx)}
          />
        )}

        {tab === 'relatorios' && (
          <ReportsScreen
            profile={active}
            data={finance}
            month={month}
            onShiftMonth={(delta) =>
              setMonth((current) =>
                shiftFinancialMonth(current, active.monthStartDay, delta),
              )
            }
            onEditTransaction={(tx) => setTxSheet(tx)}
          />
        )}

        {tab === 'importar' && (
          <ImportScreen
            profile={active}
            data={finance}
            onChanged={loadFinance}
            onManageAccounts={() => setTab('mais')}
          />
        )}

        {tab === 'mais' && (
          <>
            <section className="gc-card p-5">
              <div className="flex items-center gap-3">
                <Avatar profile={active} size={52} />
                <div className="flex-1">
                  <p className="font-bold">{active.name}</p>
                  <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
                    Perfil local · Real (R$) · mês a partir do dia {active.monthStartDay}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing((value) => !value)}
                  className="rounded-full p-2"
                  aria-label="Editar perfil"
                  style={{ background: 'var(--gc-surface-2)' }}
                >
                  <Pencil aria-hidden size={18} />
                </button>
              </div>
              {editing && (
                <div className="mt-4">
                  <ProfileForm
                    initial={active}
                    submitLabel="Salvar perfil"
                    onCancel={() => setEditing(false)}
                    onSubmit={async (input) => {
                      const updated = await updateProfile(active.id, input)
                      setActive(updated)
                      setEditing(false)
                      await refresh()
                    }}
                  />
                </div>
              )}
              <button
                type="button"
                onClick={() => setChoosing(true)}
                className="mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border px-4 py-3 font-semibold"
                style={{ borderColor: 'var(--gc-border)' }}
              >
                <UserRound aria-hidden size={18} /> Trocar de perfil
              </button>
            </section>

            <AccountsSection
              profile={active}
              data={finance}
              onChanged={loadFinance}
              onNewTransaction={() => openNewTransaction()}
            />
            <CategoriesSection
              profile={active}
              data={finance}
              onChanged={loadFinance}
            />
            <RecurrencesSection
              profile={active}
              data={finance}
              onChanged={loadFinance}
            />
            <GoalsSection
              profile={active}
              data={finance}
              onChanged={loadFinance}
            />

            <section className="gc-card p-5">
              <h3 className="font-bold">Aparência</h3>
              <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tema">
                {(
                  [
                    { id: 'light', label: 'Claro', icon: Sun },
                    { id: 'dark', label: 'Escuro', icon: Moon },
                    { id: 'auto', label: 'Automático', icon: SunMoon },
                  ] as const
                ).map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={active.theme === id}
                    onClick={() => void changeTheme(id)}
                    className="flex flex-col items-center gap-1 rounded-2xl border px-2 py-3 text-sm font-semibold"
                    style={{
                      borderColor:
                        active.theme === id ? '#8b5cf6' : 'var(--gc-border)',
                      background:
                        active.theme === id
                          ? 'rgb(139 92 246 / 0.15)'
                          : 'transparent',
                    }}
                  >
                    <Icon aria-hidden size={20} />
                    {label}
                  </button>
                ))}
              </div>
            </section>

            <GuideSection />
            <BackupSection
              profile={active}
              onRestored={async () => {
                await refresh()
                await loadFinance()
              }}
            />
            <PrivacySection
              profile={active}
              onErased={async () => {
                setActive(null)
                setChoosing(false)
                setTab('inicio')
                await refresh()
              }}
            />
            <p
              className="flex items-center gap-2 px-1 text-sm"
              style={{ color: 'var(--gc-muted)' }}
            >
              <ListPlus aria-hidden size={16} className="text-[#8b5cf6]" />
              {categories.length} categorias cadastradas neste perfil.
            </p>
          </>
        )}
      </main>

      <button
        type="button"
        aria-label="Novo lançamento"
        onClick={() => openNewTransaction()}
        className="fixed right-5 bottom-24 z-20 flex h-16 w-16 items-center justify-center rounded-full bg-[#a3e635] text-[#0b1020] shadow-xl shadow-black/30"
      >
        <Plus aria-hidden size={32} strokeWidth={3} />
      </button>

      {txSheet && (
        <TransactionFormSheet
          profile={active}
          data={finance}
          initial={'kind' in txSheet ? undefined : txSheet}
          defaultType={'kind' in txSheet ? txSheet.type : undefined}
          defaultAccountId={getLastAccountId(active.id) ?? undefined}
          onClose={() => setTxSheet(null)}
          onSaved={loadFinance}
        />
      )}

      {applyUpdate && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-24 z-20 mx-auto flex max-w-md items-center gap-3 rounded-2xl p-4 shadow-xl shadow-black/30"
          style={{ background: '#8b5cf6', color: '#ffffff' }}
        >
          <p className="flex-1 text-sm font-semibold">
            Nova versão do Grana Clara disponível.
          </p>
          <button
            type="button"
            onClick={() => applyUpdate()}
            className="rounded-xl bg-white px-4 py-2 font-bold text-[#8b5cf6]"
          >
            Atualizar
          </button>
          <button
            type="button"
            onClick={() => setApplyUpdate(null)}
            className="px-1 text-sm font-semibold text-white/80"
          >
            Depois
          </button>
        </div>
      )}

      <nav
        aria-label="Navegação principal"
        className="fixed inset-x-0 bottom-0 z-10 border-t pb-[env(safe-area-inset-bottom)]"
        style={{ background: 'var(--gc-surface)', borderColor: 'var(--gc-border)' }}
      >
        <div className="mx-auto grid max-w-md grid-cols-5">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={tab === id ? 'page' : undefined}
              onClick={() => setTab(id)}
              className="flex flex-col items-center gap-0.5 py-2.5 text-[11px] font-semibold"
              style={{
                color: tab === id ? '#8b5cf6' : 'var(--gc-muted)',
              }}
            >
              <Icon aria-hidden size={22} />
              {label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  )
}
