# Histórico de Pedidos e Decisões

Ordem cronológica do que foi **pedido** e do que foi **feito**, com o porquê.
Serve para reconstruir o app sem repetir os becos sem saída — vários itens aqui
existem porque uma primeira abordagem falhou por um motivo que só aparece em uso
real.

Formato: **pedido → decisão → motivo**. O commit fica ao lado para consultar o
diff quando o detalhe importar.

---

## Base

**Especificação e stack** (`d4e6817`, `fcd2c58`)
Flask + PyWebView (janela nativa) + React/TypeScript/Tailwind, SQLite local.
Backend serve o frontend buildado — um processo, uma porta.

Substituir uma planilha cheia de fórmulas com números fixos embutidos
(`=D2+D39+209,9+340*2+D23`). O catálogo passa a ser cadastro único e cada mês é
**gerado** dele — não existe "copiar aba".

---

## Importação de extrato

**"Importar Excel, porque o Itaú só exporta agendados assim"** (`850c5eb`, `82b4c07`)
Suporte a `.xlsx` (openpyxl) e, depois, ao **`.xls` BIFF legado** (xlrd) — o
arquivo real do Itaú não era xlsx renomeado.

Descoberta no arquivo real: **não há coluna de status**. O agendado é
identificado por uma linha-marcador "lançamentos futuros"; tudo depois dela é
agendado. O parser foi reescrito para isso.

**"As despesas de um mês começam quando meu salário cai, dia 27"** (`fe09f38`)
Mês de competência parametrizado (`config.dia_recebimento_salario`), não mês do
calendário. `periodo_competencia()` converte `mes_ref` no intervalo real.

**"Mostre um resumo do que casou para eu conferir e corrigir"** (`fe09f38`, `afe4a20`)
Resumo pós-batimento com correção item a item, alimentando um dicionário legível
(`docs/07`) de "texto do extrato → despesa".

**"Inverta: liste as transações sobrando, não as despesas"** (`a2df61c`)
O fluxo original pedia para escolher a transação de cada despesa. Invertido:
mostra os débitos sem correspondência e o usuário escolhe a despesa — inclusive
criando uma nova ali mesmo.

**"Rodei o batimento duas vezes e o trabalho sumiu"** (`98ed9ba`)
O batimento gravava direto; a segunda rodada só via o que sobrou da primeira, o
que parecia perda de dados.

→ Virou **preview + "Confirmar tudo"**: `/api/batimento` não grava nada, só
`/api/batimento/confirmar` persiste. Rodar de novo passou a ser inofensivo.
Esse padrão foi depois reaplicado no catálogo e nos emails.

**"A importação tem que ser incremental, com botão de reset"** (`6252599`)
Dedupe por `(data, descricao, valor)`; reimportar só traz o que é novo e
preserva o que já foi confirmado. "Resetar mês" zera a conferência **sem**
apagar transações — não precisa reenviar arquivo.

**"Reimportei e o agendado não virou pago"** (`e5bd15a`)
Bug real: quando um agendado é debitado, ele reaparece com data, descrição e
valor **idênticos** — só a situação muda. A dedupe descartava a versão debitada
como duplicata e a transação ficava `agendada` para sempre.

→ Agora a transação existente é **atualizada no lugar** (preservando o vínculo
com a despesa). E o batimento passou a reavaliar lançamentos já casados cuja
transação mudou de situação, mostrando o status anterior riscado.

**"O batimento está ruim — identificou metade, e várias erradas"** (2026-08)
Diagnóstico mediu o mês inteiro: 18 de 39 casados e, entre os 10 com correção
já registrada, **7 repetindo exatamente o erro que o usuário já tinha
corrigido**.

A causa não era o scoring: `_registrar_dicionario()` gravava as correções em
`docs/07` (arquivo legível) e **nada lia de volta**. Para email já existia
aprendizado (`email_despesa_regra`); para extrato, não.

→ Tabela `transacao_despesa_regra`, semeada com as 29 correções já existentes e
alimentada por toda confirmação. Chave é o *padrão* da descrição, sem data nem
número de documento, porque o texto muda todo mês. Resultado: 18 → 31
casamentos, zero erro conhecido.

