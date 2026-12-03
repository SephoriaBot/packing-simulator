
import { createServer } from 'node:http'

const PORT = Number(process.env.PORT) || 3001

const leaks = []
let nextId = 1

const server = createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

  if (req.method === 'OPTIONS') {
    res.writeHead(204)
    return res.end()
  }

  if (req.url === '/api/leaks' && req.method === 'GET') {
    res.writeHead(200)
    return res.end(JSON.stringify(leaks))
  }

  if (req.url === '/api/leaks' && req.method === 'POST') {
    try {
      let body = ''

      for await (const chunk of req) {
        body += chunk
      }

      const data = JSON.parse(body)

      const leak = {
        id: nextId++,
        kind: data.kind,
        order_id: data.orderId,
        chute: Number(data.chute),
        detail: data.detail,
        at: new Date().toISOString(),
      }

      leaks.unshift(leak)

      res.writeHead(201)
      return res.end(JSON.stringify(leak))
    } catch {
      res.writeHead(400)
      return res.end(JSON.stringify({ error: 'Invalid request' }))
    }
  }

  res.writeHead(404)
  res.end(JSON.stringify({ error: 'Not found' }))
})

server.listen(PORT, () => {
  console.log(`Packing simulator server running on port ${PORT}`)
})
