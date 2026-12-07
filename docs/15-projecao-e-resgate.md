# Projeção e Calculadora de Resgate

**Status:** implementado (`api/projecao.py`).

O app existe para responder perguntas sobre o patrimônio. A primeira delas é
*"quanto preciso resgatar para cobrir este mês?"*. As seguintes — *"quantos anos
ainda preciso trabalhar para viver de renda?"* — dependem de existir uma
projeção confiável do que se gasta e do que se ganha. Este documento cobre a
base dessa projeção.

---

## Os três números de todo item

Toda despesa e toda receita têm, **por definição**, três valores no mês:

| | O que é | Já saiu/entrou da conta? |
|---|---|:---:|
| **pago** / recebido | aconteceu e está no extrato | sim |
| **agendado** / previsto | marcado, ainda vai acontecer | não |
| **projetado** | quanto se espera que custe/renda no total | — |

A distinção entre pago e agendado é o que faz a calculadora perguntar a coisa
certa. **O que já foi pago não precisa de dinheiro**: esse valor já saiu e já
está descontado do saldo da conta.

---

## Tipo de projeção (parâmetro do catálogo)

`projetado` sai do histórico, e **como** sai é escolha por item — a natureza do
gasto muda o que é uma boa estimativa.

| `tipo_projecao` | Cálculo |
|---|---|
| `media_simples` | média de todos os meses do histórico |
| `media_movel_6` | média dos **6 últimos meses presentes** no histórico |
| `media_sazonal` | média dos meses **iguais** ao projetado (todo março, para projetar março) |
| `valor_fixo` | não olha o histórico: vale `valor_projecao` do catálogo, **zero incluído** |

A sazonal **cai para média simples** quando não há nenhum mês correspondente no
histórico — projetar sobre zero amostras seria pior que uma média larga.

`valor_fixo` existe para o item cujo histórico não diz nada útil sobre o futuro:
a despesa que acabou, a que passou a ser cobrada em outro lugar, a que só existe
no catálogo para receber lançamento eventual. Antes, a única forma de tirar um
número errado do "a vencer" era **desativar o item** — o que apaga o histórico
dele e estraga a projeção dos meses seguintes. Zero como valor de projeção diz
"não espero que aconteça" sem perder nada.

Por isso `valor_projecao` é `NOT NULL DEFAULT 0`: quem escolhe valor fixo e não
digita nada está justamente dizendo zero. E o campo só aparece na tela quando
`valor_fixo` está selecionado — em qualquer outro método ele seria ignorado, e
um campo ignorado engana.

A base é sempre a **visão consolidada** do mês: ocorrências somadas e estornos
abatidos. Projetar sobre lançamento cru contaria duas vezes uma despesa cobrada
em duas parcelas, e contaria um gasto que foi devolvido.

### O que fica fora da amostra

- **O mês projetado e os posteriores.** Projetar um mês com ele mesmo é circular.
- **O mês corrente**, que quase sempre está em andamento. Metade de um mês puxa
  a média para baixo e faria a previsão do mês seguinte encolher só porque hoje
  é dia 10.

A exclusão do corrente **cede quando é ele o único histórico existente** — sem
isso a projeção seria zero, o que é pior que uma amostra imperfeita. Mesma
lógica do fallback da sazonal.

> Isso vale hoje: depois da limpeza do histórico, agosto/2026 é o único mês real
> e também o corrente. Setembro projeta a partir dele por causa do fallback;
> assim que agosto fechar e setembro virar o corrente, a regra passa a operar
> normalmente.

### Valor inicial de cada item

O `padrao_variabilidade` já cadastrado descreve o comportamento de cada despesa;
a migração o traduz em método de estimativa, em vez de começar todo mundo no
mesmo padrão arbitrário:

| padrão | projeção | por quê |
|---|---|---|
| `fixa`, `reajuste_anual` | média móvel 6 | a média longa ficaria presa no valor anterior ao reajuste |
| `variavel_nao_sazonal` | média móvel 6 | o recente representa melhor |
| `variavel_sazonal`, `anual` | média sazonal | o mês do ano é o que explica o valor |
| `sem_dados` | média simples | sem informação melhor |

Resultado nas 58 despesas: 49 em média móvel, 2 em sazonal (as duas marcadas
como sazonais no cadastro). É ponto de partida, não verdade — o campo é editável
item a item.

---

