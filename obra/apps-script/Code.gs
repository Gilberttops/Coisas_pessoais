/**
 * Controle de obra – casa e edícula, vários usuários que enxergam tudo.
 * Padrão apps-script-seguro: senha por usuário (hash+salt), sessão assinada com usuário e geração,
 * limite de tentativas, LockService, idempotência por opId, auditoria, validação no servidor.
 * A planilha é a fonte da verdade: dá para editar as abas Obras, Etapas e Gastos à mão, e o app mostra na próxima atualização.
 *
 * PRIMEIRO USO
 * 1. Planilha nova > Extensões > Apps Script > colar este arquivo.
 * 2. Recarregar a planilha > menu Obra > Criar abas e depois Criar administrador.
 * 3. Implantar > Nova implantação > App da Web > Executar como "Eu" > Acesso "Qualquer pessoa".
 * 4. Outros usuários: no app, botão Conta > Usuários (só administrador).
 */
var AUTH = { SESSION_HOURS: 12, REMEMBER_DAYS: 60, MAX_FAILS: 5, MAX_FAILS_GLOBAL: 25, LOCK_MINUTES: 15, MIN_PASSWORD_LENGTH: 8 };
var TZ = 'America/Sao_Paulo';
var PAGDIV = 'Dividido (metade cada)';
var OBRAS = { casa: 'Minha casa', edicula: 'Minha obra' };
var ETAPAS_PADRAO = { casa: ["Terreno e documentos", "Projeto, licenças e taxas", "Terraplenagem", "Fundação", "Alvenaria (paredes)", "Laje e estrutura", "Cobertura e calhas", "Instalação hidráulica e esgoto", "Instalação elétrica", "Revestimentos e pisos", "Esquadrias e vidros", "Pintura", "Mão de obra geral", "Materiais gerais e outros"], edicula: ["Terreno e documentos", "Projeto, licenças e taxas", "Terraplenagem e fundação", "Muro de arrimo", "Estrutura e laje", "Alvenaria (paredes)", "Cobertura e calhas", "Instalação elétrica", "Instalação hidráulica", "Revestimentos e acabamento", "Churrasqueira e bancadas", "Banheiros", "Esquadrias e portas", "Pintura", "Área externa e paisagismo", "Móveis e equipamentos", "Mão de obra geral (pedreiro e José)", "Materiais gerais e canteiro"] };
var TIPOS = { material: 'Material', mao: 'Mão de obra', outros: 'Outros' };
var MAXV = 1e9;

// Abas: Obras (ID|Nome|Área m²|Financiado|Saldo devedor|Prestação|Minha parte %|Nota|Pessoa 1|Pessoa 2)
//       Etapas (ID|Obra|Nome|Orçado|Ordem)
//       Gastos (ID|Obra|Data|Descrição|Valor|Etapa|Fornecedor|Tipo|Quem pagou|Pago?|Vencimento|Data pgto|Criado por|Criado em|Alterado em)
var H_OBRAS = ['ID', 'Nome', 'Área (m²)', 'Financiado', 'Saldo devedor', 'Prestação', 'Minha parte (%)', 'Nota', 'Pessoa 1', 'Pessoa 2', 'Pessoa 3 (opcional)'];
var H_ETAPAS = ['ID', 'Obra', 'Nome', 'Orçado', 'Ordem'];
var H_GASTOS = ['ID', 'Obra', 'Data', 'Descrição', 'Valor', 'Etapa', 'Fornecedor', 'Tipo', 'Quem pagou', 'Pago?', 'Vencimento', 'Data pgto', 'Criado por', 'Criado em', 'Alterado em'];

// ---------- Usuários ----------
// Aba Usuarios: ID | Nome | Login | Hash | Salt | Admin | Ativo | Geração | Criado em
function props_() { return PropertiesService.getScriptProperties(); }
function usersSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName('Usuarios');
  if (!sh) {
    sh = ss.insertSheet('Usuarios');
    sh.getRange(1, 1, 1, 9).setValues([['ID', 'Nome', 'Login', 'Hash', 'Salt', 'Admin', 'Ativo', 'Geração', 'Criado em']]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  return sh;
}
function readUsers_() {
  var sh = usersSheet_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 9).getValues().map(function (r, i) { r.row = i + 2; return r; }).filter(function (r) { return r[0]; }).map(function (r) {
    return { row: r.row, id: String(r[0]), nome: String(r[1]), login: String(r[2]), hash: String(r[3]), salt: String(r[4]),
      admin: r[5] === 'S', ativo: r[6] === 'S', gen: String(r[7] || '1') };
  });
}
function userById_(id) { return readUsers_().filter(function (u) { return u.id === String(id); })[0] || null; }
function normLogin_(s) {
  return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}
