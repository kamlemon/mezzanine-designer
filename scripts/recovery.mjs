// Bundle the tested client for same-origin recovery even when the previous
// release has replaced every hashed asset. Only embed local Vite outputs.
import { readFileSync, writeFileSync } from 'node:fs'
const read = path => readFileSync('dist/' + path, 'utf8')
let html = read('index.html')
const script = html.match(/<script [^>]+src="\.\/(assets\/[\w.-]+\.js)"[^>]*><\/script>/)
const style = html.match(/<link rel="stylesheet" [^>]*href="\.\/(assets\/[\w.-]+\.css)"[^>]*>/)
if (!script || !style) throw Error('Unexpected Vite output, check recovery bundle')
const css = read(style[1]).replace(/url\(\.\/([\w.-]+\.woff2)\)/g, (_, file) =>
  'url(data:font/woff2;base64,' + readFileSync('dist/assets/' + file).toString('base64') + ')')
const js = read(script[1]).replaceAll('</script', '<\\/script')
html = html.replace(style[0], () => '<style>' + css + '</style>')
  .replace(script[0], () => '<script type="module">' + js + '</script>')
writeFileSync('dist/recovery.html', html)
