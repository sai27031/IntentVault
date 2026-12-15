import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {explainCode} from '../src/explain.js'

const html=readFileSync(new URL('../src/app.html',import.meta.url),'utf8')
const source=html.match(/path:'orders\.py',text:'([^']+)'/)[1].replaceAll('\\n','\n')
function explain(question,code=source,notes=[]){
 const rows=code.split('\n'),defs=[]
 for(const [i,line] of rows.entries()){
  const header=line.match(/^def (\w+)\(/)
  if(header)defs.push({label:header[1],line:i+1,end:i+1})
  else if(defs.length)defs.at(-1).end=i+1
 }
 return explainCode({file:{path:'module.py'},facts:{rows,defs},question,notes})
}
const prompts=['Explain this file','What this code is doing','Why this code is used']
const results=prompts.map(q=>explain(q))
assert.equal(new Set(results.map(r=>r.text)).size,3)
for(const r of results){
 assert.match(r.text,/missing a colon/)
 assert.match(r.text,/def total\(items\):/)
 assert.deepEqual(r.refs.map(ref=>[ref.line,ref.end]),[[5,10],[2,3],[12,15]])
 assert.doesNotMatch(r.text,/Defines /)
}
assert.match(results[0].text,/final order total/)
assert.match(results[0].text,/10% discount/)
assert.match(results[1].text,/4,500 cents/)
assert.match(results[2].text,/without rewriting the addition/)
assert.match(explain('What happens if the cart is empty?').text,/returns 0/)
assert.match(explain('What if the total is 4999?').text,/4,999 cents unchanged/)
assert.match(explain('What does checkout([2000, 3000]) return?').text,/4,500 cents/)
assert.match(explain('What does checkout([3000, 2001]) return?').text,/4,500 cents/)
assert.match(explain('Why use // here?').text,/rounds the quotient down/)
assert.match(explain('Why 5000?').text,/doesn’t establish why/)
assert.match(explain('Why this code is used',source,[{title:'Rounding',why:'Use whole cents.'}]).text,/Use whole cents/)
assert.equal(explain('List the functions'),null)
assert.equal(explain('Explain line 4'),null)
const changed=source.replace('def total(items)','def total(items):').replaceAll('total(', 'addPrices(').replaceAll('apply_discount','adjust').replaceAll('checkout','invoice').replace('5000','8000').replace('* 90','* 75')
const next=explain(prompts[1],changed).text
assert.match(next,/invoice/)
assert.match(next,/8,000 cents/)
assert.match(next,/25% discount/)
assert.match(next,/6,000 cents/)
assert.doesNotMatch(next,/missing a colon|checkout|apply_discount|10% discount|4,500/)
assert.match(explain('What does invoice([4000, 4000]) return?',changed.replace('>=','>')).text,/8,000 cents unchanged/)
assert.doesNotMatch(explain(prompts[0],changed.replace('sum(items)','max(items)')).text,/adds up|final order total/)
const other='def multiply(a, b):\n    return a * b'
assert.match(explain(prompts[0],other).text,/product/)
assert.match(explain('What does multiply(7, 3) return?',other).text,/returns 21/)
assert.doesNotMatch(explain(prompts[2],other).text,/checkout|discount/)
console.log('PASS intent, source lines, syntax warning, examples, threshold changes and unrelated functions')