function validLogin_(s) { return /^[a-z0-9._-]{3,30}$/.test(s); }
function criarUsuario_(nome, login, senha, admin) {
  nome = String(nome || '').trim().slice(0, 40); login = normLogin_(login);
  if (!nome) return { ok: false, error: 'validacao', message: 'Informe o nome.' };
  if (!validLogin_(login)) return { ok: false, error: 'validacao', message: 'Usuário: 3 a 30 letras, números, ponto, hífen ou sublinhado, sem espaço.' };
  if (!senha || String(senha).length < AUTH.MIN_PASSWORD_LENGTH) return { ok: false, error: 'validacao', message: 'Senha com no mínimo ' + AUTH.MIN_PASSWORD_LENGTH + ' caracteres.' };
  var users = readUsers_();
  if (users.some(function (u) { return u.login === login; })) return { ok: false, error: 'validacao', message: 'Esse usuário já existe.' };
  var sh = usersSheet_(), max = 0;
  users.forEach(function (u) { var m = u.id.match(/(\d+)$/); if (m) max = Math.max(max, +m[1]); });
  var id = 'U' + (max + 1), salt = Utilities.getUuid();
  sh.getRange(sh.getLastRow() + 1, 1, 1, 9).setValues([[id, sanitizeText_(nome), login, hashPassword_(String(senha), salt), salt, admin ? 'S' : 'N', 'S', '1', new Date()]]);
  auditLog_('create', 'usuario', id, null, { nome: nome, login: login, admin: !!admin }, '', '');
  return { ok: true, id: id };
}
function setUserFields_(u, f) { // f: {hash,salt,admin,ativo,bumpGen}
  var sh = usersSheet_();
  if (f.hash) sh.getRange(u.row, 4, 1, 2).setValues([[f.hash, f.salt]]);
  if (f.admin != null) sh.getRange(u.row, 6).setValue(f.admin ? 'S' : 'N');
  if (f.ativo != null) sh.getRange(u.row, 7).setValue(f.ativo ? 'S' : 'N');
  if (f.bumpGen) sh.getRange(u.row, 8).setValue(String(parseInt(u.gen, 10) + 1));
}

