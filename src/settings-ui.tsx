import { useEffect, useRef, useState } from 'react'
import {
  BookOpenCheck,
  CheckCircle2,
  Download,
  FileUp,
  ShieldCheck,
  Smartphone,
  Trash2,
  TriangleAlert,
} from 'lucide-react'
import type { Profile } from './domain/profile'
import {
  parseBackupText,
  summarizeBackup,
  type GranaBackup,
} from './domain/backup'
import {
  backupFileName,
  createBackup,
  eraseAllData,
  restoreBackup,
  type RestoreMode,
} from './application/backup'
import {
  canInstall,
  isInstalledApp,
  promptInstall,
  subscribeInstallPrompt,
} from './pwa/install-prompt'
import {
  detectInstallPlatform,
  dismissWelcome,
  isWelcomeDismissed,
  shouldShowWelcome,
  type InstallPlatform,
} from './pwa/welcome'

/**
 * Etapa 6: backup/restauração, privacidade e LGPD, guia de uso e aviso
 * de instalação — tudo na aba Mais, em linguagem simples.
 */

function downloadTextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

async function downloadBackup(scope: 'all' | 'profile', profileId: string) {
  const backup = await createBackup(scope, profileId)
  downloadTextFile(backupFileName(backup), JSON.stringify(backup, null, 2))
  return backup
}

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'data não informada'
  return date.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function BackupSection({
  profile,
  onRestored,
}: {
  profile: Profile
  /** Chamado depois de restaurar, para o app recarregar os dados. */
  onRestored: () => void | Promise<void>
}) {
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<GranaBackup | null>(null)
  const [mode, setMode] = useState<RestoreMode>('replace')
  const [confirmReplace, setConfirmReplace] = useState(false)
  const [busy, setBusy] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  async function handleDownload(scope: 'all' | 'profile') {
    setError(null)
    setMessage(null)
    try {
      await downloadBackup(scope, profile.id)
      setMessage(
        scope === 'all'
          ? 'Backup de todos os perfis baixado. Guarde o arquivo .grana em lugar seguro.'
          : `Backup do perfil ${profile.name} baixado. Guarde o arquivo .grana em lugar seguro.`,
      )
    } catch {
      setError('Não foi possível gerar o backup. Tente de novo.')
    }
  }

  async function handleFile(file: File) {
    setError(null)
    setMessage(null)
    setPending(null)
    setConfirmReplace(false)
    try {
      const backup = parseBackupText(await file.text())
      setPending(backup)
      setMode('replace')
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Não consegui ler este arquivo de backup.',
      )
    }
  }

  async function handleRestore() {
    if (!pending) return
    setBusy(true)
    setError(null)
    try {
      await restoreBackup(pending, mode)
      setPending(null)
      setConfirmReplace(false)
      setMessage(
        mode === 'replace'
          ? 'Backup restaurado. Seus dados voltaram como estavam no arquivo.'
          : 'Backup importado como perfil novo. Troque de perfil em Mais para abrir.',
      )
      await onRestored()
    } catch {
      setError('Não foi possível restaurar. Nada foi alterado; tente de novo.')
    } finally {
      setBusy(false)
    }
  }

  const summary = pending ? summarizeBackup(pending) : null

  return (
    <section className="gc-card p-5">
      <h3 className="flex items-center gap-2 font-bold">
        <Download aria-hidden size={18} className="text-[#a3e635]" />
        Backup e restauração
      </h3>
      <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
        O backup é um arquivo <strong>.grana</strong> com seus perfis,
        contas, lançamentos, regras, importações, recorrências e metas.
        Ele serve para trocar de celular ou recuperar os dados se algo
        acontecer com o aparelho. O arquivo{' '}
        <strong>não é criptografado</strong> e contém seus dados
        financeiros: guarde em lugar seguro, como você guardaria um extrato.
      </p>
      <div className="mt-4 space-y-2">
        <button
          type="button"
          onClick={() => void handleDownload('all')}
          className="w-full rounded-2xl bg-[#a3e635] px-4 py-3.5 font-black text-[#0b1020]"
        >
          Baixar backup de todos os perfis
        </button>
        <button
          type="button"
          onClick={() => void handleDownload('profile')}
          className="w-full rounded-2xl border px-4 py-3 font-semibold"
          style={{ borderColor: 'var(--gc-border)' }}
        >
          Baixar só o perfil {profile.name}
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border px-4 py-3 font-semibold"
          style={{ borderColor: 'var(--gc-border)' }}
        >
          <FileUp aria-hidden size={18} /> Restaurar de um arquivo .grana
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".grana,application/json"
          className="hidden"
          aria-label="Arquivo de backup .grana"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file) void handleFile(file)
          }}
        />
      </div>

      {summary && pending && (
        <div
          className="mt-4 rounded-2xl border p-4"
          style={{ borderColor: '#8b5cf6', background: 'rgb(139 92 246 / 0.10)' }}
        >
          <p className="font-bold">Conferir antes de restaurar</p>
          <ul className="mt-2 space-y-1 text-sm">
            <li>
              Feito em <strong>{formatDateTime(summary.exportedAt)}</strong> ·{' '}
              {summary.scope === 'all'
                ? 'todos os perfis'
                : 'um perfil só'}
            </li>
            <li>
              Perfis: <strong>{summary.profileNames.join(', ')}</strong>
            </li>
            <li>
              {summary.counts.accounts} contas · {summary.counts.transactions}{' '}
              lançamentos · {summary.counts.categories} categorias
            </li>
            <li>
              {summary.counts.imports} importações ·{' '}
              {summary.counts.categoryRules} regras aprendidas ·{' '}
              {summary.counts.recurrences} recorrências · {summary.counts.goals}{' '}
              metas
            </li>
          </ul>

          <div className="mt-4 space-y-2" role="radiogroup" aria-label="Como restaurar">
            <label className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name="restore-mode"
                checked={mode === 'replace'}
                onChange={() => setMode('replace')}
                className="mt-1"
              />
              <span>
                <strong>Substituir tudo neste aparelho</strong> — apaga os
                dados atuais e coloca os do backup no lugar, exatamente
                como estavam. É o caminho para trocar de celular.
              </span>
            </label>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="radio"
                name="restore-mode"
                checked={mode === 'new-profiles'}
                onChange={() => setMode('new-profiles')}
                className="mt-1"
              />
              <span>
                <strong>Importar como perfil novo</strong> — mantém tudo que
                já existe e adiciona o conteúdo do backup como perfil(is)
                separado(s), sem misturar.
              </span>
            </label>
          </div>

          {mode === 'replace' && (
            <label className="mt-3 flex items-start gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={confirmReplace}
                onChange={(event) => setConfirmReplace(event.target.checked)}
                className="mt-1"
              />
              <span>
                Entendi: os dados atuais deste aparelho serão apagados e
                substituídos pelos do backup.
              </span>
            </label>
          )}

          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => setPending(null)}
              className="flex-1 rounded-2xl border px-4 py-3 font-semibold"
              style={{ borderColor: 'var(--gc-border)' }}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={busy || (mode === 'replace' && !confirmReplace)}
              onClick={() => void handleRestore()}
              className="flex-1 rounded-2xl bg-[#8b5cf6] px-4 py-3 font-bold text-white disabled:opacity-50"
            >
              {busy ? 'Restaurando…' : 'Restaurar agora'}
            </button>
          </div>
        </div>
      )}

      {message && (
        <p role="status" className="mt-3 flex items-start gap-2 text-sm font-medium text-[#65a30d] dark:text-[#a3e635]">
          <CheckCircle2 aria-hidden size={18} className="mt-0.5 shrink-0" />
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 flex items-start gap-2 text-sm font-medium text-[#fb7185]">
          <TriangleAlert aria-hidden size={18} className="mt-0.5 shrink-0" />
          {error}
        </p>
      )}
    </section>
  )
}

