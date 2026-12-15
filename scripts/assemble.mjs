import {readFileSync,writeFileSync} from 'node:fs'
const read=name=>readFileSync(name,'utf8')
let page=read('src/app.html')
for(const [marker,path] of [['/*CLOUD_APP*/','src/cloud.js'],['/*CLOUD_CSS*/','src/cloud.css'],['<!--CLOUD_DIALOG-->','src/cloud.html'],
 ['/*GUIDE_CSS*/','src/guide.css'],['<!--GUIDE_DIALOG-->','src/guide.html'],['/*GUIDE_APP*/','src/guide.js']]){
 if(!page.includes(marker))throw Error('Missing '+marker)
 page=page.replace(marker,()=>read(path))
}
page=page.replace('/*EXPLANATIONS*/',()=>read('src/explain.js').replace('export {explainCode}',''))
const home=read('src/home.html')
 .replaceAll('%%LOGO%%',page.match(/class=brand[^>]*>(<svg.*?<\/svg>)/)[1])
 .replace('%%GITICON%%',page.match(/id=gitOpen>(<svg.*?<\/svg>)/)[1].replaceAll('"16"','"20"'))
writeFileSync('worker/index.js',read('src/server.js')+'\nconst HOME='+JSON.stringify(home)+';'+'\nconst PAGE='+JSON.stringify(page)+';\n')
