import {createServer} from 'node:http'
import {pathToFileURL} from 'node:url'
import worker from '../dist/server/index.js'
import {memoryStore} from './memory-store.mjs'

// Local development only. Every tab shares one disposable account.
export function preview() {
  const env = memoryStore()
  return createServer(async (req, res) => {
    const host = '127.0.0.1:' + req.socket.localPort
    const origin = 'http://' + host
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)) {
      res.writeHead(403).end()
      return
    }
    try {
      const url = new URL(origin + req.url)
      if (url.pathname === '/signout-with-chatgpt') {
        res.writeHead(302, {Location:'/demo'}).end()
        return
      }
      const headers = new Headers(req.headers)
      headers.set('oai-authenticated-user-id', 'local-preview')
      const init = {method:req.method, headers}
      if (req.method === 'PUT') Object.assign(init, {body:req, duplex:'half'})
      const result = await worker.fetch(new Request(url, init), env)
      res.writeHead(result.status, Object.fromEntries(result.headers))
      res.end(Buffer.from(await result.arrayBuffer()))
    } catch {
      res.writeHead(400).end('Invalid preview request')
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  preview().listen(4173, '127.0.0.1', () => {
    console.log('Open http://127.0.0.1:4173/workspace')
    console.log('One test account. All saves are in memory and disappear at shutdown.')
  })
}