## Correção manual da projeção

> **Vale nas duas visões.** A analítica sempre deixou clicar no valor; a
> consolidada mostrava o líquido como texto puro, e clicar nele não fazia nada —
> o usuário concluía, com razão, que "não dá para corrigir". Agora a consolidada
> também edita, mas **só na linha inteiramente em aberto**: aí o líquido é a
> projeção e nada mais. Com ocorrência já paga ou estorno no meio, não há como
> saber qual parcela o número digitado deveria substituir, e a linha segue
> apenas leitura.
>
> **Vale nos dois lados.** `projecao_manual` sempre aceitou `natureza='receita'`
> — o que faltava era a tela: o valor da receita era texto puro e não abria
> campo nenhum. Agora a receita **em aberto** também é clicável, pelo mesmo
> endpoint. Recebida não é: o valor vem do extrato. Esporádica também não, pela
> mesma razão.

A projeção automática acerta na maioria, mas não em todas. `projecao_manual`
`(natureza, item_id, mes_ref, valor)` guarda a correção de **um item num mês**,
e tem precedência sobre tudo:

| ordem | origem | escopo |
|---|---|---|
| 1 | `projecao_manual` | aquele item, **naquele mês** |
| 2 | `valor_projecao` com `tipo_projecao = valor_fixo` | aquele item, todo mês |
| 3 | histórico, pelo método cadastrado | aquele item, todo mês |

Aplicada dentro de `projecoes_do_mes()`, que é **ponto único**: lista do mês,
consolidado, resumo e calculadora de resgate passam todos por lá, então a
correção vale nos quatro de uma vez, sem risco de a tela dizer um número e a
calculadora usar outro.

**Tabela à parte, não coluna em `lancamento`**, por dois motivos: a correção
precisa existir para meses que ainda não têm lançamento aberto (projeção
adiante); e `lancamento.valor_esperado` é **sobrescrito pela projeção a cada
carregamento** para as linhas em aberto — era exatamente por isso que editar o
valor de uma linha em aberto na tela não colava. A edição inline do Mês Atual
agora roteia por status: linha em aberto grava em `projecao_manual`, linha paga
ou agendada continua editando o lançamento.

`valor: null` **apaga** a correção e devolve o item ao cálculo automático. Zero
não apaga — zero é a correção que diz "não vai acontecer neste mês", e é
justamente o caso que o cálculo automático não consegue expressar. É a mesma
distinção do `valor_fixo`, um mês por vez.

Na tela, o selo muda de origem junto com o número: **PREVISTO** (âmbar) para
projeção automática, **AJUSTADO** (azul) para corrigida à mão — e o AJUSTADO é
clicável, devolvendo a linha ao automático.

**Verificado:** numa despesa em aberto projetada em R$ 12.737,86, corrigir para
zero derruba o "a vencer" do mês em exatamente R$ 12.737,86; corrigir para
R$ 50 sobe R$ 50; desfazer devolve ao valor original ao centavo.

## O que NÃO é projetado

**Item esporádico.** Acontece quando acontece; a média dos meses em que apareceu
não diz nada sobre este mês, e somá-la ao "a vencer" inflaria a necessidade de
resgate com um gasto imaginário.

**Item que já teve movimento no mês**, a menos que seja "mais de um por mês".
Uma conta que só acontece uma vez e já foi paga não vai acontecer de novo.
Insistir na diferença contra o projetado era o bug relatado: um mês inteiramente
quitado ainda aparecia com valor a vencer.

**Resgate como renda futura.** `a receber` soma apenas tipos que contam como
renda. Contar um resgate projetado como entrada faria a calculadora concluir que
não é preciso resgatar — usando a própria resposta como dado.

---

## A calculadora

```
a_vencer  = agendado + Σ max(0, projetado − pago − agendado)
a_receber = Σ renda projetada ainda não recebida

falta_resgatar = max(0, a_vencer + reserva − saldo − a_receber)
```

### O saldo vem do extrato

`config.saldo_conta` é lido na importação, da coluna *saldos (R$)* do extrato.
A data fica em `config.saldo_data` e aparece na tela ao lado do valor.

O Itaú fecha cada dia com uma linha *SALDO TOTAL DISPONÍVEL DIA*, **depois** dos
lançamentos daquele dia. Mas o extrato puxado hoje traz, no máximo, o saldo de
**ontem**: os movimentos de hoje já aparecem e ainda não têm linha de saldo
fechando. Então o saldo é o **último fechamento mais o que veio depois dele**:

