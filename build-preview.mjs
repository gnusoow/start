import fs from 'node:fs';
const args=process.argv.slice(2), without=args.includes('--without-data');
const outIndex=args.indexOf('--output'), output=outIndex>=0?args[outIndex+1]:'preview.html';
if(!output)throw Error('Missing output path');
const read=p=>fs.readFileSync(p,'utf8');
let html=read('index.html'), css=read('network.css');
const engine=read('network-engine.js').replace(/^export /gm,'');
const land=read('land.js').replace(/^export /gm,'');
const economics=read('network-economics.js').replace(/^export /gm,'');
const flowView=read('network-flow-view.js').replace(/^export /gm,'');
const congestion=read('network-congestion.js').replace(/^export /gm,'');
const app=read('network-app.js').replace(/^import .*;\r?\n/gm,'');
let data='';
if(!without&&fs.existsSync('grid-model.json')){
  const json=JSON.stringify(JSON.parse(read('grid-model.json'))).replace(/</g,'\\u003c');
  data='globalThis.GRID_MODEL='+json+';\n';
}
html=html.replace('<link rel="stylesheet" href="./network.css">','<style>'+css+'</style>');
html=html.replace('<script type="module" src="./network-app.js"></script>',
  '<script type="module">'+data+land+'\n'+economics+'\n'+engine+'\n'+flowView+'\n'+congestion+'\n'+app+'\n</script>');
fs.writeFileSync(output,html,'utf8');
console.log('Built '+output+(data?' with local model':' without model data'));
