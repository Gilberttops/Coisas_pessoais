# Treinos em casa — versão local para revisão

## O que muda

A aba Treino oferece três propostas genéricas (em casa com mobilidade confortável, início gradual e início com apoio), execução por exercício, séries concluídas, repetições, carga por halter, duração, esforço, desconforto, descanso sem som, histórico detalhado e CSV. Não substitui avaliação ou prescrição profissional. Não há progressão automática de carga nem vínculo entre diagnóstico e modelo.

Cada login acessa apenas seus registros. Nomes e condições pessoais da família não estão no código. A seleção do modelo é manual. Os modelos não dependem de banco de musculação nem do conector para barra.

## Apps Script e dados

- `Code.gs` acrescenta `SCHEMA.treino` e a versão de compatibilidade `treinosVersion: 1`.
- A nova aba **Treinos** é criada automaticamente pelo mesmo mecanismo das outras abas. Não é necessário recriar a planilha nem modificar abas existentes.
- Colunas: ID, Usuário, Data, Modelo, Minutos, Esforço (1–10), Desconforto (0–10), Obs, Séries JSON, Identificador do envio, Assinatura do conteúdo, Criado em, Alterado em.
- O servidor valida datas, limites numéricos, exercícios conhecidos, chaves e tamanho do JSON. Autenticação, trava de gravação e filtro de usuário continuam no servidor.
- O identificador e o hash do conteúdo são gravados na mesma linha. Reenviar a mesma sessão retorna o registro existente mesmo sem cache; reutilizar o identificador com outro conteúdo retorna conflito.
- Sessões concluídas não podem ser alteradas/excluídas pelo CRUD nesta versão. Correções de fluxo ficam para uma atualização futura; não editar manualmente registros com envio em andamento.
- **Não cria Atividades automaticamente:** evita duplicar uma sessão também registrada pelo relógio/Strava. Séries e cargas ficam no histórico de força; duração geral de atividades continua na aba Atividade. Não há soma conjunta automática.
- Rascunhos ficam em `sessionStorage`, separados por usuário e por aba, e são removidos ao sair da conta ou descartar. Não garantem recuperação após fechar a aba, limpar dados ou falha do navegador. Dados definitivamente salvos ficam na planilha.
- Se um envio falhar, o conteúdo permanece congelado para reenviar com o mesmo identificador. Antes de descartar um envio não confirmado, confira o histórico; ele pode já ter sido gravado.
- HTML novo com Apps Script antigo ou incompatível bloqueia só o início dos treinos e informa a atualização necessária.

## Atualizar quando a cópia for aprovada

1. Faça uma cópia de segurança da planilha e do código da implantação atual.
2. No projeto Apps Script existente, atualize **Code.gs** e o HTML **Index** com os arquivos desta pasta. Preserve **Strava.gs** e **HealthConnect.gs**.
3. Use **Implantar > Gerenciar implantações > editar > Nova versão > Implantar**. Salvar o editor não atualiza `/exec`. Preserve o modo de execução, permissões e URL existentes.
4. Teste primeiro em planilha/implantação de teste, com contas fictícias. Confira criação de Treinos, gravação, reenvio, data, CSV e isolamento entre usuários.
5. Publique `saude/index.html` no GitHub Pages após validar o backend. Recarregue o app no celular.
6. Confira os modelos com professor/fisioterapeuta antes de usá-los como rotina individual.

Os arquivos públicos não contêm endpoint, senha, token nem registros reais. A interface pode ser publicada antes do backend: o início dos treinos fica bloqueado até o Apps Script informar `treinosVersion: 1`, preservando os demais recursos.

## Verificação local

```powershell
node saude/tests/treinos.test.cjs
```

Testa sintaxe, sincronização dos HTMLs, payloads inválidos, isolamento, sessão inválida, repetição durável, conflito de conteúdo, tratamento de apóstrofo do Sheets e registros anteriores. O Sheets é simulado; não confirma permissões, cotas ou comportamento da implantação Google real.

Após editar a interface canônica (`saude/index.html`):

```powershell
node saude/tools/sincronizar-html.cjs
```

## Revisão com Claude

A arquitetura e os trechos da implementação foram enviados diretamente ao Claude Code para revisão. Foram corrigidos o retry com observações iniciadas por símbolos (hash canônico antes de gravar), a possibilidade de formulário ficar preso após erro, a escala de esforço e a recuperação de rascunho na mesma aba. As sugestões foram conferidas contra o código; não foi adotada a sugestão inicial de trocar a autenticação, pois este app já usa tokens próprios, não `Session.getActiveUser()`.

## Ilustrações dos exercícios

58 ilustrações do catálogo de casa geradas com a ferramenta integrada `image_gen`, em `assets/exercicios/`, mostram início e final. Cada cartão oferece ampliação em diálogo, com as instruções textuais preservadas. A biblioteca reúne inclusive a ponte, que não está nos três modelos iniciais. Os prompts finais estão em `assets/exercicios/PROMPTS.md`.

As imagens foram conferidas visualmente e enviadas ao Claude para segunda revisão. A imagem inicial do supino foi descartada por erro de perspectiva; a utilizada é `supino-v2.png`, em vista lateral. As legendas de romeno, dobradiça do quadril, flexão na parede e rosca foram alinhadas às posições e limitações da imagem. Isso é revisão de ilustração, não validação clínica individual.

No GitHub Pages, os arquivos são relativos à página. No HTML servido pelo Apps Script, as imagens usam a URL pública `https://gilberttops.github.io/Coisas_pessoais/saude/assets/exercicios/`. Portanto, publique a pasta de imagens junto com o HTML para elas também aparecerem em `/exec`. Não é necessário alterar o esquema da planilha para acrescentar as imagens.

## Limites desta versão

O histórico carrega as sessões do usuário sem paginação, seguindo o app existente; uso prolongado pode exigir paginação no servidor. Não faz acompanhamento clínico, alerta por pressão, ajuste de medicamentos, diagnóstico nem verificação de execução por câmera. A conexão real à planilha e a implantação ainda precisam ser validadas.


## Catálogo e academia

O catálogo de consulta contém 58 opções, com busca por nome e filtros por região e equipamento. Todas têm figura ampliável; não são adicionadas automaticamente aos modelos. As imagens são geradas por IA e ilustrativas, não uma prescrição.

A aba Academia aceita uma ficha validada e guarda o documento na aba Config da planilha, com chave ficha_academia e identificação do usuário autenticado. O login carrega a mesma ficha no PC e no celular. Cada gravação tem revisão para impedir sobrescrita silenciosa entre aparelhos; reenviar o mesmo conteúdo retorna a ficha existente. O botão de migração transfere uma ficha antiga do navegador uma única vez. A ficha pessoal em `fichas-pessoais/ficha-academia.json` está ignorada pelo Git, e os prints não integram os arquivos públicos. A prévia local carrega a ficha pronta para conferência.

A ficha recebida tem A (10), B (9) e C (8): 27 itens, 26 ilustrados e Hack sentado pendente de identificar o aparelho. O bi-set francês/banco foi preservado. Séries, repetições, cargas e descanso não foram inventados. São 24 imagens novas em `assets/academia`; supino reto e elevações reutilizam o catálogo.

Prompts: `assets/academia/PROMPTS.md` e `assets/exercicios/PROMPTS-CATALOGO.md`. Ferramenta integrada image_gen, sem API externa.
