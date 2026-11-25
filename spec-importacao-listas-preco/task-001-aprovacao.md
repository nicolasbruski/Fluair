# TASK-001 — Registro de aprovação fiscal e comercial

## Finalidade

Este registro separa fatos verificados no repositório de decisões que precisam de aprovação do
responsável de negócio. Ele não altera as planilhas recebidas, não autoriza importação em produção e
não transforma coincidências numéricas em regras fiscais.

Data do levantamento técnico: 2026-11-20.

## Evidências já verificadas

### Fontes recebidas

- as cinco planilhas em `listas-exemplo/` possuem 408 linhas com código e 407 códigos únicos;
- `ICMS` é informado com alíquota global de 12% e seu valor acompanha o preço unitário;
- `PIS/COFINS` é informado de forma combinada, com alíquota global de 9,25%, e seu valor acompanha o
  preço unitário;
- `IPI` é informado com alíquota global de 3,25%, mas seu valor monetário não acompanha o preço
  comercial em 407 das 408 linhas;
- o valor monetário de `IPI` de um produto permanece igual entre listas com preços comerciais
  diferentes;
- o código `702182` ocorre duas vezes em cada fonte, com descrição, referência e preço iguais, mas
  informações técnicas diferentes: `1/8 MPT` e `1/8 NPT`;
- o código `705480` possui preço zero e deve permanecer indisponível para venda;
- o código `300021` não possui informação técnica e pode ser importado com aviso.

Esses fatos sustentam validações e diagnósticos. Eles não determinam, por si sós, base tributária,
incidência, inclusão no preço ou comportamento após negociação.

### Configuração comercial existente no código

O seed `prisma/seed/initial-price-lists.ts` já define:

| Lista cadastrada             | Tipo              | Faixa       | Público cadastrado                                   |
| ---------------------------- | ----------------- | ----------- | ---------------------------------------------------- |
| `RESELLER_PRODUCTS_0_49`     | produto avulso    | 0 a 49      | AUTO_PARTS, SERVICE_STATION, DISTRIBUTOR, AUTHORIZED |
| `RESELLER_PRODUCTS_50_99`    | produto avulso    | 50 a 99     | AUTO_PARTS, SERVICE_STATION, DISTRIBUTOR, AUTHORIZED |
| `RESELLER_PRODUCTS_100_PLUS` | produto avulso    | 100 ou mais | AUTO_PARTS, SERVICE_STATION, DISTRIBUTOR, AUTHORIZED |
| `IMPLEMENTER`                | componente de kit | sem faixa   | classe IMPLEMENTER                                   |

Isso confirma o estado atual do software, não a aprovação comercial das cinco novas fontes. Não há
uma definição específica de lista `Frotistas` no seed.

## Aprovações obrigatórias

O responsável de negócio deve preencher uma única alternativa por item e identificar-se no termo de
aprovação ao final.

### 1. PIS/COFINS de 9,25%

- [x] preservar como componente único `PIS_COFINS` de 9,25%;
- [ ] decompor sempre em `PIS` de 1,65% e `COFINS` de 7,60% para este perfil.

Observação: na ausência de aprovação, o sistema preservará a evidência combinada e bloqueará a
ativação; não fará decomposição por suposição.

### 2. Regra do IPI informado

Informar a regra fiscal que explica o valor de origem:

- modo de cálculo: `FIXED_SOURCE_UNIT_AMOUNT`;
- base fiscal: não informada e não inferida;
- origem da base: não aplicável ao cálculo autoritativo;
- valor autoritativo: valor monetário unitário informado na planilha, com duas casas decimais.

Não é válido responder apenas “3,25% sobre o preço”, pois isso contradiz 407 das 408 linhas
analisadas.

### 3. IPI quando houver preço negociado

- [x] manter o valor unitário importado da lista;
- [ ] recalcular pela regra e base fiscal aprovadas no item 2;
- [ ] outra regra: __________________________________________________.

### 4. ICMS e PIS/COFINS quando houver preço negociado