export function PrivacySection({
  profile,
  onErased,
}: {
  profile: Profile
  /** Chamado depois de apagar tudo, para o app voltar ao início. */
  onErased: () => void | Promise<void>
}) {
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmText, setConfirmText] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleDownloadMyData() {
    setError(null)
    try {
      await downloadBackup('all', profile.id)
      setMessage('Seus dados foram baixados no arquivo de backup .grana.')
    } catch {
      setError('Não foi possível baixar seus dados. Tente de novo.')
    }
  }

  async function handleErase() {
    setBusy(true)
    setError(null)
    try {
      await eraseAllData()
      await onErased()
    } catch {
      setError('Não foi possível apagar os dados. Tente de novo.')
      setBusy(false)
    }
  }

  return (
    <section className="gc-card p-5">
      <h3 className="flex items-center gap-2 font-bold">
        <ShieldCheck aria-hidden size={18} className="text-[#a3e635]" />
        Privacidade e LGPD
      </h3>
      <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
        Seus dados ficam neste aparelho. Sem login, sem anúncios e sem
        rastreamento.
      </p>

      <details className="mt-3">
        <summary className="cursor-pointer text-sm font-semibold text-[#8b5cf6]">
          Ler o aviso de privacidade completo
        </summary>
        <div className="mt-3 space-y-3 text-sm" style={{ color: 'var(--gc-muted)' }}>
          <p>
            <em>Aviso de privacidade do Grana Clara — 29 de dezembro de 2026.</em>
          </p>
          <p>
            <strong style={{ color: 'var(--gc-text)' }}>O que fica guardado, e onde.</strong>{' '}
            Perfis, contas, lançamentos, categorias, regras de
            categorização, histórico de importações, recorrências e metas
            ficam salvos <strong>neste aparelho/navegador</strong>{' '}
            (IndexedDB). Preferências simples (tema, perfil ativo, última
            conta usada) ficam no armazenamento local do navegador. Nada
            disso é enviado para servidor: o Grana Clara não tem login,
            conta, servidor próprio, anúncios, analytics, rastreamento nem
            cookies próprios — por isso também não há banner de cookies.
          </p>
          <p>
            <strong style={{ color: 'var(--gc-text)' }}>Extratos e arquivos.</strong>{' '}
            O arquivo de extrato ou fatura que você escolhe na aba Importar
            é lido <strong>só neste aparelho</strong> e não é enviado para
            lugar nenhum. Os dados só saem do aparelho quando{' '}
            <strong>você</strong> exporta ou compartilha algo: backup
            .grana, relatório em PDF/planilha. O backup não é
            criptografado nesta versão; guarde o arquivo em lugar seguro.
          </p>
          <p>
            <strong style={{ color: 'var(--gc-text)' }}>Perfil sem senha.</strong>{' '}
            O perfil local organiza os dados, não protege: quem tiver
            acesso ao aparelho desbloqueado pode abrir o app e trocar de
            perfil. A proteção é o bloqueio de tela do seu celular.
          </p>
          <p>
            <strong style={{ color: 'var(--gc-text)' }}>Hospedagem.</strong>{' '}
            O aplicativo é publicado no GitHub Pages, que pode registrar
            tecnicamente o endereço IP de quem visita a página, para fins
            de segurança da própria hospedagem. Isso é diferente dos dados
            do app, que nunca são enviados ao GitHub. Depois de instalado,
            o app funciona offline e nem essa visita acontece.
          </p>
          <p>
            <strong style={{ color: 'var(--gc-text)' }}>Seus direitos (LGPD).</strong>{' '}
            Como os dados ficam só com você, os direitos de acesso,
            correção, portabilidade e exclusão são exercidos direto aqui:
            baixar seus dados (backup completo), corrigir qualquer
            lançamento e apagar todos os dados do aparelho, nos botões
            abaixo. Este aviso explica o funcionamento do app em linguagem
            simples; ele não é uma garantia jurídica de conformidade.
          </p>
          <p>
            <strong style={{ color: 'var(--gc-text)' }}>Dúvidas e contato.</strong>{' '}
            Pelo canal público do projeto:{' '}
            <a
              href="https://github.com/nasc007/Grana-Clara/issues"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[#8b5cf6] underline"
            >
              github.com/nasc007/Grana-Clara/issues
            </a>
            . Não publique dados financeiros pessoais em mensagens públicas.
            Se um dia houver login ou sincronização, este aviso será
            atualizado <strong>antes</strong> de a função ser ativada.
          </p>
        </div>
      </details>

      <div className="mt-4 space-y-2">
        <button
          type="button"
          onClick={() => void handleDownloadMyData()}
          className="w-full rounded-2xl border px-4 py-3 font-semibold"
          style={{ borderColor: 'var(--gc-border)' }}
        >
          Baixar meus dados (backup completo)
        </button>
      </div>

      <div
        className="mt-5 rounded-2xl border p-4"
        style={{ borderColor: '#fb7185' }}
      >
        <p className="flex items-center gap-2 font-bold text-[#fb7185]">
          <Trash2 aria-hidden size={18} /> Apagar todos os dados
        </p>
        <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
          Apaga <strong>todos os perfis</strong> e tudo que eles contêm
          neste aparelho/navegador: contas, lançamentos, regras,
          importações, recorrências e metas. Não dá para desfazer — baixe
          um backup antes se quiser guardar. Arquivos de backup já
          baixados não são apagados.
        </p>
        <label className="mt-3 block">
          <span className="mb-1 block text-sm font-medium">
            Para confirmar, digite <strong>APAGAR</strong>
          </span>
          <input
            className="gc-input"
            value={confirmText}
            onChange={(event) => setConfirmText(event.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            placeholder="APAGAR"
          />
        </label>
        <button
          type="button"
          disabled={busy || confirmText.trim().toUpperCase() !== 'APAGAR'}
          onClick={() => void handleErase()}
          className="mt-3 w-full rounded-2xl bg-[#fb7185] px-4 py-3 font-bold text-[#0b1020] disabled:opacity-50"
        >
          {busy ? 'Apagando…' : 'Apagar tudo deste aparelho'}
        </button>
      </div>

      {message && (
        <p role="status" className="mt-3 text-sm font-medium text-[#65a30d] dark:text-[#a3e635]">
          {message}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-[#fb7185]">
          {error}
        </p>
      )}
    </section>
  )
}

const PLATFORM_STEPS: Record<InstallPlatform, string[]> = {
  android: [
    'Toque no menu ⋮ do navegador.',
    'Toque em “Instalar aplicativo” (ou “Adicionar à tela inicial”).',
    'Depois, abra o Grana Clara pelo ícone novo na tela inicial.',
  ],
  ios: [
    'Toque no botão Compartilhar do Safari.',
    'Toque em “Adicionar à Tela de Início”.',
    'Depois, abra o Grana Clara pelo ícone novo na tela inicial.',
  ],
  desktop: [
    'Clique no ícone de instalar na barra de endereço do navegador.',
    'Confirme a instalação.',
    'Depois, abra o Grana Clara pelo ícone criado no computador.',
  ],
  generic: [
    'Procure a opção “Instalar aplicativo” ou “Adicionar à tela inicial” no menu do navegador.',
    'Depois, abra o Grana Clara pelo ícone criado.',
  ],
}

export function GuideSection() {
  const [installAvailable, setInstallAvailable] = useState(canInstall())
  const [installed] = useState(isInstalledApp())
  const [platform] = useState<InstallPlatform>(() =>
    detectInstallPlatform(navigator.userAgent, navigator.maxTouchPoints),
  )

  useEffect(
    () => subscribeInstallPrompt(() => setInstallAvailable(canInstall())),
    [],
  )

  return (
    <section className="gc-card p-5">
      <h3 className="flex items-center gap-2 font-bold">
        <BookOpenCheck aria-hidden size={18} className="text-[#a3e635]" />
        Como começar
      </h3>
      <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
        <li>
          <strong>Crie suas contas</strong> aqui em Mais: conta corrente,
          poupança, cartão de crédito, dinheiro. Conta e cartão do mesmo
          banco podem ter o mesmo nome.
        </li>
        <li>
          <strong>Lance o dia a dia</strong> pelo botão <strong>+</strong>:
          receita, despesa ou transferência, em poucos toques. Compra
          parcelada e contas que se repetem também saem daí.
        </li>
        <li>
          <strong>Importe o extrato do banco</strong> na aba Importar
          (Ailos CSV/PDF, Nubank OFX, fatura de cartão). Pode importar o
          mesmo mês toda semana: o que já entrou é ignorado, nada duplica.
        </li>
        <li>
          <strong>Revise o que ficou pendente</strong> na fila “a revisar”
          da aba Importar: escolha a categoria uma vez e o app aprende
          para as próximas.
        </li>
        <li>
          <strong>Veja para onde o dinheiro foi</strong> na Início e em
          Relatórios, por categoria, conta e período.
        </li>
        <li>
          <strong>Faça backup de vez em quando</strong> (aqui em Mais,
          “Backup e restauração”) e guarde o arquivo .grana em lugar
          seguro. É ele que salva seus dados se trocar de celular.
        </li>
      </ol>

      <div
        className="mt-4 rounded-2xl p-4"
        style={{ background: 'var(--gc-surface-2)' }}
      >
        <p className="flex items-center gap-2 font-bold">
          <Smartphone aria-hidden size={18} className="text-[#8b5cf6]" />
          Instalar no celular
        </p>
        {installed ? (
          <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
            Você já está usando o Grana Clara pelo ícone instalado.
            Funciona até sem internet.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
              Instalado, o Grana Clara abre pelo ícone na tela inicial e
              funciona sem internet. Seus dados ficam neste aparelho —
              usando sempre pelo ícone, você não corre o risco de abrir em
              outro navegador e achar que perdeu os lançamentos.
            </p>
            <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
              {PLATFORM_STEPS[platform].map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            {installAvailable && (
              <button
                type="button"
                onClick={() => void promptInstall()}
                className="mt-3 w-full rounded-2xl bg-[#8b5cf6] px-4 py-3 font-bold text-white"
              >
                Instalar agora
              </button>
            )}
          </>
        )}
      </div>
    </section>
  )
}

/**
 * Aviso de primeiro uso: aparece uma única vez, só quando o app é aberto
 * numa aba do navegador (não instalado). Não bloqueia o uso.
 */
export function WelcomeInstall() {
  const [visible, setVisible] = useState(() =>
    shouldShowWelcome({
      installed: isInstalledApp(),
      dismissed: isWelcomeDismissed(),
    }),
  )
  const [installAvailable, setInstallAvailable] = useState(canInstall())
  const [justInstalled, setJustInstalled] = useState(false)
  const [platform] = useState<InstallPlatform>(() =>
    detectInstallPlatform(navigator.userAgent, navigator.maxTouchPoints),
  )

  useEffect(() => {
    const unsubscribe = subscribeInstallPrompt(() =>
      setInstallAvailable(canInstall()),
    )
    const onInstalled = () => setJustInstalled(true)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      unsubscribe()
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  if (!visible) return null

  function close() {
    dismissWelcome()
    setVisible(false)
  }

  async function handleInstall() {
    const accepted = await promptInstall()
    if (accepted) setJustInstalled(true)
  }

  return (
    <div
      className="fixed inset-0 z-30 flex items-end justify-center bg-black/60 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label="Bem-vindo ao Grana Clara"
    >
      <div className="gc-card max-h-[90dvh] w-full max-w-md overflow-y-auto p-6">
        <p className="text-4xl" aria-hidden>
          💚
        </p>
        <h2 className="mt-2 text-xl font-black">Bem-vindo ao Grana Clara</h2>
        {justInstalled ? (
          <>
            <p className="mt-3 flex items-start gap-2 font-semibold">
              <CheckCircle2 aria-hidden size={20} className="mt-0.5 shrink-0 text-[#a3e635]" />
              Aplicativo instalado!
            </p>
            <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
              Agora feche esta aba e abra o{' '}
              <strong>Grana Clara pelo ícone na tela inicial</strong> para
              começar a usar. É por lá que seus lançamentos vão ficar
              guardados.
            </p>
          </>
        ) : (
          <>
            <p className="mt-3 font-semibold">
              Instale o Grana Clara e abra pelo ícone na tela inicial para
              começar a usar.
            </p>
            <p className="mt-2 text-sm" style={{ color: 'var(--gc-muted)' }}>
              Suas contas e lançamentos ficam salvos{' '}
              <strong>neste aparelho</strong>, sem conta e sem servidor.
              Usando sempre pelo ícone, você não corre o risco de abrir em
              outro navegador e achar que perdeu seus dados. Depois de
              instalado, funciona até <strong>sem internet</strong>. O
              aviso completo está em <strong>Mais → Privacidade e LGPD</strong>.
            </p>
            <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
              {PLATFORM_STEPS[platform].map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          </>
        )}
        <div className="mt-5 space-y-2">
          {!justInstalled && installAvailable && (
            <button
              type="button"
              onClick={() => void handleInstall()}
              className="w-full rounded-2xl bg-[#a3e635] px-4 py-3.5 font-black text-[#0b1020]"
            >
              Instalar agora
            </button>
          )}
          <button
            type="button"
            onClick={close}
            className={
              justInstalled || !installAvailable
                ? 'w-full rounded-2xl bg-[#a3e635] px-4 py-3.5 font-black text-[#0b1020]'
                : 'w-full rounded-2xl border px-4 py-3 font-semibold'
            }
            style={
              justInstalled || !installAvailable
                ? undefined
                : { borderColor: 'var(--gc-border)' }
            }
          >
            {justInstalled ? 'Entendi' : 'Entendi, continuar no navegador'}
          </button>
        </div>
      </div>
    </div>
  )
}
