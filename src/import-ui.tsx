import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  FileUp,
  History,
  Inbox,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import {
  accountDisplayName,
  formatDateBR,
  type Transaction,
} from './domain/finance'
import { formatBRL, type Profile } from './domain/profile'
import type { CategoryRule, ImportRecord } from './domain/import-record'
import {
  buildPreview,
  categorizeReviewItem,
  cleanDuplicates,
  confirmImport,
  deleteCategoryRule,
  flipPreviewSigns,
  listCategoryRules,
  listImports,
  listReviewQueue,
  parseStatementFile,
  previewDuplicateCleanup,
  undoImport,
  type DuplicateCleanupPreview,
  type ImportPreview,
  type ImportResult,
  type PreviewLine,
} from './application/imports'
import type { FinanceData } from './finance-ui'

function signedBRL(type: 'income' | 'expense', cents: number): string {
  return `${type === 'income' ? '+' : '−'} ${formatBRL(cents)}`
}

/**
 * Descrição de lançamento importado: recolhida fica em uma linha (truncada);
 * tocar expande e mostra o detalhamento completo (a descrição original do
 * extrato, quando existir), quebrando linha sem cortar. Tocar de novo recolhe.
 */
function ExpandableDescription({
  text,
  fullText,
}: {
  text: string
  fullText?: string
}) {
  const [expanded, setExpanded] = useState(false)
  const full = fullText?.trim() ? fullText : text
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={() => setExpanded((current) => !current)}
      className="block w-full min-w-0 text-left"
    >
      <span
        className={
          expanded
            ? 'block font-semibold break-words [overflow-wrap:anywhere]'
            : 'block truncate font-semibold'
        }
      >
        {expanded ? full : text}
      </span>
      <span
        className="mt-0.5 flex items-center gap-0.5 text-xs font-medium"
        style={{ color: 'var(--gc-muted)' }}
      >
        {expanded ? 'recolher' : 'ver detalhes'}
        <ChevronDown
          aria-hidden
          size={14}
          className={expanded ? 'rotate-180 transition-transform' : 'transition-transform'}
        />
      </span>
    </button>
  )
}

