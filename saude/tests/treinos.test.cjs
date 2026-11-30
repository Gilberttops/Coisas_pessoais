const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const path = require('node:path');
const base = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
assert.equal(html, fs.readFileSync(path.join(base, 'apps-script/Index.html'), 'utf8'), 'HTMLs devem ser idênticos');
new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
const sheets = new Map(), properties = new Map();
class Sheet {
  constructor(name) { this.name = name; this.rows = []; }
  getName() { return this.name; }
  getLastRow() { return this.rows.length; }
  getMaxRows() { return 1000; }
  setFrozenRows() {}
  getRange(r, c, nr = 1, nc = 1) {
    const sheet = this;
    return {
      getValues() { return Array.from({length:nr}, (_, i) => Array.from({length:nc}, (_, j) => (sheet.rows[r+i-1] || [])[c+j-1] ?? '')); },
      getValue() { return this.getValues()[0][0]; },
      setValues(values) { values.forEach((row,i) => row.forEach((v,j) => { (sheet.rows[r+i-1] ||= [])[c+j-1] = typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v; })); return this; },
      setValue(v) { return this.setValues([[v]]); },
      setFontWeight() { return this; }, setNumberFormat() { return this; }
    };
  }
}
const ss = { getSheetByName:n => sheets.get(n), insertSheet:n => { const s = new Sheet(n); sheets.set(n,s); return s; } };
const ctx = vm.createContext({console, SpreadsheetApp:{getActiveSpreadsheet:()=>ss}, PropertiesService:{getScriptProperties:()=>({getProperty:k=>properties.get(k),setProperty:(k,v)=>properties.set(k,v)})}, LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}});
vm.runInContext(fs.readFileSync(path.join(base,'apps-script/Code.gs'),'utf8'),ctx);
ctx.Utilities = {getUuid:()=>crypto.randomUUID(),DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(alg,s)=>Array.from(crypto.createHash(alg).update(s).digest())};
ctx.hoje_ = () => '2026-11-30'; ctx.auditLog_ = () => {};
ctx.sessionUser_ = token => token === 'a' ? {id:'U1'} : token === 'b' ? {id:'U2'} : null;
const details = [{id:'remada',series:[{reps:10,kg:3.5}]}];
const values = {data:'2026-11-30',perfil:'inicio',minutos:15,esforco:3,desconforto:0,obs:'=SUM(A1)',detalhes:JSON.stringify(details)};
const valid = v => ctx.validate_(ctx.SCHEMA.treino,v,true);
assert.equal(valid(values).ok,true);
for (const change of [
  {detalhes:'['}, {detalhes:'[]'}, {detalhes:'x'.repeat(16001)},
  {detalhes:JSON.stringify([{id:'injetado',series:[{reps:10,kg:1}]}])},
  {detalhes:JSON.stringify([{id:'rosca',series:[{reps:1.5,kg:1}]}])},
  {detalhes:JSON.stringify([{id:'rosca',series:[{reps:10,kg:-1}]}])},
  {detalhes:JSON.stringify([{id:'rosca',series:[{reps:10,kg:1,html:'x'}]}])},
  {detalhes:JSON.stringify(details.concat(details))},
  {minutos:0}, {minutos:3.2}, {esforco:''}, {esforco:0}, {desconforto:11}, {perfil:'outro'}, {data:'2026-12-01'}
]) assert.equal(valid({...values,...change}).ok,false,JSON.stringify(change).slice(0,150));
const request = {action:'op',t:'a',entity:'treino',kind:'create',opId:'treino123456',values};
const first = ctx.api(request); assert.equal(first.ok,true);
const retry = ctx.api(request); assert.equal(retry.id,first.id); assert.equal(retry.repeated,true);
assert.equal(sheets.get('Treinos').getLastRow(),2,'Retry não duplica');
const conflict=ctx.api({...request,values:{...values,minutos:16}});assert.equal(conflict.error,'conflito_envio');
const other=ctx.api({...request,t:'b'});assert.equal(other.ok,true);assert.notEqual(other.id,first.id);
const own=ctx.readRows_(ss,ctx.SCHEMA.treino,'U1');assert.equal(own.length,1);assert.equal(own[0].id,first.id);
assert.equal(valid(values).values.obs,"'=SUM(A1)",'Neutraliza fórmula antes de enviar ao Sheets');
assert.equal(own[0].obs,'=SUM(A1)','Mock reproduz apóstrofo consumido pelo Sheets; retry precisa continuar válido');
assert.equal(ctx.readRows_(ss,ctx.SCHEMA.treino,'U2').length,1);
assert.equal(ctx.api({...request,t:'invalido'}).error,'unauthorized');
assert.equal(ctx.api({...request,kind:'update',id:other.id}).error,'operacao_invalida');
assert.equal(ctx.api({...request,kind:'remove',id:other.id}).error,'operacao_invalida');
assert.equal(ctx.validate_(ctx.SCHEMA.diario,{data:'2026-11-30',pa_sis:120,pa_dia:80},true).ok,true);
assert.equal(ctx.validate_(ctx.SCHEMA.atividade,{data:'2026-11-30',tipo:'Bicicleta',minutos:15},true).ok,true);
assert.equal(ctx.validate_(ctx.SCHEMA.atividade,{data:'2026-11-30',tipo:'Bicicleta',minutos:''},true).ok,false);
console.log('PASS: sintaxe, HTMLs sincronizados, payloads inválidos, isolamento, retry durável, conflito de envio, fórmula, sessão e registros anteriores.');
const ficha={versao:1,treinos:[{nome:'A',itens:[{id:'acad_remada_barra',numero:'52',biset:false}]}]};
const salvar={action:'academiaSalvar',t:'a',revisao:null,ficha};
const ficha1=ctx.api(salvar);assert.equal(ficha1.ok,true,JSON.stringify(ficha1));
assert.equal(ctx.lerFichaAcademia_(ss,'U2'),null,'Ficha privada por usuário');
assert.equal(ctx.lerFichaAcademia_(ss,'U1').ficha.treinos[0].nome,'A');
assert.equal(ctx.api(salvar).repeated,true,'Reenvio sem duplicar a ficha');
const alterada={...ficha,treinos:[{...ficha.treinos[0],nome:'B'}]};
assert.equal(ctx.api({...salvar,ficha:alterada}).error,'conflito_ficha');
assert.equal(ctx.api({...salvar,revisao:ficha1.academia.revisao,ficha:alterada}).ok,true);
assert.equal(ctx.api({...salvar,t:'invalido'}).error,'unauthorized');
assert.equal(ctx.api({...salvar,t:'b',ficha:{...ficha,extra:'x'}}).error,'validacao');
assert.equal(ctx.api({...salvar,t:'b',ficha:{versao:1,treinos:[{nome:'X',itens:[{id:'constructor',numero:'',biset:false}]}]}}).error,'validacao');
assert.equal(ctx.api({...salvar,t:'b'}).ok,true,'Segundo usuário pode ter sua própria ficha');
assert.equal(ctx.lerFichaAcademia_(ss,'U1').ficha.treinos[0].nome,'B');
console.log('PASS: ficha na planilha, isolamento, conflito entre aparelhos, reenvio e validação.');
