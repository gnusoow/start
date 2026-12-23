import {readFileSync,writeFileSync} from 'node:fs';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const html=read('index.html')
  .replace('<link rel="stylesheet" href="./style.css">',`<style>\n${read('style.css')}\n</style>`)
  .replace('<script type="module" src="./app.js"></script>',
    `<script type="module">\n${read('engine.js')}\n${read('app.js').replace(/^import .*?;\s*/,'')}\n</script>`);
writeFileSync(new URL('preview.html',import.meta.url),html);
