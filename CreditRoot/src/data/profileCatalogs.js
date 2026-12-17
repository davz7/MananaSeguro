// TODO: estos datos pueden venir del backend
export function getBirthYears() {
  return Array.from({ length: 100 }, (_, i) => String(new Date().getFullYear() - i))
}

export const BIRTH_DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1))

export const PROFILE_GOALS = [5, 10, 15, 20].map((years) => ({
  id: String(years),
  labelKey: 'metaEstablecida.anios_other',
  count: years,
}))

export const PROFILE_SEGMENT_FIELDS = [
  { id: 'ocupacion', labelKey: 'perfilMeta.ocupacion', options: [] },
  { id: 'estudios', labelKey: 'perfilMeta.estudios', options: [] },
  { id: 'ingreso', labelKey: 'perfilMeta.ingreso', options: [] },
  { id: 'genero', labelKey: 'perfilMeta.genero', options: [] },
  { id: 'estadoCivil', labelKey: 'perfilMeta.estadoCivil', options: [] },
  { id: 'residencia', labelKey: 'perfilMeta.residencia', options: [] },
]

export const PROFILE_BANKS = [
  { id: 'BBVA', labelKey: 'perfilInfo.bancos.bbva' },
  { id: 'Santander', labelKey: 'perfilInfo.bancos.santander' },
  { id: 'Banorte', labelKey: 'perfilInfo.bancos.banorte' },
  { id: 'Citibanamex', labelKey: 'perfilInfo.bancos.citibanamex' },
  { id: 'HSBC', labelKey: 'perfilInfo.bancos.hsbc' },
  { id: 'Scotiabank', labelKey: 'perfilInfo.bancos.scotiabank' },
]

export const PROFILE_RELATIONSHIPS = [
  { id: 'mother', labelKey: 'dataAccount.relations.mother' },
  { id: 'father', labelKey: 'dataAccount.relations.father' },
  { id: 'spouse', labelKey: 'dataAccount.relations.spouse' },
  { id: 'child', labelKey: 'dataAccount.relations.child' },
  { id: 'sibling', labelKey: 'dataAccount.relations.sibling' },
  { id: 'other', labelKey: 'dataAccount.relations.other' },
]
