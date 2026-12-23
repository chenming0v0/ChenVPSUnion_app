export type SearchModuleId = 'ssh' | 'docker' | 'host' | 'note' | 'action'

export interface SearchModule {
  id: SearchModuleId
  label: string
  badge: string
  desc: string
  icon: string
  aliases: string[]
}

export interface ComboPreset {
  prefix: string
  modules: SearchModuleId[]
  label: string
  desc: string
  icon: string
}

export interface PrefixSuggestion extends ComboPreset {
  insertText: string
}

export interface PrefixToken {
  raw: string
  modules: SearchModuleId[]
  segments: string[]
  incomplete?: boolean
  trailingSep?: boolean
  unmatched?: boolean
}

export interface ParsedQuery {
  raw: string
  text: string
  terms: string[]
  modules: SearchModuleId[]
  prefixTokens: PrefixToken[]
  hasPrefix: boolean
  isTypingPrefix: boolean
  suggestions: PrefixSuggestion[]
}

export type SearchField = string | undefined | { text?: string; weight?: number }

export interface MatchTermResult {
  score: number
  indexes: number[]
}

export interface MatchFieldsResult {
  score: number
  parsed: ParsedQuery
}

export const MODULES: SearchModule[]
export const MODULE_BY_ID: Map<SearchModuleId, SearchModule>
export const COMBO_PRESETS: ComboPreset[]

export function parseQuery(rawQuery: string): ParsedQuery
export function matchSingleTerm(text: string | undefined, term: string): MatchTermResult | null
export function matchFields(
  rawQuery: string | ParsedQuery,
  fields: SearchField[],
): MatchFieldsResult | null
export function matches(rawQuery: string, ...fields: (string | undefined)[]): boolean
export function highlightHtml(text: string | undefined, rawQuery: string | ParsedQuery): string
export function applyPrefixSuggestion(rawInput: string, insertText: string): string

declare const SP_SEARCH: {
  MODULES: typeof MODULES
  MODULE_BY_ID: typeof MODULE_BY_ID
  COMBO_PRESETS: typeof COMBO_PRESETS
  parseQuery: typeof parseQuery
  matchSingleTerm: typeof matchSingleTerm
  matchFields: typeof matchFields
  matches: typeof matches
  highlightHtml: typeof highlightHtml
  applyPrefixSuggestion: typeof applyPrefixSuggestion
}

export default SP_SEARCH
