// Gera o inventário real dos arquivos da pasta Imagens/ em cada publicação.
// Nenhuma chamada à rede ou dependência externa.
const fs = require("node:fs");
const path = require("node:path");
const raiz = path.join(__dirname, "Imagens");
const extensoes = /\.(?:jpe?g|png|webp|gif|svg|avif|bmp|ico|tiff?)$/i;
function listar(pasta) {
  return fs.readdirSync(pasta, { withFileTypes: true }).flatMap(entrada => {
    const absoluto = path.join(pasta, entrada.name);
    if (entrada.isDirectory()) return listar(absoluto);
    if (!entrada.isFile() || !extensoes.test(entrada.name) || fs.statSync(absoluto).size === 0) return [];
    return [path.relative(raiz, absoluto).split(path.sep).join("/")];
  });
}
if (!fs.existsSync(raiz) || !fs.statSync(raiz).isDirectory()) throw new Error("Pasta Imagens/ não encontrada na raiz do projeto.");
const arquivos = listar(raiz).sort();
fs.writeFileSync(path.join(__dirname, "indice-imagens.json"), JSON.stringify({versao: 1, arquivos}) + "\n");
console.log(`Índice de imagens gerado: ${arquivos.length} arquivos.`);
