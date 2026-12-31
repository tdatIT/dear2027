// A stand-in for Resend, for the e2e tests: node e2e/resend.mjs [port]. GET /emails returns everything "sent".
import { createServer } from 'node:http'

const sent = []
createServer(async (req, res) => {
  const json = (body, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
  if (req.url !== '/emails') return json({ name: 'not_found' }, 404)
  if (req.method === 'GET') return json(sent)
  let body = ''
  for await (const chunk of req) body += chunk
  sent.push(JSON.parse(body))
  json({ id: String(sent.length) })
}).listen(Number(process.argv[2] ?? 8791))
