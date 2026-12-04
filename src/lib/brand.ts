// Marca da instalação. Lida em build a partir de NEXT_PUBLIC_BRAND: sem a variável (Deileads),
// nada muda. Com "velar" (projeto velar-crm), o app usa nome, símbolo e tema claro da Clínica Velar
// (tokens de ClinicaVelar/tokens.css: monocromático gelo, cinza e preto, Inter leve, cantos de 4px).
export type BrandId = 'default' | 'velar'

export interface Brand {
  id: BrandId
  name: string
  tagline: string
  /** Cor da barra do navegador e esquema de cores do sistema. */
  themeColor: string
  colorScheme: 'dark' | 'light'
}

const BRANDS: Record<BrandId, Brand> = {
  default: { id: 'default', name: 'Deileads', tagline: 'Get started with Deileads', themeColor: '#020617', colorScheme: 'dark' },
  velar: { id: 'velar', name: 'Clínica Velar', tagline: 'CRM da Clínica Velar', themeColor: '#F5F6F7', colorScheme: 'light' },
}

export const BRAND: Brand = BRANDS[process.env.NEXT_PUBLIC_BRAND === 'velar' ? 'velar' : 'default']
export const IS_VELAR = BRAND.id === 'velar'

/** Símbolo "CV" da Clínica Velar (ClinicaVelar/simbolo-velar.svg), viewBox 0 0 150 150. */
export const VELAR_SYMBOL_PATH =
  'M41.2 52.9C35.9 52.9 31.1 56.2 28.4 61C25.7 65.8 25.2 71.7 26.5 77.2C28.4 85.6 35.1 95.4 45.2 95.4L66.4 95.4L62.4 87.5L43 87.5C35.5 87.5 29.9 82.8 27.6 76.3C29.1 68.5 34.4 61 42 61L66.6 61L81.6 86.7C84.4 91.4 87.4 94.4 91.5 95.4C96 94.1 99.2 90.5 101.6 85.1L124.1 52.9L112.3 52.9L97.8 84.7C95.9 88.8 94.2 91.7 91.6 93.6C88.9 91.5 87.1 88.4 85.7 84L76.5 56.1C75.9 54.2 74.5 52.9 72.5 52.9Z'
