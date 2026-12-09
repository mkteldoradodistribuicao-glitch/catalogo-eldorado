// Gera o inventário real dos arquivos da pasta Imagens/ em cada publicação.
// Nenhuma chamada à rede ou dependência externa.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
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
// A data é a do commit que alterou o arquivo, nunca a data de deploy.
// Não solicita uma imagem por vez, nem baixa seus blobs históricos intencionalmente.
function git(args, timeout = 30000) {
  return execFileSync("git", args, { cwd: __dirname, encoding: "utf8", timeout, maxBuffer: 128 * 1024 * 1024, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }, stdio: ["ignore", "pipe", "pipe"] });
}
function obterDatas(arquivos) {
  const datas = Object.create(null);
  let completo = false;
  try {
    if (git(["rev-parse", "--is-shallow-repository"]).trim() === "true") {
      try {
        git(["fetch", "--unshallow", "--filter=blob:none", "--no-tags", "origin"], 90000);
      } catch (erro) {
        console.warn("Histórico completo não pôde ser recuperado; datas sem evidência ficarão desconhecidas.");
      }
    }
    completo = git(["rev-parse", "--is-shallow-repository"]).trim() === "false";
    const limites = new Set();
    if (!completo) {
      const shallow = path.resolve(__dirname, git(["rev-parse", "--git-path", "shallow"]).trim());
      if (fs.existsSync(shallow)) fs.readFileSync(shallow, "utf8").trim().split(/\s+/).forEach(h => limites.add(h));
    }
    const existentes = new Set(arquivos);
    const log = git(["-c", "core.quotepath=false", "log", "--first-parent", "--diff-merges=first-parent", "--no-renames", "--diff-filter=AMT", "--format=%x1e%H%x00%ct", "--name-only", "-z", "HEAD", "--", "Imagens/"], 90000);
    for (const registro of log.split("\x1e")) {
      const [hash, segundos, ...nomes] = registro.split("\0");
      const data = Number(segundos);
      if (!/^[a-f0-9]{40,64}$/.test(hash.trim()) || limites.has(hash.trim()) || !Number.isFinite(data) || data <= 0) continue;
      for (const bruto of nomes) {
        const nome = bruto.replace(/^\n+/, "");
        if (!nome.startsWith("Imagens/")) continue;
        const arquivo = nome.slice("Imagens/".length);
        if (existentes.has(arquivo) && !Object.hasOwn(datas, arquivo)) datas[arquivo] = data * 1000;
      }
    }
  } catch (erro) {
    console.warn("Não foi possível consultar o histórico Git das imagens:", erro.message);
    completo = false;
  }
  return { datas, completo };
}
const { datas, completo } = obterDatas(arquivos);
fs.writeFileSync(path.join(__dirname, "indice-imagens.json"), JSON.stringify({versao: 2, arquivos, datas, historicoCompleto: completo}) + "\n");
console.log(`Índice gerado: ${arquivos.length} arquivos; ${Object.keys(datas).length} com data conhecida; histórico completo: ${completo}.`);
