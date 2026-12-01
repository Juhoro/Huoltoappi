import { describe, expect, it } from 'vitest'
import { activeModules, computePerms } from './perms'

const both = { quotes: true, service: true }

describe('käyttöoikeudet', () => {
  it('yhdistää roolit ja ostetut moduulit', () => {
    expect(computePerms(['sales'], both)).toMatchObject({ quote: true, dispatch: false, field: false, office: true })
    expect(computePerms(['installer', 'sales'], both)).toMatchObject({ quote: true, dispatch: false, field: true })
    expect(computePerms(['dispatcher', 'installer'], both)).toMatchObject({ quote: false, dispatch: true, field: true })
    expect(computePerms(['admin'], both)).toMatchObject({ admin: true, quote: true, dispatch: true, field: false })
  })

  it('rooli ei anna pääsyä moduuliin, jota ei ole ostettu', () => {
    const onlyQuotes = { quotes: true, service: false }
    expect(computePerms(['admin', 'installer'], onlyQuotes)).toMatchObject({ quote: true, dispatch: false, field: false, office: true })
    expect(computePerms(['installer'], onlyQuotes)).toMatchObject({ field: false, office: false })
  })

  it('huomioi lisenssin voimassaolon', () => {
    const ents = [
      { module: 'quotes', valid_from: '2026-01-01', valid_until: '2026-06-30' },
      { module: 'service', valid_from: '2026-01-01', valid_until: null },
    ]
    expect(activeModules(ents, '2026-03-01')).toEqual({ quotes: true, service: true })
    expect(activeModules(ents, '2026-07-01')).toEqual({ quotes: false, service: true })
    expect(activeModules(ents, '2025-12-31')).toEqual({ quotes: false, service: false })
  })
})