```
21/08  PIX ...                       -272,50
21/08  SALDO TOTAL DISPONÍVEL DIA               -111,21   ← último fechamento
22/08  PIX ...                        -50,00              ← ainda sem fechamento
22/08  CRÉDITO ...                   +200,00
                                                  38,79   ← saldo de verdade
```

Ler só o fechamento deixaria a calculadora **um dia atrasada**, e um dia de
movimento pode ser justamente o que decide quanto resgatar. A data devolvida é
a do último movimento contado, não a do fechamento.

A contagem para na marca *"lançamentos futuros"*: dali em diante são
agendamentos, que ainda não saíram da conta.

Com saldo digitado à mão, ou zerado, a calculadora responde sobre uma conta que
não existe. No caso real: o saldo era **−111,21**, não zero.

O saldo acompanha **o último extrato importado**, inclusive para trás: importar
um arquivo antigo devolve o saldo daquela data. É coerente com "o extrato é a
verdade", e a data exibida denuncia o que aconteceu.

**A defasagem fica à vista.** A resposta da calculadora depende do saldo, e o
saldo só muda ao importar — saldo velho dá resposta velha sem avisar. Passando
de 3 dias, a data aparece em âmbar com a idade ao lado; sem nenhum saldo lido de
extrato, aparece "(digitado)".

> **O backend não recarrega sozinho.** Uma importação feita com o app aberto
> antes da atualização roda o código antigo — foi o que fez o saldo continuar
> zerado depois desta mudança. Fechar e reabrir é parte do procedimento (doc 12).

### O resgate já feito NÃO abate

Ele já entrou na conta e portanto **já está dentro do saldo**. Descontá-lo de
novo contava o mesmo dinheiro duas vezes. Com saldo zerado à mão o erro passava
despercebido — os dois se cancelavam por acaso; com o saldo real do extrato ele
diria "não falta nada" numa conta negativa. O valor continua sendo devolvido,
como informação, no tooltip do card.

O `max(0, ...)` por item importa: uma despesa que veio mais cara que o projetado
não gera "crédito" para abater outra — o excesso já aconteceu e já está no pago.

### Bruto e líquido convivem

`total` é **bruto** (com o estorno ainda dentro) e bate com a soma das linhas da
visão analítica, que mostra o gasto e a devolução em blocos separados.
`totalLiquido` desconta o estorno e é o que alimenta saldo e resgate. Os dois são
devolvidos, com `estornado` explicitando a diferença — invariante verificada:
**a soma das linhas exibidas é sempre igual ao total exibido naquela visão**.

---

## Reimportar preservava só metade

Ao ler o saldo do extrato, dois defeitos da substituição de período apareceram:

**O DELETE falhava por chave estrangeira** quando algum estorno apontava para
uma linha do intervalo (`estorna_transacao_id`). A referência é solta antes de
apagar; o vínculo que importa (`estorna_despesa_id`) sobrevive — foi exatamente
para isto que ele existe.

**A reimportação apagava a classificação das entradas.** O snapshot guardava só
`despesa_id`; `receita_id`, `objetivo` e `estorna_despesa_id` se perdiam em
silêncio, e `lancamento_receita.transacao_id` nem era desligado. Agora atravessa
tudo que é decisão do usuário sobre a linha. Verificado com o extrato real: duas
importações seguidas preservam 60 despesas, 21 receitas e 3 estornos.

---

## Limpeza do histórico (agosto/2026 em diante)

O histórico anterior a agosto/2026 foi apagado a pedido: 1128 lançamentos, dos
quais **zero** tinham valor real e **zero** tinham transação. Não era histórico —
era a planilha de previsões importada no início, nunca conferida contra extrato.
Projetar sobre ela seria projetar sobre palpites antigos.

Junto, um ajuste pontual (script, não faz parte do app): as despesas e receitas
ativas sem `dia_vencimento`/`dia_recebimento` receberam o dia do movimento real
de agosto/2026. Passaram de 19 para 49 despesas com dia, e de 0 para 9 receitas.
Duas despesas ficaram sem dia por não terem tido movimento no mês
(`Demais compras`, `Cantina Colégio Batista`).

## "Em aberto" + PREVISTO

