// Revisões individuais: somente imagens alteradas recebem uma nova URL.
const REVISOES_IMAGENS = Object.freeze({
  "2015.jpg": "58a9691dea98d0af",
  "88438.jpg": "dc5bdc158e4b3d33",
  "94355.jpg": "4ec56030443e2c32"
});

function caminhoImagemProduto(nome) {
  const arquivo = String(nome || "").trim();
  if (!arquivo) return "";
  const revisao = Object.prototype.hasOwnProperty.call(REVISOES_IMAGENS, arquivo)
    ? REVISOES_IMAGENS[arquivo] : "";
  return `Imagens/${arquivo}${revisao ? "?v=" + revisao : ""}`;
}

let perfilAtual = "nenhum";

const ACESSO_ADMIN = {
  usuario: "admin",
  senha: "eldorado2026"
};

const CHAVE_SESSAO_ACESSO = "catalogoEldoradoPerfil";

let indiceImagens = null;
let carregamentoIndiceImagens = null;
let datasImagens = new Map();
let datasPublicadas = new Map();
let datasLocais = new Map();
let imagensLocaisDivergentes = new Set();
let tamanhosPublicados = new Map();
let origemDatasImagem = "EXIF";
let pastaImagensLocal = null;
let leituraLocalAtiva = null;
let ultimaLeituraLocal = 0;
let epocaLeituraLocal = 0;
const DB_DATAS_IMAGENS = "eldorado-pasta-imagens-v1";
const FORMATADOR_EXIF = new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", dateStyle: "short", timeStyle: "short" });

function bancoPastaImagens(modo, valor) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_DATAS_IMAGENS, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("config");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction("config", modo === "ler" ? "readonly" : "readwrite");
      const store = tx.objectStore("config");
      const op = modo === "ler" ? store.get("pasta") : modo === "remover" ? store.delete("pasta") : store.put(valor,"pasta");
      tx.oncomplete = () => { db.close(); resolve(op.result); };
      tx.onerror = () => { db.close(); reject(tx.error); };
      tx.onabort = () => { db.close(); reject(tx.error); };
    };
  });
}
function avisoDatasImagem(texto) {
  const status = document.getElementById("statusIndiceImagens");
  status.textContent = texto;
  status.hidden = !texto;
}
function atualizarVisaoDatasImagem() {
  atualizarOrdenacoesImagem();
  if (usuarioEhAdministrador() && produtos.length) aplicarFiltros();
}
function usarDatasPublicadas() {
  datasLocais = new Map();
  imagensLocaisDivergentes = new Set();
  datasImagens = new Map(datasPublicadas);
  origemDatasImagem = "EXIF";
  avisoDatasImagem(datasImagens.size ? `Datas EXIF disponíveis: ${datasImagens.size.toLocaleString("pt-BR")} de ${indiceImagens?.size.toLocaleString("pt-BR") || "0"}. Vincule a pasta Imagens para consultar datas de modificação locais.` : "Sem datas EXIF identificadas. Vincule a pasta Imagens para ordenar pelas datas de modificação do computador.");
  atualizarVisaoDatasImagem();
}
function atualizarBotoesPasta() {
  const vincular = document.getElementById("btnVincularPastaImagens");
  const desconectar = document.getElementById("btnDesvincularPastaImagens");
  vincular.textContent = pastaImagensLocal ? "Autorizar / atualizar pasta" : "Vincular pasta de imagens";
  desconectar.hidden = !pastaImagensLocal;
  vincular.disabled = !(indiceImagens instanceof Set) || typeof window.showDirectoryPicker !== "function";
  if(typeof window.showDirectoryPicker !== "function") vincular.title = "Use Chrome ou Edge no computador, em HTTPS.";
}
async function lerPastaImagensLocal() {
  if (!usuarioEhAdministrador() || !pastaImagensLocal || !(indiceImagens instanceof Set)) return;
  if (leituraLocalAtiva) return leituraLocalAtiva;
  const pasta = pastaImagensLocal, epoca = epocaLeituraLocal;
  leituraLocalAtiva = (async () => {
    try {
      if(await pasta.queryPermission({mode:"read"}) !== "granted") {
        usarDatasPublicadas();
        avisoDatasImagem("Autorize novamente a pasta para retomar a leitura automática. Enquanto isso, apenas as datas EXIF publicadas estão disponíveis.");
        return;
      }
      avisoDatasImagem("Lendo datas da pasta local…");
      const mapa = new Map();
      const divergentes = new Set();
      // Apenas arquivos publicados, sem baixar imagens pela internet.
      async function percorrer(dir, prefixo="") {
        let lote=[];
        for await(const [nome, handle] of dir.entries()) {
          if(epoca!==epocaLeituraLocal || !usuarioEhAdministrador()) return;
          const relativo=prefixo+nome;
          if(handle.kind==="directory") { await percorrer(handle,relativo+"/"); continue; }
          if(!indiceImagens.has(relativo))continue;
          lote.push((async()=>{try{const arq=await handle.getFile(); const data=arq.lastModified;
            // Tamanho diferente indica que a versão local ainda pode não estar publicada.
            if (tamanhosPublicados.has(relativo) && tamanhosPublicados.get(relativo)!==arq.size) { divergentes.add(relativo); return; }
            if(arq.size>0 && Number.isFinite(data) && data>0) mapa.set(relativo,data);
          }catch{}})());
          if(lote.length>=32){await Promise.all(lote); lote=[];}
        }
        await Promise.all(lote);
      }
      await percorrer(pasta);
      if(epoca!==epocaLeituraLocal || !usuarioEhAdministrador())return;
      ultimaLeituraLocal=Date.now();
      datasLocais=mapa;
      imagensLocaisDivergentes=divergentes;
      datasImagens=new Map([...datasPublicadas, ...mapa]);
      origemDatasImagem="local";
      avisoDatasImagem(`Datas locais: ${mapa.size.toLocaleString("pt-BR")} • Datas EXIF complementares: ${datasImagens.size-mapa.size} • Sem data: ${indiceImagens.size-datasImagens.size}${divergentes.size ? " • Arquivos locais com tamanho diferente: "+divergentes.size : ""}. ${mapa.size ? "Leitura automática ativa." : "Confira se vinculou a pasta Imagens original."}`);
      atualizarVisaoDatasImagem();
    } catch(erro) {
      if(epoca!==epocaLeituraLocal || !usuarioEhAdministrador())return;
      usarDatasPublicadas(); avisoDatasImagem("Não foi possível acessar a pasta local. Autorize novamente.");
      console.warn("Leitura da pasta local",erro);
    } finally { leituraLocalAtiva=null; atualizarBotoesPasta(); }
  })();
  return leituraLocalAtiva;
}
async function restaurarPastaImagens() {
  if (!usuarioEhAdministrador() || typeof window.showDirectoryPicker !== "function") return;
  try { pastaImagensLocal = await bancoPastaImagens("ler") || null; } catch { pastaImagensLocal = null; }
  atualizarBotoesPasta();
  if(pastaImagensLocal && usuarioEhAdministrador()) await lerPastaImagensLocal();
}
async function vincularPastaImagens() {
  if(!usuarioEhAdministrador() || leituraLocalAtiva || !(indiceImagens instanceof Set))return;
  try {
    let pasta=pastaImagensLocal;
    if(pasta && await pasta.queryPermission({mode:"read"})!=="granted") {
      if(await pasta.requestPermission({mode:"read"})!=="granted")return;
    } else if(!pasta) {
      pasta=await window.showDirectoryPicker({id:"eldorado-imagens",mode:"read",startIn:"documents"});
      if(pasta.name.toLowerCase()!=="imagens") { avisoDatasImagem("Selecione diretamente a pasta Imagens do repositório."); return; }
    }
    if(!usuarioEhAdministrador())return;
    pastaImagensLocal=pasta;
    try { await bancoPastaImagens("salvar",pasta); } catch { console.warn("Não foi possível lembrar a pasta entre sessões."); }
    atualizarBotoesPasta(); await lerPastaImagensLocal();
  } catch(erro) { if(erro.name!=="AbortError")avisoDatasImagem("Não foi possível vincular a pasta. Utilize Chrome ou Edge e conceda acesso de leitura."); }
}
async function desvincularPastaImagens() {
  if(!usuarioEhAdministrador())return;
  epocaLeituraLocal++; pastaImagensLocal=null; ultimaLeituraLocal=0;
  try { await bancoPastaImagens("remover"); } catch {}
  atualizarBotoesPasta(); usarDatasPublicadas();
}
function verificarPastaAoRetornar() {
  if(!document.hidden && usuarioEhAdministrador() && pastaImagensLocal && Date.now()-ultimaLeituraLocal>30000) lerPastaImagensLocal();
}

const ORDENACOES_IMAGEM = [
  ["imagem-antiga", "Imagens mais antigas"],
  ["imagem-recente", "Imagens mais recentes"]
];
const formatadorDataImagem = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
function dataImagemProduto(produto) {
  if (!produtoTemImagemSalva(produto)) return null;
  return datasImagens.get(String(produto.imagem || "").trim()) ?? null;
}
function atualizarOrdenacoesImagem() {
  const select = document.getElementById("ordenacao");
  const selecionada = select.value;
  for (const [valor, rotulo] of ORDENACOES_IMAGEM) {
    const existente = Array.from(select.options).find(opcao => opcao.value === valor);
    if (!usuarioEhAdministrador()) { existente?.remove(); continue; }
    const opcao = existente || new Option(rotulo, valor);
    opcao.disabled = !(indiceImagens instanceof Set) || datasImagens.size === 0;
    if (!existente) select.add(opcao);
  }
  if (ORDENACOES_IMAGEM.some(([valor]) => valor === selecionada) && (!usuarioEhAdministrador() || datasImagens.size === 0)) {
    select.value = modoAtual === "novidades" ? "codigo-decrescente" : "maior-estoque";
  }
}
function compararDataImagem(a, b, tipo) {
  const da = dataImagemProduto(a), db = dataImagemProduto(b);
  // Imagens sem data conhecida sempre ficam depois das datadas, em ambos os sentidos.
  if (da === null && db !== null) return 1;
  if (db === null && da !== null) return -1;
  if (da !== null && db !== null && da !== db) return tipo === "imagem-antiga" ? da - db : db - da;
  if (produtoTemImagemSalva(a) !== produtoTemImagemSalva(b)) return produtoTemImagemSalva(a) ? -1 : 1;
  return compararCodigo(a, b);
}
function rotuloDataImagem(produto) {
  if (!(indiceImagens instanceof Set)) return "";
  const arquivo = String(produto.imagem || "").trim();
  if (!arquivo) return '<div class="info info-administrativa data-imagem-admin pendencia-admin">Imagem: não informada na planilha</div>';
  if (!produtoTemImagemSalva(produto)) return '<div class="info info-administrativa data-imagem-admin pendencia-admin">Imagem: arquivo ausente na publicação</div>';
  const data = dataImagemProduto(produto);
  const texto = data === null ? (imagensLocaisDivergentes.has(arquivo) ? "versão local diferente da publicada" : "salva, sem data identificada") : (datasLocais.has(arquivo) ? "modificada em: " + formatadorDataImagem.format(data) : "data EXIF: " + FORMATADOR_EXIF.format(data));
  const divergencia = data !== null && imagensLocaisDivergentes.has(arquivo) ? " • versão local diferente" : "";
  return `<div class="info info-administrativa data-imagem-admin ${data === null ? "pendencia-admin" : ""}">Imagem: ${texto}${divergencia}</div>`;
}

function produtoTemImagemSalva(produto) {
  const arquivo = String(produto.imagem || "").trim();
  return !!arquivo && indiceImagens instanceof Set && indiceImagens.has(arquivo);
}

function aplicarFiltroImagem(lista) {
  if (!usuarioEhAdministrador() || !(indiceImagens instanceof Set)) return lista;
  const tipo = document.getElementById("filtroImagem").value;
  if (tipo === "sem-imagem") return lista.filter(produto => !produtoTemImagemSalva(produto));
  if (tipo === "com-imagem") return lista.filter(produtoTemImagemSalva);
  if (tipo === "sem-data") return lista.filter(p => produtoTemImagemSalva(p) && dataImagemProduto(p) === null);
  return lista;
}

async function carregarIndiceImagens() {
  if (!usuarioEhAdministrador()) return;
  if (indiceImagens instanceof Set) { await restaurarPastaImagens(); return; }
  if (carregamentoIndiceImagens) return carregamentoIndiceImagens;
  const filtro = document.getElementById("filtroImagem");
  const status = document.getElementById("statusIndiceImagens");
  filtro.disabled = true;
  status.hidden = false;
  status.textContent = "Verificando imagens…";
  carregamentoIndiceImagens = (async () => {
    try {
      const resposta = await fetch("indice-imagens.json", { cache: "no-store" });
      if (!resposta.ok) throw new Error("Índice indisponível");
      const dados = await resposta.json();
      if (dados.versao !== 4 || !Array.isArray(dados.arquivos) || !dados.arquivos.every(a => typeof a === "string")) {
        throw new Error("Índice inválido");
      }
      indiceImagens = new Set(dados.arquivos);
      datasPublicadas = new Map(Object.entries(dados.datas || {}).filter(([arquivo, data]) => indiceImagens.has(arquivo) && Number.isFinite(data) && Math.abs(data) <= 8640000000000000));
      tamanhosPublicados = new Map(Object.entries(dados.tamanhos || {}).filter(([arquivo, tamanho]) => indiceImagens.has(arquivo) && Number.isSafeInteger(tamanho) && tamanho > 0));
      filtro.disabled = false;
      usarDatasPublicadas();
      atualizarBotoesPasta();
      await restaurarPastaImagens();
    } catch (erro) {
      filtro.value = "todos";
      atualizarOrdenacoesImagem();
      status.textContent = "Índice indisponível. Atualize a página após a publicação.";
      console.warn("Não foi possível carregar o índice de imagens", erro);
    } finally {
      carregamentoIndiceImagens = null;
    }
  })();
  return carregamentoIndiceImagens;
}

let produtos = [];
let produtosFiltrados = [];
let favoritos = [];
let scannerStream = null;
let scannerTrack = null;
let scannerTorchLigado = false;
let scannerHorizontalAtivo = false;
let scannerAtivo = false;
let scannerDetector = null;
let scannerAnimationFrame = null;
let scannerLeitorZXing = null;
let scannerControleZXing = null;
let ultimoCodigoScanner = "";
let ultimoCodigoScannerEm = 0;
let modoAtual = "eldorado";
let paginaAtual = 1;
let categoriaAtual = "todos";

const ITENS_POR_PAGINA_DESKTOP = 150;
const ITENS_POR_PAGINA_MOBILE = 80;
const PALAVRAS_EXCLUIDAS_TERNURA = ["casaflor", "qboa"];
const CODIGO_FORNECEDOR_SOFRUTA = "355";
const CODIGOS_EXCLUIDOS_NOVIDADES = ["999999", "116451"];
const CHAVE_FAVORITOS = "favoritosCatalogoEldorado";

const CHAVE_COTACAO_CLIENTE = "cotacaoEldoradoClienteV2";
const CHAVE_COTACAO_ADMIN = "cotacaoEldoradoAdminV2";
const CHAVE_HISTORICO_COTACAO_CLIENTE = "historicoCotacaoEldoradoClienteV2";
const CHAVE_HISTORICO_COTACAO_ADMIN = "historicoCotacaoEldoradoAdminV2";
const LIMITE_HISTORICO_COTACOES = 50;