export function ImportScreen({
  profile,
  data,
  onChanged,
  onManageAccounts,
}: {
  profile: Profile
  data: FinanceData
  onChanged: () => Promise<void>
  onManageAccounts: () => void
}) {
  const accounts = useMemo(
    () => data.accounts.filter((account) => !account.archived),
    [data.accounts],
  )
  const [accountId, setAccountId] = useState('')
  const [fileName, setFileName] = useState('')
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<ImportRecord[]>([])
  const [reviewQueue, setReviewQueue] = useState<Transaction[]>([])
  const [rules, setRules] = useState<CategoryRule[]>([])
  const [undoConfirmId, setUndoConfirmId] = useState<string | null>(null)
  const [cleanup, setCleanup] = useState<DuplicateCleanupPreview | null>(null)
  const [cleanupSelected, setCleanupSelected] = useState<Set<string>>(new Set())
  const [cleanupConfirm, setCleanupConfirm] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)

  const selectedAccount = accounts.find((account) => account.id === accountId)

  const refreshSideData = useCallback(async () => {
    const [imports, queue, categoryRules] = await Promise.all([
      listImports(profile.id),
      // A fila "a revisar" é filtrada pela conta selecionada nesta tela;
      // sem conta selecionada, ela fica vazia (a UI orienta a escolher).
      accountId
        ? listReviewQueue(profile.id, accountId)
        : Promise.resolve([] as Transaction[]),
      listCategoryRules(profile.id),
    ])
    setHistory(imports)
    setReviewQueue(queue)
    setRules(categoryRules)
  }, [profile.id, accountId])

  useEffect(() => {
    void refreshSideData()
  }, [refreshSideData])

  useEffect(() => {
    // Mantém a seleção válida: primeira conta ativa, ou nenhuma se não houver.
    if (!accounts.some((account) => account.id === accountId)) {
      setAccountId(accounts[0]?.id ?? '')
    }
  }, [accountId, accounts])

  async function handleFile(file: File | undefined) {
    if (!file) return
    if (!accountId) {
      setError('Escolha a conta de destino antes do arquivo.')
      return
    }
    setBusy(true)
    setError(null)
    setResult(null)
    setNotice(null)
    try {
      const statement = await parseStatementFile(file)
      const built = await buildPreview(profile.id, accountId, statement)
      setFileName(file.name)
      setPreview(built)
    } catch (err) {
      setPreview(null)
      setError(
        err instanceof Error
          ? err.message
          : 'Não consegui ler este arquivo. Tente o OFX do banco, o CSV da Ailos ou o PDF da fatura do cartão Ailos.',
      )
    } finally {
      setBusy(false)
    }
  }

  function patchLine(index: number, patch: Partial<PreviewLine>) {
    setPreview((current) =>
      current
        ? {
            ...current,
            lines: current.lines.map((line, i) =>
              i === index ? { ...line, ...patch } : line,
            ),
          }
        : current,
    )
  }

  async function handleConfirm() {
    if (!preview) return
    setBusy(true)
    setError(null)
    try {
      const imported = await confirmImport(profile.id, fileName, preview)
      setResult(imported)
      setPreview(null)
      await onChanged()
      await refreshSideData()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível importar.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleFlipSigns() {
    if (!preview) return
    setBusy(true)
    setError(null)
    try {
      setPreview(await flipPreviewSigns(profile.id, preview))
      setNotice(
        'Sinais invertidos e prévia reconferida. Confira se débito virou saída e crédito virou entrada antes de importar.',
      )
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível inverter os sinais.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleUndo(record: ImportRecord) {
    if (undoConfirmId !== record.id) {
      setUndoConfirmId(record.id)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const { removed, editedRemoved } = await undoImport(profile.id, record.id)
      setUndoConfirmId(null)
      setNotice(
        `Importação desfeita: ${removed} lançamento(s) removido(s)` +
          (editedRemoved > 0
            ? `, incluindo ${editedRemoved} que você tinha editado depois.`
            : '.'),
      )
      await onChanged()
      await refreshSideData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível desfazer.')
    } finally {
      setBusy(false)
    }
  }

  async function handleScanDuplicates() {
    if (!accountId) return
    setBusy(true)
    setError(null)
    try {
      const found = await previewDuplicateCleanup(profile.id, accountId)
      setCleanup(found)
      // Importados excedentes pré-marcados; manual nunca vem pré-marcado.
      setCleanupSelected(
        new Set(
          found.groups.flatMap((group) =>
            group.candidates
              .filter((candidate) => !candidate.manual)
              .map((candidate) => candidate.transaction.id),
          ),
        ),
      )
      setCleanupConfirm(false)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível verificar duplicados.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleCleanDuplicates() {
    if (!cleanup || cleanupSelected.size === 0) return
    if (!cleanupConfirm) {
      setCleanupConfirm(true)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const result = await cleanDuplicates(profile.id, accountId, [
        ...cleanupSelected,
      ])
      setCleanup(null)
      setCleanupSelected(new Set())
      setCleanupConfirm(false)
      setNotice(
        `Limpeza concluída: ${result.removed} duplicado(s) removido(s). Saldo da conta: ${formatBRL(result.balanceBeforeCents)} → ${formatBRL(result.balanceAfterCents)}.`,
      )
      await onChanged()
      await refreshSideData()
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Não foi possível limpar duplicados.',
      )
    } finally {
      setBusy(false)
    }
  }

  const selectedNew = preview
    ? preview.lines.filter(
        (l) => l.classification === 'new' && l.selected,
      ).length
    : 0

  return (
    <>
      <section className="gc-card p-5">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <FileUp aria-hidden size={20} className="text-[#a3e635]" />
          Importar extrato
        </h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--gc-muted)' }}>
          Conta corrente: Nubank ou Ailos/Viacredi em OFX, ou
          Ailos/Viacredi em CSV (recomendado) ou PDF. Cartão de crédito: OFX da fatura (ex.:
          Nubank) ou PDF da fatura do cartão Ailos, importado para uma
          conta do tipo cartão — a compra conta como despesa no mês da
          compra e o pagamento da fatura só baixa a fatura, sem contar
          como gasto de novo. O arquivo é lido só neste aparelho e pode
          importar o mês inteiro toda semana: o que já entrou é
          reconhecido e nunca duplica.
        </p>

        {accounts.length === 0 ? (
          <div className="mt-4">
            <p className="text-sm">
              Primeiro crie a conta que vai receber o extrato (ex.: sua conta
              do banco, com o saldo de hoje).
            </p>
            <button
              type="button"
              onClick={onManageAccounts}
              className="mt-3 w-full rounded-2xl bg-[#8b5cf6] px-4 py-3 font-bold text-white"
            >
              Criar conta
            </button>
          </div>
        ) : (
          <>
            <label className="mt-4 block">
              <span className="mb-1 block text-sm font-medium">
                Conta de destino
              </span>
              <select
                className="gc-input"
                value={accountId}
                onChange={(event) => {
                  setAccountId(event.target.value)
                  setPreview(null)
                  setCleanup(null)
                  setCleanupSelected(new Set())
                  setCleanupConfirm(false)
                }}
              >
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {accountDisplayName(account)}
                  </option>
                ))}
              </select>
            </label>
            {selectedAccount?.type === 'credit_card' && (
              <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
                Destino é cartão: importe o OFX da fatura ou o PDF da
                fatura do cartão Ailos. Compras entram
                como despesa e aumentam a fatura; estorno baixa a fatura;
                pagamento da fatura não vira receita. O banco só libera o
                arquivo da fatura que já fechou — durante o mês, lance as
                compras pelo botão + nesta conta (ou parcelado); quando a
                fatura fechar e você importar, o que já lançou aparece como
                “precisa da sua decisão” para mesclar, sem duplicar.
              </p>
            )}
            <label className="mt-3 block">
              <span className="mb-1 block text-sm font-medium">
                Arquivo do extrato (.ofx, .csv ou .pdf)
              </span>
              <input
                className="gc-input"
                type="file"
                accept=".ofx,.csv,.pdf,application/x-ofx,text/csv,application/pdf"
                disabled={busy}
                onChange={(event) => void handleFile(event.target.files?.[0])}
              />
            </label>
            {busy && (
              <p className="mt-3 text-sm" style={{ color: 'var(--gc-muted)' }}>
                Lendo o arquivo neste aparelho…
              </p>
            )}
          </>
        )}
        {error && (
          <p role="alert" className="mt-3 text-sm font-medium text-[#fb7185]">
            {error}
          </p>
        )}
        {notice && (
          <p className="mt-3 text-sm font-medium text-[#65a30d] dark:text-[#a3e635]">
            {notice}
          </p>
        )}
      </section>

      {result && (
        <section className="gc-card p-5" aria-live="polite">
          <h3 className="flex items-center gap-2 font-bold">
            <CheckCircle2 aria-hidden size={20} className="text-[#a3e635]" />
            Importação concluída
          </h3>
          <ul className="mt-2 space-y-1 text-sm">
            <li>{result.createdCount} lançamento(s) novo(s) entraram.</li>
            {result.mergedCount > 0 && (
              <li>{result.mergedCount} mesclado(s) com lançamento manual.</li>
            )}
            {result.reviewCount > 0 && (
              <li>
                {result.reviewCount} ficaram <strong>a revisar</strong> (sem
                categoria) — veja abaixo.
              </li>
            )}
            <li>
              {result.record.balanceCheck === 'ok' &&
                'Saldo conferido: bate com o saldo final do extrato. ✅'}
              {result.record.balanceCheck === 'divergent' &&
                `Saldo não bateu: diferença de ${formatBRL(
                  Math.abs(result.record.balanceDiffCents ?? 0),
                )} para o saldo final do extrato. Causas prováveis: saldo inicial da conta diferente, lançamento manual fora do extrato ou período anterior incompleto. Nada foi corrigido em silêncio.`}
              {result.record.balanceCheck === 'unknown' &&
                'O arquivo não trouxe saldo final para conferir.'}
            </li>
          </ul>
        </section>
      )}

      {preview && (
        <section className="gc-card p-5">
          <h3 className="font-bold">Prévia — {preview.statement.bankLabel}</h3>
          <p className="mt-1 text-sm" style={{ color: 'var(--gc-muted)' }}>
            {preview.statement.periodStart &&
              `Período ${formatDateBR(preview.statement.periodStart)} a ${formatDateBR(
                preview.statement.periodEnd ?? preview.statement.periodStart,
              )} · `}
            {preview.duplicateCount} já estavam no app e serão ignorados ·{' '}
            {preview.newCount} são novos
            {preview.doubtfulCount > 0 &&
              ` · ${preview.doubtfulCount} precisam da sua decisão`}
            .
          </p>
          {preview.statement.accountKind === 'credit_card' && (
            <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
              Fatura de cartão: cada compra conta como despesa no mês da
              compra. O pagamento da fatura entra só para baixar o saldo do
              cartão — não conta como receita, e o pagamento saindo da conta
              corrente também não conta como despesa de novo. Se você já
              registrou esse pagamento como transferência manual, ele aparece
              em “Precisam da sua decisão” para mesclar. Compras que você
              lançou à mão durante o mês também aparecem aí: escolha mesclar
              e nada duplica.
            </p>
          )}
          {preview.signsInverted && (
            <div
              role="alert"
              className="mt-3 rounded-2xl border p-3 text-sm"
              style={{ borderColor: '#f59e0b' }}
            >
              <p className="flex items-center gap-1 font-bold text-[#f59e0b]">
                <AlertTriangle aria-hidden size={16} />
                Sinais trocados neste extrato
              </p>
              <p className="mt-1">
                Conferindo com o saldo inicial e final do arquivo, as
                entradas e saídas só fecham se forem invertidas — do jeito
                que está, débito entraria como entrada. A importação fica
                bloqueada até inverter e conferir a prévia de novo.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleFlipSigns()}
                className="mt-2 w-full rounded-2xl bg-[#f59e0b] px-4 py-2.5 font-bold text-[#0b1020] disabled:opacity-60"
              >
                Inverter sinais e conferir de novo
              </button>
            </div>
          )}
          {preview.statement.skippedLines > 0 && (
            <p className="mt-1 flex items-center gap-1 text-sm text-[#f59e0b]">
              <AlertTriangle aria-hidden size={16} />
              {preview.statement.skippedLines} linha(s) do arquivo não foram
              reconhecidas e ficaram de fora.
            </p>
          )}

          <PreviewGroup
            title={`Novos (${preview.newCount})`}
            lines={preview.lines}
            filter="new"
            categories={data.categories}
            onPatch={patchLine}
          />
          <PreviewGroup
            title={`Precisam da sua decisão (${preview.doubtfulCount})`}
            lines={preview.lines}
            filter="doubtful"
            categories={data.categories}
            onPatch={patchLine}
          />
          {preview.duplicateCount > 0 && (
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-semibold">
                Já importados, serão ignorados ({preview.duplicateCount})
              </summary>
              <ul className="mt-2 space-y-1 text-sm" style={{ color: 'var(--gc-muted)' }}>
                {preview.lines
                  .filter((l) => l.classification === 'duplicate')
                  .map((item, i) => (
                    <li key={i} className="flex justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <ExpandableDescription text={item.line.description} />
                        <p className="text-xs">
                          {formatDateBR(item.line.statementDate)}
                        </p>
                      </div>
                      <span className="shrink-0">
                        {signedBRL(item.line.type, item.line.amountCents)}
                      </span>
                    </li>
                  ))}
              </ul>
            </details>
          )}

          <div
            className="sticky bottom-24 mt-5 flex gap-2 rounded-2xl p-2"
            style={{ background: 'var(--gc-surface-2)' }}
          >
            <button
              type="button"
              onClick={() => setPreview(null)}
              className="flex-1 rounded-2xl border px-4 py-3 font-semibold"
              style={{ borderColor: 'var(--gc-border)' }}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy || preview.signsInverted}
              onClick={() => void handleConfirm()}
              className="flex-[2] rounded-2xl bg-[#a3e635] px-4 py-3 font-bold text-[#0b1020] disabled:opacity-60"
            >
              {busy
                ? 'Importando…'
                : preview.signsInverted
                  ? 'Inverta os sinais para importar'
                  : `Importar ${selectedNew} novo(s)` +
                    (preview.doubtfulCount > 0 ? ' + decisões' : '')}
            </button>
          </div>
        </section>
      )}

      <section className="gc-card p-5">
        <h3 className="flex items-center gap-2 font-bold">
          <Trash2 aria-hidden size={18} className="text-[#f59e0b]" />
          Limpar duplicados
          {selectedAccount
            ? ` — ${accountDisplayName(selectedAccount)}`
            : ''}
        </h3>
        <p className="mt-1 text-sm" style={{ color: 'var(--gc-muted)' }}>
          Importou o mesmo período em formatos diferentes (ex.: CSV e depois
          OFX da Ailos) e os lançamentos entraram duas vezes? Verifique aqui:
          o app mostra os duplicados prováveis desta conta, quem fica (o
          categorizado/editado) e o efeito no saldo antes de remover qualquer
          coisa. Lançamento manual nunca vem marcado — só sai se você marcar
          um a um. Se dois lançamentos iguais forem reais (ex.: dois Pix
          iguais no dia), desmarque a cópia antes de confirmar.
        </p>
        <button
          type="button"
          disabled={busy || !accountId}
          onClick={() => void handleScanDuplicates()}
          className="mt-3 w-full rounded-2xl border px-4 py-3 font-semibold disabled:opacity-60"
          style={{ borderColor: 'var(--gc-border)' }}
        >
          Verificar duplicados nesta conta
        </button>
        {cleanup && cleanup.groups.length === 0 && (
          <p className="mt-3 text-sm font-medium text-[#65a30d] dark:text-[#a3e635]">
            Nenhum duplicado provável encontrado nesta conta. ✅
          </p>
        )}
        {cleanup && cleanup.groups.length > 0 && (
          <div className="mt-3 space-y-3">
            <p className="text-sm">
              {cleanup.groups.length} grupo(s) de duplicados prováveis.
              Saldo atual da conta:{' '}
              <strong>{formatBRL(cleanup.balanceBeforeCents)}</strong>
              {cleanupSelected.size > 0 && (
                <>
                  {' '}
                  → após remover {cleanupSelected.size} marcado(s):{' '}
                  <strong>
                    {formatBRL(
                      cleanup.balanceBeforeCents +
                        cleanup.groups
                          .flatMap((group) => group.candidates)
                          .filter((candidate) =>
                            cleanupSelected.has(candidate.transaction.id),
                          )
                          .reduce(
                            (sum, candidate) =>
                              sum + candidate.balanceEffectCents,
                            0,
                          ),
                    )}
                  </strong>
                </>
              )}
              .
            </p>
            {cleanup.groups.map((group) => (
              <div
                key={group.key}
                className="rounded-2xl border p-3 text-sm"
                style={{ borderColor: 'var(--gc-border)' }}
              >
                <p className="font-semibold break-words">{group.description}</p>
                <p style={{ color: 'var(--gc-muted)' }}>
                  {formatDateBR(group.date)} · {formatBRL(group.amountCents)}
                </p>
                <p className="mt-2">
                  <span className="font-semibold text-[#65a30d] dark:text-[#a3e635]">
                    Fica:
                  </span>{' '}
                  {signedBRL(
                    group.keeper.type === 'income' ? 'income' : 'expense',
                    group.keeper.amountCents,
                  )}{' '}
                  · {formatDateBR(group.keeper.date)}
                  {group.keeper.categoryId
                    ? ` · categoria ${data.categories.find((c) => c.id === group.keeper.categoryId)?.name ?? ''}`
                    : ' · a revisar'}
                  {group.keeper.origin === 'manual' ? ' · manual' : ' · importado'}
                </p>
                <ul className="mt-1 space-y-1">
                  {group.candidates.map((candidate) => (
                    <li key={candidate.transaction.id}>
                      <label className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-5 w-5 shrink-0"
                          checked={cleanupSelected.has(candidate.transaction.id)}
                          aria-label={`Remover cópia de ${group.description}`}
                          onChange={(event) => {
                            setCleanupConfirm(false)
                            setCleanupSelected((current) => {
                              const next = new Set(current)
                              if (event.target.checked)
                                next.add(candidate.transaction.id)
                              else next.delete(candidate.transaction.id)
                              return next
                            })
                          }}
                        />
                        <span>
                          Remover cópia:{' '}
                          {signedBRL(
                            candidate.transaction.type === 'income'
                              ? 'income'
                              : 'expense',
                            candidate.transaction.amountCents,
                          )}{' '}
                          · {formatDateBR(candidate.transaction.date)}
                          {candidate.transaction.categoryId
                            ? ` · categoria ${data.categories.find((c) => c.id === candidate.transaction.categoryId)?.name ?? ''} (aproveitada no que fica, se ele não tiver)`
                            : ' · a revisar'}
                          {candidate.manual &&
                            ' · lançamento manual — só remova se tiver certeza'}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <button
              type="button"
              disabled={busy || cleanupSelected.size === 0}
              onClick={() => void handleCleanDuplicates()}
              className="w-full rounded-2xl bg-[#f59e0b] px-4 py-3 font-bold text-[#0b1020] disabled:opacity-60"
            >
              {cleanupConfirm
                ? `Confirmar: remover ${cleanupSelected.size} duplicado(s)?`
                : `Remover ${cleanupSelected.size} duplicado(s) marcado(s)`}
            </button>
          </div>
        )}
      </section>

      <ReviewQueue
        profile={profile}
        accountName={selectedAccount ? accountDisplayName(selectedAccount) : undefined}
        queue={reviewQueue}
        categories={data.categories}
        onDone={async () => {
          await onChanged()
          await refreshSideData()
        }}
      />

      {rules.length > 0 && (
        <section className="gc-card p-5">
          <h3 className="flex items-center gap-2 font-bold">
            <Sparkles aria-hidden size={18} className="text-[#8b5cf6]" />
            Regras aprendidas
          </h3>
          <ul className="mt-3 space-y-2 text-sm">
            {rules.map((rule) => (
              <li key={rule.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate">
                  “{rule.pattern}” →{' '}
                  {data.categories.find((c) => c.id === rule.categoryId)
                    ?.name ?? 'categoria removida'}
                </span>
                <button
                  type="button"
                  aria-label={`Apagar regra ${rule.pattern}`}
                  className="rounded-full p-2"
                  style={{ background: 'var(--gc-surface-2)' }}
                  onClick={() => {
                    void deleteCategoryRule(profile.id, rule.id).then(
                      refreshSideData,
                    )
                  }}
                >
                  <Trash2 aria-hidden size={16} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {history.length > 0 && (
        <section className="gc-card p-5">
          <h3 className="flex items-center gap-2 font-bold">
            <History aria-hidden size={18} className="text-[#8b5cf6]" />
            Histórico de importações
          </h3>
          <p className="mt-1 text-sm" style={{ color: 'var(--gc-muted)' }}>
            Importou um extrato com os sinais trocados (débito aparecendo
            como entrada)? Antes de reimportar, toque em “Desfazer esta
            importação” aqui embaixo para remover exatamente os lançamentos
            que ela criou — só depois importe o mesmo arquivo de novo. E se
            o mesmo período já entrou em outro formato (CSV/PDF e depois
            OFX, por exemplo) e duplicou, use “Limpar duplicados” acima:
            ele mostra a prévia e o efeito no saldo antes de remover.
          </p>
          <ul className="mt-3 space-y-3 text-sm">
            {history.map((record) => (
              <li
                key={record.id}
                className="rounded-2xl border p-3"
                style={{ borderColor: 'var(--gc-border)' }}
              >
                <p className="font-semibold">
                  {record.bankLabel} ·{' '}
                  {(() => {
                    const acc = data.accounts.find(
                      (a) => a.id === record.accountId,
                    )
                    return acc ? accountDisplayName(acc) : 'conta'
                  })()}
                </p>
                <p style={{ color: 'var(--gc-muted)' }}>
                  {new Date(record.importedAt).toLocaleString('pt-BR')} ·{' '}
                  {record.createdCount} entraram · {record.duplicateCount}{' '}
                  ignorados
                  {record.mergedCount > 0 &&
                    ` · ${record.mergedCount} mesclados`}
                  {' · saldo '}
                  {record.balanceCheck === 'ok'
                    ? 'conferido ✅'
                    : record.balanceCheck === 'divergent'
                      ? 'divergente ⚠️'
                      : 'sem conferência'}
                  {record.undoneAt && ' · desfeita'}
                </p>
                {!record.undoneAt && record.createdCount > 0 && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleUndo(record)}
                    className="mt-2 flex items-center gap-2 rounded-2xl border px-3 py-2 font-semibold"
                    style={{
                      borderColor:
                        undoConfirmId === record.id
                          ? '#fb7185'
                          : 'var(--gc-border)',
                      color:
                        undoConfirmId === record.id ? '#fb7185' : undefined,
                    }}
                  >
                    <RotateCcw aria-hidden size={16} />
                    {undoConfirmId === record.id
                      ? `Confirmar: remover ${record.createdCount} lançamento(s)?`
                      : 'Desfazer esta importação'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

function PreviewGroup({
  title,
  lines,
  filter,
  categories,
  onPatch,
}: {
  title: string
  lines: PreviewLine[]
  filter: 'new' | 'doubtful'
  categories: FinanceData['categories']
  onPatch: (index: number, patch: Partial<PreviewLine>) => void
}) {
  const items = lines
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line.classification === filter)
  if (items.length === 0) return null
  return (
    <div className="mt-4">
      <h4 className="text-sm font-bold tracking-wide uppercase">{title}</h4>
      <ul className="mt-2 space-y-2">
        {items.map(({ line: item, index }) => {
          const kind = item.line.type
          const options = categories.filter(
            (category) => !category.archived && category.kind === kind,
          )
          return (
            <li
              key={index}
              className="rounded-2xl border p-3"
              style={{ borderColor: 'var(--gc-border)' }}
            >
              <div className="flex items-start gap-2">
                {filter === 'new' && (
                  <input
                    type="checkbox"
                    className="mt-1 h-5 w-5 shrink-0"
                    checked={item.selected}
                    aria-label={`Importar ${item.line.description}`}
                    onChange={(event) =>
                      onPatch(index, { selected: event.target.checked })
                    }
                  />
                )}
                <div className="min-w-0 flex-1">
                  <ExpandableDescription text={item.line.description} />
                  <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
                    {formatDateBR(item.line.date)}
                    {item.line.statementDate !== item.line.date &&
                      ` · no extrato em ${formatDateBR(item.line.statementDate)}`}
                    {item.line.cardPayment
                      ? ' · pagamento de fatura (não conta como receita/despesa)'
                      : !item.categoryId && ' · a revisar'}
                  </p>
                </div>
                <span
                  className={`shrink-0 font-bold ${
                    kind === 'income'
                      ? 'text-[#65a30d] dark:text-[#a3e635]'
                      : 'text-[#e11d48] dark:text-[#fb7185]'
                  }`}
                >
                  {signedBRL(kind, item.line.amountCents)}
                </span>
              </div>
              {filter === 'doubtful' && (
                <div className="mt-2 space-y-1 text-sm">
                  <p style={{ color: 'var(--gc-muted)' }}>
                    {item.doubtfulReason === 'sign-mismatch'
                      ? 'Este lançamento já existe no app, mas com o sinal trocado (de uma importação antiga). Mesclar corrige o sinal do que já existe, sem duplicar.'
                      : item.doubtfulReason === 'cross-format'
                        ? 'Parece o mesmo lançamento já importado em outro formato (ex.: CSV e OFX do mesmo banco). O que fazer?'
                        : 'Parece o mesmo lançamento que você já registrou manualmente. O que fazer?'}
                  </p>
                  {(
                    [
                      [
                        'merge',
                        item.doubtfulReason === 'sign-mismatch'
                          ? 'É o mesmo: corrigir o sinal (não duplica)'
                          : 'É o mesmo: mesclar (não duplica)',
                      ],
                      ['import', 'São diferentes: importar separado'],
                      ['skip', 'Ignorar esta linha'],
                    ] as const
                  ).map(([value, label]) => (
                    <label key={value} className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`doubtful-${index}`}
                        checked={item.doubtfulAction === value}
                        onChange={() => onPatch(index, { doubtfulAction: value })}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              )}
              {!item.line.cardPayment &&
                (filter === 'new' || item.doubtfulAction === 'import') && (
                <select
                  className="gc-input mt-2"
                  aria-label="Categoria"
                  value={item.categoryId ?? ''}
                  onChange={(event) =>
                    onPatch(index, {
                      categoryId: event.target.value || undefined,
                    })
                  }
                >
                  <option value="">A revisar (sem categoria)</option>
                  {options.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function ReviewQueue({
  profile,
  accountName,
  queue,
  categories,
  onDone,
}: {
  profile: Profile
  /** Conta selecionada na tela de importação; a fila é só dela. */
  accountName?: string
  queue: Transaction[]
  categories: FinanceData['categories']
  onDone: () => Promise<void>
}) {
  const [choices, setChoices] = useState<Record<string, string>>({})
  const [learn, setLearn] = useState<Record<string, boolean>>({})
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  async function apply(tx: Transaction) {
    const categoryId = choices[tx.id]
    if (!categoryId) {
      setError('Escolha uma categoria para aplicar.')
      return
    }
    setBusyId(tx.id)
    setError(null)
    try {
      await categorizeReviewItem(
        profile.id,
        tx.id,
        categoryId,
        learn[tx.id] ?? true,
      )
      await onDone()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível aplicar.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="gc-card p-5">
      <h3 className="flex items-center gap-2 font-bold">
        <Inbox aria-hidden size={18} className="text-[#f59e0b]" />
        A revisar{accountName ? ` — ${accountName}` : ''} ({queue.length})
      </h3>
      <p className="mt-1 text-sm" style={{ color: 'var(--gc-muted)' }}>
        {!accountName
          ? 'Escolha a conta de destino acima para ver os lançamentos a revisar dela. Cada conta tem a sua fila.'
          : queue.length === 0
            ? `Nada pendente de revisão na conta ${accountName}. Para ver a fila de outra conta, troque a conta de destino acima.`
            : `Importados da conta ${accountName} sem categoria reconhecível (ex.: Pix sem contraparte). Categorize um e, se quiser, o app aprende a regra para os próximos.`}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-sm font-medium text-[#fb7185]">
          {error}
        </p>
      )}
      <ul className="mt-3 space-y-3">
        {queue.map((tx) => {
          const kind = tx.type === 'income' ? 'income' : 'expense'
          const options = categories.filter(
            (category) => !category.archived && category.kind === kind,
          )
          return (
            <li
              key={tx.id}
              className="rounded-2xl border p-3"
              style={{ borderColor: 'var(--gc-border)' }}
            >
              <div className="flex justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <ExpandableDescription
                    text={tx.description}
                    fullText={tx.originalDescription}
                  />
                  <p className="text-xs" style={{ color: 'var(--gc-muted)' }}>
                    {formatDateBR(tx.date)}
                  </p>
                </div>
                <span className="shrink-0 font-bold">
                  {signedBRL(kind, tx.amountCents)}
                </span>
              </div>
              <select
                className="gc-input mt-2"
                aria-label={`Categoria de ${tx.description}`}
                value={choices[tx.id] ?? ''}
                onChange={(event) =>
                  setChoices((current) => ({
                    ...current,
                    [tx.id]: event.target.value,
                  }))
                }
              >
                <option value="">Escolha a categoria…</option>
                {options.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
              <label className="mt-2 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={learn[tx.id] ?? true}
                  onChange={(event) =>
                    setLearn((current) => ({
                      ...current,
                      [tx.id]: event.target.checked,
                    }))
                  }
                />
                Aprender regra e aplicar aos iguais
              </label>
              <button
                type="button"
                disabled={busyId === tx.id}
                onClick={() => void apply(tx)}
                className="mt-2 w-full rounded-2xl bg-[#8b5cf6] px-4 py-2.5 font-bold text-white disabled:opacity-60"
              >
                {busyId === tx.id ? 'Aplicando…' : 'Aplicar categoria'}
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