Item que ainda não foi pago, recebido nem agendado mostra status **Em aberto**
com o selo **PREVISTO** ao lado. O valor daquela linha não veio do extrato: veio
da projeção. Sem dizer isso, um previsto se confunde com um realizado — e a
diferença é exatamente o que separa "já saiu da conta" de "estimativa".


---

# Plano de resgates (quando, não só quanto)

A calculadora responde **quanto** falta resgatar no mês. Ela não responde o que
fazer com esse número: resgatar tudo hoje deixa dinheiro parado na conta
corrente rendendo nada; resgatar tarde demais fura a reserva.

`api/resgates.py` responde **quando**. O link "Planejar Resgates", ao lado do
valor a resgatar no Mês Atual, abre a tela.

## A linha do tempo

Parte do **saldo lido do extrato**, não do início do mês: metade da competência
já aconteceu e está dentro daquele número. Contar de novo o que já foi pago
debitaria a mesma conta duas vezes.

Daí para frente, um evento por dia, vindo de **duas fontes e só duas** — as
mesmas do resumo do mês:

| fonte | o que entra | vai para o dia |
|---|---|---|
| `realizado_do_mes` | transação com `situacao = 'agendada'` | a data da transação |
| `projecoes_do_mes` | `max(0, projetado − pago − agendado)` | o `dia_vencimento`/`dia_recebimento` do catálogo, dentro da janela |
| posição de investimento | papel que vence na janela | a `data_vencimento` do papel |

O que já está **pago** nunca é evento: já saiu e já está dentro do saldo lido.
Vencimento anterior ao corte e ainda não pago cai no **próprio dia do corte**: é
dinheiro que sai a qualquer momento.

Item que já teve movimento no mês **não projeta resíduo**, salvo
`varios_por_mes` — regra idêntica à do `totalizar` do resumo, e pela mesma
razão: uma conta que acontece uma vez e já foi paga não acontece de novo.

**Resgate e estorno não contam como entrada.** Chegam na conta, mas não são
renda nova (`conta_como_renda`, doc 14). Contar o resgate seria contar com o
dinheiro que ainda estamos decidindo tirar; e deixar um estorno de fora só pode
fazer o plano resgatar **mais**, nunca menos — o erro no sentido seguro.

### A invariante: o plano e o resumo não podem discordar

> **Era aqui o bug.** Até 06/12/2026 a linha do tempo era montada varrendo a
> tabela `lancamento`. Isso deixava três buracos, todos de dinheiro que sai de
> verdade — e o pior deles apareceu com um boleto de **R$ 61.261,11** de
> *Previdência anual* agendado para 07/12/2026: a tela pedia R$ 10.151,53
> enquanto a calculadora do Mês Atual pedia R$ 92.587,88, e nada na tela dizia
> qual das duas estava certa.
>
> 1. **Item esporádico não tem lançamento** (doc 14). O boleto existia só como
>    transação agendada, classificada numa despesa esporádica. Aparecia na lista
>    do mês e no total; o plano não via.
> 2. **Item avulso** (`fixado_no_mes`) é esporádico com valor fixado no mês, e o
>    filtro `recorrencia = 'fixa' OR status != 'nao_encontrado'` derrubava
>    exatamente a linha em aberto que é o caso de uso dele.
> 3. **O pago não era abatido do projetado**: lançamento em aberto virava saída
>    pelo valor projetado inteiro mesmo com parte do mês já paga por transação
>    avulsa; e item `varios_por_mes` já pago não gerava resíduo nenhum, embora o
>    resumo conte com outra ocorrência.
>
> Havia ainda um quarto efeito, mais silencioso: **mês nunca aberto dava plano
> vazio.** Sem lançamento na tabela não havia evento, então maio/2027 dizia
> "resgatar R$ 8.801,53" quando a resposta é R$ 80.021,72 — o número só ficava
> certo depois de o usuário passar pelo Mês Atual daquele mês.

Montar a linha do tempo pelas mesmas duas fontes do resumo transforma a
coerência entre as telas em **invariante verificável**:

```
Σ saídas da linha do tempo  ==  aVencer  do resumo
Σ entradas (fora vencimento de papel)  ==  aReceber do resumo
```

Verificado nos dados reais em 6 meses (out/2026 a mar/2027), diferença de
R$ 0,00 em todos. É a propriedade que importa: as duas telas respondem à mesma
pergunta, e divergir era pior que errar, porque não havia como saber qual olhar.