let cotacao = [];
let historicoCotacoes = [];
let dadosCotacao = {
  cliente: "",
  cnpj: ""
};


const CONFIG = {
  eldorado: {
    titulo: "Catálogo Eldorado",
    subtitulo: "Consulte produtos por código, descrição, EAN, fornecedor ou código do fornecedor.",
    logo: "Logos/Eldorado.png",
    tema: "tema-eldorado",
    filtroTernura: false,
    filtroNovidade: false
  },
  ternura: {
    titulo: "Produtos Ternura",
    subtitulo: "Catálogo exclusivo da linha Produtos Ternura.",
    logo: "Logos/Produtos-ternura.png",
    tema: "tema-ternura",
    filtroTernura: true,
    filtroNovidade: false
  },
  sofruta: {
    titulo: "Mix SóFruta",
    subtitulo: "Catálogo exclusivo do Mix SóFruta.",
    logo: "Logos/SoFruta.png",
    tema: "tema-eldorado",
    filtroTernura: false,
    filtroNovidade: false,
    filtroFavoritos: false,
    filtroCodigoFornecedor: CODIGO_FORNECEDOR_SOFRUTA
  },
  novidades: {
    titulo: "Novidades",
    subtitulo: "Conheça os lançamentos e as novidades que acabaram de chegar ao nosso mix.",
    logo: "Logos/Eldorado.png",
    tema: "tema-eldorado",
    filtroTernura: false,
    filtroNovidade: true,
    filtroFavoritos: false
  },
  favoritos: {
    titulo: "Favoritos",
    subtitulo: "Produtos marcados como favoritos para acesso rápido.",
    logo: "Logos/Eldorado.png",
    tema: "tema-eldorado",
    filtroTernura: false,
    filtroNovidade: false,
    filtroFavoritos: true
  }
};


function definirEtapaPortal(etapa) {
  const escolha = document.getElementById("portalEscolha");
  const login = document.getElementById("portalLoginAdmin");

  escolha?.classList.toggle("ativo", etapa === "escolha");
  login?.classList.toggle("ativo", etapa === "admin");

  if (etapa === "admin") {
    setTimeout(() => document.getElementById("usuarioAdministrador")?.focus(), 120);
  }
}

function aplicarPerfilCatalogo(perfil) {
  perfilAtual = perfil;
  document.body.dataset.perfil = perfil;
  atualizarOrdenacoesImagem();
  if (perfil === "administrador") carregarIndiceImagens();
  else { epocaLeituraLocal++; document.getElementById("filtroImagem").value = "todos"; document.getElementById("filtroCadastro").value = "todos"; }


  const perfilNome = document.getElementById("perfilAcessoNome");
  if (perfilNome) {
    perfilNome.textContent = perfil === "administrador" ? "Administrador" : "Cliente";
  }

  const subtitulo = document.getElementById("subtituloCatalogo");

  if (perfil === "cliente") {
    document.getElementById("buscaCodigoFornecedor").value = "";
    document.getElementById("buscaFornecedor").value = "";
    document.getElementById("sugestoesFornecedor").classList.remove("ativo");

    if (modoAtual === "eldorado" && subtitulo) {
      subtitulo.textContent =
        "Consulte produtos por código, descrição ou EAN.";
    }
  } else if (modoAtual === "eldorado" && subtitulo) {
    subtitulo.textContent = CONFIG.eldorado.subtitulo;
  }

  if (Array.isArray(produtos) && produtos.length) {
    aplicarFiltros();
  }
}

function concluirAcessoCatalogo(perfil) {
  aplicarPerfilCatalogo(perfil);
  carregarCotacaoDoPerfil();
  carregarHistoricoCotacoes();

  sessionStorage.setItem(CHAVE_SESSAO_ACESSO, perfil);

  const portal = document.getElementById("portalAcesso");
  portal?.classList.add("oculto");

  setTimeout(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
  }, 30);
}

function entrarComoCliente() {
  concluirAcessoCatalogo("cliente");
}

function validarLoginAdministrador(event) {
  event.preventDefault();

  const usuario = document.getElementById("usuarioAdministrador").value.trim();
  const senha = document.getElementById("senhaAdministrador").value;
  const erro = document.getElementById("erroLoginAdministrador");

  if (
    usuario === ACESSO_ADMIN.usuario &&
    senha === ACESSO_ADMIN.senha
  ) {
    if (erro) erro.textContent = "";
    document.getElementById("senhaAdministrador").value = "";
    concluirAcessoCatalogo("administrador");
    return;
  }

  if (erro) {
    erro.textContent = "Usuário ou senha inválidos.";
  }

  const form = document.getElementById("formLoginAdministrador");
  form?.animate(
    [
      { transform: "translateX(0)" },
      { transform: "translateX(-6px)" },
      { transform: "translateX(6px)" },
      { transform: "translateX(-4px)" },
      { transform: "translateX(0)" }
    ],
    { duration: 280, easing: "ease" }
  );
}