Bugs encontrados durante a medição, que só apareceram por medir:
- variável `regras` do meu código colidia com a `regras` do laço (o
  `regras_match` da despesa), anulando tudo em silêncio — as regras existiam no
  banco e não surtiam efeito nenhum;
- o bônus da regra atropelava o valor, fazendo `salário` levar o valor que era
  do `vale transporte` (mesma descrição, valores diferentes);
- o próprio avaliador acusava acerto como erro, por assumir uma despesa por
  descrição quando a mesma descrição serve a várias.

Ferramenta que ficou: `tools/avaliar_batimento.py`, para medir em vez de julgar
por impressão.

**"Muita coisa que o extrato mostra como paga aparece como agendada"** (2026-08)
Continuação do bug `e5bd15a`, que só resolvia metade. O Itaú **troca a
descrição** quando o agendado é debitado (`PAG TIT 662992535000` vira
`PAG BOLETO EDIFICIO LINCOLN GARDEN`), então a dedupe por
`(data, descrição, valor)` não reconhecia a transação: a versão debitada
entrava como nova e a `agendada` ficava órfã no banco. O batimento casava a
despesa com a órfã e mostrava "Agendado".

→ `_reconciliar_agendadas()` casa órfã e real por `(data, valor)` — os dois
campos que **não** mudam nessa transição — e apaga a órfã, migrando antes
qualquer vínculo já confirmado. Só age em par inequívoco e em data passada.
Roda na importação e também no batimento, para curar o que já estava no banco
sem exigir reimportação. Eram 6 fantasmas em agosto.

**"Divida a revisão em 3 partes, e cada uma com o combo invertido"** (2026-08)
A tela mostrava casadas e transações sobrando, mas **nunca listava as despesas
que ficaram sem casar** — só dava para trabalhar a partir do extrato. E o combo
das transações oferecia o catálogo inteiro, inclusive despesas já casadas com
outra transação.

→ Três seções numeradas: casadas, despesas ativas não encontradas, transações
sem despesa. As duas últimas são espelho (mesma associação por pontas opostas),
alimentam a mesma função e comem da mesma lista, encolhendo juntas. O combo da
seção 3 passou a listar só as despesas da seção 2.

**"Onde está esse PIX de R$ 143,88? Não vi casado nem disponível"** (2026-08)
Estava casado — com `Teatro Maju`, e errado (o boleto de R$ 155,08 da Rede
Batista, esse sim o Teatro, seguia solto). O problema não era o casamento: era
não haver **como enxergá-lo**. A seção 1 mostrava só as sugestões da rodada, e
depois de gravado o par some das três seções (a despesa deixa de ser
`nao_encontrado`, a transação deixa de ter `despesa_id IS NULL`). Um vínculo
errado virava permanente, com reset do mês como única saída.

→ `detalhes` passou a incluir os casamentos já persistidos (`ja_gravados`),
marcados com o rótulo "gravado". "Confirmar tudo" não os reenvia enquanto não
forem trocados — regravar o mesmo par não muda nada e ainda inflaria o contador
de acertos da regra aprendida. `total` virou `detalhes + nao_encontrados`, que
não mente quando essas listas crescem.

Corrigido o caso, o batimento seguinte já casou `Teatro Maju` com a Rede
Batista sozinho.

**"Preciso reimportar só para reassociar, e a busca é ruim"** (2026-08)
Dois pedidos, três causas.

→ Reassociar não precisa de arquivo (as transações já estão no banco): botões
"Rebater sem importar" no passo 1 e "Rebater de novo" depois de confirmar.

→ "A busca não acha" eram **duas** coisas. A lista era **cortada** pelo
`overflow-hidden` das tabelas — passou a ser renderizada em portal com
`position: fixed`, maior, e abrindo para cima perto do rodapé. E o filtro era
`includes` literal, que não acha "educação" em `EDUCACAO` nem "america" em
`AMERICA10/08` — agora cada termo é testado sem acento e também contra uma
versão só com letras e dígitos.

**"A lista mostra um PIX de 12/08 que não existe"** (2026-08)
Pedido repetido várias vezes e nunca atendido de verdade: *a cada importação,
apague os lançamentos do período e reimporte do extrato*.

