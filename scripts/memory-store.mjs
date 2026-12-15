// Stand-in for the storage binding during development and tests.
export function memoryStore() {
  const map=new Map()
  let version=0
  return {BUCKET:{
   async head(key){return map.get(key)},
   async get(key){return map.get(key)},
   async put(key,data,opts){
    const prior=map.get(key),match=opts.onlyIf.get('If-Match')
    if(match?prior?.httpEtag!==match:prior||opts.onlyIf.get('If-None-Match')!=='*')return null
    const value={body:data,uploaded:new Date(),size:data.byteLength,httpEtag:'"'+(++version)+'"'}
    map.set(key,value);return value
   }
  }}
}
