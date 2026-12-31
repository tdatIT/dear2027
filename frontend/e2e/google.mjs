// A stand-in for Google's sign-in, for the e2e tests: node e2e/google.mjs [port]
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { createServer } from 'node:http'

const port = Number(process.argv[2] ?? 8790)
const issuer = `http://localhost:${port}`
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const people = { nam: 'Nam Google', hoa: 'Hoa Google', lan: 'Lan Google' }
const run = Date.now() // new people every time, so that an old database does not know them
const codes = new Map()
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url')

createServer(async (req, res) => {
  const url = new URL(req.url, issuer)
  const json = (body, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
  switch (url.pathname) {
    case '/.well-known/openid-configuration':
      return json({
        issuer, authorization_endpoint: `${issuer}/auth`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/keys`,
        response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
      })
    case '/keys':
      return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'test', alg: 'RS256', use: 'sig' }] })
    case '/auth': {
      const q = url.searchParams
      const back = (extra) => `${q.get('redirect_uri')}?${new URLSearchParams({ state: q.get('state'), ...extra })}`
      const links = Object.entries(people).map(([sub, name]) => {
        const code = randomUUID()
        codes.set(code, { sub: `${sub}-${run}`, name, nonce: q.get('nonce'), aud: q.get('client_id'), challenge: q.get('code_challenge') })
        return `<p><a href="${back({ code })}">${name}</a></p>`
      })
      return res.writeHead(200, { 'Content-Type': 'text/html' }).end(`${links.join('')}<p><a href="${back({ error: 'access_denied' })}">Cancel</a></p>`)
    }
    case '/token': {
      let body = ''
      for await (const chunk of req) body += chunk
      const form = new URLSearchParams(body)
      const who = codes.get(form.get('code'))
      codes.delete(form.get('code'))
      if (!who || createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url') !== who.challenge) return json({ error: 'invalid_grant' }, 400)
      const now = Math.floor(Date.now() / 1000)
      const token = `${b64({ alg: 'RS256', kid: 'test' })}.${b64({ iss: issuer, sub: who.sub, aud: who.aud, nonce: who.nonce, name: who.name, iat: now, exp: now + 600 })}`
      return json({ access_token: 'unused', token_type: 'Bearer', id_token: `${token}.${sign('RSA-SHA256', Buffer.from(token), privateKey).toString('base64url')}` })
    }
    default:
      return json({}, 404)
  }
}).listen(port)
