# Controle de obra (casa e edícula) com login e planilha Google

O app fica no GitHub Pages (só código) e os dados ficam numa planilha Google sua, acessada por um Apps Script com senha.
Todo usuário cadastrado enxerga e edita tudo. A planilha é a fonte da verdade: dá para editar as abas à mão e o app mostra na próxima atualização.

## 1. Criar a planilha e o script (uma vez)

1. Crie uma planilha nova no Google Planilhas (nome sugerido: "Controle de obra").
2. Extensões > Apps Script. Apague o que estiver no editor e cole todo o conteúdo de `Code.gs`. Salve.
3. Volte à planilha e recarregue a página. Aparece o menu **Obra**.
4. Menu **Obra > Criar abas (primeiro uso)** (autorize o script quando o Google pedir).
   Cria as abas Usuarios, Obras, Etapas e Gastos. A casa e a edícula já vêm com as etapas padrão.
5. Menu **Obra > Criar administrador**: seu nome, usuário (ex.: gilberto) e senha (mínimo 8 caracteres).
6. No Apps Script: **Implantar > Nova implantação > Tipo: App da Web**.
   - Executar como: **Eu**
   - Quem pode acessar: **Qualquer pessoa**
   - Copie o endereço que termina em `/exec`.

Sempre que mudar o `Code.gs`, use Implantar > Gerenciar implantações > editar > Nova versão.

## 2. Ligar o site

Abra o site com o endereço no final, uma vez por aparelho (o trecho depois do # não vai para o servidor):

`https://gilberttops.github.io/Coisas_pessoais/obra/#api=COLE_AQUI_O_ENDERECO_/exec`

Ou abra o site normal e cole o endereço na tela de login. Depois, entre com usuário e senha.
O login vale para as duas abas (Casa e Edícula).

## 3. Cadastrar as outras pessoas

No app: botão **Conta > Usuários** (só administrador). Dá para criar usuário, redefinir senha, desativar e tornar administrador.
Quem esquecer a senha: o administrador redefine por ali, ou você usa o menu Obra > Redefinir senha de um usuário na planilha.

## 4. Planilha

- **Obras**: nome, área, financiamento, % da sua parte e os dois nomes das pessoas (Pessoa 1 e Pessoa 2) que aparecem em "Quem pagou".
  Troque os nomes logo no começo. Se trocar depois, use Localizar e substituir na aba Gastos, coluna "Quem pagou".
- **Etapas**: uma linha por etapa e obra, com o orçamento. A coluna Ordem define a ordem na tela.
- **Gastos**: uma linha por gasto. Pode digitar direto: data (aaaa-mm-dd ou dd/mm/aaaa), descrição, valor, Etapa (escreva o nome igual ao da aba Etapas),
  Tipo (Material, Mão de obra ou Outros), Quem pagou, Pago? (Sim ou Não), Vencimento e Data pgto. Linha nova sem ID ganha o ID sozinha.
- **Auditoria**: registro de tudo que o app gravou, com quem fez.
- Não apague as linhas de cabeçalho nem troque a ordem das colunas.

## 5. Limites conhecidos

- A tela atualiza ao abrir, a cada 2 minutos e pelo botão Conta > Atualizar da planilha. Se duas pessoas editarem o mesmo gasto ao mesmo tempo, vale o último a salvar.
- As parcelas estimadas do financiamento (SAC) da versão antiga não existem aqui; lance as parcelas como gastos "a pagar".
- "Restaurar backup" e "Apagar tudo" foram retirados: a planilha é o backup (use Arquivo > Fazer uma cópia).
- O site é público no GitHub, mas não tem nenhum dado. Quem não tem usuário e senha não vê nada.
- O endereço /exec fica salvo no aparelho. Quem souber o endereço só consegue entrar com usuário e senha (5 erros bloqueiam por 15 minutos).
