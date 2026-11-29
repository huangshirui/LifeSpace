import {build} from "esbuild";
import {fileURLToPath} from "node:url";
const here=path=>fileURLToPath(new URL(path,import.meta.url));
await build({
  entryPoints:{browser:here("../../../sdk/crypto/browser.mjs"),"argon2-worker":here("../../../sdk/crypto/argon2-worker.mjs")},
  outdir:here("../public/crypto/"),outExtension:{".js":".mjs"},
  bundle:true,platform:"browser",format:"esm",target:"es2022",minify:true,
  legalComments:"linked",sourcemap:false,
});