function sairDoCatalogo() {
  fecharCotacaoV2();
  fecharHistoricoCotacoesV2();
  fecharModalPosCotacaoV2();
  sessionStorage.removeItem(CHAVE_SESSAO_ACESSO);
  perfilAtual = "nenhum";
  document.body.dataset.perfil = "nenhum";

  limparFiltros();

  const portal = document.getElementById("portalAcesso");
  portal?.classList.remove("oculto");

  definirEtapaPortal("escolha");

  document.getElementById("usuarioAdministrador").value = "";
  document.getElementById("senhaAdministrador").value = "";
  document.getElementById("erroLoginAdministrador").textContent = "";

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function restaurarSessaoAcesso() {
  const perfilSalvo = sessionStorage.getItem(CHAVE_SESSAO_ACESSO);

  if (perfilSalvo === "cliente" || perfilSalvo === "administrador") {
    aplicarPerfilCatalogo(perfilSalvo);
    carregarCotacaoDoPerfil();
    carregarHistoricoCotacoes();
    document.getElementById("portalAcesso")?.classList.add("oculto");
    return;
  }

  perfilAtual = "nenhum";
  document.body.dataset.perfil = "nenhum";
  definirEtapaPortal("escolha");
}

function configurarPortalAcesso() {
  document.getElementById("btnAcessoCliente")
    ?.addEventListener("click", entrarComoCliente);

  document.getElementById("btnAcessoAdministrador")
    ?.addEventListener("click", () => definirEtapaPortal("admin"));

  document.getElementById("btnVoltarEscolhaAcesso")
    ?.addEventListener("click", () => definirEtapaPortal("escolha"));

  document.getElementById("formLoginAdministrador")
    ?.addEventListener("submit", validarLoginAdministrador);

  document.getElementById("btnSairAcesso")
    ?.addEventListener("click", sairDoCatalogo);

  document.getElementById("btnMostrarSenhaAdmin")
    ?.addEventListener("click", () => {
      const campo = document.getElementById("senhaAdministrador");
      campo.type = campo.type === "password" ? "text" : "password";
    });

  document.querySelectorAll(".portal-card").forEach(card => {
    card.addEventListener("pointermove", event => {
      const rect = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${event.clientX - rect.left}px`);
      card.style.setProperty("--my", `${event.clientY - rect.top}px`);
    });
  });

  restaurarSessaoAcesso();
}

function usuarioEhAdministrador() {
  return perfilAtual === "administrador";
}

async function carregarProdutos() {
  try {
    const resposta = await fetch("Produtos.xlsx");

    if (!resposta.ok) {
      throw new Error("Planilha Produtos.xlsx não encontrada na raiz do projeto.");
    }

    const arquivo = await resposta.arrayBuffer();
    const workbook = XLSX.read(arquivo, { type: "array" });
    const planilha = workbook.Sheets[workbook.SheetNames[0]];

    const dados = XLSX.utils.sheet_to_json(planilha, {
      header: 1,
      defval: ""
    });

    const estrutura = detectarEstruturaDaPlanilha(dados);

    produtos = estrutura.linhas
      .map(linha => criarProdutoAPartirDaLinha(linha, estrutura.indices))
      .filter(produto => produto.codigo || produto.descricao || produto.ean);

    completarDadosComerciais(produtos, workbook, estrutura.indices);
    sincronizarDadosCotacaoComProdutos();
    marcarNovidades();
    carregarFavoritos();
    aplicarFiltros();

  } catch (erro) {
    document.getElementById("contador").innerText = "";
    document.getElementById("catalogo").innerHTML =
      "<p>Não foi possível carregar a planilha de produtos.</p>";
    console.error(erro);
  }
}

// Versões anteriores do arquivo mantêm os campos comerciais apenas na aba do ERP.
function completarDadosComerciais(lista, workbook, indices) {
  if (!indices || (indices.precoVenda >= 0 && indices.codigoComprador >= 0)) return;
  const aba = workbook.SheetNames.slice(1).find(nome => normalizar(nome) === "planilha1");
  if (!aba) return;
  const linhas = XLSX.utils.sheet_to_json(workbook.Sheets[aba], { header: 1, defval: "" });
  const chave = valor => normalizar(valor).replace(/[.\s_-]+/g, "");
  const inicio = linhas.findIndex(linha => {
    const h = linha.map(chave);
    return h.includes("codigo") && (h.includes("pvenda") || h.includes("comprador"));
  });
  if (inicio < 0) return;
  const h = linhas[inicio].map(chave);
  const codigo = h.indexOf("codigo"), venda = h.indexOf("pvenda"), comprador = h.indexOf("comprador");
  const porCodigo = new Map();
  for (const linha of linhas.slice(inicio + 1)) {
    const id = textoCadastro(linha[codigo]);
    if (!id) continue;
    // Não escolher um registro arbitrário quando houver códigos duplicados.
    porCodigo.set(id, porCodigo.has(id) ? null : linha);
  }
  for (const p of lista) {
    const linha = porCodigo.get(p.codigo);
    if (indices.precoVenda < 0 && venda >= 0) {
      p.precoVenda = interpretarPrecoVenda(linha?.[venda]);
      if (p.precoVenda === null) p.pendenciasCadastro.push("Preço de Venda");
    }
    if (indices.codigoComprador < 0 && comprador >= 0) {
      p.codigoComprador = textoCadastro(linha?.[comprador]);
      if (!p.codigoComprador) p.pendenciasCadastro.push("Código do Comprador");
    }
  }
}

function detectarEstruturaDaPlanilha(dados) {
  const indiceCabecalho = dados.findIndex(linha => {
    const cabecalhos = linha.map(celula => normalizar(celula));

    return cabecalhos.some(cabecalho =>
      cabecalho === "codigo" ||
      cabecalho.includes("codigo do produto") ||
      cabecalho.includes("cod produto")
    ) && cabecalhos.some(cabecalho => cabecalho.includes("descricao"));
  });

  if (indiceCabecalho < 0) {
    return {
      linhas: dados.slice(1),
      indices: null
    };
  }

  const cabecalho = dados[indiceCabecalho].map(celula => normalizar(celula));

  const localizar = (...nomes) => {
    for (const nome of nomes) {
      const nomeNormalizado = normalizar(nome);

      let indice = cabecalho.findIndex(valor => valor === nomeNormalizado);

      if (indice >= 0) return indice;

      indice = cabecalho.findIndex(valor =>
        valor && valor.includes(nomeNormalizado)
      );

      if (indice >= 0) return indice;
    }

    return -1;
  };

  // Os títulos curtos do ERP devem corresponder à coluna inteira.
  const tituloCurto = nome => cabecalho.findIndex(valor =>
    valor.replace(/[.\s_-]+/g, "") === nome
  );
  const colunaVenda = tituloCurto("pvenda");
  const colunaComprador = tituloCurto("comprador");

  return {
    linhas: dados.slice(indiceCabecalho + 1),
    indices: {
      codigo: localizar("codigo do produto", "codigo"),
      ean: localizar("ean"),
      descricao: localizar("descricao"),
      embalagem: localizar("embalagem"),
      qtdMaster: localizar("qtd master", "quantidade master"),
      estoque: localizar("estoque"),
      imagem: localizar("imagem"),
      codigoFornecedor: localizar("codigo fornecedor", "codigo do fornecedor"),
      fornecedor: localizar("fornecedor"),
      categoria: localizar("categoria"),
      precoVenda: colunaVenda >= 0 ? colunaVenda : localizar("preço de venda", "preço venda", "preço de venda unitário", "valor de venda", "pr venda", "vl venda", "vlr venda"),
      codigoComprador: colunaComprador >= 0 ? colunaComprador : localizar("código do comprador", "código comprador", "cod comprador", "cod. comprador", "cod. do comprador", "codcomprador", "código de comprador")
    }
  };
}

function textoCadastro(valor) {
  if (valor === null || valor === undefined) return "";
  const t = String(valor).trim();
  return /^(?:#N\/A|#N\/D|#REF!|#DIV\/0!|#VALUE!|#VALOR!|#NAME\?|#NOME\?|#NUM!|#NÚM!|#NULL!|#NULO!|#SPILL!|#DESPEJAR!|#CALC!|#GETTING_DATA)$/i.test(t) ? "" : t;
}
function cadastroProdutoValido(produto) {
  return !!(textoCadastro(produto.codigo) && textoCadastro(produto.descricao));
}
function camposPendentesCadastro(produto) {
  return produto.pendenciasCadastro || [];
}
// A planilha pode conter valores numéricos ou texto em formato monetário brasileiro.
const formatadorPrecoVenda = new Intl.NumberFormat("pt-BR", {
  style: "currency", currency: "BRL"
});

function interpretarPrecoVenda(valor) {
  if (typeof valor === "number") return Number.isFinite(valor) && valor >= 0 ? valor : null;
  const texto = textoCadastro(valor).replace(/^R\$\s*/i, "").replace(/\s+/g, "");
  if (!texto) return null;

  let convertido;
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/.test(texto)) {
    convertido = Number(texto.replace(/\./g, "").replace(",", "."));
  } else if (/^\d+(?:[,.]\d+)?$/.test(texto)) {
    convertido = Number(texto.replace(",", "."));
  } else {
    return null;
  }
  return Number.isFinite(convertido) && convertido >= 0 ? convertido : null;
}

function exibirPrecoVenda(valor) {
  const preco = interpretarPrecoVenda(valor);
  return preco === null ? "Não informado" : formatadorPrecoVenda.format(preco);
}

function criarProdutoAPartirDaLinha(linha, indices = null) {
  const inicio = !String(linha[0] || "").trim() ? 1 : 0;
  const posicoes = indices || {codigo:inicio,ean:inicio+1,descricao:inicio+2,embalagem:inicio+3,qtdMaster:inicio+4,estoque:inicio+5,imagem:inicio+6,codigoFornecedor:inicio+7,fornecedor:inicio+8,categoria:inicio+9};
  const obter = chave => textoCadastro(posicoes[chave] >= 0 ? linha[posicoes[chave]] : "");
  const estoqueBruto = posicoes.estoque >= 0 ? linha[posicoes.estoque] : "";
  const estoqueOriginal = typeof estoqueBruto === "number" ? estoqueBruto : obter("estoque");
  const estoqueInformado = estoqueOriginal !== "" && /\d/.test(String(estoqueOriginal)) && Number.isFinite(numeroSeguro(estoqueOriginal));
  const produto = {
    codigo: obter("codigo"), ean: obter("ean"), descricao: obter("descricao"), embalagem: obter("embalagem"),
    qtdMaster: obter("qtdMaster"), estoque: estoqueInformado ? numeroSeguro(estoqueOriginal) : 0, estoqueInformado,
    imagem: obter("imagem"), codigoFornecedor: obter("codigoFornecedor"), fornecedor: obter("fornecedor"),
    precoVenda: interpretarPrecoVenda(posicoes.precoVenda >= 0 ? linha[posicoes.precoVenda] : null),
    codigoComprador: obter("codigoComprador"),
    categoria: obter("categoria") || "Demais", novidade: false, relevancia: 999
  };
  produto.pendenciasCadastro = [["codigo","Código"],["descricao","Descrição"],["ean","EAN"],["embalagem","Embalagem"],["qtdMaster","QTD Master"],["codigoFornecedor","Código fornecedor"],["fornecedor","Fornecedor"]].filter(([chave])=>!produto[chave]).map(([,rotulo])=>rotulo);
  if (!estoqueInformado) produto.pendenciasCadastro.push("Estoque");
  // Planilhas anteriores continuam compatíveis: só revisa campos novos quando a coluna existe.
  if (posicoes.precoVenda >= 0 && produto.precoVenda === null) produto.pendenciasCadastro.push("Preço de Venda");
  if (posicoes.codigoComprador >= 0 && !produto.codigoComprador) produto.pendenciasCadastro.push("Código do Comprador");
  return produto;
}

function numeroSeguro(valor) {
  if (typeof valor === "number") return valor;

  const texto = String(valor || "")
    .replace(/\./g, "")
    .replace(",", ".")
    .replace(/[^\d.-]/g, "");

  return Number(texto || 0);
}

function normalizar(texto) {
  return String(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

function dividirTermos(texto) {
  return normalizar(texto)
    .replace(/^%+/, "")
    .split(/\s+|%+/)
    .map(t => t.trim())
    .filter(Boolean);
}

function codigoNumerico(produto) {
  const codigo = String(produto.codigo || "").replace(/\D/g, "");
  return Number(codigo || 0);
}

function marcarNovidades() {
  const novidades = produtos
    .filter(produto =>
      codigoNumerico(produto) > 0 &&
      !CODIGOS_EXCLUIDOS_NOVIDADES.includes(String(produto.codigo).trim())
    )
    .sort((a, b) => codigoNumerico(b) - codigoNumerico(a))
    .slice(0, 150);

  const codigosNovidades = new Set(
    novidades.map(produto => String(produto.codigo).trim())
  );

  produtos.forEach(produto => {
    produto.novidade = codigosNovidades.has(String(produto.codigo).trim());
  });
}

function produtosDoModo() {
  const config = CONFIG[modoAtual];
  let lista = usuarioEhAdministrador() ? produtos : produtos.filter(cadastroProdutoValido);

  if (config.filtroTernura) {
    lista = lista.filter(produto => {
      const descricaoNormalizada = normalizar(produto.descricao);

      return (
        descricaoNormalizada.includes("ternura") &&
        !PALAVRAS_EXCLUIDAS_TERNURA.some(palavra =>
          descricaoNormalizada.includes(palavra)
        )
      );
    });
  }

  if (config.filtroCodigoFornecedor) {
    const codigoFornecedorDoModo = normalizar(config.filtroCodigoFornecedor);

    lista = lista.filter(produto =>
      normalizar(produto.codigoFornecedor) === codigoFornecedorDoModo
    );
  }

  if (config.filtroNovidade) {
    lista = lista.filter(produto => produto.novidade);
  }

  if (config.filtroFavoritos) {
    lista = lista.filter(produto => favoritos.includes(String(produto.codigo).trim()));
  }

  if (categoriaAtual !== "todos") {
    const categoriaNormalizada = normalizar(categoriaAtual);

    lista = lista.filter(produto =>
      normalizar(produto.categoria || "Demais") === categoriaNormalizada
    );
  }

  return lista;
}

function selecionarCategoria(categoria) {
  const categoriaSelecionada = String(categoria || "").trim();

  if (!categoriaSelecionada) return;

  if (normalizar(categoriaAtual) === normalizar(categoriaSelecionada)) {
    categoriaAtual = "todos";
  } else {
    categoriaAtual = categoriaSelecionada;
  }

  atualizarCategoriasAtivas();
  paginaAtual = 1;
  aplicarFiltros();
}

function atualizarCategoriasAtivas() {
  document.querySelectorAll(".categoria-btn").forEach(botao => {
    const ativa =
      categoriaAtual !== "todos" &&
      normalizar(botao.dataset.categoria) === normalizar(categoriaAtual);

    botao.classList.toggle("ativo", ativa);
    botao.setAttribute("aria-pressed", ativa ? "true" : "false");
  });
}

function limparCategoriaSelecionada() {
  categoriaAtual = "todos";
  atualizarCategoriasAtivas();
}

function configurarAnimacaoCategorias() {
  const nav = document.getElementById("categoriasNav");

  if (nav) {
    nav.addEventListener("pointermove", event => {
      const rect = nav.getBoundingClientRect();
      const x = ((event.clientX - rect.left) / rect.width) * 100;
      const y = ((event.clientY - rect.top) / rect.height) * 100;

      nav.style.setProperty("--categorias-mouse-x", `${x}%`);
      nav.style.setProperty("--categorias-mouse-y", `${y}%`);
    });
  }

  document.querySelectorAll(".categoria-btn").forEach(botao => {
    botao.addEventListener("pointermove", event => {
      const rect = botao.getBoundingClientRect();

      botao.style.setProperty(
        "--categoria-mouse-x",
        `${event.clientX - rect.left}px`
      );

      botao.style.setProperty(
        "--categoria-mouse-y",
        `${event.clientY - rect.top}px`
      );
    });

    botao.addEventListener("click", () => {
      selecionarCategoria(botao.dataset.categoria);
    });
  });
}

function aplicarFiltroEstoque(lista) {
  const tipo = document.getElementById("filtroEstoque").value;

  if (tipo === "com-estoque") {
    return lista.filter(produto => numeroSeguro(produto.estoque) > 0);
  }

  if (tipo === "sem-estoque") {
    return lista.filter(produto => produto.estoqueInformado !== false && numeroSeguro(produto.estoque) <= 0);
  }

  return lista;
}

function compararCodigo(a, b) {
  const numeroA = codigoNumerico(a);
  const numeroB = codigoNumerico(b);

  if (numeroA !== numeroB) {
    return numeroA - numeroB;
  }

  return normalizar(a.codigo).localeCompare(normalizar(b.codigo), "pt-BR", { numeric: true });
}

function calcularRelevancia(produto, buscaPrincipal) {
  const busca = normalizar(buscaPrincipal);
  const termos = dividirTermos(buscaPrincipal);

  if (!termos.length) return 999;

  const codigo = normalizar(produto.codigo);
  const descricao = normalizar(produto.descricao);
  const ean = normalizar(produto.ean);
  const descricaoDigitada = termos.join(" ");
  const primeiraPalavra = termos[0];

  const todosNaDescricao = termos.every(termo => descricao.includes(termo));
  const todosNaOrdem = descricao.includes(descricaoDigitada);

  if (codigo === busca) return 1;
  if (codigo.startsWith(busca)) return 2;
  if (codigo.includes(busca)) return 3;

  if (descricao === busca) return 4;
  if (descricao.startsWith(descricaoDigitada)) return 5;
  if (descricao.startsWith(primeiraPalavra) && todosNaDescricao) return 6;
  if (todosNaOrdem) return 7;
  if (todosNaDescricao) return 8;

  if (ean.startsWith(busca)) return 9;
  if (ean.includes(busca)) return 10;

  return 999;
}

function produtoCombinaBuscaPrincipal(produto, buscaPrincipal) {
  const termos = dividirTermos(buscaPrincipal);

  if (!termos.length) {
    produto.relevancia = 999;
    return true;
  }

  produto.relevancia = calcularRelevancia(produto, buscaPrincipal);
  return produto.relevancia < 999;
}

function calcularRelevanciaCodigoFornecedor(produto, buscaCodigoFornecedor) {
  const termos = dividirTermos(buscaCodigoFornecedor);

  if (!termos.length) {
    produto.relevanciaCodigoFornecedor = 999;
    return 999;
  }

  const codigoFornecedor = normalizar(produto.codigoFornecedor);
  const buscaCompleta = termos.join("");

  if (!codigoFornecedor) return 999;
  if (codigoFornecedor === buscaCompleta) return 1;
  if (codigoFornecedor.startsWith(buscaCompleta)) return 2;
  if (termos.every(termo => codigoFornecedor.includes(termo))) return 3;

  return 999;
}

function ordenarProdutos(lista) {
  const tipoOrdenacao = document.getElementById("ordenacao").value;
  const buscaPrincipal = document.getElementById("buscaPrincipal").value.trim();
  const buscaCodigoFornecedor = document.getElementById("buscaCodigoFornecedor").value.trim();
  const existeBuscaPrincipal = dividirTermos(buscaPrincipal).length > 0;
  const existeBuscaCodigoFornecedor = dividirTermos(buscaCodigoFornecedor).length > 0;
  const listaOrdenada = [...lista];

  listaOrdenada.sort((a, b) => {
    // Ordenação por imagem é prioritária quando escolhida explicitamente pelo administrador.
    if (usuarioEhAdministrador() && datasImagens.size && ORDENACOES_IMAGEM.some(([valor]) => valor === tipoOrdenacao)) {
      return compararDataImagem(a, b, tipoOrdenacao);
    }
    if (existeBuscaCodigoFornecedor && a.relevanciaCodigoFornecedor !== b.relevanciaCodigoFornecedor) {
      return a.relevanciaCodigoFornecedor - b.relevanciaCodigoFornecedor;
    }

    if (existeBuscaPrincipal && a.relevancia !== b.relevancia) {
      return a.relevancia - b.relevancia;
    }

    if (modoAtual === "novidades") {
      return compararCodigo(b, a);
    }

    return aplicarOrdenacaoEscolhida(a, b, tipoOrdenacao);
  });

  return listaOrdenada;
}

function aplicarOrdenacaoEscolhida(a, b, tipoOrdenacao) {
  switch (tipoOrdenacao) {
    case "codigo-crescente":
      return compararCodigo(a, b);

    case "codigo-decrescente":
      return compararCodigo(b, a);

    case "descricao-az":
      return normalizar(a.descricao).localeCompare(normalizar(b.descricao), "pt-BR");

    case "descricao-za":
      return normalizar(b.descricao).localeCompare(normalizar(a.descricao), "pt-BR");

    case "maior-estoque":
    default:
      return numeroSeguro(b.estoque) - numeroSeguro(a.estoque);
  }
}

function calcularDistancia(a, b) {
  a = normalizar(a);
  b = normalizar(b);

  const matriz = Array.from({ length: b.length + 1 }, (_, i) => [i]);

  for (let j = 0; j <= a.length; j++) {
    matriz[0][j] = j;
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      matriz[i][j] = b.charAt(i - 1) === a.charAt(j - 1)
        ? matriz[i - 1][j - 1]
        : Math.min(
            matriz[i - 1][j - 1] + 1,
            matriz[i][j - 1] + 1,
            matriz[i - 1][j] + 1
          );
    }
  }

  return matriz[b.length][a.length];
}

function pontuarFornecedor(nomeFornecedor, termoBusca, estoqueTotal) {
  const fornecedor = normalizar(nomeFornecedor);
  const busca = normalizar(termoBusca);

  if (!busca) return 0;

  let pontos = 0;

  if (fornecedor === busca) pontos += 1000;
  if (fornecedor.startsWith(busca)) pontos += 700;
  if (fornecedor.includes(busca)) pontos += 500;

  const termos = dividirTermos(termoBusca);

  termos.forEach(termo => {
    if (fornecedor.includes(termo)) pontos += 250;
    if (fornecedor.startsWith(termo)) pontos += 300;

    const palavras = fornecedor.split(/\s+/).filter(Boolean);

    palavras.forEach(palavra => {
      if (palavra.startsWith(termo)) pontos += 220;

      const distancia = calcularDistancia(palavra, termo);
      pontos += Math.max(0, 140 - distancia * 25);
    });
  });

  pontos += Math.min(numeroSeguro(estoqueTotal), 10000) * 0.01;

  return pontos;
}

function obterSugestoesFornecedor() {
  const termo = document.getElementById("buscaFornecedor").value;
  const termoNormalizado = normalizar(termo);

  if (!termoNormalizado) {
    return [];
  }

  const base = aplicarFiltroEstoque(produtosDoModo());
  const mapaFornecedores = new Map();

  base.forEach(produto => {
    if (!produto.fornecedor) return;

    const chave = normalizar(produto.fornecedor);

    if (!mapaFornecedores.has(chave)) {
      mapaFornecedores.set(chave, {
        nome: produto.fornecedor,
        estoqueTotal: 0,
        quantidadeProdutos: 0
      });
    }

    const fornecedor = mapaFornecedores.get(chave);
    fornecedor.estoqueTotal += numeroSeguro(produto.estoque);
    fornecedor.quantidadeProdutos += 1;
  });

  return [...mapaFornecedores.values()]
    .map(fornecedor => ({
      ...fornecedor,
      pontos: pontuarFornecedor(fornecedor.nome, termo, fornecedor.estoqueTotal)
    }))
    .filter(fornecedor => fornecedor.pontos > 0)
    .sort((a, b) => {
      if (b.pontos !== a.pontos) return b.pontos - a.pontos;
      if (b.estoqueTotal !== a.estoqueTotal) return b.estoqueTotal - a.estoqueTotal;
      return normalizar(a.nome).localeCompare(normalizar(b.nome), "pt-BR");
    })
    .slice(0, 5);
}

function mostrarSugestoesFornecedor() {
  const container = document.getElementById("sugestoesFornecedor");
  const sugestoes = obterSugestoesFornecedor();

  container.innerHTML = "";

  if (!sugestoes.length) {
    container.classList.remove("ativo");
    return;
  }

  sugestoes.forEach(sugestao => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "sugestao-item";
    item.innerHTML = `
      <strong>${sugestao.nome}</strong>
      <span>${sugestao.quantidadeProdutos} produtos</span>
    `;

    item.addEventListener("click", () => {
      document.getElementById("buscaFornecedor").value = sugestao.nome;
      container.classList.remove("ativo");
      paginaAtual = 1;
      aplicarFiltros();
    });

    container.appendChild(item);
  });

  container.classList.add("ativo");
}

function fornecedorCombina(produtoFornecedor, buscaFornecedor) {
  const termos = dividirTermos(buscaFornecedor);
  const fornecedor = normalizar(produtoFornecedor);

  if (!termos.length) return true;

  return termos.every(termo => {
    if (fornecedor.includes(termo)) return true;

    const palavrasFornecedor = fornecedor.split(/\s+/).filter(Boolean);

    return palavrasFornecedor.some(palavra => {
      const distancia = calcularDistancia(palavra, termo);
      return palavra.startsWith(termo) || distancia <= 2;
    });
  });
}

function gerarMensagemSemResultado() {
  const buscaPrincipal = document.getElementById("buscaPrincipal").value.trim();
  const buscaCodigoFornecedor = usuarioEhAdministrador()
    ? document.getElementById("buscaCodigoFornecedor").value.trim()
    : "";
  const buscaFornecedor = usuarioEhAdministrador()
    ? document.getElementById("buscaFornecedor").value.trim()
    : "";

  const partes = [];

  if (buscaPrincipal) partes.push(`"${buscaPrincipal}"`);
  if (buscaCodigoFornecedor) partes.push(`código de fornecedor "${buscaCodigoFornecedor}"`);
  if (buscaFornecedor) partes.push(`fornecedor "${buscaFornecedor}"`);

  if (!partes.length) return "Nenhum produto encontrado.";
  if (partes.length === 1) return `Nenhum produto encontrado para ${partes[0]}.`;
  if (partes.length === 2) return `Nenhum produto encontrado para ${partes[0]} dentro de ${partes[1]}.`;

  return `Nenhum produto encontrado para ${partes[0]} no ${partes[1]} e ${partes[2]}.`;
}

function aplicarFiltros() {
  const buscaPrincipal = document.getElementById("buscaPrincipal").value;
  const buscaCodigoFornecedor = usuarioEhAdministrador()
    ? document.getElementById("buscaCodigoFornecedor").value
    : "";
  const buscaFornecedor = usuarioEhAdministrador()
    ? document.getElementById("buscaFornecedor").value
    : "";

  let resultado = aplicarFiltroEstoque(produtosDoModo());

  resultado = resultado.filter(produto =>
    fornecedorCombina(produto.fornecedor, buscaFornecedor)
  );

  const termosCodigoFornecedor = dividirTermos(buscaCodigoFornecedor);
  const codigoFornecedorDigitado = normalizar(buscaCodigoFornecedor).replace(/\s+/g, "");

  if (termosCodigoFornecedor.length) {
    const exatos = resultado.filter(produto =>
      normalizar(produto.codigoFornecedor).replace(/\s+/g, "") === codigoFornecedorDigitado
    );

    if (exatos.length) {
      resultado = exatos;
      resultado.forEach(produto => {
        produto.relevanciaCodigoFornecedor = 1;
      });
    } else {
      const iniciando = resultado.filter(produto =>
        normalizar(produto.codigoFornecedor)
          .replace(/\s+/g, "")
          .startsWith(codigoFornecedorDigitado)
      );

      if (iniciando.length) {
        resultado = iniciando;
        resultado.forEach(produto => {
          produto.relevanciaCodigoFornecedor = 2;
        });
      } else {
        resultado = resultado.filter(produto => {
          produto.relevanciaCodigoFornecedor =
            calcularRelevanciaCodigoFornecedor(produto, buscaCodigoFornecedor);

          return produto.relevanciaCodigoFornecedor < 999;
        });
      }
    }
  } else {
    resultado.forEach(produto => {
      produto.relevanciaCodigoFornecedor = 999;
    });
  }

  resultado = resultado.filter(produto =>
    produtoCombinaBuscaPrincipal(produto, buscaPrincipal)
  );

  resultado = aplicarFiltroImagem(resultado);
  if (usuarioEhAdministrador() && document.getElementById("filtroCadastro").value === "pendentes") resultado = resultado.filter(p => camposPendentesCadastro(p).length > 0);

  produtosFiltrados = ordenarProdutos(resultado);
  paginaAtual = 1;
  mostrarProdutos();
}

function obterItensPorPagina() {
  return window.matchMedia("(max-width: 700px)").matches
    ? ITENS_POR_PAGINA_MOBILE
    : ITENS_POR_PAGINA_DESKTOP;
}

function renderizarPaginacao(container, totalPaginas) {
  container.innerHTML = "";

  if (totalPaginas <= 1) return;

  const btnAnterior = document.createElement("button");
  btnAnterior.innerText = "Anterior";
  btnAnterior.disabled = paginaAtual === 1;
  btnAnterior.addEventListener("click", () => {
    paginaAtual--;
    mostrarProdutos();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  const indicador = document.createElement("span");
  indicador.innerText = `Página ${paginaAtual} de ${totalPaginas}`;

  const btnProxima = document.createElement("button");
  btnProxima.innerText = "Próxima";
  btnProxima.disabled = paginaAtual === totalPaginas;
  btnProxima.addEventListener("click", () => {
    paginaAtual++;
    mostrarProdutos();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  container.appendChild(btnAnterior);
  container.appendChild(indicador);
  container.appendChild(btnProxima);
}

function mostrarProdutos() {
  const catalogo = document.getElementById("catalogo");
  const contador = document.getElementById("contador");
  const paginacao = document.getElementById("paginacao");
  const paginacaoSuperior = document.getElementById("paginacaoSuperior");

  catalogo.innerHTML = "";
  paginacao.innerHTML = "";
  paginacaoSuperior.innerHTML = "";

  const totalProdutos = produtosFiltrados.length;
  const itensPorPagina = obterItensPorPagina();
  const totalPaginas = Math.max(1, Math.ceil(totalProdutos / itensPorPagina));

  if (paginaAtual > totalPaginas) {
    paginaAtual = totalPaginas;
  }

  if (totalProdutos === 0) {
    contador.innerText = "0 produtos encontrados";
    catalogo.innerHTML = `<p>${gerarMensagemSemResultado()}</p>`;
    return;
  }

  const inicio = (paginaAtual - 1) * itensPorPagina;
  const fim = inicio + itensPorPagina;
  const produtosDaPagina = produtosFiltrados.slice(inicio, fim);

  contador.innerText = `${totalProdutos} produtos encontrados • Página ${paginaAtual} de ${totalPaginas}`;

  produtosDaPagina.forEach(produto => {
    const card = document.createElement("div");
    card.className = "card";

    const imagemAusente = usuarioEhAdministrador() && indiceImagens instanceof Set && !produtoTemImagemSalva(produto);
    const caminhoImagem = imagemAusente ? "" : caminhoImagemProduto(produto.imagem);

    card.innerHTML = `
      <button class="btn-favorito ${produtoEstaFavorito(produto) ? "ativo" : ""}" type="button" title="Favoritar produto" aria-label="Favoritar produto">
        ${produtoEstaFavorito(produto) ? "★" : "☆"}
      </button>

      <div class="card-imagem">
        ${produto.novidade ? `<span class="selo-novidade">NOVIDADE</span>` : ""}
        ${
          caminhoImagem
            ? `<img src="${caminhoImagem}" alt="${produto.descricao}" loading="lazy" decoding="async" fetchpriority="low" onerror="this.outerHTML='<div class=&quot;sem-imagem&quot;>Imagem não encontrada</div>'">`
            : `<div class="sem-imagem">${imagemAusente && produto.imagem ? "Arquivo de imagem não encontrado" : "Sem imagem"}</div>`
        }
      </div>

      <div class="codigo">Código: ${produto.codigo || "Não informado"}</div>
      <div class="descricao">${produto.descricao || "Descrição não informada"}</div>
      <div class="info">EAN: ${produto.ean || "Não informado"}</div>
      <div class="info">Embalagem: ${produto.embalagem || "Não informada"}</div>
      <div class="info">QTD Master: ${produto.qtdMaster || "Não informada"}</div>
      ${
        usuarioEhAdministrador()
          ? `
            <div class="info info-administrativa">Código Fornecedor: ${produto.codigoFornecedor || "Não informado"}</div>
            <div class="fornecedor info-administrativa">${produto.fornecedor || "Fornecedor não informado"}</div>
            <div class="info info-administrativa">Preço de Venda: <strong>${exibirPrecoVenda(produto.precoVenda)}</strong></div>
            <div class="info info-administrativa">Código do Comprador: ${escapeHtmlCotacaoV2(produto.codigoComprador || "Não informado")}</div>
            ${rotuloDataImagem(produto)}
            ${camposPendentesCadastro(produto).length ? `<div class="info info-administrativa pendencia-admin">Cadastro pendente: ${camposPendentesCadastro(produto).join(", ")}</div>` : ""}
          `
          : ""
      }

      <button class="btn-adicionar-cotacao-v2 ${produtoNaCotacao(produto) ? "no-carrinho" : ""}"
        type="button" data-codigo="${String(produto.codigo || "").replace(/"/g, "&quot;")}">
        ${produtoNaCotacao(produto) ? "✓ Na Cotação • Adicionar +1 Master" : "🛒 Adicionar à Cotação"}
      </button>
    `;

    card.dataset.codigoProduto = String(produto.codigo || "").trim();

    card.querySelector(".btn-favorito").addEventListener("click", () => {
      alternarFavorito(produto);
    });

    const btnCotacaoCard = card.querySelector(".btn-adicionar-cotacao-v2");
    if (!cadastroProdutoValido(produto)) { btnCotacaoCard.disabled = true; btnCotacaoCard.textContent = "Cadastro pendente"; }
    btnCotacaoCard.addEventListener("click", () => {
      adicionarProdutoCotacao(produto, card);
    });

    catalogo.appendChild(card);
  });

  renderizarPaginacao(paginacaoSuperior, totalPaginas);
  renderizarPaginacao(paginacao, totalPaginas);
}

function carregarFavoritos() {
  try {
    favoritos = JSON.parse(localStorage.getItem(CHAVE_FAVORITOS)) || [];
  } catch {
    favoritos = [];
  }
}

function salvarFavoritos() {
  localStorage.setItem(CHAVE_FAVORITOS, JSON.stringify(favoritos));
}

function produtoEstaFavorito(produto) {
  return favoritos.includes(String(produto.codigo).trim());
}

function alternarFavorito(produto) {
  const codigo = String(produto.codigo).trim();

  if (favoritos.includes(codigo)) {
    favoritos = favoritos.filter(item => item !== codigo);
    mostrarToast("Produto removido dos favoritos.");
  } else {
    favoritos.push(codigo);
    mostrarToast("Produto adicionado aos favoritos.");
  }

  salvarFavoritos();

  if (modoAtual === "favoritos") {
    aplicarFiltros();
  } else {
    mostrarProdutos();
  }
}


function limparFiltros() {
  document.getElementById("buscaPrincipal").value = "";
  document.getElementById("buscaCodigoFornecedor").value = "";
  document.getElementById("buscaFornecedor").value = "";
  document.getElementById("ordenacao").value = modoAtual === "novidades" ? "codigo-decrescente" : "maior-estoque";
  document.getElementById("filtroEstoque").value = "com-estoque";
  document.getElementById("filtroImagem").value = "todos";
  document.getElementById("filtroCadastro").value = "todos";
  document.getElementById("sugestoesFornecedor").classList.remove("ativo");
  limparCategoriaSelecionada();

  paginaAtual = 1;
  aplicarFiltros();
}

let timerTrocaCatalogo = null;

function trocarModo(novoModo) {
  fecharMenu();

  if (!CONFIG[novoModo]) return;

  clearTimeout(timerTrocaCatalogo);
  document.body.classList.add("trocando-catalogo");

  timerTrocaCatalogo = setTimeout(() => {
    modoAtual = novoModo;

    const config = CONFIG[modoAtual];

    document.body.className = `${config.tema} trocando-catalogo`;
    document.getElementById("logoCatalogo").src = config.logo;
    document.getElementById("tituloCatalogo").innerText = config.titulo;
    document.getElementById("subtituloCatalogo").innerText =
      perfilAtual === "cliente" && novoModo === "eldorado"
        ? "Consulte produtos por código, descrição ou EAN."
        : config.subtitulo;

    limparFiltros();

    setTimeout(() => {
      document.body.classList.remove("trocando-catalogo");
    }, 220);
  }, 120);
}

function abrirFecharMenu() {
  document.getElementById("menuLateral").classList.toggle("aberto");
}

function fecharMenu() {
  document.getElementById("menuLateral").classList.remove("aberto");
}

let toastTimer = null;

function mostrarToast(mensagem) {
  const toast = document.getElementById("toast");
  toast.innerText = mensagem;
  toast.classList.add("visivel");

  clearTimeout(toastTimer);

  toastTimer = setTimeout(() => {
    toast.classList.remove("visivel");
  }, 2600);
}



function chaveCotacaoAtual() {
  return usuarioEhAdministrador()
    ? CHAVE_COTACAO_ADMIN
    : CHAVE_COTACAO_CLIENTE;
}

function chaveHistoricoCotacaoAtual() {
  return usuarioEhAdministrador()
    ? CHAVE_HISTORICO_COTACAO_ADMIN
    : CHAVE_HISTORICO_COTACAO_CLIENTE;
}

function obterMasterProduto(produto) {
  const master = numeroSeguro(produto?.qtdMaster);
  return master > 0 ? Math.max(1, Math.round(master)) : 1;
}

function normalizarQuantidadeMaster(valor, master) {
  const multiplo = Math.max(1, Number(master) || 1);
  const quantidade = Math.max(multiplo, Number(valor) || multiplo);
  return Math.max(multiplo, Math.ceil(quantidade / multiplo) * multiplo);
}

function produtoNaCotacao(produto) {
  const codigo = String(produto?.codigo || "").trim();
  return cotacao.some(item => String(item.codigo || "").trim() === codigo);
}

function criarItemCotacao(produto) {
  const master = obterMasterProduto(produto);

  return {
    codigo: String(produto.codigo || "").trim(),
    descricao: String(produto.descricao || "").trim(),
    ean: String(produto.ean || "").trim(),
    embalagem: String(produto.embalagem || "").trim(),
    imagem: String(produto.imagem || "").trim(),
    qtdMaster: master,
    estoque: numeroSeguro(produto.estoque),
    codigoFornecedor: usuarioEhAdministrador()
      ? String(produto.codigoFornecedor || "").trim()
      : "",
    fornecedor: usuarioEhAdministrador()
      ? String(produto.fornecedor || "").trim()
      : "",
    precoVenda: usuarioEhAdministrador() ? produto.precoVenda : null,
    codigoComprador: usuarioEhAdministrador() ? produto.codigoComprador : "",
    quantidade: master,
    observacao: ""
  };
}

function sincronizarDadosCotacaoComProdutos() {
  if (!Array.isArray(produtos) || !produtos.length || !Array.isArray(cotacao) || !cotacao.length) {
    return;
  }

  const mapa = new Map(
    produtos.map(produto => [String(produto.codigo || "").trim(), produto])
  );

  let alterou = false;

  cotacao = cotacao.map(item => {
    const produto = mapa.get(String(item.codigo || "").trim());
    if (!produto) return item;

    const atualizado = {
      ...item,
      descricao: String(produto.descricao || item.descricao || "").trim(),
      ean: String(produto.ean || item.ean || "").trim(),
      embalagem: String(produto.embalagem || item.embalagem || "").trim(),
      imagem: String(produto.imagem || item.imagem || "").trim(),
      qtdMaster: obterMasterProduto(produto),
      estoque: numeroSeguro(produto.estoque),
      codigoFornecedor: usuarioEhAdministrador()
        ? String(produto.codigoFornecedor || item.codigoFornecedor || "").trim()
        : "",
      fornecedor: usuarioEhAdministrador()
        ? String(produto.fornecedor || item.fornecedor || "").trim()
        : "",
      precoVenda: usuarioEhAdministrador() ? produto.precoVenda : null,
      codigoComprador: usuarioEhAdministrador() ? produto.codigoComprador : ""
    };

    atualizado.quantidade = normalizarQuantidadeMaster(
      item.quantidade,
      atualizado.qtdMaster
    );

    if (JSON.stringify(atualizado) !== JSON.stringify(item)) {
      alterou = true;
    }

    return atualizado;
  });

  if (alterou) {
    salvarCotacaoAtual();
    atualizarCotacaoV2();
  }
}

function carregarCotacaoDoPerfil() {
  if (perfilAtual !== "cliente" && perfilAtual !== "administrador") {
    cotacao = [];
    dadosCotacao = { cliente: "", cnpj: "" };
    atualizarCotacaoV2();
    return;
  }

  try {
    const salvo = JSON.parse(localStorage.getItem(chaveCotacaoAtual()));

    if (Array.isArray(salvo)) {
      cotacao = salvo;
      dadosCotacao = { cliente: "", cnpj: "" };
    } else {
      cotacao = Array.isArray(salvo?.itens) ? salvo.itens : [];
      dadosCotacao = {
        cliente: String(salvo?.dados?.cliente || ""),
        cnpj: String(salvo?.dados?.cnpj || "")
      };
    }
  } catch {
    cotacao = [];
    dadosCotacao = { cliente: "", cnpj: "" };
  }

  cotacao = cotacao.map(item => {
    const master = Math.max(1, numeroSeguro(item.qtdMaster) || 1);

    return {
      ...item,
      qtdMaster: master,
      quantidade: normalizarQuantidadeMaster(item.quantidade, master),
      observacao: String(item.observacao || ""),
      codigoFornecedor: usuarioEhAdministrador() ? String(item.codigoFornecedor || "") : "",
      fornecedor: usuarioEhAdministrador() ? String(item.fornecedor || "") : "",
      precoVenda: usuarioEhAdministrador() ? interpretarPrecoVenda(item.precoVenda) : null,
      codigoComprador: usuarioEhAdministrador() ? textoCadastro(item.codigoComprador) : ""
    };
  });

  sincronizarDadosCotacaoComProdutos();
  atualizarCotacaoV2();
}

function salvarCotacaoAtual() {
  if (perfilAtual !== "cliente" && perfilAtual !== "administrador") return;

  localStorage.setItem(
    chaveCotacaoAtual(),
    JSON.stringify({
      itens: cotacao,
      dados: dadosCotacao
    })
  );
}

function carregarHistoricoCotacoes() {
  if (perfilAtual !== "cliente" && perfilAtual !== "administrador") {
    historicoCotacoes = [];
    return;
  }

  try {
    const salvo = JSON.parse(localStorage.getItem(chaveHistoricoCotacaoAtual()));
    historicoCotacoes = Array.isArray(salvo) ? salvo : [];
  } catch {
    historicoCotacoes = [];
  }
}

function salvarHistoricoCotacoes() {
  if (perfilAtual !== "cliente" && perfilAtual !== "administrador") return;

  localStorage.setItem(
    chaveHistoricoCotacaoAtual(),
    JSON.stringify(historicoCotacoes.slice(0, LIMITE_HISTORICO_COTACOES))
  );
}

function adicionarProdutoCotacao(produto, card = null) {
  if (!cadastroProdutoValido(produto)) { mostrarToast("Corrija o código e a descrição na planilha antes de cotar."); return; }
  const codigo = String(produto.codigo || "").trim();
  const existente = cotacao.find(item => String(item.codigo || "").trim() === codigo);

  if (existente) {
    existente.quantidade += obterMasterProduto(existente);
  } else {
    cotacao.push(criarItemCotacao(produto));
  }

  salvarCotacaoAtual();
  atualizarCotacaoV2();

  if (card) {
    card.classList.remove("cotacao-adicionada-v2");
    void card.offsetWidth;
    card.classList.add("cotacao-adicionada-v2");

    setTimeout(() => {
      card.classList.remove("cotacao-adicionada-v2");
    }, 760);
  }

  animarCarrinhosCotacaoV2();
  mostrarToast("Produto adicionado à cotação.");
}

function removerItemCotacao(codigo) {
  const chave = String(codigo || "").trim();
  cotacao = cotacao.filter(item => String(item.codigo || "").trim() !== chave);
  salvarCotacaoAtual();
  atualizarCotacaoV2();
}

function alterarQuantidadeCotacao(codigo, novaQuantidade) {
  const item = cotacao.find(
    produto => String(produto.codigo || "").trim() === String(codigo || "").trim()
  );

  if (!item) return;

  item.quantidade = normalizarQuantidadeMaster(
    novaQuantidade,
    obterMasterProduto(item)
  );

  salvarCotacaoAtual();
  atualizarCotacaoV2(true, true);
}

function alterarObservacaoCotacao(codigo, observacao) {
  const item = cotacao.find(
    produto => String(produto.codigo || "").trim() === String(codigo || "").trim()
  );

  if (!item) return;

  item.observacao = String(observacao || "");
  salvarCotacaoAtual();
}

function mensagemEstoqueCotacao(item) {
  const estoque = Math.max(0, numeroSeguro(item.estoque));
  const master = obterMasterProduto(item);
  const quantidade = Number(item.quantidade || 0);

  if (estoque <= 0) {
    return {
      texto: "Verifique o estoque disponível antes de finalizar.",
      critico: true
    };
  }

  if (quantidade > estoque) {
    return {
      texto: "Quantidade acima do estoque informado. Verifique antes de finalizar.",
      critico: true
    };
  }

  const restante = estoque - quantidade;

  if (restante <= master * 3) {
    return {
      texto: "Estoque próximo do limite. Verifique antes de finalizar.",
      critico: false
    };
  }

  return null;
}

function renderizarListaCotacaoV2(preservarScroll = false) {
  const lista = document.getElementById("listaCotacaoV2");
  if (!lista) return;

  const scrollAnterior = preservarScroll ? lista.scrollTop : 0;

  if (!cotacao.length) {
    lista.innerHTML = `
      <div class="cotacao-vazia-v2">
        <div>
          <span>🛒</span>
          <strong>Seu carrinho está vazio.</strong>
          <p>Adicione produtos do catálogo para montar a cotação.</p>
        </div>
      </div>
    `;
    return;
  }

  lista.innerHTML = cotacao.map(item => {
    const aviso = mensagemEstoqueCotacao(item);

    return `
      <article class="cotacao-item-v2" data-codigo="${escapeHtmlCotacaoV2(item.codigo)}">
        <div class="cotacao-item-topo-v2">
          <div>
            <div class="cotacao-codigo-v2">Código ${escapeHtmlCotacaoV2(item.codigo || "-")}</div>
            <div class="cotacao-descricao-v2">${escapeHtmlCotacaoV2(item.descricao || "Descrição não informada")}</div>
          </div>

          <button class="cotacao-remover-v2" type="button"
            data-acao="remover" aria-label="Remover produto">×</button>
        </div>

        <div class="cotacao-dados-grid-v2">
          <span><b>EAN:</b> ${escapeHtmlCotacaoV2(item.ean || "-")}</span>
          <span><b>Embalagem:</b> ${escapeHtmlCotacaoV2(item.embalagem || "-")}</span>
          <span><b>QTD Master:</b> ${escapeHtmlCotacaoV2(item.qtdMaster || "1")}</span>
          <span><b>Estoque:</b> ${formatarNumeroCotacaoV2(item.estoque)}</span>
          ${
            usuarioEhAdministrador()
              ? `
                <span><b>Cód. Fornecedor:</b> ${escapeHtmlCotacaoV2(item.codigoFornecedor || "-")}</span>
                <span><b>Fornecedor:</b> ${escapeHtmlCotacaoV2(item.fornecedor || "-")}</span>
                <span><b>Preço de Venda:</b> ${exibirPrecoVenda(item.precoVenda)}</span>
                <span><b>Código do Comprador:</b> ${escapeHtmlCotacaoV2(item.codigoComprador || "Não informado")}</span>
              `
              : ""
          }
        </div>

        <div class="cotacao-quantidade-area-v2">
          <label>Quantidade desejada • múltiplos de ${escapeHtmlCotacaoV2(item.qtdMaster || 1)}</label>

          <div class="cotacao-stepper-v2">
            <button type="button" data-acao="menos" aria-label="Diminuir quantidade">−</button>
            <input type="number" min="${item.qtdMaster}" step="${item.qtdMaster}"
              value="${item.quantidade}" data-acao="quantidade" />
            <button type="button" data-acao="mais" aria-label="Aumentar quantidade">+</button>
          </div>
        </div>

        <div class="cotacao-observacao-v2">
          <label>Observação</label>
          <textarea data-acao="observacao" placeholder="Observação opcional">${escapeHtmlCotacaoV2(item.observacao || "")}</textarea>
        </div>

        ${
          aviso
            ? `<div class="cotacao-aviso-estoque-v2 ${aviso.critico ? "critico" : ""}">${escapeHtmlCotacaoV2(aviso.texto)}</div>`
            : ""
        }
      </article>
    `;
  }).join("");

  lista.querySelectorAll(".cotacao-item-v2").forEach(card => {
    const codigo = card.dataset.codigo;
    const item = cotacao.find(
      produto => String(produto.codigo || "").trim() === String(codigo || "").trim()
    );
    if (!item) return;

    card.querySelector('[data-acao="remover"]')?.addEventListener("click", () => {
      removerItemCotacao(codigo);
    });

    card.querySelector('[data-acao="menos"]')?.addEventListener("click", () => {
      alterarQuantidadeCotacao(
        codigo,
        Math.max(obterMasterProduto(item), item.quantidade - obterMasterProduto(item))
      );
    });

    card.querySelector('[data-acao="mais"]')?.addEventListener("click", () => {
      alterarQuantidadeCotacao(codigo, item.quantidade + obterMasterProduto(item));
    });

    card.querySelector('[data-acao="quantidade"]')?.addEventListener("change", event => {
      alterarQuantidadeCotacao(codigo, event.target.value);
    });

    card.querySelector('[data-acao="observacao"]')?.addEventListener("input", event => {
      alterarObservacaoCotacao(codigo, event.target.value);
    });
  });

  if (preservarScroll) {
    requestAnimationFrame(() => {
      lista.scrollTop = scrollAnterior;
    });
  }
}

function atualizarEstadoBotoesCotacaoV2() {
  document.querySelectorAll(".btn-adicionar-cotacao-v2").forEach(botao => {
    if (botao.disabled) return;
    const codigo = String(botao.dataset.codigo || "").trim();
    const presente = cotacao.some(
      item => String(item.codigo || "").trim() === codigo
    );

    botao.classList.toggle("no-carrinho", presente);
    botao.innerHTML = presente
      ? "✓ Na Cotação • Adicionar +1 Master"
      : "🛒 Adicionar à Cotação";
  });
}

function atualizarCotacaoV2(renderizarLista = true, preservarScroll = false) {
  const quantidadeItens = cotacao.length;
  const textoResumo = quantidadeItens
    ? `${quantidadeItens} produto${quantidadeItens === 1 ? "" : "s"} na cotação`
    : "Nenhum produto adicionado";

  const resumo = document.getElementById("resumoCotacaoV2");
  if (resumo) resumo.textContent = textoResumo;

  const total = document.getElementById("totalItensCotacaoV2");
  if (total) total.textContent = String(quantidadeItens);

  [
    document.getElementById("contadorCotacaoTopo"),
    document.getElementById("contadorCotacaoFlutuanteV2")
  ].forEach(contador => {
    if (contador) contador.textContent = String(quantidadeItens);
  });

  const cliente = document.getElementById("cotacaoClienteNomeV2");
  const cnpj = document.getElementById("cotacaoCnpjV2");

  if (cliente && document.activeElement !== cliente) {
    cliente.value = dadosCotacao.cliente || "";
  }

  if (cnpj && document.activeElement !== cnpj) {
    cnpj.value = dadosCotacao.cnpj || "";
  }

  if (renderizarLista) {
    renderizarListaCotacaoV2(preservarScroll);
  }

  atualizarEstadoBotoesCotacaoV2();
}

function abrirCotacaoV2() {
  document.getElementById("painelCotacaoV2")?.classList.add("aberto");
  document.getElementById("painelCotacaoV2")?.setAttribute("aria-hidden", "false");
  document.getElementById("overlayCotacaoV2")?.classList.add("aberto");
  document.getElementById("overlayCotacaoV2")?.setAttribute("aria-hidden", "false");
  document.body.classList.add("cotacao-v2-aberta");
  atualizarCotacaoV2();
}

function fecharCotacaoV2() {
  document.getElementById("painelCotacaoV2")?.classList.remove("aberto");
  document.getElementById("painelCotacaoV2")?.setAttribute("aria-hidden", "true");
  document.getElementById("overlayCotacaoV2")?.classList.remove("aberto");
  document.getElementById("overlayCotacaoV2")?.setAttribute("aria-hidden", "true");
  document.body.classList.remove("cotacao-v2-aberta");
}

function limparCotacaoV2(confirmar = true) {
  if (confirmar && cotacao.length) {
    const ok = window.confirm("Deseja limpar todos os itens da cotação?");
    if (!ok) return;
  }

  cotacao = [];
  dadosCotacao = { cliente: "", cnpj: "" };
  salvarCotacaoAtual();
  atualizarCotacaoV2();
  mostrarToast("Carrinho limpo.");
}

function animarCarrinhosCotacaoV2() {
  [
    document.getElementById("btnCotacaoTopo"),
    document.getElementById("btnCotacaoFlutuanteV2")
  ].forEach(botao => {
    if (!botao) return;
    botao.classList.remove("pulso");
    void botao.offsetWidth;
    botao.classList.add("pulso");

    setTimeout(() => {
      botao.classList.remove("pulso");
    }, 500);
  });
}

function escapeHtmlCotacaoV2(valor) {
  return String(valor ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatarNumeroCotacaoV2(valor) {
  const numero = numeroSeguro(valor);
  return Number.isFinite(numero)
    ? numero.toLocaleString("pt-BR")
    : "0";
}

function formatarCnpjCotacaoV2(valor) {
  const numeros = String(valor || "").replace(/\D/g, "").slice(0, 14);

  return numeros
    .replace(/^(\d{2})(\d)/, "$1.$2")
    .replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d)/, ".$1/$2")
    .replace(/(\d{4})(\d)/, "$1-$2");
}

function cnpjPreenchidoCotacaoV2(valor) {
  return String(valor || "").replace(/\D/g, "").length === 14;
}

function capturarDadosCotacaoV2() {
  dadosCotacao.cliente = String(
    document.getElementById("cotacaoClienteNomeV2")?.value || ""
  ).trim();

  dadosCotacao.cnpj = String(
    document.getElementById("cotacaoCnpjV2")?.value || ""
  ).trim();

  salvarCotacaoAtual();
}

function validarDadosPdfCotacaoV2() {
  capturarDadosCotacaoV2();

  if (!cotacao.length) {
    mostrarToast("Adicione produtos à cotação.");
    return false;
  }

  if (!dadosCotacao.cliente) {
    expandirDadosClienteCotacaoV2();
    alert("Informe a Razão Social da loja ou o Comprador responsável.");
    document.getElementById("cotacaoClienteNomeV2")?.focus();
    return false;
  }

  if (!cnpjPreenchidoCotacaoV2(dadosCotacao.cnpj)) {
    expandirDadosClienteCotacaoV2();
    alert("Informe o CNPJ com 14 dígitos.");
    document.getElementById("cotacaoCnpjV2")?.focus();
    return false;
  }

  return true;
}

function textoCotacaoParaCopiarV2() {
  const dataAtual = new Date().toLocaleDateString("pt-BR");
  const produtosDistintos = cotacao.length;
  const totalItens = cotacao.reduce(
    (total, item) => total + Math.max(0, Number(item.quantidade) || 0),
    0
  );

  const linhas = [
    "SOLICITAÇÃO DE COTAÇÃO",
    "",
    `Razão Social/Comprador: ${dadosCotacao.cliente || "-"}`,
    `CNPJ: ${dadosCotacao.cnpj || "-"}`,
    `Data: ${dataAtual}`,
    `Produtos distintos: ${produtosDistintos}`,
    `Total de itens solicitados: ${totalItens}`,
    "",
    "Código | Descrição | EAN | Quantidade",
    ""
  ];

  cotacao.forEach(item => {
    linhas.push(
      `${item.codigo || "-"} | ${item.descricao || "-"} | ${item.ean || "-"} | ${item.quantidade || 0}`
    );

    if (String(item.observacao || "").trim()) {
      linhas.push(`Observação: ${String(item.observacao).trim()}`);
    }
  });

  linhas.push(
    "",
    "Catálogo ilustrativo. Não caracteriza Pedido de Compra. A disponibilidade, preços e condições comerciais devem ser confirmados com o RCA antes da finalização."
  );

  return linhas.join("\n");
}

async function copiarCotacaoV2() {
  if (!validarDadosPdfCotacaoV2()) return;

  const texto = textoCotacaoParaCopiarV2();

  try {
    await navigator.clipboard.writeText(texto);
  } catch {
    const area = document.createElement("textarea");
    area.value = texto;
    document.body.appendChild(area);
    area.select();
    document.execCommand("copy");
    area.remove();
  }

  registrarHistoricoCotacaoV2("Cotação copiada");
  mostrarToast("Cotação copiada.");
  abrirModalPosCotacaoV2();
}

function nomeArquivoCotacaoV2() {
  const base = String(dadosCotacao.cliente || "COTACAO")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 90)
    .toUpperCase();

  return `${base || "COTACAO"}.pdf`;
}

async function gerarPdfCotacaoV2() {
  if (!validarDadosPdfCotacaoV2()) return;

  if (!window.jspdf?.jsPDF || typeof window.jspdf.jsPDF !== "function") {
    alert("Não foi possível carregar o gerador de PDF.");
    return;
  }

  if (typeof window.jspdf.jsPDF.API.autoTable !== "function") {
    alert("Não foi possível carregar o recurso de tabela do PDF.");
    return;
  }

  mostrarToast("Preparando PDF da cotação...");

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF("p", "mm", "a4");
  const larguraPagina = doc.internal.pageSize.getWidth();
  const alturaPagina = doc.internal.pageSize.getHeight();
  const dataAtual = new Date().toLocaleDateString("pt-BR");
  const produtosDistintos = cotacao.length;
  const totalItens = cotacao.reduce(
    (total, item) => total + Math.max(0, Number(item.quantidade) || 0),
    0
  );

  const [logoPdf, ...imagensPdf] = await Promise.all([
    carregarImagemProdutoParaPdf("Logos/Eldorado.png", false),
    ...cotacao.map(item =>
      carregarImagemProdutoParaPdf(
        caminhoImagemProduto(item.imagem),
        true
      )
    )
  ]);

  if (logoPdf?.dataUrl) {
    try {
      const maxW = 31;
      const maxH = 15;
      const proporcao = logoPdf.largura / Math.max(1, logoPdf.altura);
      let w = maxW;
      let h = w / proporcao;
      if (h > maxH) {
        h = maxH;
        w = h * proporcao;
      }
      doc.addImage(logoPdf.dataUrl, logoPdf.formato, 11, 8, w, h);
    } catch {}
  }

  doc.setFont("helvetica", "bold");
  doc.setTextColor(25, 32, 28);
  doc.setFontSize(16);
  doc.text("SOLICITAÇÃO DE COTAÇÃO", 11, 30);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.8);
  doc.setTextColor(55, 62, 58);

  let yInfo = 38;
  const info = [
    `Razão Social/Comprador: ${dadosCotacao.cliente}`,
    `CNPJ: ${dadosCotacao.cnpj}`,
    `Data: ${dataAtual}`,
    `Produtos distintos: ${produtosDistintos}`,
    `Total de itens solicitados: ${totalItens}`
  ];

  info.forEach(linha => {
    doc.text(linha, 11, yInfo, { maxWidth: 188 });
    yInfo += 5;
  });

  const body = cotacao.map(item => [
    "",
    item.codigo || "-",
    String(item.observacao || "").trim()
      ? `${item.descricao || "-"}\nObs.: ${String(item.observacao).trim()}`
      : (item.descricao || "-"),
    item.ean || "-",
    String(item.quantidade || 0)
  ]);

  doc.autoTable({
    startY: yInfo + 4,
    head: [["Imagem", "Código", "Descrição", "EAN", "Quantidade"]],
    body,
    theme: "striped",
    showHead: "everyPage",
    margin: { left: 11, right: 11, top: 14, bottom: 17 },
    tableWidth: "auto",
    styles: {
      font: "helvetica",
      fontSize: 6.5,
      cellPadding: { top: 1.4, right: 1.4, bottom: 1.4, left: 1.4 },
      valign: "middle",
      textColor: [72, 77, 74],
      minCellHeight: 10,
      overflow: "linebreak",
      lineWidth: 0
    },
    headStyles: {
      fillColor: [0, 153, 61],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      halign: "left",
      minCellHeight: 7
    },
    alternateRowStyles: {
      fillColor: [242, 243, 242]
    },
    columnStyles: {
      0: { cellWidth: 14, halign: "center" },
      1: { cellWidth: 22 },
      2: { cellWidth: 84 },
      3: { cellWidth: 42 },
      4: { cellWidth: 24, halign: "center" }
    },
    didDrawCell: data => {
      if (data.section !== "body" || data.column.index !== 0) return;

      const imagem = imagensPdf[data.row.index];
      if (!imagem?.dataUrl) return;

      try {
        const margem = 1;
        const maxW = Math.max(1, data.cell.width - margem * 2);
        const maxH = Math.max(1, data.cell.height - margem * 2);
        const proporcao = imagem.largura / Math.max(1, imagem.altura);
        let w = maxW;
        let h = w / proporcao;

        if (h > maxH) {
          h = maxH;
          w = h * proporcao;
        }

        const x = data.cell.x + (data.cell.width - w) / 2;
        const y = data.cell.y + (data.cell.height - h) / 2;

        doc.addImage(imagem.dataUrl, imagem.formato, x, y, w, h);
      } catch {}
    },
    didDrawPage: data => {
      const pagina = doc.internal.getNumberOfPages();

      if (pagina > 1) {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.2);
        doc.setTextColor(40, 50, 44);
        doc.text("SOLICITAÇÃO DE COTAÇÃO", 11, 9);
      }

      doc.setDrawColor(222, 226, 223);
      doc.line(11, alturaPagina - 12, larguraPagina - 11, alturaPagina - 12);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(5.8);
      doc.setTextColor(73, 78, 75);
      doc.text(
        "Catálogo ilustrativo. Não caracteriza Pedido de Compra. A disponibilidade, preços e condições comerciais devem ser confirmados com o RCA antes da finalização.",
        11,
        alturaPagina - 7,
        { maxWidth: larguraPagina - 40 }
      );

      doc.setFont("helvetica", "bold");
      doc.text(
        `Página ${pagina}`,
        larguraPagina - 11,
        alturaPagina - 7,
        { align: "right" }
      );
    }
  });

  doc.save(nomeArquivoCotacaoV2());

  registrarHistoricoCotacaoV2("PDF gerado");
  mostrarToast("Cotação em PDF gerada.");
  abrirModalPosCotacaoV2();
}

function registrarHistoricoCotacaoV2(tipo) {
  if (!cotacao.length) return;

  capturarDadosCotacaoV2();

  const entrada = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    criadoEm: new Date().toISOString(),
    tipo: String(tipo || "Cotação"),
    cliente: dadosCotacao.cliente || "",
    cnpj: dadosCotacao.cnpj || "",
    perfil: perfilAtual,
    itens: cotacao.map(item => ({
      ...item,
      codigoFornecedor: usuarioEhAdministrador() ? item.codigoFornecedor : "",
      fornecedor: usuarioEhAdministrador() ? item.fornecedor : "",
      precoVenda: usuarioEhAdministrador() ? interpretarPrecoVenda(item.precoVenda) : null,
      codigoComprador: usuarioEhAdministrador() ? textoCadastro(item.codigoComprador) : ""
    }))
  };

  historicoCotacoes.unshift(entrada);
  historicoCotacoes = historicoCotacoes.slice(0, LIMITE_HISTORICO_COTACOES);
  salvarHistoricoCotacoes();
}

function abrirHistoricoCotacoesV2() {
  carregarHistoricoCotacoes();
  renderizarHistoricoCotacoesV2();

  document.getElementById("modalHistoricoCotacoesV2")?.classList.add("aberto");
  document.getElementById("modalHistoricoCotacoesV2")?.setAttribute("aria-hidden", "false");
}

function fecharHistoricoCotacoesV2() {
  document.getElementById("modalHistoricoCotacoesV2")?.classList.remove("aberto");
  document.getElementById("modalHistoricoCotacoesV2")?.setAttribute("aria-hidden", "true");
}

function renderizarHistoricoCotacoesV2() {
  const lista = document.getElementById("listaHistoricoCotacoesV2");
  if (!lista) return;

  if (!historicoCotacoes.length) {
    lista.innerHTML = `
      <div class="cotacao-historico-vazio-v2">
        <strong>Nenhuma cotação finalizada ainda.</strong>
        <p>Ao copiar ou gerar um PDF, uma cópia ficará registrada aqui.</p>
      </div>
    `;
    return;
  }

  lista.innerHTML = historicoCotacoes.map(entrada => {
    const data = new Date(entrada.criadoEm);
    const dataTexto = Number.isNaN(data.getTime())
      ? "-"
      : data.toLocaleString("pt-BR");

    return `
      <article class="cotacao-historico-item-v2" data-id="${escapeHtmlCotacaoV2(entrada.id)}">
        <strong>${escapeHtmlCotacaoV2(entrada.cliente || "Cotação sem identificação")}</strong>
        <p>${escapeHtmlCotacaoV2(entrada.tipo)} • ${escapeHtmlCotacaoV2(dataTexto)}</p>
        <p>${entrada.itens?.length || 0} produto${entrada.itens?.length === 1 ? "" : "s"}${entrada.cnpj ? ` • CNPJ ${escapeHtmlCotacaoV2(entrada.cnpj)}` : ""}</p>

        <div class="cotacao-historico-acoes-v2">
          <button type="button" data-acao="reabrir">Reabrir cotação</button>
          <button type="button" data-acao="excluir">Excluir</button>
        </div>
      </article>
    `;
  }).join("");

  lista.querySelectorAll(".cotacao-historico-item-v2").forEach(card => {
    const id = card.dataset.id;

    card.querySelector('[data-acao="reabrir"]')?.addEventListener("click", () => {
      reabrirCotacaoHistoricoV2(id);
    });

    card.querySelector('[data-acao="excluir"]')?.addEventListener("click", () => {
      excluirCotacaoHistoricoV2(id);
    });
  });
}

function reabrirCotacaoHistoricoV2(id) {
  const entrada = historicoCotacoes.find(item => item.id === id);
  if (!entrada) return;

  if (cotacao.length) {
    const ok = window.confirm(
      "Reabrir esta cotação substituirá o carrinho atual. Deseja continuar?"
    );
    if (!ok) return;
  }

  cotacao = (entrada.itens || []).map(item => ({
    ...item,
    codigoFornecedor: usuarioEhAdministrador() ? String(item.codigoFornecedor || "") : "",
    fornecedor: usuarioEhAdministrador() ? String(item.fornecedor || "") : "",
    precoVenda: usuarioEhAdministrador() ? interpretarPrecoVenda(item.precoVenda) : null,
    codigoComprador: usuarioEhAdministrador() ? textoCadastro(item.codigoComprador) : ""
  }));

  dadosCotacao = {
    cliente: String(entrada.cliente || ""),
    cnpj: String(entrada.cnpj || "")
  };

  sincronizarDadosCotacaoComProdutos();
  salvarCotacaoAtual();
  atualizarCotacaoV2();
  fecharHistoricoCotacoesV2();
  abrirCotacaoV2();
  mostrarToast("Cotação reaberta.");
}

function excluirCotacaoHistoricoV2(id) {
  const ok = window.confirm("Excluir esta cotação do histórico?");
  if (!ok) return;

  historicoCotacoes = historicoCotacoes.filter(item => item.id !== id);
  salvarHistoricoCotacoes();
  renderizarHistoricoCotacoesV2();
}

function abrirModalPosCotacaoV2() {
  document.getElementById("modalPosCotacaoV2")?.classList.add("aberto");
  document.getElementById("modalPosCotacaoV2")?.setAttribute("aria-hidden", "false");
}

function fecharModalPosCotacaoV2() {
  document.getElementById("modalPosCotacaoV2")?.classList.remove("aberto");
  document.getElementById("modalPosCotacaoV2")?.setAttribute("aria-hidden", "true");
}

function atualizarEstadoDadosClienteCotacaoV2() {
  const area = document.getElementById("cotacaoClienteV2");
  const botao = document.getElementById("btnToggleDadosCotacaoV2");
  if (!area || !botao) return;

  const recolhido = area.classList.contains("recolhido-mobile");
  botao.setAttribute("aria-expanded", recolhido ? "false" : "true");
  const seta = botao.querySelector("b");
  if (seta) seta.textContent = recolhido ? "⌄" : "⌃";
}

function expandirDadosClienteCotacaoV2() {
  const area = document.getElementById("cotacaoClienteV2");
  area?.classList.remove("recolhido-mobile");
  atualizarEstadoDadosClienteCotacaoV2();
}

function alternarDadosClienteCotacaoV2() {
  const area = document.getElementById("cotacaoClienteV2");
  if (!area) return;
  area.classList.toggle("recolhido-mobile");
  atualizarEstadoDadosClienteCotacaoV2();
}

function configurarCotacaoV2() {
  const areaClienteCotacao = document.getElementById("cotacaoClienteV2");
  if (areaClienteCotacao && window.matchMedia("(max-width: 700px)").matches) {
    areaClienteCotacao.classList.add("recolhido-mobile");
  }
  atualizarEstadoDadosClienteCotacaoV2();

  document.getElementById("btnToggleDadosCotacaoV2")?.addEventListener("click", alternarDadosClienteCotacaoV2);
  document.getElementById("btnCotacaoTopo")?.addEventListener("click", abrirCotacaoV2);
  document.getElementById("btnCotacaoFlutuanteV2")?.addEventListener("click", abrirCotacaoV2);
  document.getElementById("btnFecharCotacaoV2")?.addEventListener("click", fecharCotacaoV2);
  document.getElementById("overlayCotacaoV2")?.addEventListener("click", fecharCotacaoV2);

  document.getElementById("btnCopiarCotacaoV2")?.addEventListener("click", copiarCotacaoV2);
  document.getElementById("btnGerarPdfCotacaoV2")?.addEventListener("click", gerarPdfCotacaoV2);
  document.getElementById("btnLimparCotacaoV2")?.addEventListener("click", () => limparCotacaoV2(true));

  document.getElementById("btnHistoricoCotacoes")?.addEventListener("click", () => {
    fecharMenu();
    abrirHistoricoCotacoesV2();
  });

  document.getElementById("btnAbrirHistoricoCotacaoV2")?.addEventListener("click", abrirHistoricoCotacoesV2);
  document.getElementById("btnFecharHistoricoCotacoesV2")?.addEventListener("click", fecharHistoricoCotacoesV2);

  document.getElementById("modalHistoricoCotacoesV2")?.addEventListener("click", event => {
    if (event.target.id === "modalHistoricoCotacoesV2") {
      fecharHistoricoCotacoesV2();
    }
  });

  document.getElementById("btnManterCotacaoV2")?.addEventListener("click", fecharModalPosCotacaoV2);

  document.getElementById("btnLimparAposCotacaoV2")?.addEventListener("click", () => {
    fecharModalPosCotacaoV2();
    limparCotacaoV2(false);
  });

  document.getElementById("modalPosCotacaoV2")?.addEventListener("click", event => {
    if (event.target.id === "modalPosCotacaoV2") {
      fecharModalPosCotacaoV2();
    }
  });

  const cliente = document.getElementById("cotacaoClienteNomeV2");
  const cnpj = document.getElementById("cotacaoCnpjV2");

  cliente?.addEventListener("input", () => {
    dadosCotacao.cliente = cliente.value;
    salvarCotacaoAtual();
  });

  cnpj?.addEventListener("input", () => {
    const formatado = formatarCnpjCotacaoV2(cnpj.value);
    cnpj.value = formatado;
    dadosCotacao.cnpj = formatado;
    salvarCotacaoAtual();
  });

  const lista = document.getElementById("listaCotacaoV2");
  lista?.addEventListener("wheel", event => {
    event.stopPropagation();
  }, { passive: true });

  lista?.addEventListener("touchmove", event => {
    event.stopPropagation();
  }, { passive: true });

  atualizarCotacaoV2();
}


async function aplicarMelhoriasCameraScanner(stream) {
  scannerTrack = stream.getVideoTracks()[0] || null;

  if (!scannerTrack) return;

  const capabilities = typeof scannerTrack.getCapabilities === "function"
    ? scannerTrack.getCapabilities()
    : {};

  const advanced = [];

  if (Array.isArray(capabilities.focusMode) && capabilities.focusMode.includes("continuous")) {
    advanced.push({ focusMode: "continuous" });
  }

  if (Array.isArray(capabilities.exposureMode) && capabilities.exposureMode.includes("continuous")) {
    advanced.push({ exposureMode: "continuous" });
  }

  if (Array.isArray(capabilities.whiteBalanceMode) && capabilities.whiteBalanceMode.includes("continuous")) {
    advanced.push({ whiteBalanceMode: "continuous" });
  }

  if (capabilities.zoom) {
    const zoomInicial = Math.min(
      Number(capabilities.zoom.max || 1),
      Math.max(Number(capabilities.zoom.min || 1), 1.35)
    );

    advanced.push({ zoom: zoomInicial });
  }

  if (advanced.length && typeof scannerTrack.applyConstraints === "function") {
    try {
      await scannerTrack.applyConstraints({ advanced });
    } catch (erro) {
      console.warn("Alguns controles avançados da câmera não foram aplicados.", erro);
    }
  }
}

function configurarControlesScanner() {
  const capabilities = scannerTrack?.getCapabilities?.() || {};
  const settings = scannerTrack?.getSettings?.() || {};
  const zoomArea = document.getElementById("scannerZoomArea");
  const zoomInput = document.getElementById("scannerZoom");
  const flashButton = document.getElementById("scannerFlash");

  if (capabilities.zoom) {
    const min = Number(capabilities.zoom.min || 1);
    const max = Number(capabilities.zoom.max || min);
    const step = Number(capabilities.zoom.step || 0.1);
    const atual = Number(settings.zoom || min);

    zoomInput.min = String(min);
    zoomInput.max = String(max);
    zoomInput.step = String(step);
    zoomInput.value = String(atual);

    zoomArea.classList.remove("oculto");
    atualizarTextoZoomScanner(atual);
  } else {
    zoomArea.classList.add("oculto");
  }

  flashButton.disabled = !capabilities.torch;
  atualizarBotaoFlashScanner();
}

async function alterarZoomScanner(valor) {
  if (!scannerTrack) return;

  const capabilities = scannerTrack.getCapabilities?.() || {};
  if (!capabilities.zoom) return;

  const min = Number(capabilities.zoom.min || 1);
  const max = Number(capabilities.zoom.max || min);
  const zoom = Math.min(max, Math.max(min, Number(valor)));

  try {
    await scannerTrack.applyConstraints({
      advanced: [{ zoom }]
    });

    document.getElementById("scannerZoom").value = String(zoom);
    atualizarTextoZoomScanner(zoom);
  } catch (erro) {
    console.warn("Não foi possível alterar o zoom.", erro);
  }
}

function atualizarTextoZoomScanner(valor) {
  document.getElementById("scannerZoomValor").innerText =
    `${Number(valor).toFixed(1)}×`;
}

async function alternarFlashScanner() {
  if (!scannerTrack || document.getElementById("scannerFlash").disabled) return;

  scannerTorchLigado = !scannerTorchLigado;

  try {
    await scannerTrack.applyConstraints({
      advanced: [{ torch: scannerTorchLigado }]
    });
  } catch (erro) {
    scannerTorchLigado = false;
    console.warn("O flash não está disponível neste dispositivo.", erro);
  }

  atualizarBotaoFlashScanner();
}

function atualizarBotaoFlashScanner() {
  document
    .getElementById("scannerFlash")
    .classList.toggle("ativo", scannerTorchLigado);
}

async function focarScanner(evento) {
  if (!scannerTrack) return;

  const capabilities = scannerTrack.getCapabilities?.() || {};
  const advanced = [];

  if (Array.isArray(capabilities.focusMode)) {
    if (capabilities.focusMode.includes("single-shot")) {
      advanced.push({ focusMode: "single-shot" });
    } else if (capabilities.focusMode.includes("continuous")) {
      advanced.push({ focusMode: "continuous" });
    }
  }

  if (evento && capabilities.pointsOfInterest) {
    const area = document.getElementById("scannerVideoArea");
    const rect = area.getBoundingClientRect();

    advanced.push({
      pointsOfInterest: [{
        x: Math.min(1, Math.max(0, (evento.clientX - rect.left) / rect.width)),
        y: Math.min(1, Math.max(0, (evento.clientY - rect.top) / rect.height))
      }]
    });
  }

  if (!advanced.length) {
    mostrarToast("Foco automático ativo.");
    return;
  }

  try {
    await scannerTrack.applyConstraints({ advanced });
    mostrarToast("Foco ajustado.");
  } catch (erro) {
    console.warn("Foco manual não suportado.", erro);
    mostrarToast("Foco automático ativo.");
  }
}

function alternarScannerHorizontal() {
  scannerHorizontalAtivo = !scannerHorizontalAtivo;

  document
    .getElementById("modalScanner")
    .classList.toggle("modo-horizontal", scannerHorizontalAtivo);

  document.querySelector("#scannerHorizontal small").innerText =
    scannerHorizontalAtivo ? "Padrão" : "Horizontal";
}

async function abrirScanner() {
  if (!navigator.mediaDevices?.getUserMedia) {
    alert("Este navegador não permite acessar a câmera.");
    return;
  }

  const modal = document.getElementById("modalScanner");
  const video = document.getElementById("videoScanner");
  const status = document.getElementById("scannerStatus");

  modal.classList.add("aberto");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("scanner-aberto");

  scannerAtivo = true;
  scannerTorchLigado = false;
  status.innerText = "Preparando câmera...";

  try {
    scannerStream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: "environment" },
        width: { ideal: 3840, min: 1280 },
        height: { ideal: 2160, min: 720 },
        frameRate: { ideal: 30, min: 20 },
        advanced: [
          { focusMode: "continuous" },
          { exposureMode: "continuous" },
          { whiteBalanceMode: "continuous" }
        ]
      }
    });

    await aplicarMelhoriasCameraScanner(scannerStream);

    video.srcObject = scannerStream;
    video.setAttribute("playsinline", "true");
    video.muted = true;
    await video.play();

    configurarControlesScanner();
    status.innerText = "Posicione o código dentro da moldura";
    iniciarLeituraScanner();
  } catch (erro) {
    console.error(erro);
    fecharScanner();
    alert("Não foi possível acessar a câmera. Verifique a permissão do navegador.");
  }
}

function iniciarLeituraScanner() {
  pararLeitoresScanner();

  if ("BarcodeDetector" in window) {
    iniciarDetectorNativoScanner();
    return;
  }

  iniciarLeitorZXingScanner();
}

async function iniciarDetectorNativoScanner() {
  try {
    const suportados = await BarcodeDetector.getSupportedFormats();
    const preferidos = [
      "ean_13",
      "ean_8",
      "upc_a",
      "upc_e",
      "code_128",
      "code_39",
      "itf"
    ].filter(formato => suportados.includes(formato));

    scannerDetector = new BarcodeDetector({
      formats: preferidos.length ? preferidos : suportados
    });

    const video = document.getElementById("videoScanner");

    const detectar = async () => {
      if (!scannerAtivo || !scannerDetector) return;

      try {
        if (video.readyState >= 2) {
          const codigos = await scannerDetector.detect(video);

          if (codigos.length) {
            processarCodigoScanner(codigos[0].rawValue);
            return;
          }
        }
      } catch (erro) {
        console.debug("Falha temporária na leitura do frame.", erro);
      }

      scannerAnimationFrame = requestAnimationFrame(detectar);
    };

    detectar();
  } catch (erro) {
    console.warn("Detector nativo indisponível. Tentando ZXing.", erro);
    iniciarLeitorZXingScanner();
  }
}

async function iniciarLeitorZXingScanner() {
  if (!window.ZXingBrowser?.BrowserMultiFormatReader) {
    document.getElementById("scannerStatus").innerText =
      "Leitor indisponível neste navegador";
    return;
  }

  try {
    scannerLeitorZXing = new ZXingBrowser.BrowserMultiFormatReader();

    scannerControleZXing = await scannerLeitorZXing.decodeFromVideoElement(
      document.getElementById("videoScanner"),
      (resultado, erro) => {
        if (!scannerAtivo) return;

        const codigo = resultado?.getText
          ? resultado.getText()
          : resultado?.text;

        if (codigo) {
          processarCodigoScanner(codigo);
        }

        if (erro && erro.name !== "NotFoundException") {
          console.debug("Leitura ZXing:", erro);
        }
      }
    );
  } catch (erro) {
    console.error(erro);
    document.getElementById("scannerStatus").innerText =
      "Não foi possível iniciar o leitor";
  }
}

function processarCodigoScanner(codigo) {
  const valor = String(codigo || "").trim();
  const agora = Date.now();

  if (!valor) return;

  if (
    valor === ultimoCodigoScanner &&
    agora - ultimoCodigoScannerEm < 1800
  ) {
    return;
  }

  ultimoCodigoScanner = valor;
  ultimoCodigoScannerEm = agora;

  if (navigator.vibrate) {
    navigator.vibrate(80);
  }

  document.getElementById("buscaPrincipal").value = valor;
  paginaAtual = 1;
  aplicarFiltros();
  mostrarToast(`Código lido: ${valor}`);
  fecharScanner();
}

function pararLeitoresScanner() {
  if (scannerAnimationFrame) {
    cancelAnimationFrame(scannerAnimationFrame);
    scannerAnimationFrame = null;
  }

  scannerDetector = null;

  if (scannerControleZXing?.stop) {
    try {
      scannerControleZXing.stop();
    } catch {}
  }

  scannerControleZXing = null;

  if (scannerLeitorZXing?.reset) {
    try {
      scannerLeitorZXing.reset();
    } catch {}
  }

  scannerLeitorZXing = null;
}

function fecharScanner() {
  scannerAtivo = false;
  pararLeitoresScanner();

  if (scannerTrack && scannerTorchLigado) {
    scannerTrack
      .applyConstraints({ advanced: [{ torch: false }] })
      .catch(() => {});
  }

  if (scannerStream) {
    scannerStream.getTracks().forEach(track => track.stop());
  }

  scannerStream = null;
  scannerTrack = null;
  scannerTorchLigado = false;

  const video = document.getElementById("videoScanner");
  video.pause();
  video.srcObject = null;

  const modal = document.getElementById("modalScanner");
  modal.classList.remove("aberto");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("scanner-aberto");
}


function obterRotuloCategoriaAtual() {
  return categoriaAtual === "todos" ? "Todas as Categorias" : categoriaAtual;
}

function carregarImagemProdutoParaPdf(caminho, fundoBranco = true) {
  return new Promise(resolve => {
    if (!caminho) return resolve(null);

    const img = new Image();
    img.crossOrigin = "anonymous";

    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        const limite = 420;
        const w0 = img.naturalWidth || img.width;
        const h0 = img.naturalHeight || img.height;
        const escala = Math.min(1, limite / Math.max(w0, h0));

        canvas.width = Math.max(1, Math.round(w0 * escala));
        canvas.height = Math.max(1, Math.round(h0 * escala));

        const ctx = canvas.getContext("2d");
        if (fundoBranco) {
          ctx.fillStyle = "#fff";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        resolve({
          dataUrl: canvas.toDataURL(fundoBranco ? "image/jpeg" : "image/png", fundoBranco ? 0.9 : 1),
          largura: canvas.width,
          altura: canvas.height,
          formato: fundoBranco ? "JPEG" : "PNG"
        });
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => resolve(null);
    img.src = caminho;
  });
}

async function carregarLogoCatalogoParaPdf() {
  const logo = document.getElementById("logoCatalogo");
  return carregarImagemProdutoParaPdf(
    logo?.getAttribute("src") || "Logos/Eldorado.png",
    false
  );
}

function desenharFundoPdf(doc) {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();

  doc.setFillColor(249, 251, 249);
  doc.rect(0, 0, w, h, "F");

  doc.setFillColor(237, 245, 239);
  doc.circle(-10, 65, 35, "F");

  doc.setFillColor(248, 239, 231);
  doc.circle(w + 6, 100, 28, "F");

  doc.setFillColor(243, 247, 244);
  doc.circle(w - 15, h - 18, 38, "F");
}

function desenharCabecalhoPdf(doc, categoria, logoPdf) {
  const w = doc.internal.pageSize.getWidth();

  doc.setFillColor(0, 96, 52);
  doc.roundedRect(8, 7, w - 16, 32, 4, 4, "F");

  doc.setFillColor(255, 107, 26);
  doc.roundedRect(8, 36.4, w - 16, 2.6, 1.3, 1.3, "F");

  if (logoPdf?.dataUrl) {
    doc.setFillColor(255,255,255);
    doc.roundedRect(13, 11, 35, 20, 2.5, 2.5, "F");

    const s = Math.min(31 / logoPdf.largura, 17 / logoPdf.altura);
    const lw = logoPdf.largura * s;
    const lh = logoPdf.altura * s;

    try {
      doc.addImage(
        logoPdf.dataUrl,
        logoPdf.formato || "PNG",
        13 + (35 - lw) / 2,
        11 + (20 - lh) / 2,
        lw,
        lh,
        undefined,
        "FAST"
      );
    } catch {}
  }

  doc.setTextColor(255,255,255);
  doc.setFont("helvetica","bold");
  doc.setFontSize(17);
  doc.text("CATÁLOGO ELDORADO", 54, 17);

  doc.setFont("helvetica","normal");
  doc.setFontSize(8);
  doc.setTextColor(225,241,231);
  doc.text("Seleção de produtos", 54, 23);

  doc.setFillColor(255,255,255);
  doc.roundedRect(54, 26, 96, 7, 3, 3, "F");

  doc.setTextColor(0,96,52);
  doc.setFont("helvetica","bold");
  doc.setFontSize(8.3);
  doc.text(
    String(categoria || "Todas as Categorias").toUpperCase(),
    102,
    30.8,
    { align: "center", maxWidth: 91 }
  );

  doc.setTextColor(0,0,0);
}

function desenharResumoPdf(doc, info) {
  const y = 43;

  doc.setFillColor(255,255,255);
  doc.setDrawColor(226,233,228);
  doc.roundedRect(8, y, 194, 12, 2.5, 2.5, "FD");

  doc.setFont("helvetica","bold");
  doc.setFontSize(7.1);
  doc.setTextColor(0,96,52);
  doc.text(`${info.total} PRODUTOS`, 12, y + 5);

  doc.setFont("helvetica","normal");
  doc.setTextColor(75,82,78);
  doc.setFontSize(6.4);
  doc.text(`Atualizado em ${info.data}`, 47, y + 5);
  doc.text(`Estoque: ${info.estoque}`, 87, y + 5, { maxWidth: 48 });

  let linha = "";
  if (info.busca) linha += `Busca: ${info.busca}`;
  if (info.codigoFornecedor) {
    linha += `${linha ? " • " : ""}Cód. Fornecedor: ${info.codigoFornecedor}`;
  }

  if (linha) {
    doc.setFontSize(6.1);
    doc.text(linha, 12, y + 9.4, { maxWidth: 183 });
  }
}

function limitarTextoPdf(doc, texto, largura, maxLinhas = 2) {
  const linhas = doc.splitTextToSize(String(texto || ""), largura);
  if (linhas.length <= maxLinhas) return linhas;

  const saida = linhas.slice(0, maxLinhas);
  let ultima = saida[maxLinhas - 1];

  while (doc.getTextWidth(`${ultima}...`) > largura && ultima.length > 1) {
    ultima = ultima.slice(0, -1);
  }

  saida[maxLinhas - 1] = `${ultima.trim()}...`;
  return saida;
}

function desenharCardProdutoPdf(doc, produto, imagem, x, y, w, h) {
  doc.setFillColor(232,237,234);
  doc.roundedRect(x + .7, y + .8, w, h, 2.2, 2.2, "F");

  doc.setFillColor(255,255,255);
  doc.setDrawColor(222,229,224);
  doc.roundedRect(x, y, w, h, 2.2, 2.2, "FD");

  doc.setFillColor(0,103,56);
  doc.roundedRect(x, y, w, 5.3, 2.2, 2.2, "F");
  doc.rect(x, y + 3.1, w, 2.2, "F");

  doc.setTextColor(255,255,255);
  doc.setFont("helvetica","bold");
  doc.setFontSize(5.7);
  doc.text(`CÓD. ${produto.codigo || "-"}`, x + 2, y + 3.7);

  const imgX = x + 1.8;
  const imgY = y + 6.7;
  const imgW = w - 3.6;
  const imgH = 20.5;

  doc.setFillColor(250,251,250);
  doc.setDrawColor(231,235,232);
  doc.roundedRect(imgX, imgY, imgW, imgH, 1.6, 1.6, "FD");

  if (imagem?.dataUrl) {
    const s = Math.min((imgW - 1.2) / imagem.largura, (imgH - 1.2) / imagem.altura);
    const iw = imagem.largura * s;
    const ih = imagem.altura * s;

    try {
      doc.addImage(
        imagem.dataUrl,
        imagem.formato || "JPEG",
        imgX + (imgW - iw) / 2,
        imgY + (imgH - ih) / 2,
        iw,
        ih,
        undefined,
        "FAST"
      );
    } catch {}
  }

  let cy = imgY + imgH + 3;

  doc.setFont("helvetica","bold");
  doc.setFontSize(5.5);
  doc.setTextColor(40,46,43);

  const desc = limitarTextoPdf(
    doc,
    produto.descricao || "Descrição não informada",
    w - 4.2,
    2
  );

  doc.text(desc, x + 2.1, cy);
  cy += desc.length * 2.55 + .8;

  doc.setDrawColor(235,239,236);
  doc.line(x + 2, cy, x + w - 2, cy);
  cy += 2;

  doc.setFontSize(4.7);

  doc.setFont("helvetica","bold");
  doc.setTextColor(0,103,56);
  doc.text("EAN", x + 2.1, cy);

  doc.setFont("helvetica","normal");
  doc.setTextColor(72,79,75);
  doc.text(String(produto.ean || "-"), x + 8.5, cy, { maxWidth: w - 10.5 });
  cy += 2.7;

  doc.setFont("helvetica","bold");
  doc.setTextColor(0,103,56);
  doc.text("EMB.", x + 2.1, cy);

  doc.setFont("helvetica","normal");
  doc.setTextColor(72,79,75);
  doc.text(String(produto.embalagem || "-"), x + 10.5, cy, { maxWidth: 20 });

  doc.setFont("helvetica","bold");
  doc.setTextColor(0,103,56);
  doc.text(
    `MASTER ${produto.qtdMaster || "-"}`,
    x + w - 2.1,
    cy,
    { align: "right" }
  );

  doc.setTextColor(0,0,0);
}

function desenharRodapePdf(doc) {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();

  doc.setDrawColor(222,229,224);
  doc.line(8, h - 9, w - 8, h - 9);

  doc.setFont("helvetica","normal");
  doc.setFontSize(6);
  doc.setTextColor(100,108,104);

  doc.text(
    "Catálogo ilustrativo • Consulte disponibilidade, preços e condições comerciais com o RCA.",
    8,
    h - 5
  );

  doc.setFont("helvetica","bold");
  doc.text(`Página ${doc.internal.getNumberOfPages()}`, w - 8, h - 5, { align: "right" });

  doc.setTextColor(0,0,0);
}

async function gerarPdfProdutosFiltrados() {
  if (!produtosFiltrados.length) {
    alert("Nenhum produto encontrado com os filtros atuais.");
    return;
  }

  if (!window.jspdf?.jsPDF) {
    alert("Não foi possível carregar o gerador de PDF.");
    return;
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF("p", "mm", "a4");

  const categoria = obterRotuloCategoriaAtual();
  const dataAtual = new Date().toLocaleDateString("pt-BR");
  const buscaPrincipal = document.getElementById("buscaPrincipal")?.value.trim() || "";
  const codigoFornecedor = usuarioEhAdministrador()
    ? document.getElementById("buscaCodigoFornecedor")?.value.trim() || ""
    : "";
  const filtroEstoque = document.getElementById("filtroEstoque");
  const rotuloEstoque = filtroEstoque?.options[filtroEstoque.selectedIndex]?.text || "";

  mostrarToast("Preparando PDF 4x5...");

  const [logoPdf, imagensPdf] = await Promise.all([
    carregarLogoCatalogoParaPdf(),
    Promise.all(
      produtosFiltrados.map(produto =>
        carregarImagemProdutoParaPdf(
          caminhoImagemProduto(produto.imagem),
          true
        )
      )
    )
  ]);

  const colunas = 4;
  const linhasPorPagina = 5;
  const produtosPorPagina = colunas * linhasPorPagina;

  const margemX = 8;
  const gapX = 3;
  const gapY = 3;
  const gridY = 59;
  const gridBottom = 286;

  const cardW = (210 - margemX * 2 - gapX * (colunas - 1)) / colunas;
  const cardH = (gridBottom - gridY - gapY * (linhasPorPagina - 1)) / linhasPorPagina;

  const totalPaginas = Math.ceil(produtosFiltrados.length / produtosPorPagina);

  for (let pagina = 0; pagina < totalPaginas; pagina++) {
    if (pagina > 0) doc.addPage();

    desenharFundoPdf(doc);
    desenharCabecalhoPdf(doc, categoria, logoPdf);
    desenharResumoPdf(doc, {
      total: produtosFiltrados.length,
      data: dataAtual,
      estoque: rotuloEstoque,
      busca: buscaPrincipal,
      codigoFornecedor
    });

    const inicio = pagina * produtosPorPagina;
    const fim = Math.min(inicio + produtosPorPagina, produtosFiltrados.length);

    for (let i = inicio; i < fim; i++) {
      const p = i - inicio;
      const coluna = p % colunas;
      const linha = Math.floor(p / colunas);

      const x = margemX + coluna * (cardW + gapX);
      const y = gridY + linha * (cardH + gapY);

      desenharCardProdutoPdf(
        doc,
        produtosFiltrados[i],
        imagensPdf[i],
        x,
        y,
        cardW,
        cardH
      );
    }

    desenharRodapePdf(doc);
  }

  const nomeCategoria = normalizar(categoria)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toUpperCase();

  doc.save(`CATALOGO_ELDORADO_${nomeCategoria || "PRODUTOS"}.pdf`);
  mostrarToast(`PDF gerado em grade 4x5 • ${totalPaginas} página${totalPaginas > 1 ? "s" : ""}.`);
}


function voltarParaCatalogoPrincipal(){
  if(modoAtual!=="eldorado"){trocarModo("eldorado");}else{limparFiltros();}
  window.scrollTo({top:0,behavior:"smooth"});
}
function configurarAnimacaoCabecalho(){
  const topo=document.querySelector(".topo");
  if(!topo)return;
  topo.addEventListener("pointermove",e=>{
    const r=topo.getBoundingClientRect();
    topo.style.setProperty("--topo-x",`${((e.clientX-r.left)/r.width)*100}%`);
    topo.style.setProperty("--topo-y",`${((e.clientY-r.top)/r.height)*100}%`);
  });
  topo.addEventListener("pointerleave",()=>{
    topo.style.setProperty("--topo-x","24%");
    topo.style.setProperty("--topo-y","34%");
  });
}


function configurarRodapeCatalogo() {
  document.querySelectorAll("[data-rodape-modo]").forEach(botao => {
    botao.addEventListener("click", () => {
      const modo = botao.dataset.rodapeModo;
      trocarModo(modo);
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  });

  document.getElementById("rodapeVoltarTopo")?.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  });
}

function atualizarInformacoesRodape() {
  const total = document.getElementById("rodapeTotalProdutos");
  if (!total) return;

  const quantidade = Array.isArray(produtos) ? produtos.length : 0;
  total.textContent = quantidade
    ? `${quantidade.toLocaleString("pt-BR")} produtos no catálogo`
    : "Catálogo digital";
}

document.getElementById("buscaPrincipal").addEventListener("input", aplicarFiltros);
document.getElementById("buscaCodigoFornecedor").addEventListener("input", aplicarFiltros);

document.getElementById("buscaFornecedor").addEventListener("input", () => {
  mostrarSugestoesFornecedor();
  aplicarFiltros();
});

document.getElementById("buscaFornecedor").addEventListener("focus", mostrarSugestoesFornecedor);

document.getElementById("ordenacao").addEventListener("change", aplicarFiltros);

document.getElementById("filtroImagem").addEventListener("change", aplicarFiltros);
document.getElementById("filtroCadastro").addEventListener("change", () => {
  if (usuarioEhAdministrador() && document.getElementById("filtroCadastro").value === "pendentes") document.getElementById("filtroEstoque").value = "todos";
  aplicarFiltros();
});

document.getElementById("filtroEstoque").addEventListener("change", () => {
  mostrarSugestoesFornecedor();
  aplicarFiltros();
});


document.getElementById("btnGerarPdfProdutos").addEventListener("click", gerarPdfProdutosFiltrados);
document.getElementById("btnPdfFlutuante").addEventListener("click", gerarPdfProdutosFiltrados);
document.getElementById("btnLogoCatalogo").addEventListener("click", voltarParaCatalogoPrincipal);
document.getElementById("btnLimparFiltros").addEventListener("click", limparFiltros);

document.getElementById("btnMenu").addEventListener("click", function(event) {
  event.stopPropagation();
  abrirFecharMenu();
});

document.getElementById("btnCatalogoEldorado").addEventListener("click", () => {
  trocarModo("eldorado");
});

document.getElementById("btnProdutosTernura").addEventListener("click", () => {
  trocarModo("ternura");
});

document.getElementById("btnMixSoFruta").addEventListener("click", () => {
  trocarModo("sofruta");
});

document.getElementById("btnNovidades").addEventListener("click", () => {
  trocarModo("novidades");
});

document.getElementById("btnFavoritos").addEventListener("click", () => {
  trocarModo("favoritos");
});




document.getElementById("btnScanner").addEventListener("click", () => {
  abrirScanner();
  fecharMenu();
});
document.getElementById("fecharScanner").addEventListener("click", fecharScanner);
document.getElementById("scannerFlash").addEventListener("click", alternarFlashScanner);
document.getElementById("scannerFoco").addEventListener("click", () => focarScanner());
document.getElementById("scannerHorizontal").addEventListener("click", alternarScannerHorizontal);
document.getElementById("alternarScannerHorizontal").addEventListener("click", alternarScannerHorizontal);
document.getElementById("scannerVideoArea").addEventListener("click", focarScanner);

document.getElementById("scannerZoom").addEventListener("input", event => {
  alterarZoomScanner(event.target.value);
});

document.getElementById("scannerZoomMenos").addEventListener("click", () => {
  const input = document.getElementById("scannerZoom");
  alterarZoomScanner(Number(input.value) - Number(input.step || 0.1));
});

document.getElementById("scannerZoomMais").addEventListener("click", () => {
  const input = document.getElementById("scannerZoom");
  alterarZoomScanner(Number(input.value) + Number(input.step || 0.1));
});

document.addEventListener("click", function(event) {
  const menu = document.getElementById("menuLateral");
  const botao = document.getElementById("btnMenu");
  const campoFornecedor = document.querySelector(".campo-fornecedor");

  if (!menu.contains(event.target) && !botao.contains(event.target)) {
    fecharMenu();
  }

  if (!campoFornecedor.contains(event.target)) {
    document.getElementById("sugestoesFornecedor").classList.remove("ativo");
  }
});


document.addEventListener("visibilitychange", () => {
  if (document.hidden && scannerAtivo) {
    fecharScanner();
  }
});

window.addEventListener("beforeunload", () => {
  if (scannerAtivo) {
    fecharScanner();
  }
});

const btnTopo = document.getElementById("btnTopo");
const btnPdfFlutuante = document.getElementById("btnPdfFlutuante");

window.addEventListener("scroll", () => {
  if (window.scrollY > 300) {
    btnTopo.classList.add("visivel");
    btnPdfFlutuante.classList.add("visivel");
  } else {
    btnTopo.classList.remove("visivel");
    btnPdfFlutuante.classList.remove("visivel");
  }
});

btnTopo.addEventListener("click", () => {
  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
});

window.addEventListener("resize", () => {
  if (!produtosFiltrados.length) return;

  paginaAtual = Math.min(
    paginaAtual,
    Math.max(1, Math.ceil(produtosFiltrados.length / obterItensPorPagina()))
  );

  mostrarProdutos();
});

document.getElementById("btnVincularPastaImagens").addEventListener("click", vincularPastaImagens);
document.getElementById("btnDesvincularPastaImagens").addEventListener("click", desvincularPastaImagens);
window.addEventListener("focus", verificarPastaAoRetornar);
document.addEventListener("visibilitychange", verificarPastaAoRetornar);
// Atualiza enquanto o administrador permanece na página, sem usar CDN.
setInterval(verificarPastaAoRetornar, 120000);
document.getElementById("ordenacao").value = "maior-estoque";
configurarAnimacaoCabecalho();
configurarRodapeCatalogo();
configurarAnimacaoCategorias();
atualizarCategoriasAtivas();
configurarPortalAcesso();
configurarCotacaoV2();
carregarProdutos();