// ---------- Autenticação ----------
function secret_() {
  var p = props_(), s = p.getProperty('AUTH_SECRET');
  if (!s) { s = Utilities.getUuid() + Utilities.getUuid(); p.setProperty('AUTH_SECRET', s); }
  return s;
}
function toHex_(bytes) {
  return bytes.map(function (b) { var v = (b < 0 ? b + 256 : b).toString(16); return v.length === 1 ? '0' + v : v; }).join('');
}
function hashPassword_(pw, salt) {
  return toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + pw, Utilities.Charset.UTF_8));
}
function safeEquals_(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  var d = 0;
  for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function sign_(t) { return Utilities.base64EncodeWebSafe(Utilities.computeHmacSha256Signature(t, secret_())); }
// token = exp.uid.gen.assinatura  (trocar a senha do usuário aumenta a geração e derruba as sessões dele)
function issueToken_(u, ttlMs) { var exp = Date.now() + ttlMs, base = exp + '.' + u.id + '.' + u.gen; return base + '.' + sign_(base); }
function sessionUser_(token) {
  var p = String(token || '').split('.');
  if (p.length !== 4) return null;
  var exp = parseInt(p[0], 10);
  if (isNaN(exp) || exp < Date.now()) return null;
  if (!safeEquals_(p[3], sign_(p[0] + '.' + p[1] + '.' + p[2]))) return null;
  var u = userById_(p[1]);
  if (!u || !u.ativo || u.gen !== p[2]) return null;
  return u;
}
function login_(login, password, remember) {
  var cache = CacheService.getScriptCache(), key = 'login_fails_' + normLogin_(login).slice(0, 40);
  var fails = parseInt(cache.get(key) || '0', 10), global = parseInt(cache.get('login_fails_all') || '0', 10);
  if (fails >= AUTH.MAX_FAILS || global >= AUTH.MAX_FAILS_GLOBAL) return { ok: false, error: 'bloqueado', message: 'Muitas tentativas. Tente em ' + AUTH.LOCK_MINUTES + ' min.' };
  var users = readUsers_();
  if (!users.length) return { ok: false, error: 'sem_usuario', message: 'Crie o administrador pelo menu Obra da planilha.' };
  var u = users.filter(function (x) { return x.login === normLogin_(login); })[0];
  var good = u && u.ativo && password && safeEquals_(hashPassword_(String(password), u.salt), u.hash);
  if (!good) {
    cache.put(key, String(fails + 1), AUTH.LOCK_MINUTES * 60);
    cache.put('login_fails_all', String(global + 1), AUTH.LOCK_MINUTES * 60);
    return { ok: false, error: 'senha_incorreta', message: 'Usuário ou senha incorretos.' };
  }
  cache.remove(key);
  var ttl = remember ? AUTH.REMEMBER_DAYS * 86400000 : AUTH.SESSION_HOURS * 3600000;
  return { ok: true, token: issueToken_(u, ttl), exp: Date.now() + ttl, nome: u.nome };
}

// ---------- Menu (getUi() primeiro) ----------
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Obra')
    .addItem('Criar abas (primeiro uso)', 'configurarPlanilha')
    .addItem('Criar administrador', 'criarAdministrador')
    .addItem('Redefinir senha de um usuário', 'redefinirSenhaMenu')
    .addItem('Encerrar todas as sessões', 'encerrarTodasSessoes')
    .addToUi();
}
function pedirSenha_(ui, titulo) {
  var r1 = ui.prompt(titulo, 'Senha (mínimo ' + AUTH.MIN_PASSWORD_LENGTH + ' caracteres):', ui.ButtonSet.OK_CANCEL);
  if (r1.getSelectedButton() !== ui.Button.OK) return null;
  var pw = r1.getResponseText();
  if (!pw || pw.length < AUTH.MIN_PASSWORD_LENGTH) { ui.alert('Senha muito curta.'); return null; }
  var r2 = ui.prompt(titulo, 'Digite a senha de novo:', ui.ButtonSet.OK_CANCEL);
  if (r2.getSelectedButton() !== ui.Button.OK || r2.getResponseText() !== pw) { ui.alert('Senhas diferentes. Nada foi alterado.'); return null; }
  return pw;
}
function criarAdministrador() {
  var ui = SpreadsheetApp.getUi();
  criarAbas_();
  if (readUsers_().length) { ui.alert('Já existe usuário. Crie os demais pelo app (Conta > Usuários) ou use "Redefinir senha".'); return; }
  var n = ui.prompt('Criar administrador', 'Seu nome:', ui.ButtonSet.OK_CANCEL); if (n.getSelectedButton() !== ui.Button.OK) return;
  var l = ui.prompt('Criar administrador', 'Usuário para entrar (ex.: gilberto):', ui.ButtonSet.OK_CANCEL); if (l.getSelectedButton() !== ui.Button.OK) return;
  var pw = pedirSenha_(ui, 'Criar administrador'); if (!pw) return;
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try { var r = criarUsuario_(n.getResponseText(), l.getResponseText(), pw, true); ui.alert(r.ok ? 'Administrador criado.' : r.message); }
  finally { lock.releaseLock(); }
}
function redefinirSenhaMenu() {
  var ui = SpreadsheetApp.getUi();
  var l = ui.prompt('Redefinir senha', 'Usuário:', ui.ButtonSet.OK_CANCEL); if (l.getSelectedButton() !== ui.Button.OK) return;
  var u = readUsers_().filter(function (x) { return x.login === normLogin_(l.getResponseText()); })[0];
  if (!u) { ui.alert('Usuário não encontrado.'); return; }
  var pw = pedirSenha_(ui, 'Nova senha de ' + u.nome); if (!pw) return;
  var salt = Utilities.getUuid();
  setUserFields_(u, { hash: hashPassword_(pw, salt), salt: salt, ativo: true, bumpGen: true });
  CacheService.getScriptCache().remove('login_fails_' + u.login);
  auditLog_('update', 'usuario', u.id, null, { senha: 'redefinida (menu)' }, '', '');
  ui.alert('Senha de ' + u.nome + ' redefinida. As sessões dele(a) foram encerradas.');
}
function encerrarTodasSessoes() {
  var ui = SpreadsheetApp.getUi();
  props_().setProperty('AUTH_SECRET', Utilities.getUuid() + Utilities.getUuid());
  ui.alert('Sessões de todos os usuários encerradas.');
}
function configurarPlanilha() {
  SpreadsheetApp.getUi();
  criarAbas_();
}
function criarAbas_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  usersSheet_();
  var so = ss.getSheetByName('Obras');
  if (!so) {
    so = ss.insertSheet('Obras');
    so.getRange(1, 1, 1, H_OBRAS.length).setValues([H_OBRAS]).setFontWeight('bold'); so.setFrozenRows(1);
    Object.keys(OBRAS).forEach(function (id) { so.appendRow([id, OBRAS[id], 0, 0, 0, 0, 100, '', 'Pessoa 1', 'Pessoa 2', '']); });
  }
  var se = ss.getSheetByName('Etapas');
  if (!se) {
    se = ss.insertSheet('Etapas');
    se.getRange(1, 1, 1, H_ETAPAS.length).setValues([H_ETAPAS]).setFontWeight('bold'); se.setFrozenRows(1);
    var n = 0, rows = [];
    Object.keys(ETAPAS_PADRAO).forEach(function (ob) { ETAPAS_PADRAO[ob].forEach(function (nome, i) { n++; rows.push(['E' + n, ob, nome, 0, i + 1]); }); });
    se.getRange(2, 1, rows.length, 5).setValues(rows);
    props_().setProperty('SEQ_E', String(n));
  }
  var sg = ss.getSheetByName('Gastos');
  if (!sg) {
    sg = ss.insertSheet('Gastos');
    sg.getRange(1, 1, 1, H_GASTOS.length).setValues([H_GASTOS]).setFontWeight('bold'); sg.setFrozenRows(1);
    sg.getRange(2, 3, sg.getMaxRows() - 1, 1).setNumberFormat('@');
    sg.getRange(2, 11, sg.getMaxRows() - 1, 2).setNumberFormat('@');
  }
}

