// Sanelu tai sähköposti -> tarjouspyynnön kentät. Epävarmat kentät merkitään tarkistettaviksi.
import { parseRequestText } from '../_shared/requestParser.ts'
import { HttpError, handler, json, requirePerm, requireUser, str } from '../_shared/http.ts'

Deno.serve(
  handler(async (req, body) => {
    const { client } = await requireUser(req)
    await requirePerm(client, str(body.orgId, 64), 'office')
    const text = str(body.text, 6000)
    if (text.length < 5) throw new HttpError('Teksti on liian lyhyt', 400)
    const result = await parseRequestText(text)
    return json(result)
  }),
)
