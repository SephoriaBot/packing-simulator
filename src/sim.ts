
export const NON_AFE_DEPTS = [
  'SMART_PACK',
  'PACK_SINGLES',
  'PACK_BATCH',
  'PROBLEM_SOLVE',
  'OTHER',
] as const

export const DEPT_NAME: Record<string, string> = {
  AFE: 'AFE',
  SMART_PACK: 'Smart Pack',
  PACK_SINGLES: 'Pack Singles',
  PACK_BATCH: 'Pack Batch',
  PROBLEM_SOLVE: 'Problem Solve',
  OTHER: 'Other department',
}

export const WALLS = 14
export const PACKERS = 8
export const CHUTES = 20
export const TOTE_SLOTS = 3