// ---------- Web app ----------
// Chamado pelo site no GitHub Pages: fetch com Content-Type text/plain (sem preflight de CORS).
function doPost(e) {
  var body;
  try { body = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'requisicao_invalida' }); }
  return json_(api(body));
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function doGet() { return ContentService.createTextOutput('Controle de obra: API ativa.'); }

function api(body) {
  try {
    body = body || {};
    if (body.action === 'login') return login_(body.login, body.password, !!body.remember);
    var u = sessionUser_(body.t);
    if (!u) return { ok: false, error: 'unauthorized' };
    switch (body.action) {
      case 'load': return comLock_(body, function (u) { return load_(u, body.obra); });
      case 'changePassword': return comLock_(body, function (u) { return trocarSenha_(u, body.atual, body.nova); });
      case 'users': return u.admin ? listarUsuarios_() : { ok: false, error: 'proibido' };
      case 'userAdmin': return comLock_(body, function (u) { return u.admin ? adminUsuario_(u, body) : { ok: false, error: 'proibido' }; });
      case 'op': return comLock_(body, function (u) { return handleOp_(u, body); });
    }
    return { ok: false, error: 'acao_desconhecida' };
  } catch (err) {
    return { ok: false, error: 'falha', message: String(err && err.message ? err.message : err) };
  }
}
// Revalida a sessão dentro da trava: senha trocada, usuário desativado ou admin retirado enquanto esperava não passam.
function comLock_(body, fn) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(20000); } catch (e) { return { ok: false, error: 'ocupado', message: 'Planilha ocupada, tente de novo.' }; }
  try { var u = sessionUser_(body.t); return u ? fn(u) : { ok: false, error: 'unauthorized' }; } finally { lock.releaseLock(); }
}

// ---------- Leitura ----------
function sheet_(nome) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nome);
  if (!sh) throw new Error('Aba ' + nome + ' não existe. Use o menu Obra > Criar abas.');
  return sh;
}
function normDate_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  var s = String(v == null ? '' : v).trim();
  if (validDate_(s)) return s;
  var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
  if (m) { var t = m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2); return validDate_(t) ? t : ''; }
  return '';
}
function numCell_(v) { if (v === '' || v == null) return 0; var n = typeof v === 'number' ? v : parseNumBR(v); return isNaN(n) ? 0 : n; }
function tipoKey_(v) {
  var s = String(v || '').trim().toLowerCase();
  for (var k in TIPOS) if (k === s || TIPOS[k].toLowerCase() === s) return k;
  return 'material';
}
function simNao_(v) { var s = String(v == null ? '' : v).trim().toLowerCase(); return s === 'sim' || s === 's' || s === 'true' || s === 'x' || v === true; }
function obraRow_(id) {
  var sh = sheet_('Obras'), last = sh.getLastRow();
  if (last < 2) return null;
  var vals = sh.getRange(2, 1, last - 1, 11).getValues();
  for (var i = 0; i < vals.length; i++) if (String(vals[i][0]) === id) return { row: i + 2, v: vals[i] };
  return null;
}
function obraObj_(o) {
  var v = o.v, p1 = String(v[8] || 'Pessoa 1').trim() || 'Pessoa 1', p2 = String(v[9] || 'Pessoa 2').trim() || 'Pessoa 2', p3 = String(v[10] || '').trim();
  return { id: String(v[0]), nome: String(v[1] || ''), area: numCell_(v[2]), financ: numCell_(v[3]), saldoFin: numCell_(v[4]), prestFin: numCell_(v[5]),
    partePct: numCell_(v[6]) || 100, finNota: String(v[7] || ''), pagadores: p3 ? [p1, p2, p3] : [p1, p2] };
}
// Linhas digitadas direto na planilha vêm sem ID: dá o ID aqui, dentro da trava.
function assignMissingIds_(sh, prefix, obraId, colObra, lastCol, needCol) {
  var last = sh.getLastRow(); if (last < 2) return;
  var vals = sh.getRange(2, 1, last - 1, lastCol).getValues(), now = new Date();
  for (var i = 0; i < vals.length; i++) {
    if (vals[i][0] !== '' || vals[i][needCol] === '') continue;
    var id = nextId_(sh, prefix);
    sh.getRange(i + 2, 1).setValue(id);
    if (String(vals[i][1]) === '') sh.getRange(i + 2, 2).setValue(obraId);
    if (prefix === 'G') sh.getRange(i + 2, 14, 1, 2).setValues([[now, now]]);
  }
}
function load_(u, obraId) {
  obraId = String(obraId || '');
  var o = obraRow_(obraId);
  if (!o) return { ok: false, error: 'obra_invalida', message: 'Obra não encontrada na aba Obras.' };
  var obra = obraObj_(o);
  var se = sheet_('Etapas'), sg = sheet_('Gastos');
  assignMissingIds_(se, 'E', obraId, 1, 5, 2);
  assignMissingIds_(sg, 'G', obraId, 1, 15, 3);
  var etapas = [], byNome = {};
  if (se.getLastRow() >= 2) se.getRange(2, 1, se.getLastRow() - 1, 5).getValues().forEach(function (r) {
    if (r[0] === '' || String(r[1]) !== obraId) return;
    etapas.push({ id: String(r[0]), nome: String(r[2]), orcado: Math.max(0, numCell_(r[3])), ordem: numCell_(r[4]) });
  });
  etapas.sort(function (a, b) { return a.ordem - b.ordem; });
  etapas.forEach(function (e) { byNome[e.nome.trim().toLowerCase()] = e.id; delete e.ordem; });
  var gastos = [];
  if (sg.getLastRow() >= 2) sg.getRange(2, 1, sg.getLastRow() - 1, 15).getValues().forEach(function (r) {
    if (r[0] === '' || String(r[1]) !== obraId) return;
    var data = normDate_(r[2]); if (!data) return;
    var pago = simNao_(r[9]);
    gastos.push({ id: String(r[0]), data: data, descricao: String(r[3]), valor: numCell_(r[4]), etapaId: byNome[String(r[5]).trim().toLowerCase()] || '',
      fornecedor: String(r[6]), tipo: tipoKey_(r[7]), pagador: String(r[8]), pago: pago, venc: pago ? '' : normDate_(r[10]), dataPgto: pago ? normDate_(r[11]) : '' });
  });
  return { ok: true, me: { id: u.id, nome: u.nome, login: u.login, admin: u.admin }, obra: obra, etapas: etapas, gastos: gastos };
}