A importação era **incremental** — deduplicava por `(data, descricao, valor)` e
só sabia acrescentar. Nada removia nada. Um PIX agendado para 12/08 que foi
cancelado continuava disponível para associar semanas depois de o extrato ter
deixado de mencioná-lo. Medido: 93 transações no banco contra 91 no arquivo.

→ Importar passou a **substituir o intervalo** que o arquivo cobre (recortado
por banco, senão o extrato de outra conta apagaria o desta). Vínculos
confirmados atravessam a troca por chave exata e, na falta dela, por
`(data, valor)` sem ambiguidade — o que também aposenta
`_reconciliar_agendadas()` e as duas heurísticas anteriores de agendado→pago:
uma regra no lugar de três. Transação que sumiu do extrato devolve o lançamento
para `nao_encontrado`.

**"Agora inclua as RECEITAS em tudo"** (2026-08) — *especificado, não feito*
Pedido explícito de especificar em `.md` **antes** de implementar, para poder
reconstruir depois em outra linguagem/plataforma. Ver
[14-receitas-e-esporadicas.md](14-receitas-e-esporadicas.md).

Da conversa saíram três decisões que mudaram o desenho:
- **fixa vs esporádica** é um eixo novo, atravessando despesas *e* receitas —
  esporádica não gera previsão mensal, então some da lista de "não encontrei";
- **resgate não é receita**, e se divide em mensal (cobrir o mês) e esporádico
  (objetivo próprio, como comprar um carro);
- receitas moram no **Mês Atual**, em bloco separado, fechando em saldo.

O levantamento dos 21 créditos de agosto foi o que justificou a distinção:
~R$ 91 mil dos R$ 111 mil que entraram eram resgate, não renda.

Do relato anterior, **um caso que não era bug**: `INT PERS BLACK` de R$ 5.709,27
está no extrato de verdade, com um `CREDITO CARTAO ITAU` de mesmo valor no
mesmo dia — é cobrança estornada e refeita como boleto. Aparecer na lista está
correto; o app não detecta estorno.

---

## Catálogo

**"Combobox não serve, quero digitar e achar"** (`66379c2`)
`DespesaPicker`: seletor com busca por digitação, filtrando por todos os termos.
Usado em toda tela que escolhe despesa.

**"Importar minha lista de despesas de uma planilha"** (`52e7159`)
Três cenários (só nome / +categoria / +categoria+valor), sempre com **plano de
revisão antes de aplicar** — a operação desativa tudo que não está no arquivo,
o que é destrutivo demais para rodar às cegas.

**"Deixe colar da área de transferência"** (`dcb235f`)
Células copiadas do Excel chegam como **TSV**. `_ler_linhas(file, texto)` aceita
as duas origens e devolve a mesma lista de linhas cruas, então o resto do fluxo
não muda.

**"Criar despesa direto na tela de associar"** (`6d732e0`)
"+ Nova despesa" no `DespesaPicker`, em importação e emails.

No mesmo commit: as telas ficam **todas montadas** (só a visibilidade muda, para
não perder estado ao trocar de aba), então cada uma precisa **recarregar o
catálogo ao voltar a ficar visível** — senão despesa criada em outra aba nunca
aparecia.

**"Ordenar por categoria, valor ou vencimento"** (`b9f7f7c`)
Por categoria mantém o agrupamento; nas outras vira lista única (agrupar
quebraria a ordem) com coluna de categoria. Sem valor/sem dia vão para o fim.

**"Só devem aparecer as despesas ativas no mês"** (`00b6403`)
Filtro por `ativo`, **exceto** despesa que já teve movimento real no mês —
escondê-la tiraria um pagamento real do total e o mês fecharia errado. O mesmo
filtro vale no `/resumo`, senão o total não bate com as linhas exibidas.

Aproveitado: o batimento também passou a ignorar despesas inativas, que podiam
roubar transação de despesas em uso.

**"Crie um tipo de receita Aluguel e outro Contas a receber"** (`bee17cb`)
Os dois caíam em `outra`, o curinga: somavam na renda, mas não dava para
separá-los do resto em nenhuma tela. Como ambos **são** renda, ficaram fora de
`TIPOS_SEM_RENDA` e `conta_como_renda` seguiu derivado, sem regra nova.