**Efeito da correção**, mesmos dados, mês a mês:

| mês | a resgatar antes | depois | o que faltava |
|---|---:|---:|---|
| out/2026 | 9.961,53 | 11.249,71 | resíduo de item `varios_por_mes` |
| nov/2026 | 18.461,14 | 19.037,64 | idem |
| dez/2026 | 10.151,53 | **30.273,17** | o boleto de 61.261,11 + o avulso de 5.000 |
| jan–mar/2027 | — | — | sem mudança (meses sem movimento ainda) |

Nenhum evento foi **perdido** em nenhum mês, e resumo, lista do mês e
consolidado ficaram idênticos ao centavo: a mudança é só no plano.

Em dez/2026 o plano passa a mostrar o que o usuário de fato armou — a LCI de
R$ 62.272,21 vencendo em 07/12 cobre quase exatamente o boleto de R$ 61.261,11
do mesmo dia.

## O algoritmo, em duas partes

**1. Quanto precisa ter sido resgatado até cada dia.** Simula o mês sem resgate
nenhum e acumula o **máximo** da falta contra a reserva:

```
preciso[d] = max sobre os dias ≤ d de (reserva − saldo_sem_resgate)
```

Máximo, e não a falta do dia, porque dinheiro resgatado não volta: se o saldo
furou 3 mil no dia 5, esses 3 mil precisam ter entrado até o dia 5, mesmo que no
dia 6 chegue o salário. A curva é não-decrescente por construção, e os dias em
que ela **sobe** são os prazos — resgatar exatamente ali é o mais tarde
possível, ou seja, o plano que deixa o dinheiro investido por mais tempo.

**2. Encaixar nos resgates disponíveis.** Se há mais prazos que resgates, dois
viram um, e o resgate vai para o **primeiro** deles — antecipar é seguro,
atrasar não é. Funde sempre o par mais barato, com custo medido em
`valor × dias de antecipação`: adiantar R$ 1.000 por 6 dias custa menos que
adiantar R$ 20.000 por 2.

## Investimento que vence é resgate certo

Papel que vence vira dinheiro na conta sem ninguém pedir. Entra na linha do
tempo como entrada **e** ocupa uma das vagas de resgate do mês — é a única
informação de investimento que esta fase usa. Qual papel resgatar para os
demais é decisão da fase seguinte.

## `resgates_por_mes` — preferência, não limite

Um resgate só no começo do mês sempre resolveria; o número não existe para
tornar o plano possível, e sim para escolher **onde ficar** no trade-off entre
render mais e operar menos. Verificado na carteira real (setembro/2026, saldo de
R$ 46.116,63, reserva de R$ 5.000, uma LCA de R$ 233.746 vencendo em 14/09):

| `resgates_por_mes` | plano |
|---|---|
| 1 ou 2 | 01/09 — R$ 27.897,04 |
| 4 | 01/09 R$ 20.872,80 · 08/09 R$ 5.911,74 · 12/09 R$ 1.112,50 |

O total é o mesmo; o que muda é quanto tempo cada parcela fica rendendo. Em
nenhum dos casos o saldo fura a reserva.

## Verificação

Cenários sintéticos sobre `_planejar`, cada um isolando uma regra:

| cenário | esperado | resultado |
|---|---|---|
| saldo cobre o mês | nenhum resgate | `[]` |
| um prazo só | resgata no dia exato | 03/09, o dia da saída |
| 3 prazos, 3 vagas | just-in-time | 3 resgates nos 3 prazos |
| 3 prazos, 1 vaga | funde tudo no primeiro | 1 resgate em 01/09 |
| 3 prazos, 2 vagas | funde o par mais barato | mantém o de 01/09, funde os outros dois |
| salário depois do furo | o furo continua exigindo resgate | resgata em 01/09 |

## Parâmetros (tela própria)

`reserva_desejada`, `dia_recebimento_salario` e `resgates_por_mes` passam a ter
tela — cada campo com a explicação do que ele muda, porque são números que
mexem em telas inteiras e um campo sem explicação vira um número que ninguém
ousa tocar.

O **saldo não fica lá**, de propósito: ele é lido do extrato a cada importação, e
digitá-lo à mão é a exceção — feita no Mês Atual, onde dá para ver a data a que
ele se refere.


---

