// Assembles dist/app.html from the app/ pieces (the same replacement the live deploy uses),
// and dist/console-module.js: the master console routes plus its page, ready to add to a Worker.
import fs from 'node:fs';
const r=f=>fs.readFileSync(new URL('../app/'+f,import.meta.url),'utf8');
const out=r('shell.html').split('@@CSS@@').join(r('style.css')).split('@@ENV@@').join(r('env.js')).split('@@MAIN@@').join(r('main.js'));
fs.mkdirSync(new URL('../dist/',import.meta.url),{recursive:true});
fs.writeFileSync(new URL('../dist/app.html',import.meta.url),out);
console.log('dist/app.html',out.length);
const mod=fs.readFileSync(new URL('../worker/console.js',import.meta.url),'utf8')+'\nconst MC_PAGE='+JSON.stringify(r('console.html'))+';\n';
fs.writeFileSync(new URL('../dist/console-module.js',import.meta.url),mod);
console.log('dist/console-module.js',mod.length);