// ---------- Contas (troca de senha e administração) ----------
function trocarSenha_(u, atual, nova) {
  if (!atual || !safeEquals_(hashPassword_(String(atual), u.salt), u.hash)) return { ok: false, error: 'senha_incorreta', message: 'Senha atual incorreta.' };
  if (!nova || String(nova).length < AUTH.MIN_PASSWORD_LENGTH) return { ok: false, error: 'validacao', message: 'Nova senha com no mínimo ' + AUTH.MIN_PASSWORD_LENGTH + ' caracteres.' };
  var salt = Utilities.getUuid();
  setUserFields_(u, { hash: hashPassword_(String(nova), salt), salt: salt, bumpGen: true });
  auditLog_('update', 'usuario', u.id, null, { senha: 'trocada pelo próprio usuário' }, '', u.id);
  return { ok: true, relogin: true };
}
function listarUsuarios_() {
  return { ok: true, users: readUsers_().map(function (x) { return { id: x.id, nome: x.nome, login: x.login, admin: x.admin, ativo: x.ativo }; }) };
}
// body.kind: 'create' {nome, login, senha, admin} | 'reset' {id, senha} | 'ativo' {id, ativo} | 'admin' {id, admin}
function adminUsuario_(me, body) {
  var v = body.values || {};
  if (body.kind === 'create') return criarUsuario_(v.nome, v.login, v.senha, !!v.admin);
  var alvo = userById_(body.id);
  if (!alvo) return { ok: false, error: 'nao_encontrado', message: 'Usuário não encontrado.' };
  if (alvo.id === me.id && body.kind !== 'reset') return { ok: false, error: 'proibido', message: 'Você não pode desativar nem tirar o seu próprio acesso de administrador.' };
  if (body.kind === 'reset') {
    if (!v.senha || String(v.senha).length < AUTH.MIN_PASSWORD_LENGTH) return { ok: false, error: 'validacao', message: 'Senha com no mínimo ' + AUTH.MIN_PASSWORD_LENGTH + ' caracteres.' };
    var salt = Utilities.getUuid();
    setUserFields_(alvo, { hash: hashPassword_(String(v.senha), salt), salt: salt, bumpGen: true });
    CacheService.getScriptCache().remove('login_fails_' + alvo.login);
  } else if (body.kind === 'ativo') setUserFields_(alvo, { ativo: !!v.ativo, bumpGen: !v.ativo });
  else if (body.kind === 'admin') setUserFields_(alvo, { admin: !!v.admin, bumpGen: true });
  else return { ok: false, error: 'operacao_invalida' };
  auditLog_('update', 'usuario', alvo.id, null, { acao: body.kind, ativo: v.ativo, admin: v.admin }, '', me.id);
  return { ok: true, relogin: alvo.id === me.id };
}