- [x] recalcular ambos sobre o preço negociado;
- [ ] manter ambos calculados sobre o preço da lista;
- [ ] usar regras diferentes por componente: ________________________.

### 5. Inclusão dos tributos no preço unitário

Marcar individualmente:

| Componente | Incluído no preço | Acrescido ao preço |
| ---------- | ----------------- | ------------------ |
| ICMS       | [ ]               | [x]                |
| PIS/COFINS | [ ]               | [x]                |
| IPI        | [ ]               | [x]                |

### 6. Seleção padrão no pedido

| Componente | Selecionado por padrão | Não selecionado por padrão |
| ---------- | ---------------------- | -------------------------- |
| ICMS       | [x]                    | [ ]                        |
| PIS/COFINS | [x]                    | [ ]                        |
| IPI        | [x]                    | [ ]                        |

### 7. Precisão, arredondamento e reconciliação

- precisão monetária comercial: 2 casas decimais;
- precisão de alíquota comercial: 2 casas decimais;
- arredondar cada componente por unidade;
- modo de arredondamento: meio para cima (`ROUND_HALF_UP`);
- tolerância monetária para reconciliar a fonte: R$ 0,01;
- apresentação em tela e documentos: 2 casas decimais.

## Resolução da duplicidade `702182`

Escolher uma alternativa e fornecer a fonte corrigida quando aplicável:

- [x] a linha com informação técnica `1/8 MPT` é válida e a outra deve ser removida/corrigida;
- [ ] a linha com informação técnica `1/8 NPT` é válida e a outra deve ser removida/corrigida;
- [ ] ambas representam produtos diferentes; informar o código correto de cada uma:
  - `1/8 MPT`: __________________;
  - `1/8 NPT`: __________________.

O arquivo comercial original não será modificado silenciosamente. Depois da decisão serão criadas
uma fixture inválida com duplicidade e uma fixture válida, ambas pequenas, sintéticas e sanitizadas.

## Confirmação das listas de destino

| Fonte recebida        | Lista de destino             | Público/segmento                | Quantidade mínima | Quantidade máxima | Aprovado |
| --------------------- | ---------------------------- | ------------------------------- | ----------------: | ----------------: | -------- |
| `repo_ate49_pcs.ods`  | `RESELLER_PRODUCTS_0_49`     | segmentos de revenda existentes |                 0 |                49 | [x]      |
| `repo_mais50_pcs.ods` | `RESELLER_PRODUCTS_50_99`    | segmentos de revenda existentes |                50 |                99 | [x]      |
| `repo_mais100.ods`    | `RESELLER_PRODUCTS_100_PLUS` | segmentos de revenda existentes |               100 |        sem máximo | [x]      |
| `Frotistas.ods`       | adiada                       | fonte sem faixa aprovada        |               n/a |               n/a | [ ]      |
| `Implementador.ods`   | adiada                       | fonte sem faixa aprovada        |               n/a |               n/a | [ ]      |

A associação é configuração da lista selecionada. O importador não usará o nome do arquivo para
escolher tipo, público, segmento ou faixa.

## Produtos e resultados de referência

Os exemplos e resultados sanitizados aprovados estão registrados em
`docs/referencias-fiscais-importacao-listas.md`. Eles cobrem preço negociado, quantidade, componente
desmarcado, arredondamento unitário, preço zero, informação técnica ausente e a preservação do IPI
monetário informado pela fonte. A cobertura de imagem usa fixture sanitizada, pois as três fontes de
revenda aprovadas nesta entrega não possuem imagens.

## Termo de aprovação

- responsável de negócio: responsável/proprietário do projeto;
- função: aprovação comercial do projeto;
- data da aprovação: 2026-11-21;
- referência da aprovação: conversa registrada com o responsável do projeto;
- observações: aprovação limitada às três listas de revenda; Frotistas e Implementador foram
  adiadas até a correção de suas faixas comerciais.

As escolhas foram refletidas no `spec.md`, nas fixtures/testes e nas três cópias corrigidas mantidas
fora do Git. A TASK-001 está concluída para o escopo das listas de revenda; Frotistas e Implementador
continuam deliberadamente fora deste ciclo.
