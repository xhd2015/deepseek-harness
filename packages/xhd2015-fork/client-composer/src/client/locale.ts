/** Locale namespace, key set, and dictionaries for composer draft mirroring. */

import { de } from './locales/de.ts'
import { en } from './locales/en.ts'
import { es } from './locales/es.ts'
import { fr } from './locales/fr.ts'
import { ja } from './locales/ja.ts'
import { pt } from './locales/pt.ts'
import { ru } from './locales/ru.ts'
import { zh } from './locales/zh.ts'

/** Dictionary namespace this plugin owns. */
export const NS = 'client-composer'

/** Every key this namespace defines. */
export type DraftKey = 'draft.persistenceFailed'

/** Every dictionary this plugin registers, with Chinese as the key-set source of truth. */
export const DICTIONARIES = { zh, en, ja, es, fr, de, ru, pt }
