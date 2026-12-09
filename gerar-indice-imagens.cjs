// Inventário automático: lê metadados incorporados, sem usar datas de checkout/deploy.
const fs = require('node:fs');
const path = require('node:path');
const raiz = path.join(__dirname, 'Imagens');
const extensoes = /\.(?:jpe?g|png|webp|gif|svg|avif|bmp|ico|tiff?)$/i;
function listar(pasta) {
  return fs.readdirSync(pasta, { withFileTypes: true }).flatMap(e => {
    const p = path.join(pasta, e.name);
    if (e.isDirectory()) return listar(p);
    if (!e.isFile() || !extensoes.test(e.name) || fs.statSync(p).size === 0) return [];
    return [path.relative(raiz, p).split(path.sep).join('/')];
  });
}
function interpretarData(valor) {
  // EXIF normalmente não informa fuso. Mantemos os componentes de calendário em UTC
  // para apresentar exatamente a data/hora registrada, sem conversão de fuso.
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(valor.trim());
  if (!m) return null;
  const [a,b,c,d,e,f] = m.slice(1).map(Number);
  if (a < 1900 || a > 2200) return null;
  const n = Date.UTC(a,b-1,c,d,e,f), t = new Date(n);
  return t.getUTCFullYear()===a && t.getUTCMonth()===b-1 && t.getUTCDate()===c && t.getUTCHours()===d && t.getUTCMinutes()===e && t.getUTCSeconds()===f ? n : null;
}
function dataTiff(buf) {
  try {
    if (buf.length < 8) return null;
    const le = buf.toString('ascii',0,2)==='II';
    if (!le && buf.toString('ascii',0,2)!=='MM') return null;
    const u16 = p => le ? buf.readUInt16LE(p) : buf.readUInt16BE(p);
    const u32 = p => le ? buf.readUInt32LE(p) : buf.readUInt32BE(p);
    if (u16(2)!==42) return null;
    const valores = new Map(), vistos = new Set();
    function lerIFD(p, profundidade=0) {
      if (profundidade>2 || vistos.has(p) || p<8 || p+2>buf.length) return;
      vistos.add(p);
      const total = u16(p);
      if (p+2+total*12>buf.length) return;
      for(let i=0;i<total;i++) {
        const o=p+2+i*12, tag=u16(o), tipo=u16(o+2), n=u32(o+4);
        if(tag===0x8769 && tipo===4 && n===1) lerIFD(u32(o+8),profundidade+1);
        if(![0x0132,0x9003,0x9004].includes(tag) || tipo!==2 || n<19 || n>100) continue;
        const inicio=n<=4?o+8:u32(o+8);
        if(inicio+n>buf.length) continue;
        const data=interpretarData(buf.toString('ascii',inicio,inicio+n).replace(/\0.*$/s,''));
        if(data!==null) valores.set(tag,data);
      }
    }
    lerIFD(u32(4));
    return valores.get(0x9003) ?? valores.get(0x9004) ?? valores.get(0x0132) ?? null;
  } catch { return null; }
}
function extrairExif(buf) {
  const exif = b => dataTiff(b.subarray(b.toString('ascii',0,6)==='Exif\0\0'?6:0));
  if(buf.length<8) return null;
  if(buf[0]===0xff && buf[1]===0xd8) {
    let i=2;
    while(i+4<=buf.length && buf[i]===0xff) {
      while(buf[i]===0xff) i++;
      const marca=buf[i++]; if(marca===0xda || marca===0xd9) break;
      if(marca===0x01 || (marca>=0xd0 && marca<=0xd7)) continue;
      if(i+2>buf.length) break;
      const n=buf.readUInt16BE(i); if(n<2 || i+n>buf.length) break;
      if(marca===0xe1 && buf.toString('ascii',i+2,i+8)==='Exif\0\0') { const t=exif(buf.subarray(i+2,i+n)); if(t!==null)return t; }
      i+=n;
    }
  } else if(buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
    for(let i=8;i+12<=buf.length;) { const n=buf.readUInt32BE(i); if(i+12+n>buf.length)break; if(buf.toString('ascii',i+4,i+8)==='eXIf')return exif(buf.subarray(i+8,i+8+n)); i+=12+n; }
  } else if(buf.toString('ascii',0,4)==='RIFF' && buf.toString('ascii',8,12)==='WEBP') {
    for(let i=12;i+8<=buf.length;) { const n=buf.readUInt32LE(i+4); if(i+8+n>buf.length)break; if(buf.toString('ascii',i,i+4)==='EXIF')return exif(buf.subarray(i+8,i+8+n)); i+=8+n+(n%2); }
  } else if(['II','MM'].includes(buf.toString('ascii',0,2))) return dataTiff(buf);
  return null;
}
if (!fs.existsSync(raiz)) throw new Error('Pasta Imagens/ não encontrada.');
const arquivos = listar(raiz).sort(), datas=Object.create(null), tamanhos=Object.create(null);
for(const arquivo of arquivos) {
  const p=path.join(raiz,arquivo); tamanhos[arquivo]=fs.statSync(p).size;
  if(!/\.(?:jpe?g|png|webp|tiff?)$/i.test(arquivo))continue;
  let fd;
  try {
    fd=fs.openSync(p,'r');
    // JPEG normalmente mantém EXIF no início; demais formatos podem ter EXIF mais adiante.
    const limite=/\.jpe?g$/i.test(arquivo)?1024*1024:16*1024*1024;
    const b=Buffer.allocUnsafe(Math.min(tamanhos[arquivo],limite));
    const l=fs.readSync(fd,b,0,b.length,0);
    const data=extrairExif(b.subarray(0,l)); if(data!==null)datas[arquivo]=data;
  } catch {} finally { if(fd!==undefined)fs.closeSync(fd); }
}
fs.writeFileSync(path.join(__dirname,'indice-imagens.json'),JSON.stringify({versao:4,arquivos,datas,tamanhos,origemDatas:'EXIF'})+'\n');
console.log(`Índice automático: ${arquivos.length} imagens; ${Object.keys(datas).length} datas EXIF conhecidas.`);