Não houve migração: `receita.tipo` é TEXT sem CHECK, e quem valida é a lista em
`api/receitas.py` — que é também a ordem dos combos, por isso os dois entraram
junto do grupo de renda, antes de `outra`.

**"Mude o header do mês: renda, resgates/estornos e despesas, cada um separado
em recorrente e não recorrente"** (`6b403aa`)
Os seis cards antigos respondiam perguntas diferentes entre si e nenhum dizia o
que se repete todo mês. Viraram três blocos de caixa, cada um com total e as
duas parcelas.

Renda ficou definida como o complemento de resgate + estorno + transferência,
reusando `conta_como_renda` — nenhuma lista nova de tipos para sair de sincronia.
Despesa é somada **bruta**: como o estorno ganhou bloco próprio, mantê-lo
abatido da despesa o contaria duas vezes.

**"Despesa/receita nova devia nascer esporádica e aceitando mais de uma por
mês"** (`5945edb`)
Reverte a decisão do doc 14 §12. Ela fazia sentido com o catálogo pela metade;
com os recorrentes já cadastrados, o que se cria agora é quase sempre evento
isolado — e o padrão `fixa` fazia cada um abrir previsão mensal e cobrar
atenção em "não encontrei" para sempre.

Só na criação: no UPDATE o padrão continua `fixa`, senão uma edição que
omitisse o campo reclassificaria em silêncio um item recorrente. A importação
por planilha também segue `fixa`, agora explícita no INSERT — ela monta a lista
de contas do mês, e herdar o DEFAULT da tabela a teria mudado junto.

**"Associei errado e o lançamento certo não aparece na lista"** (`2526c09`)
`PIX TRANSF DEUSA D31/10` tinha casado com "adiantamento deusa" em vez de
"salário deusa final mes". Como o motor só carrega transação sem dono, a linha
sumia de `transacoes_sobrando` e o item certo — que continuava em aberto na
seção 2 — não tinha como alcançá-la.

A seção 2 passou a oferecer também as já casadas, marcadas com o dono atual.
Confirmar libera o anterior. O backend já fazia a parte dele: `_persistir_par`
reverte o lançamento antigo e desaprende a regra errada.

**"Botão direito no Mês Atual com Nova Despesa e Nova Receita — já carimbada
como não recorrente, no catálogo, com o valor fixado só para aquele mês"**
O caso que nenhum caminho cobria: um gasto que vem **neste** mês e não se
repete. Pelo Catálogo dava para criar o item, mas o valor de lá vale para todo
mês; pela linha do mês dava para corrigir a previsão, mas só de item que já
existe. `POST /api/mes/item-avulso` faz as duas numa transação só.

O valor mora no **lançamento**, que é por (mês, item) por definição. O estorvo
era o filtro que esconde lançamento de esporádica sem movimento — ele apagaria
justamente a linha recém-criada. Daí a coluna `fixado_no_mes`, e não um
"mostre se tiver valor": o banco real tem **39 lançamentos escondidos com
valor > 0**, e a heurística ressuscitaria os 39, mudando o total de meses já
fechados.

Mostrar a linha era a parte fácil. O que custaria caro:

- o valor entra por `projecoes_do_mes`, o ponto único por onde passam resumo,
  consolidado, lista e calculadora. Fora dali a linha apareceria na tela **sem
  somar no total do mês** — o princípio 5 ao contrário, e a forma mais cara de
  errar, porque a tela continuaria parecendo certa;
- a correção manual mantém precedência, que é o que faz editar o valor na
  própria linha funcionar. Sem isso `saveValor` gravaria em `projecao_manual`,
  que para esporádica era ignorado: a edição sumiria em silêncio;
- o batimento passou a aceitá-lo como candidato — tendo previsão, pode casar
  sozinho em vez de obrigar a associar à mão o gasto que já se sabia que viria.

