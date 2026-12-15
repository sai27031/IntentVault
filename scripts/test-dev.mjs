import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {preview} from './dev.mjs'

test('a local workspace saves across requests and rejects cross-origin writes', async t => {
  const server = preview().listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const page = await fetch(origin + '/workspace')
  assert.match(await page.text(), /Welcome to IntentVault/)
  const url = origin + '/api/workspace'
  const workspace = {schema:2, activeId:'', projects:[], pending:[], tourStarted:true}
  const headers = {'Content-Type':'application/json', 'X-IntentVault':'workspace-v1',
    'X-IntentVault-Revision':'*', Origin:origin}
  const put = h => fetch(url, {method:'PUT', headers:h, body:JSON.stringify(workspace)})
  assert.equal((await put({...headers, Origin:'https://other.example'})).status, 403)
  assert.equal((await put(headers)).status, 200)
  assert.equal((await put(headers)).status, 412)
  assert.deepEqual(await (await fetch(url)).json(), workspace)
})
