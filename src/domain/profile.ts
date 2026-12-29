export type ThemePreference = 'light' | 'dark' | 'auto'

export interface Profile {
  id: string
  name: string
  /** Cor do avatar de iniciais (hex). */
  avatarColor: string
  currency: 'BRL'
  /** Dia em que começa o mês financeiro (1–28). */
  monthStartDay: number
  theme: ThemePreference
  createdAt: string
  updatedAt: string
}

export interface Category {
  id: string
  profileId: string
  name: string
  kind: 'expense' | 'income'
  color: string
  archived: boolean
  createdAt: string
}

export const AVATAR_COLORS = [
  '#A3E635',
  '#8B5CF6',
  '#FB7185',
  '#FBBF24',
  '#38BDF8',
  '#34D399',
] as const

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const first = parts[0][0] ?? ''
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : ''
  return (first + last).toUpperCase()
}

/** Categorias prontas entregues uma única vez, na criação do perfil. */
export const SEED_CATEGORIES: ReadonlyArray<{
  name: string
  kind: Category['kind']
  color: string
}> = [
  { name: 'Moradia', kind: 'expense', color: '#8B5CF6' },
  { name: 'Alimentação (mercado)', kind: 'expense', color: '#A3E635' },
  { name: 'Restaurantes e lanches', kind: 'expense', color: '#FB923C' },
  { name: 'Transporte e combustível', kind: 'expense', color: '#38BDF8' },
  { name: 'Carro', kind: 'expense', color: '#60A5FA' },
  { name: 'Saúde', kind: 'expense', color: '#34D399' },
  { name: 'Educação', kind: 'expense', color: '#F472B6' },
  { name: 'Lazer e assinaturas', kind: 'expense', color: '#C084FC' },
  { name: 'Compras e vestuário', kind: 'expense', color: '#FB7185' },
  { name: 'Contas da casa', kind: 'expense', color: '#FBBF24' },
  { name: 'Tarifas e juros bancários', kind: 'expense', color: '#94A3B8' },
  { name: 'Empréstimos e financiamentos', kind: 'expense', color: '#F87171' },
  { name: 'Previdência e investimentos', kind: 'expense', color: '#2DD4BF' },
  { name: 'Presentes e doações', kind: 'expense', color: '#E879F9' },
  { name: 'Outros', kind: 'expense', color: '#A8A29E' },
  { name: 'Salário', kind: 'income', color: '#A3E635' },
  { name: 'Renda extra', kind: 'income', color: '#4ADE80' },
  { name: 'Reembolsos', kind: 'income', color: '#38BDF8' },
  { name: 'Rendimentos', kind: 'income', color: '#2DD4BF' },
  { name: 'Outros', kind: 'income', color: '#A8A29E' },
]

/** Dinheiro é sempre guardado em centavos (inteiro). */
export function formatBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(cents / 100)
}