// ---------- Gravação ----------
function handleOp_(u, body) {
  if (!/^[a-z0-9]{8,40}$/i.test(String(body.opId || ''))) return { ok: false, error: 'opid_invalido' };
  var cache = CacheService.getScriptCache(), key = 'op_' + u.id + '_' + body.opId;
  var done = cache.get(key);
  if (done) { var r0 = JSON.parse(done); r0.repeated = true; return r0; }
  var prev = findOpInAudit_(body.opId, u.id); // cache pode ter expirado: confere na auditoria
  if (prev) return { ok: true, id: prev, repeated: true };
  var result;
  try { result = runOp_(u, body); } catch (err) { return { ok: false, error: 'falha', message: String(err && err.message ? err.message : err) }; }
  if (result && result.ok) cache.put(key, JSON.stringify(result), 21600);
  return result;
}
function runOp_(u, body) {
  var obraId = String(body.obra || ''), o = obraRow_(obraId);
  if (!o) return { ok: false, error: 'obra_invalida', message: 'Obra não encontrada.' };
  var obra = obraObj_(o), v = body.values || {};
  if (body.entity === 'obra') return opObra_(u, o, obra, v, body.opId);
  if (body.entity === 'etapa') return opEtapa_(u, obraId, body, v);
  if (body.entity === 'gasto') return opGasto_(u, obra, body, v);
  return { ok: false, error: 'entidade_invalida' };
}

function opObra_(u, o, obra, v, opId) {
  var nome = sanitizeText_(v.nome).slice(0, 60).trim() || obra.nome;
  var num = function (x, max) { var n = parseNumCampo_(x === '' || x == null ? 0 : x, false); return (isNaN(n) || n < 0 || n > max) ? null : Math.round(n * 100) / 100; };
  var area = num(v.area, 100000), fin = num(v.financ, MAXV), sal = num(v.saldoFin, MAXV), pre = num(v.prestFin, MAXV), pct = num(v.partePct, 100);
  if ([area, fin, sal, pre, pct].some(function (x) { return x === null; })) return { ok: false, error: 'validacao', message: 'Valor numérico inválido em Dados da obra.' };
  var before = obra;
  var sh = sheet_('Obras');
  sh.getRange(o.row, 2, 1, 7).setValues([[nome, area, fin, sal, pre, pct || 100, sanitizeText_(v.finNota).slice(0, 160)]]);
  auditLog_('update', 'obra', obra.id, before, { nome: nome, area: area, financ: fin, saldoFin: sal, prestFin: pre, partePct: pct }, opId, u.id);
  return { ok: true, id: obra.id };
}

function opEtapa_(u, obraId, body, v) {
  var sh = sheet_('Etapas');
  if (body.kind === 'create') {
    var nome = sanitizeText_(v.nome).slice(0, 60).trim();
    if (!nome) return { ok: false, error: 'validacao', message: 'Informe o nome da etapa.' };
    var orc = parseOrcado_(v.orcado); if (orc === null) return { ok: false, error: 'validacao', message: 'Orçamento inválido.' };
    var id = nextId_(sh, 'E'), ordem = maxOrdem_(sh, obraId) + 1;
    sh.getRange(sh.getLastRow() + 1, 1, 1, 5).setValues([[id, obraId, nome, orc, ordem]]);
    auditLog_('create', 'etapa', id, null, { nome: nome, orcado: orc }, body.opId, u.id);
    return { ok: true, id: id };
  }
  var row = findRow_(sh, body.id);
  if (!row) return { ok: false, error: 'nao_encontrado', message: 'Etapa não encontrada.' };
  var cur = sh.getRange(row, 1, 1, 5).getValues()[0];
  if (String(cur[1]) !== obraId) return { ok: false, error: 'nao_encontrado', message: 'Etapa não encontrada.' };
  if (body.kind === 'update') {
    var nome2 = sanitizeText_(v.nome).slice(0, 60).trim() || String(cur[2]);
    var orc2 = parseOrcado_(v.orcado); if (orc2 === null) return { ok: false, error: 'validacao', message: 'Orçamento inválido.' };
    if (nome2 !== String(cur[2])) renomearEtapaNosGastos_(obraId, String(cur[2]), nome2);
    sh.getRange(row, 3, 1, 2).setValues([[nome2, orc2]]);
    auditLog_('update', 'etapa', body.id, { nome: cur[2], orcado: cur[3] }, { nome: nome2, orcado: orc2 }, body.opId, u.id);
    return { ok: true, id: body.id };
  }
  if (body.kind === 'remove') {
    var gs = sheet_('Gastos'), n = 0;
    if (gs.getLastRow() >= 2) gs.getRange(2, 1, gs.getLastRow() - 1, 6).getValues().forEach(function (r) { if (String(r[1]) === obraId && String(r[5]).trim().toLowerCase() === String(cur[2]).trim().toLowerCase()) n++; });
    sh.deleteRow(row);
    auditLog_('remove', 'etapa', body.id, { nome: cur[2], orcado: cur[3], gastosSemEtapa: n }, null, body.opId, u.id);
    return { ok: true, id: body.id };
  }
  return { ok: false, error: 'operacao_invalida' };
}
function parseOrcado_(x) {
  if (x === '' || x == null) return 0;
  var n = parseNumCampo_(x, false);
  return (isNaN(n) || n < 0 || n > MAXV) ? null : Math.round(n * 100) / 100;
}
function maxOrdem_(sh, obraId) {
  var m = 0; if (sh.getLastRow() < 2) return 0;
  sh.getRange(2, 1, sh.getLastRow() - 1, 5).getValues().forEach(function (r) { if (String(r[1]) === obraId) m = Math.max(m, numCell_(r[4])); });
  return m;
}
function renomearEtapaNosGastos_(obraId, antigo, novo) {
  var gs = sheet_('Gastos'); if (gs.getLastRow() < 2) return;
  var vals = gs.getRange(2, 1, gs.getLastRow() - 1, 6).getValues(), a = antigo.trim().toLowerCase();
  for (var i = 0; i < vals.length; i++) if (String(vals[i][1]) === obraId && String(vals[i][5]).trim().toLowerCase() === a) gs.getRange(i + 2, 6).setValue(novo);
}

