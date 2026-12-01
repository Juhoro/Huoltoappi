// Kevyt SMTP-asiakas Deno.connect-yhteydellä: SSL/TLS (465), STARTTLS (587/25) ja AUTH PLAIN/LOGIN.
// Lähettää valmiiksi muodostetun MIME-viestin (mail.ts buildMime), jolloin rakenne on testattu.

export type SmtpOptions = {
  host: string
  port: number
  secure: boolean // true = TLS heti (465), false = STARTTLS jos palvelin tarjoaa
  username?: string | null
  password?: string | null
  timeoutMs?: number
}

const enc = new TextEncoder()
const dec = new TextDecoder()

class SmtpConn {
  private buf = ''
  constructor(
    private conn: Deno.Conn | Deno.TlsConn,
    private timeoutMs: number,
  ) {}

  async upgrade(host: string) {
    this.conn = await Deno.startTls(this.conn as Deno.TcpConn, { hostname: host })
    this.buf = ''
  }

  private async readMore() {
    const chunk = new Uint8Array(8192)
    const timer = setTimeout(() => this.conn.close(), this.timeoutMs)
    try {
      const n = await this.conn.read(chunk)
      if (n === null) throw new Error('connection closed by server')
      this.buf += dec.decode(chunk.subarray(0, n))
    } finally {
      clearTimeout(timer)
    }
  }

  /** Lukee monirivisen vastauksen ("250-..." ... "250 ..."). */
  async reply(): Promise<{ code: number; text: string }> {
    const lines: string[] = []
    for (;;) {
      let i: number
      while ((i = this.buf.indexOf('\r\n')) < 0) await this.readMore()
      const line = this.buf.slice(0, i)
      this.buf = this.buf.slice(i + 2)
      lines.push(line)
      if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) return { code: Number(line.slice(0, 3)), text: lines.join('\n') }
    }
  }

  async write(s: string) {
    const data = enc.encode(s)
    let off = 0
    while (off < data.length) off += await this.conn.write(data.subarray(off))
  }

  async cmd(line: string, expect: number[]) {
    await this.write(`${line}\r\n`)
    const r = await this.reply()
    if (!expect.includes(r.code)) throw new Error(`${r.code} ${r.text.replace(/^\d{3}[ -]/gm, '')}`.slice(0, 300))
    return r
  }

  close() {
    try {
      this.conn.close()
    } catch {
      /* jo suljettu */
    }
  }
}

const b64 = (s: string) => btoa(String.fromCharCode(...enc.encode(s)))

/** Lähettää viestin. Heittää virheen SMTP-vastauskoodeineen, jotta luokittelu (classifyError) toimii. */
export async function smtpSend(o: SmtpOptions, envelope: { from: string; to: string[] }, mime: string): Promise<string> {
  const timeout = o.timeoutMs ?? 20_000
  const connect = o.secure ? Deno.connectTls({ hostname: o.host, port: o.port }) : Deno.connect({ hostname: o.host, port: o.port })
  const raw = await Promise.race([connect, new Promise<never>((_, rej) => setTimeout(() => rej(new Error('ETIMEDOUT connection timeout')), timeout))])
  const c = new SmtpConn(raw, timeout)
  try {
    const greet = await c.reply()
    if (greet.code !== 220) throw new Error(`${greet.code} ${greet.text}`)
    const helo = 'huoltoputki.local'
    let ehlo = await c.cmd(`EHLO ${helo}`, [250])
    if (!o.secure && /STARTTLS/i.test(ehlo.text)) {
      await c.cmd('STARTTLS', [220])
      await c.upgrade(o.host)
      ehlo = await c.cmd(`EHLO ${helo}`, [250])
    }
    if (o.username) {
      if (/AUTH[ =][^\n]*PLAIN/i.test(ehlo.text)) {
        await c.cmd(`AUTH PLAIN ${b64(`\u0000${o.username}\u0000${o.password ?? ''}`)}`, [235])
      } else if (/AUTH[ =][^\n]*LOGIN/i.test(ehlo.text)) {
        await c.cmd('AUTH LOGIN', [334])
        await c.cmd(b64(o.username), [334])
        await c.cmd(b64(o.password ?? ''), [235])
      } else if (/AUTH/i.test(ehlo.text) || o.password) {
        throw new Error('535 authentication method not supported by server')
      }
    }
    await c.cmd(`MAIL FROM:<${envelope.from}>`, [250])
    for (const rcpt of envelope.to) await c.cmd(`RCPT TO:<${rcpt}>`, [250, 251])
    await c.cmd('DATA', [354])
    // Pisteen tuplaus rivien alussa (RFC 5321 4.5.2)
    const body = mime.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..')
    await c.write(body.endsWith('\r\n') ? body : `${body}\r\n`)
    const done = await c.cmd('.', [250])
    await c.cmd('QUIT', [221]).catch(() => undefined)
    return done.text.replace(/^250[ -]/, '').slice(0, 200)
  } finally {
    c.close()
  }
}
