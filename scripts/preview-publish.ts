import { fileURLToPath } from 'node:url'
import { publishPreview } from './preview-artifacts.js'

const args = process.argv.slice(2)
if (args.length !== 2 || args[0] !== '--static-dir' || !args[1])
  throw new Error('Usage: npm run preview:publish -- --static-dir <absolute served web/dist>')
await publishPreview(fileURLToPath(new URL('../web/preview-dist', import.meta.url)), args[1])
console.log(`Published only the preview subdirectory beneath ${args[1]}`)
