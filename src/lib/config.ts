// Asennuskohtaiset asetukset ympäristömuuttujista (ei kovakoodattuja nimiä tai osoitteita).
// Sama koodi toimii yhteisenä verkkosovelluksena (shared) ja asiakkaan omana kopiona (single).

export type DeploymentMode = 'shared' | 'single'

export const APP_NAME: string = import.meta.env.VITE_APP_NAME || 'Huoltoputki'
export const APP_TAGLINE: string = import.meta.env.VITE_APP_TAGLINE || 'Tarjouslaskenta ja huoltotöiden ohjaus'
/** shared = monta yritystä ja ohjelman ylläpito; single = yhden yrityksen oma asennus. */
export const DEPLOYMENT_MODE: DeploymentMode = import.meta.env.VITE_DEPLOYMENT_MODE === 'single' ? 'single' : 'shared'
export const IS_SINGLE = DEPLOYMENT_MODE === 'single'
