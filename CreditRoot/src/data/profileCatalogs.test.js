import { describe, expect, it } from 'vitest'
import es from '../i18n/es.json'
import en from '../i18n/en.json'
import {
  BIRTH_DAYS,
  PROFILE_BANKS,
  PROFILE_GOALS,
  PROFILE_RELATIONSHIPS,
  PROFILE_SEGMENT_FIELDS,
  getBirthYears,
} from './profileCatalogs'

const catalogs = [
  getBirthYears(),
  BIRTH_DAYS,
  PROFILE_GOALS,
  PROFILE_SEGMENT_FIELDS,
  PROFILE_BANKS,
  PROFILE_RELATIONSHIPS,
]

function getTranslation(locale, key) {
  return key.split('.').reduce((value, part) => value?.[part], locale)
}

describe('profile catalogs', () => {
  it('have unique IDs and valid labels in both locales', () => {
    for (const catalog of catalogs) {
      const ids = catalog.map((item) => (typeof item === 'object' ? item.id : item))
      expect(new Set(ids).size).toBe(ids.length)

      for (const item of catalog) {
        if (typeof item !== 'object') continue

        expect(item.labelKey).toBeTruthy()
        expect(getTranslation(es, item.labelKey), `es: ${item.labelKey}`).toBeTruthy()
        expect(getTranslation(en, item.labelKey), `en: ${item.labelKey}`).toBeTruthy()
      }
    }
  })
})