# Alerta de vencimento e filtro de pendências

Uma despesa **agendada** que vence amanhã não é problema: o dinheiro está
comprometido e a ordem foi dada. O problema é a que ninguém tocou ainda — é
essa que gera multa e juros. O alerta existe só para ela.

```
urgência(l):
  se status != nao_encontrado          -> nada (agendada ou paga: sem risco)
  se não há dia de vencimento          -> nada (não dá para saber)
  se dias_para_vencer < 0              -> vencida  (vermelho)
  se dias_para_vencer <= 3             -> urgente  (laranja)
```

Três dias é o que sobra para agendar e ainda cair na data; abaixo disso já é
corrida contra o relógio do banco.

## A data vem do servidor, não do frontend

`data_prevista` e `dias_para_vencer` são calculados em `_marcar_vencimento`
(`api/lancamentos.py`). Montar a data a partir do `dia_vencimento` exige saber
que **a competência atravessa dois meses do calendário** — o dia 10 é do mês da
frente, o dia 28 é do de trás — e essa regra já mora no servidor
(`data_no_periodo`, em `api/db.py`, compartilhada com o plano de resgates).
Reimplementá-la em TypeScript seria uma segunda cópia para divergir.

A contagem é contra **hoje**, não contra o mês exibido: abrir um mês passado não
deve pintar tudo de vermelho.

## Atrasado: depois do dia, agendado também conta

A regra tem duas metades, e a data é o que as separa:

```
antes do vencimento  -> só preocupa o que NÃO está nem agendado
                        (agendado está resolvido: ordem dada, dinheiro comprometido)
depois do vencimento -> agendado TAMBÉM preocupa
                        (a data passou e o débito não caiu)
```

Um agendado que passou do dia sem virar pago é sinal de que ou o débito falhou,
ou o extrato ainda não foi reimportado. Nos dois casos é para olhar — e era um
caso que a primeira versão da regra, que só olhava `nao_encontrado`, deixava
invisível.

**Vale para receita também.** `_marcar_vencimento` recebe o campo do dia
(`dia_vencimento` para despesa, `dia_recebimento` para receita) porque a
pergunta é a mesma dos dois lados: passou do dia e não aconteceu? Em 02/09/2026
o alerta pega quatro linhas, duas de cada lado:

| linha | dia previsto | status |
|---|---|---|
| Cartão Mercado Pago | 01/09 | **agendado** |
| adiantamento deusa | 01/09 | **agendado** |
| juros conta corrente | 27/08 | em aberto |
| juliana: aluguel casa parte 1 | 01/09 | em aberto |

As duas primeiras só aparecem por causa da metade nova da regra.

## O dia previsto fica visível

Sem ver o dia, "atrasado" é uma afirmação que o usuário não tem como conferir.
A célula de data passa a mostrar sempre o vencimento:

- **não aconteceu ainda** → `venc. dd/mm`, em vermelho quando atrasado;
- **já aconteceu** → a data real em cima e `venc. dd/mm` embaixo, esmaecido —
  o que permite ver, de passagem, o que foi pago fora do dia.

O aviso do topo separa os dois contadores. Somá-los apagaria a diferença entre
"passou do dia" e "ainda dá tempo", que é exatamente a informação que decide se
a ação é urgente.

## Pendência é mais amplo que alerta

O filtro **"Só pendências"** mostra tudo que ainda não está nem agendado,
com data de vencimento ou sem — é a lista de trabalho. O alerta é o subconjunto
urgente dela. Em setembro/2026: 17 pendências, das quais 12 com alerta.

O filtro vale na visão analítica, onde a linha tem status. Clicá-lo estando na
consolidada troca a visão junto, em vez de não fazer nada.

## Verificado com a carteira real

Em 31/08/2026, o alerta pega exatamente o caso que motivou o pedido:

| despesa | vence | |
|---|---|---|
| escola maju / escola malu | 01/09 | vence amanhã |
| material maju / material malu | 01/09 | vence amanhã |
| red balloon maju / malu, Teatro Maju | 01/09 | vence amanhã |
| condomínio sogra, conta luz apto | 03/09 | vence em 3 dias |
| escola música maju / malu, fisio thalita | 03/09 | vence em 3 dias |

E **não** alerta os quatro cartões que também vencem em 01/09, porque estão
agendados — que é a distinção que o alerta existe para fazer.