function opGasto_(u, obra, body, v) {
  var sh = sheet_('Gastos'), now = new Date();
  if (body.kind === 'remove') {
    var rr = findRow_(sh, body.id);
    if (!rr || String(sh.getRange(rr, 2).getValue()) !== obra.id) return { ok: false, error: 'nao_encontrado', message: 'Gasto não encontrado.' };
    var bef = sh.getRange(rr, 1, 1, 12).getValues()[0];
    sh.deleteRow(rr);
    auditLog_('remove', 'gasto', body.id, bef, null, body.opId, u.id);
    return { ok: true, id: body.id };
  }
  var g = validarGasto_(obra, v);
  if (!g.ok) return g;
  var x = g.values;
  var etNome = '';
  if (x.etapaId) {
    var se = sheet_('Etapas');
    if (se.getLastRow() >= 2) se.getRange(2, 1, se.getLastRow() - 1, 3).getValues().forEach(function (r) { if (String(r[0]) === x.etapaId && String(r[1]) === obra.id) etNome = String(r[2]); });
  }
  var linha = [x.data, x.descricao, x.valor, etNome, x.fornecedor, TIPOS[x.tipo], x.pagador, x.pago ? 'Sim' : 'Não', x.venc, x.dataPgto];
  if (body.kind === 'create') {
    var id = nextId_(sh, 'G'), r = sh.getLastRow() + 1;
    sh.getRange(r, 3).setNumberFormat('@'); sh.getRange(r, 11, 1, 2).setNumberFormat('@');
    sh.getRange(r, 1, 1, 15).setValues([[id, obra.id].concat(linha).concat([u.nome, now, now])]);
    auditLog_('create', 'gasto', id, null, x, body.opId, u.id);
    return { ok: true, id: id };
  }
  if (body.kind === 'update') {
    var row = findRow_(sh, body.id);
    if (!row || String(sh.getRange(row, 2).getValue()) !== obra.id) return { ok: false, error: 'nao_encontrado', message: 'Gasto não encontrado.' };
    var before = sh.getRange(row, 1, 1, 12).getValues()[0];
    sh.getRange(row, 3).setNumberFormat('@'); sh.getRange(row, 11, 1, 2).setNumberFormat('@');
    sh.getRange(row, 3, 1, 10).setValues([linha]);
    sh.getRange(row, 15).setValue(now);
    auditLog_('update', 'gasto', body.id, before, x, body.opId, u.id);
    return { ok: true, id: body.id };
  }
  return { ok: false, error: 'operacao_invalida' };
}
function validarGasto_(obra, v) {
  var erros = [], out = {};
  var data = String(v.data || ''); if (!validDate_(data)) erros.push('Data inválida'); out.data = data;
  out.descricao = sanitizeText_(v.descricao).slice(0, 120);
  var val = typeof v.valor === 'number' ? v.valor : parseNumCampo_(v.valor, false);
  if (isNaN(val) || val < 0 || val > MAXV) erros.push('Valor inválido'); else out.valor = Math.round(val * 100) / 100;
  out.etapaId = /^E\d+$/.test(String(v.etapaId || '')) ? String(v.etapaId) : '';
  out.fornecedor = sanitizeText_(v.fornecedor).slice(0, 80);
  out.tipo = TIPOS[v.tipo] && Object.prototype.hasOwnProperty.call(TIPOS, v.tipo) ? v.tipo : 'material';
  var pagOk = obra.pagadores.concat([PAGDIV, 'Financiamento', '']);
  out.pagador = pagOk.indexOf(String(v.pagador || '')) >= 0 ? String(v.pagador || '') : '';
  out.pago = !!v.pago;
  out.venc = String(v.venc || ''); out.dataPgto = String(v.dataPgto || '');
  if (out.pago) { out.venc = ''; if (out.dataPgto && !validDate_(out.dataPgto)) erros.push('Data de pagamento inválida'); }
  else { out.dataPgto = ''; if (out.venc && !validDate_(out.venc)) erros.push('Vencimento inválido'); }
  if (erros.length) return { ok: false, error: 'validacao', message: erros.join('; ') };
  return { ok: true, values: out };
}
// Evita injeção de fórmula na planilha (texto começando com = + - @)
function sanitizeText_(v) {
  var s = String(v == null ? '' : v).slice(0, 300);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

// ---------- Utilitários ----------
function findRow_(sh, id) {
  var last = sh.getLastRow();
  if (last < 2 || !id) return 0;
  var ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(id)) return i + 2;
  return 0;
}
// Chamar SEMPRE dentro do lock. Guarda o maior número já usado para não reaproveitar ID apagado.
function nextId_(sheet, prefix) {
  var p = props_(), k = 'SEQ_' + prefix, max = parseInt(p.getProperty(k) || '0', 10), last = sheet.getLastRow();
  if (last >= 2) sheet.getRange(2, 1, last - 1, 1).getValues().forEach(function (r) {
    var m = String(r[0]).match(/(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });
  p.setProperty(k, String(max + 1));
  return prefix + (max + 1);
}
function findOpInAudit_(opId, uid) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Auditoria');
  if (!sh || sh.getLastRow() < 2) return null;
  var from = Math.max(2, sh.getLastRow() - 2000), vals = sh.getRange(from, 4, sh.getLastRow() - from + 1, 5).getValues();
  for (var i = vals.length - 1; i >= 0; i--) if (String(vals[i][3]) === opId && String(vals[i][4]) === uid) return String(vals[i][0]);
  return null;
}
function validDate_(s) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s));
  if (!m) return false;
  var d = new Date(+m[1], +m[2] - 1, +m[3], 12);
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] && +m[1] >= 1900;
}
// Auditoria: Quando | Ação | Entidade | ID | Antes | Depois | OpId | Usuário
function auditLog_(action, entity, id, before, after, opId, uid) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet(), sh = ss.getSheetByName('Auditoria');
    if (!sh) {
      sh = ss.insertSheet('Auditoria');
      sh.getRange(1, 1, 1, 8).setValues([['Quando', 'Ação', 'Entidade', 'ID', 'Antes (JSON)', 'Depois (JSON)', 'OpId', 'Usuário']]).setFontWeight('bold');
      sh.setFrozenRows(1);
    }
    sh.appendRow([new Date(), action, entity, id, JSON.stringify(before || null), JSON.stringify(after || null), opId || '', uid || '']);
  } catch (e) { /* auditoria nunca derruba a gravação */ }
}
// Entrada digitada no app: só formatos sem ambiguidade. Recusa '1,2,3', '1.2.3' etc.
function parseNumCampo_(raw, inteiro) {
  if (typeof raw === 'number') return raw;
  var s = String(raw).replace(/\s/g, '');
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  if (inteiro && /^\d{1,3}(\.\d{3})+$/.test(s)) return parseInt(s.replace(/\./g, ''), 10);
  if (/^\d+[.,]\d+$/.test(s)) return parseFloat(s.replace(',', '.'));
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) return parseFloat(s.replace(/\./g, '').replace(',', '.'));
  return NaN;
}
function parseNumBR(input) {
  if (typeof input === 'number') return input;
  var s = String(input == null ? '' : input).replace(/[R$\s ]/g, '');
  if (s === '') return NaN;
  var neg = false;
  if (s[0] === '-' || (s[0] === '(' && s[s.length - 1] === ')')) { neg = true; s = s.replace(/[-()]/g, ''); }
  if (!/^[0-9.,]+$/.test(s)) return NaN;
  var lastDot = s.lastIndexOf('.'), lastComma = s.lastIndexOf(',');
  if (lastDot !== -1 && lastComma !== -1) {
    if (lastComma > lastDot) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (lastComma !== -1) {
    if ((s.match(/,/g) || []).length > 1) s = s.replace(/,/g, '');
    else s = s.replace(',', '.');
  } else if (lastDot !== -1) {
    if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, '');
  }
  var n = parseFloat(s);
  return isNaN(n) ? NaN : (neg ? -n : n);
}