Nome repetido tem três respostas: cria, reaproveita (item esporádico — "conserto
do portão" pode ser 1.480 em dezembro e 90 em janeiro, um item e dois valores) ou
recusa (item recorrente já tem valor por mês; dois números para a mesma linha
seria pior que recusar).

Verificado com o código de HEAD e o novo rodando lado a lado contra cópias do
mesmo banco: **6 meses, todas as linhas e todos os totais idênticos**.

**"Tem despesas recorrentes que são 10x por ano. Quero clicar com o botão
direito em cima e cancelar somente para aquele mês"**
Desativar no catálogo mata o item em todos os meses; corrigir a previsão para
0,00 zera o número mas deixa a linha em aberto — cobrando em pendências, com
selo de atrasado e disputando transação no batimento. Some do total e não some
do caminho, que é justo o incômodo a tirar.

`cancelado_no_mes` é estado próprio e não "manual igual a zero": há **5
projeções manuais zeradas** no banco real, e reinterpretá-las como canceladas
mudaria em silêncio meses já revisados. Zero é um valor; cancelado é uma
intenção.

Cancelar zera a projeção **com precedência sobre a correção manual** (senão o
número corrigido antes continuaria valendo e cancelar não faria nada), tira a
linha das cobranças e do batimento, e não apaga nada — reativar devolve ao
cálculo automático. A linha continua visível, riscada: sumir tiraria o jeito de
desfazer. Mês com movimento recusa (409).

**"Preciso conseguir editar o valor de qualquer despesa ou receita no mês"**
A tela decidia por `recorrencia === 'esporadica'`, errado dos dois lados.

Travava o que devia ser editável: o item avulso nasce esporádico, tem lançamento
próprio e nenhuma transação — o número é do usuário. Eram 67 lançamentos nessa
situação (49 despesas, 18 receitas), e os que aparecem na tela são os avulsos,
por isso o problema surgiu logo depois daquela entrega. O caso real do usuário
era a "Reforma Elétrica Casa D. Márcia" de dez/2026.

E deixava clicável o que não tinha efeito: linha casada mostra `valor_real` e o
total vem de `transacao.valor`, então gravar no lançamento não mudava nem a
linha nem o total — medido, as **218** linhas casadas do banco têm `valor_real`
preenchido, logo o clique era no-op em 100% dos casos.

A regra virou uma só (`valorEditavel`): edita quem **não tem transação**. Onde
não dá, a linha diz por quê na dica, em vez de aceitar um clique inócuo.

---

## Busca em emails

**"Procure boletos no meu email"** (`33e7c58`)
Objetivo explícito: **não** criar despesa nem automatizar batimento — só achar
valor e código para pagar manualmente.

**Senha de aplicativo parou de funcionar** (`d6ef98c`, `f2c3a3d`)
A Microsoft desativou Basic Auth (inclusive senha de app) para IMAP em contas
pessoais, com aplicação total em 30/04/2026. Não havia senha que funcionasse.

→ Reescrito para **OAuth2 + Microsoft Graph** com `msal`, fluxo *device code*,
escopo só `Mail.Read`. Exige app registrado no Azure (passo a passo em
`.env.example`, incluindo os erros AADSTS16000 e AADSTS70002).

**"Palavra-chave não acha a SulAmérica"** (`4b15564`)
Limite estrutural: a operadora quase nunca aparece no *nome* da despesa (a
despesa é "convenio marco antonio", o email diz "SulAmérica").

→ Classificação e extração com **Gemini**, com fallback para palavra-chave/regex
quando não há chave. Junto veio a **validação anti-alucinação**: o modelo
chegou a devolver linhas digitáveis inventadas em teste.

**"Pesquisei 2 meses e não achou nada — impossível"** (`2ee769d`, `c5a07f5`)
Três problemas somados: corpo de todos os emails baixado em massa; classificação
num prompt gigante cuja falha era **engolida** (virava "nada encontrado"); e
cliente Gemini **sem timeout**, que pendurava.

→ Corpo sob demanda, classificação em lotes de 200 com falha visível, timeout de
60s. Depois, a pedido, a busca virou **loop diário em thread de fundo**, com
progresso na tela e **cancelamento** que preserva o que já foi achado.

**"E se o boleto for Pix?"** (`4ffe9fd`)
Reconhecimento de **BR Code/EMV** além de boleto, com `tipo_codigo` gravado para
Mês Atual rotular "Copiar Pix" vs "Copiar boleto".

**"Quero confirmar/cancelar tudo, e desfazer item a item"** (`4ffe9fd`)
Associação deixou de gravar na hora: vira pendência em tela, com "Confirmar
tudo", "Cancelar tudo" e "Desfazer" por item.

**"Repita o mês anterior e me diga o que ficou de fora"** (`4ffe9fd`)
Botão que desloca o período em +1 mês e pré-marca como pendente **só** o que
casa com remetente já confirmado antes; IA e palavra-chave continuam exigindo
revisão manual. Lista dividida em "associados/pendentes" e "não associados".

**"Associei mas o valor não mudou no mês"** (`94083b2`)
Como quase todo mês já tem lançamento herdado do histórico, o `INSERT OR IGNORE`
nunca disparava e o valor do email era descartado. Agora a confirmação atualiza
`valor_esperado`.

**"O email do Safra vem com um PDF com uma série de boletos, de todo o
financiamento, e você não consegue ler esse PDF"**
O PDF era lido — o **modelo de dados** não cabia. A busca devolvia
`linha_digitavel` *singular* por email: achava a primeira parcela e descartava as
outras **sem nada na tela**, porque do ponto de vista do código tinha dado certo.

→ Cada email passa a carregar uma lista de `codigos`, varrida com `finditer`. O
pedido completo era "para cada email, liste todos os boletos, já sugerindo a
despesa, o mês e um botão para confirmar", e é o que a tela faz: um cartão por
email, a despesa escolhida uma vez para o email, e por parcela o vencimento, o
valor, o mês sugerido e **Confirmar** (mais "Confirmar os N" do email e
"Confirmar todos").

Três decisões sustentam isso:

1. **Valor e vencimento saem do próprio código**, não de IA. O campo 5 da linha
   digitável tem fator de vencimento + valor em centavos. Num carnê de 60
   parcelas, perguntar a um LLM qual o valor *desta* parcela num texto com 60
   valores é justamente o que não funciona. De graça, veio o mês certo: a
   competência é a do **vencimento da parcela**, não a da data do email — pela
   data do email as 60 parcelas cairiam no mesmo mês.
2. **Dígito verificador conferido** (mod 10 nos campos, mod 11 no DV geral).
   Varrendo um PDF inteiro, qualquer sequência no layout certo entraria como
   boleto, e um código com um dígito trocado é pior que nenhum. Validado contra
   os 5 boletos reais já gravados no banco: DVs, valor e vencimento conferem nos
   cinco. Código reprovado aparece com aviso, não desaparece (princípio 3).
3. **Anexo não precisa se declarar PDF.** Só era lido com
   `contentType == 'application/pdf'` exato; emissor que manda como
   `octet-stream` tinha o anexo ignorado em silêncio. Agora decide por tipo,
   nome ou bytes mágicos.

**"Se a pesquisa for feita de novo e achar despesas já associadas e corretas
(valores batem), coloca uma indicação de despesa já associada"**
A busca carrega todos os códigos já gravados, indexados sem pontuação, e marca
cada achado. Valor igual → só a indicação, sem botão. **Valor diferente → aviso
em âmbar** com o valor gravado: esse é o caso que precisa de atenção, e tratá-lo
como "já resolvido" o esconderia.

→ Efeito colateral de produto: o estado intermediário "pendente" deixou de ser
necessário e foi removido. O resultado da busca **é** o preview e Confirmar
grava, o que encerra a armadilha registrada no doc 08 ("reconhecimento se parece
com conclusão", quando o usuário foi ao Mês Atual achando que estava salvo).
Principio 1 segue valendo: nada persiste sem clique explícito.

**"Toda hora aparece isso"** (um aviso de falha de IA por dia, empilhado)
Não era bug de código: a API do Gemini respondia **402, créditos pré-pagos
esgotados**. Mas o app reagia mal de três jeitos, e os três foram corrigidos.

1. **A causa não aparecia na tela.** Ficava num `print` no console, e o aviso
   dizia só "falha ao classificar". Agora o erro é traduzido: o que aconteceu,
   e o que fazer (recarregar em ai.studio/projects).
2. **Insistia num erro terminal.** A busca roda dia a dia, então repetia a
   chamada condenada em cada um dos 60 dias. Hoje 402/401/403/429/400 desligam
   a IA no resto da busca; rede, timeout e 5xx continuam sendo tentados.
3. **Degradava escondido.** Sem classificação, `ids_fatura` volta vazio e só
   passam emails de remetente já conhecido — o emissor novo, que é o motivo de
   a IA existir ali, sumia da busca sem ninguém saber. Agora a busca avisa que
   seguiu só por palavra-chave e que isso é mais limitado.

Os avisos passaram a ser montados a partir do estado em vez de acumulados: uma
string por dia era o que enchia a tela com a mesma linha repetida.

**Guarda nova:** `UNIQUE(mes_ref, despesa_id)` significa um código por despesa
por competência. Confirmar um carnê inteiro poria dezenas de parcelas na mesma
despesa, e duas na mesma competência fariam a segunda sobrescrever a primeira
calada. O item é recusado, volta como `conflito` com o código que já estava lá, e
a troca exige clicar em **Substituir**.

---

## Robustez e ambiente

**"A tela de email não mostra mais o botão / tela preta"** (`03ceb84`, `a1cc019`)
Causa raiz: **IPv6 anunciado e não roteado**. Cada chamada de rede esperava o
timeout de TCP do Windows — 21s para construir o cliente MSAL, 168s numa
requisição simples, Gemini pendurado. Como `/email/status` é chamado ao abrir a
aba, a tela nunca renderizava.

→ `api/net.py` força IPv4 em `socket.getaddrinfo` (ponto único de `requests` e
`httpx`); MSAL passou a ser instanciado uma vez só; `/email/status` deixou de
usar rede. Somaram-se três defesas para que rede ruim nunca mais produza tela
vazia: timeout nas chamadas, estados de carregando/erro/retry e `ErrorBoundary`
por aba.

Detalhes e medições em [12-armadilhas-e-ambiente.md](12-armadilhas-e-ambiente.md).

---

## Plano de resgates

**"Amanhã tenho um boleto agendado de mais de 60 mil que ela não está
conseguindo planejar"** (06/12/2026)

Era verdade, e o diagnóstico estava no próprio banco: R$ 61.261,11 de
*Previdência anual* agendados para 07/12, classificados numa despesa
**esporádica** — que, por definição, não tem lançamento (doc 14). A linha do
tempo era montada varrendo a tabela `lancamento`, então o boleto aparecia na
lista do mês e no total, e o plano não o via. A tela pedia R$ 10.151,53 e a
calculadora do Mês Atual pedia R$ 92.587,88.

O mesmo buraco engolia o **item avulso** (`fixado_no_mes`, entregue dias antes:
o filtro de lançamento derrubava justo a linha em aberto que é o caso de uso
dele), não abatia o **pago** do projetado, e deixava o plano de um **mês nunca
aberto** completamente vazio — maio/2027 dizia "resgatar R$ 8.801,53" quando a
resposta é R$ 80.021,72.

A correção não foi tapar os três casos: foi montar a linha do tempo pelas
**mesmas duas fontes do resumo** (`projecoes_do_mes` e `realizado_do_mes`), o
que transforma a coerência entre as telas em invariante verificável — soma das
saídas igual ao `aVencer`, soma das entradas igual ao `aReceber`, R$ 0,00 de
diferença em 6 meses de dados reais.

Detalhes, medições e o antes/depois mês a mês em
[15-projecao-e-resgate.md](15-projecao-e-resgate.md).

---

## Princípios que se repetiram

1. **Preview antes de gravar** em tudo que é destrutivo ou volumoso —
   batimento, catálogo, associação de emails.
2. **Dado de IA nunca entra sem validação** de formato e de presença literal na
   origem.
3. **Nada silencioso**: falha parcial vira aviso na tela, não "nenhum
   resultado".
4. **Preservar trabalho já confirmado** — reimportar, reprocessar ou rodar duas
   vezes nunca pode destruir revisão manual.
5. **Escondê-lo não pode falsear total**: filtro de exibição que remove
   pagamento real do somatório é bug, não feature.
6. **Duas telas que respondem à mesma pergunta saem da mesma fonte.** Quando o
   plano de resgates montava sua própria linha do tempo, discordou da
   calculadora em R$ 82 mil — e divergir é pior que errar, porque o usuário não
   tem como saber qual olhar. Fonte única, e a igualdade entre as duas vira
   invariante de teste.
