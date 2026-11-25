# Tasks — Importação completa de listas de preço

## 1. Objetivo

Implementar `spec-importacao-listas-preco/spec.md` em entregas verticais, coesas e verificáveis,
preservando o importador atual enquanto são adicionados:

1. suporte seguro a `.ods`;
2. perfis explícitos de importação;
3. informações técnicas estruturadas;
4. componentes fiscais com alíquota, valor de origem e modo de cálculo;
5. extração e versionamento de imagens embutidas;
6. prévia completa sem escrita;
7. confirmação transacional e auditável;
8. propagação fiscal consistente para catálogo, cotação, aprovação, pedido, e-mail e exportação;
9. operação controlada em produção.

Este arquivo organiza a implementação. Não devem ser criadas microtarefas por arquivo, campo,
endpoint, componente visual ou categoria de teste. Descobertas pertencentes ao escopo devem ser
incorporadas à tarefa vertical responsável.

## 2. Convenções

- `[ ]`: não iniciada;
- `[~]`: em andamento;
- `[x]`: concluída e verificada;
- `[!]`: bloqueada por decisão, arquivo corrigido, infraestrutura ou ação externa;
- referências de seção apontam para o `spec.md` desta pasta;
- cada tarefa entrega comportamento observável de ponta a ponta dentro de seu recorte;
- uma tarefa não pode ser marcada como concluída com testes obrigatórios pendentes;
- uma decisão que altere regra comercial ou fiscal deve atualizar primeiro o `spec.md`;
- ao concluir uma tarefa, preencher **Resultado e evidências** com arquivos alterados, migrations,
  comandos, testes, resultados e desvios aprovados;
- arquivos comerciais originais não devem ser versionados sem autorização explícita;
- nenhuma tarefa autoriza publicar ou importar dados em produção antes da `TASK-011`.

## 3. Decisões já fixadas pela especificação

As seguintes decisões devem ser preservadas durante a execução:

- formatos antigos continuam suportados;
- o novo catálogo é detectado pelo conteúdo, nunca pelo nome do arquivo ou da aba;
- a definição de lista selecionada continua sendo a autoridade para tipo, público e faixa;
- `.ods` deve ser validado como contêiner, não apenas pela extensão;
- código, descrição, referência, informação técnica, preço, tributos e imagem pertencem ao snapshot
  da versão da lista;
- preço e tributos não pertencem ao `Product` genérico;
- `Product` pode manter informação técnica e imagem atuais, sincronizadas por política explícita;
- linha sem código não cria produto;
- separadores, rodapés e colunas auxiliares são ignorados de forma diagnosticável;
- código duplicado é erro impeditivo e nunca é consolidado silenciosamente;
- preço zero é preservado, gera aviso e torna o item indisponível para venda;
- PIS/COFINS combinado não pode ser separado por suposição;
- IPI não pode ser recalculado sobre o preço comercial sem regra aprovada;
- componentes fiscais devem preservar alíquota e valor monetário de origem;
- imagens manuais existentes não são substituídas silenciosamente;
- imagem ausente em uma nova lista não remove a foto atual do produto;
- prévia não escreve;
- confirmação reprocessa o mesmo arquivo, verifica o hash e grava atomicamente;
- pedidos, aprovações, e-mails e exportações usam o snapshot calculado pelo backend;
- dados históricos existentes não são recalculados;
- novas listas futuras com estrutura desconhecida são rejeitadas com diagnóstico claro.

## 4. Definição global de pronto

Uma tarefa só pode ser marcada como `[x]` quando:

1. o comportamento listado estiver implementado ou justificado como não aplicável;
2. tipos, schemas, serviço, repositório e interface afetados usarem a mesma semântica;
3. migrations preservarem versões, produtos, cálculos, aprovações, pedidos e mídias existentes;
4. validação e autorização estiverem no backend;
5. nenhum valor fiscal enviado pelo navegador for tratado como autoridade;
6. aritmética monetária autoritativa usar decimal;
7. arquivos e imagens forem processados com limites explícitos;
8. erros públicos forem estáveis, acionáveis e não expuserem stack, SQL ou caminhos internos;
9. logs e auditoria não armazenarem a planilha, imagens ou todos os preços em massa;
10. testes previstos forem aprovados e regressões relacionadas forem corrigidas;
11. `npm run typecheck`, `npm run lint` e os testes focados da tarefa passarem;
12. migrations afetadas forem validadas e o Prisma Client for gerado quando aplicável;
13. `git diff --check` não apontar problemas nos arquivos da tarefa;
14. documentação afetada não contradisser o comportamento entregue;
15. **Resultado e evidências** estiver preenchido.

## 5. Ordem e dependências

```text
TASK-001 Fechar regras fiscais e fontes de referência
    ↓
TASK-002 Criar modelo fiscal, técnico e histórico compatível
    ↓
TASK-003 Implementar upload ODS e perfis de parsing seguros
    ↓
TASK-004 Entregar reconciliação fiscal e prévia server-side
    ├───────────────┐
    ↓               ↓
TASK-005 Imagens    │
    ↓               │
TASK-006 Confirmação transacional completa
    ├───────────────┬────────────────┐
    ↓               ↓                ↓
TASK-007 Catálogo   TASK-008 Pedidos TASK-009 Interface de listas
    └───────────────┴────────────────┘
                    ↓
TASK-010 Regressão, documentação e quality gate
                    ↓
TASK-011 Publicação e importação controlada
```

- `TASK-001` é bloqueante para qualquer regra fiscal autoritativa.
- `TASK-002` depende das decisões registradas na `TASK-001`.
- `TASK-003` depende dos contratos estabilizados na `TASK-002`.
- `TASK-004` depende do parser e da representação fiscal das tarefas 2 e 3.
- `TASK-005` depende do leitor ODS da `TASK-003` e dos vínculos definidos na `TASK-002`.
- `TASK-006` depende da prévia fiscal e do pipeline de imagens.
- `TASK-007`, `TASK-008` e `TASK-009` dependem da persistência estabilizada na `TASK-006` e podem ser
  executadas em paralelo apenas com contratos compartilhados coordenados.
- `TASK-010` depende de todas as entregas locais.
- `TASK-011` depende do quality gate aprovado e de autorização operacional externa.

## 6. Tarefas

### [x] TASK-001 — Fechar regras fiscais e preparar referências aprovadas

- Dependências: respostas do cliente e correção/decisão sobre os dados de origem.
- Seções principais: 4, 5, 8, 9, 12, 13, 24.7 e 29.
- Entrega: regras fiscais e comerciais documentadas sem ambiguidade, arquivo duplicado resolvido e
  resultados de referência aprovados para orientar implementação e testes.
- Natureza: decisão de negócio; não deve ser encerrada somente por inferência técnica.

#### Trabalho incluído

1. Obter resposta formal para as seis decisões fiscais da seção 9:
   - composição ou manutenção combinada dos 9,25% de PIS/COFINS;
   - base fiscal do IPI;
   - comportamento do IPI diante de preço negociado;
   - comportamento de ICMS e PIS/COFINS diante de preço negociado;
   - tributos incluídos ou não no preço unitário;
   - tributos selecionados por padrão no pedido.
2. Registrar no `spec.md` a política autoritativa de cada componente:
   - código fiscal;
   - modo de cálculo;
   - base;
   - arredondamento;
   - inclusão no preço;
   - comportamento diante de preço negociado;
   - seleção padrão.
3. Resolver o código duplicado `702182`:
   - obter arquivo corrigido ou declaração explícita da linha válida;
   - não alterar silenciosamente os arquivos recebidos;
   - preservar uma fixture de erro com a duplicidade;
   - criar uma fixture válida sanitizada com a decisão aprovada.
4. Confirmar a configuração comercial das listas:
   - reposição até 49;
   - reposição de 50 a 99, se confirmado;
   - reposição 100+;
   - Frotistas;
   - Implementador;
   - públicos, segmentos e faixas correspondentes.
5. Selecionar produtos de referência, no mínimo:
   - um com imagem;
   - um sem imagem;
   - um com preço alto;
   - um com preço baixo;
   - o item de preço zero;
   - o item sem informação técnica;
   - um item cujo IPI demonstre a base fiscal própria.
6. Registrar resultados esperados para cada referência:
   - preço de lista;
   - alíquotas;
   - valores unitários dos tributos;
   - preço final para quantidade 1;
   - preço final para quantidade maior;
   - resultado com preço negociado;
   - comportamento quando um tributo é desmarcado.
7. Definir tolerância e regra de arredondamento:
   - precisão armazenada;
   - momento do arredondamento;
   - tolerância da reconciliação da fonte;
   - apresentação em tela e documentos.
8. Atualizar o status do `spec.md` de rascunho para aprovado quando todas as decisões bloqueantes
   estiverem fechadas.

#### Arquivos e artefatos prováveis

- `spec-importacao-listas-preco/spec.md`;
- fixtures sanitizadas futuras em `tests/fixtures/` ou diretório equivalente;
- registro não sensível dos resultados esperados;
- arquivos corrigidos mantidos fora do Git quando contiverem informação comercial sensível.

#### Verificações

- nenhuma das seis perguntas fiscais permanece aberta;
- cada imposto possui modo de cálculo e política de negociação definidos;
- a soma e o arredondamento dos exemplos conferem com a referência aprovada;
- público e faixa de cada lista estão confirmados;
- código `702182` não permanece ambíguo na fonte válida;
- fixture inválida continua cobrindo a duplicidade;
- fixture válida não contém dados comerciais que não possam ser versionados;
- o `spec.md` não contém regras contraditórias.

#### Concluída quando

As regras fiscais e comerciais estão aprovadas pelo responsável de negócio, o dado duplicado está
resolvido e existem referências suficientes para detectar qualquer cálculo divergente.

#### Resultado e evidências

Decisões aprovadas em 2026-11-21 e registradas em
`spec-importacao-listas-preco/task-001-aprovacao.md`, contendo:

- evidências observadas nas cinco fontes sem versionar ou modificar os arquivos comerciais;
- comparação com as listas e faixas atualmente definidas no seed;
- formulário para as seis decisões fiscais bloqueantes e para arredondamento/tolerância;
- alternativas explícitas para resolver o código duplicado `702182`;
- aprovação das três listas de revenda e adiamento explícito de Frotistas e Implementador;
- manutenção da primeira ocorrência de `702182` (`1/8 MPT`) nas cópias corrigidas;
- resultados sanitizados em `docs/referencias-fiscais-importacao-listas.md`.

As três cópias corrigidas permanecem fora do Git e foram validadas com 407 itens e 407 códigos únicos.

---

### [x] TASK-002 — Criar o modelo fiscal, técnico e histórico com migration compatível

- Dependências: `TASK-001`.
- Seções principais: 8, 10, 11.3, 11.4, 14, 23 e 25.
- Entrega: banco e contratos representam informações técnicas, imagem da versão e componentes
  fiscais sem alterar o significado de dados históricos.

#### Trabalho incluído

1. Definir contratos compartilhados para componentes fiscais:
   - códigos suportados inicialmente;
   - modo de cálculo;
   - alíquota opcional;
   - valor unitário de origem opcional;
   - base fiscal opcional;
   - inclusão no preço;
   - ordem de apresentação;
   - origem e posição na planilha;
   - tipos de snapshot para cotação e pedido.
2. Evoluir `PriceListItem`:
   - adicionar `technicalInformation` opcional;
   - adicionar vínculo opcional com a imagem da versão;
   - representar disponibilidade comercial ou permitir derivação inequívoca por preço zero;
   - manter `rawData`, linha de origem e campos atuais;
   - preservar unicidade por versão e código.
3. Criar a representação normalizada dos componentes fiscais por item:
   - relação com `PriceListItem`;
   - constraint de código por item;
   - precisão decimal suficiente;
   - índices para leitura da versão ativa;
   - exclusão em cascata apenas junto do item da versão.
4. Evoluir `Product` somente para dados atuais permitidos:
   - informação técnica atual opcional;
   - manter imagem atual já existente;
   - permitir identificar origem manual ou importada sem duplicar binários;
   - não adicionar preço ou imposto ao produto genérico.
5. Definir snapshot fiscal de novos pedidos e aprovações:
   - preferir entidade filha normalizada ou representação equivalente auditável;
   - preservar seleção, alíquota, base, valor e modo;
   - manter leitura dos campos fixos legados;
   - impedir que uma alteração futura da lista mude o snapshot.
6. Definir compatibilidade transitória:
   - autoridade dos novos componentes;
   - política de dual-read ou dual-write, se necessária;
   - tratamento de versões antigas que só possuam colunas fiscais legadas;
   - tratamento de pedidos antigos sem novos componentes;
   - não apagar colunas legadas nesta publicação.
7. Criar migration segura:
   - novas tabelas, colunas, FKs, índices e constraints;
   - sem recriar versões ou pedidos existentes;
   - sem backfill que invente valor monetário ausente;
   - backfill apenas quando a equivalência for demonstrável;
   - compatível com MySQL local e Hostinger.
8. Atualizar tipos e seleções Prisma afetadas.
9. Documentar rollback de aplicação e limitações de rollback de schema.

#### Arquivos prováveis

- `prisma/schema.prisma`;
- nova migration em `prisma/migrations/`;
- `src/shared/pricing.ts`;
- `src/shared/orders.ts`;
- `src/shared/order-price-approvals.ts`;
- `src/shared/media.ts`;
- seleções e tipos de repositório afetados;
- testes de migration, contrato e compatibilidade.

#### Testes e verificações

- Prisma valida e gera o client;
- migration preserva versões, itens, produtos, mídias, aprovações e pedidos atuais;
- campos decimais mantêm a precisão definida na `TASK-001`;
- um item aceita `PIS_COFINS`, `ICMS` e `IPI` simultaneamente;
- constraint impede componente duplicado do mesmo código no item;
- versão antiga continua legível;
- pedido antigo continua legível e exportável;
- informação técnica e imagem histórica são opcionais para dados legados;
- preço zero continua distinto de preço ausente;
- nenhuma migration calcula IPI a partir do preço comercial;
- testes estruturais verificam FKs, índices e exclusões.

#### Comandos mínimos

- `npm run db:generate`;
- `npm run typecheck`;
- testes unitários de schema/migration/contratos;
- ensaio da migration em MySQL descartável;
- `git diff --check`.

#### Concluída quando

O modelo novo representa fielmente os dados da spec, mantém leitura dos registros atuais e possui
migration ensaiada sem perda ou reinterpretação histórica.

#### Resultado e evidências

Concluída em 2026-11-20 no recorte estrutural, sem antecipar as decisões fiscais ainda bloqueadas na
`TASK-001`.

- `prisma/schema.prisma` passou a representar informação técnica, disponibilidade comercial
  fotografada, imagem histórica do item, origem da mídia e componentes fiscais normalizados da
  lista, do pedido e da aprovação;
- `PriceListItemTaxComponent` aceita os códigos `PIS`, `COFINS`, `PIS_COFINS`, `ICMS` e `IPI` sem
  colunas específicas por imposto, com unicidade de código por item, precisão decimal ampliada,
  posição de origem e exclusão somente junto do item da versão;
- pedidos e aprovações receberam entidades filhas imutáveis com seleção, modo, alíquota, valor de
  origem, base aplicada, valor unitário, inclusão no preço e ordem de apresentação;
- as colunas fiscais legadas foram preservadas integralmente e nenhum backfill fiscal foi executado;
- contratos compartilhados foram adicionados em `src/shared/tax-components.ts` e expostos de forma
  compatível nos contratos de listas, pedidos, aprovações e mídia;
- uploads manuais e imagens de cálculo agora registram origem explícita; a origem reservada
  `PRICE_LIST_IMPORT` será usada pelo pipeline de imagens da `TASK-005`;
- a migration `20261120120000_price_list_tax_components` foi aplicada com sucesso após todas as 31
  migrations anteriores em um MySQL 8.4 descartável; a tabela `_prisma_migrations` confirmou
  `finished_at` para a nova migration e nenhum rollback;
- compatibilidade, autoridade transitória e rollback operacional estão documentados em
  `docs/migrations/20261120120000-price-list-tax-components.md`;
- testes adicionados: `price-list-tax-components-migration.test.ts` e
  `tax-components-contract.test.ts`.

Verificações executadas:

- `npm run db:generate`: aprovado com Prisma 6.16.3;
- `npm run typecheck`: aprovado;
- `npm run lint`: aprovado;
- cinco arquivos de teste focados, incluindo regressões do catálogo e dos tributos legados: 10
  testes aprovados;
- `npm run db:migrate` contra MySQL 8.4 descartável: 32 migrations aplicadas;
- `git diff --check`: aprovado nos arquivos da tarefa.

A `TASK-001` continua bloqueada. Por isso esta tarefa não escolhe composição de PIS/COFINS, base de
IPI, incidência sobre preço negociado, seleção padrão ou arredondamento comercial. Até o pipeline
novo ser ativado, registros sem componentes normalizados continuam usando as colunas legadas; quando
os filhos existirem, eles serão a autoridade e as colunas fixas serão apenas projeção compatível.

---

### [x] TASK-003 — Implementar upload ODS e perfis de parsing seguros

- Dependências: `TASK-002`.
- Seções principais: 6, 7, 12.4, 19 e 20.
- Entrega: o backend aceita os três formatos autorizados, detecta o perfil correto e produz itens
  estruturados sem escrever no banco.

#### Trabalho incluído

1. Tornar o limite de planilha configurável:
   - uma única configuração usada pela rota e pelo domínio;
   - valor padrão que comporte o exemplo de 13,57 MB;
   - mensagens derivadas da configuração;
   - atualização de `.env.example`;
   - não reutilizar limite de imagens como limite de planilha.
2. Aceitar `.xls`, `.xlsx` e `.ods` no backend.
3. Validar conteúdo real de cada formato:
   - assinatura compatível;
   - ODS como ZIP e `mimetype` correto;
   - `content.xml` obrigatório;
   - arquivo vazio, protegido ou corrompido;
   - limites de abas, linhas, colunas, células e arquivo expandido;
   - proteção contra Zip Slip e expansão excessiva.
4. Criar abstração de workbook/folha que preserve:
   - valor bruto;
   - valor textual exibido;
   - linha e coluna originais;
   - fórmulas apenas por valor calculado disponível;
   - referências de imagens sem ainda persistir mídia.
5. Separar perfis explícitos:
   - `FLAT_STANDALONE_V1`;
   - `FLAT_KIT_COMPONENT_V1`;
   - `COMMERCIAL_CATALOG_V1`.
6. Detectar perfis pelo conteúdo:
   - normalização de acento, caixa e espaços;
   - perfil ausente;
   - perfil ambíguo;
   - aba vazia ou múltiplas abas compatíveis;
   - sem dependência do nome do arquivo ou aba.
7. Implementar `COMMERCIAL_CATALOG_V1`:
   - bloco Código/Descrição/Referência/Informações Técnicas;
   - coluna Imagem opcional;
   - valores de IPI, ICMS e PIS/COFINS;
   - preço unitário;
   - alíquotas globais no cabeçalho superior;
   - deslocamento seguro com e sem imagem;
   - colunas extras ignoradas com aviso.
8. Implementar seleção de linhas:
   - linhas com código são candidatas;
   - linhas vazias e separadores são ignorados;
   - rodapés sem código são ignorados;
   - linha que parece produto sem código recebe diagnóstico;
   - preservar linha original.
9. Reutilizar validações existentes de código e decimal sem relaxar formatos antigos.
10. Introduzir diagnósticos estáveis e limite de retorno.
11. Criar fixtures pequenas e sanitizadas para os três perfis e para ODS malicioso/corrompido.

#### Arquivos prováveis

- `src/server/config/env.ts`;
- `.env.example`;
- `src/server/modules/pricing/upload.ts`;
- `src/server/modules/pricing/spreadsheet-parser.ts`;
- novos módulos de workbook, ODS e perfis;
- `src/server/modules/price-lists/price-lists.routes.ts`;
- `src/shared/pricing.ts`;
- fixtures e testes de parser/upload.

#### Testes e verificações

- `.xls` e `.xlsx` atuais continuam funcionando;
- `.ods` válido é aceito;
- extensão falsa é rejeitada pela assinatura;
- ODS sem `content.xml` ou `mimetype` válido é rejeitado;
- Zip Slip e arquivo expandido acima do limite são rejeitados;
- limite HTTP e limite de domínio são iguais;
- `Implementador` e listas sem imagem resolvem o mesmo conjunto de campos;
- coluna Imagem desloca o bloco sem deslocar tributos ou preço;
- separadores 68/145 e rodapé não criam itens;
- colunas auxiliares não entram no item;
- perfil não depende do nome da aba;
- perfil ambíguo falha de forma determinística;
- formato antigo mantém resultados anteriores;
- diagnósticos preservam aba, linha, coluna e campo.

#### Comandos mínimos

- testes unitários focados de upload e parser;
- `npm run typecheck`;
- `npm run lint`;
- `git diff --check`.

#### Concluída quando

Os formatos autorizados são lidos com segurança, todos os perfis conhecidos geram o contrato interno
correto e nenhuma escrita ou cálculo comercial é executado pelo parser.

#### Resultado e evidências

Concluída em 2026-11-20 com leitura segura e sem escrita no recorte de parsing/prévia.

- `SPREADSHEET_MAX_BYTES` passou a definir um único limite para o middleware HTTP e para a
  validação do upload, com padrão de 30 MiB e mensagem derivada da configuração;
- `.xls`, `.xlsx` e `.ods` são aceitos somente quando extensão e assinatura/contêiner conferem;
- o leitor em `spreadsheet-workbook.ts` valida diretório ZIP, mimetype ODS, `content.xml`, caminhos
  internos, criptografia, entradas duplicadas, quantidade de entradas e tamanho expandido antes de
  entregar o conteúdo ao parser;
- limites independentes de abas, linhas, colunas, células e tamanho textual são aplicados antes da
  materialização integral das linhas;
- a abstração de workbook preserva valor bruto, texto exibido, aba, linha, coluna, valor calculado
  disponível para fórmulas e referências internas de imagens, sem executar fórmulas nem extrair
  arquivos para o sistema operacional;
- os perfis `FLAT_STANDALONE_V1`, `FLAT_KIT_COMPONENT_V1` e `COMMERCIAL_CATALOG_V1` são detectados
  pelo conteúdo, independentemente do nome do arquivo ou da aba, com rejeição determinística de
  perfil ausente e ambíguo;
- o catálogo comercial resolve corretamente o deslocamento opcional da coluna `Imagem`, preserva
  informação técnica, preço, alíquotas globais e valores monetários de IPI, ICMS e PIS/COFINS; o
  componente combinado permanece `PIS_COFINS`, sem divisão inferida;
- linhas sem código não criam produto, linhas estruturais e rodapés são ignorados, códigos
  duplicados bloqueiam, preço zero é preservado como indisponível e colunas auxiliares geram um
  aviso resumido;
- diagnósticos carregam código estável, aba, linha, coluna e campo quando aplicável, e são limitados
  a 100 detalhes com total e indicador de truncamento na prévia;
- a prévia da API informa formato, perfil e aba e continua sem criar versão, item, ativação ou
  auditoria.

Arquivos principais alterados:

- `.env.example` e `src/server/config/env.ts`;
- `src/server/modules/pricing/upload.ts`;
- `src/server/modules/pricing/spreadsheet-workbook.ts`;
- `src/server/modules/pricing/spreadsheet-parser.ts`;
- rotas de listas, clientes e cálculos que compartilham o limite de planilha;
- `src/server/modules/price-lists/price-lists.service.ts` e `src/shared/pricing.ts`;
- `tests/unit/spreadsheet-upload.test.ts`, `tests/unit/spreadsheet-parser.test.ts` e
  `tests/integration/price-lists.integration.test.ts`.

Verificações executadas:

- `npm run typecheck`: aprovado;
- `npm run lint`: aprovado;
- cinco arquivos de teste focados: 63 testes aprovados;
- leitura das fontes ODS locais confirmou o perfil comercial e rejeitou a duplicidade conhecida
  `702182` com as duas linhas de origem, sem versionar nem alterar os arquivos comerciais;
- `git diff --check`: aprovado nos arquivos da tarefa (avisos de conversão LF/CRLF pertencem à
  configuração existente do worktree).

A extração, conversão, deduplicação e persistência das imagens continuam na `TASK-005`; a
reconciliação fiscal e a política autoritativa continuam na `TASK-004`. Esta tarefa apenas preserva
as referências e os valores de origem.

---

### [x] TASK-004 — Entregar reconciliação fiscal e prévia server-side completa

- Dependências: `TASK-002` e `TASK-003`.
- Seções principais: 8, 9, 12, 13, 15, 17 e 19.
- Entrega: a rota de prévia identifica produtos, políticas fiscais, inconsistências e impacto da
  importação sem escrever no banco.

#### Trabalho incluído

1. Implementar política fiscal configurada e fotografável:
   - regras aprovadas na `TASK-001`;
   - lista fechada de componentes permitidos por perfil;
   - modo de cálculo, inclusão e comportamento de negociação;
   - erro quando uma política obrigatória estiver ausente.
2. Converter valores do parser para domínio decimal:
   - preço;
   - alíquota;
   - valor monetário de origem;
   - base fiscal, quando existir;
   - distinção entre zero e ausência.
3. Reconciliar componentes:
   - ICMS contra preço/alíquota conforme política;
   - PIS/COFINS combinado sem separação implícita;
   - IPI contra base/mode aprovado;
   - tolerância e arredondamento da `TASK-001`;
   - diagnóstico por linha e imposto.
4. Implementar validações de qualidade:
   - duplicidade de código como erro;
   - preço zero como aviso e indisponibilidade;
   - informação técnica ausente como aviso;
   - valores negativos ou inválidos como erro;
   - alíquota ausente ou fora da faixa;
   - referência/descrição obrigatórias conforme perfil.
5. Comparar com o banco sem escrever:
   - versão duplicada por hash;
   - produtos novos e existentes;
   - informação técnica que seria criada, atualizada ou preservada;
   - lista de destino, público e faixa;
   - evitar consulta por item.
6. Expandir contrato da prévia:
   - formato, aba e perfil;
   - linhas de origem e efetivas;
   - itens e códigos únicos;
   - preços zero e informações ausentes;
   - colunas reconhecidas/ignoradas;
   - política e resumo fiscal;
   - erros, avisos, total e truncamento;
   - manter campos atuais consumidos pelo frontend.
7. Garantir que `previewImport` não escreva:
   - produto;
   - versão;
   - componente fiscal;
   - mídia;
   - auditoria de mutação.
8. Limitar payload e valores de diagnóstico.

#### Arquivos prováveis

- `src/shared/pricing.ts`;
- módulos de política/reconciliação fiscal;
- `src/server/modules/price-lists/price-lists.service.ts`;
- `src/server/modules/price-lists/price-lists.types.ts`;
- `src/server/modules/price-lists/prisma-price-lists.repository.ts` para leituras agrupadas;
- testes unitários e de integração da prévia.

#### Testes e verificações

- prévia dos formatos antigos mantém contrato compatível;
- novo catálogo retorna 408 linhas de item e 407 códigos únicos antes da correção da duplicidade;
- `702182` impede confirmação e mostra as duas linhas;
- `705480` gera aviso e indisponibilidade, sem virar preço ausente;
- `300021` gera aviso de informação técnica;
- ICMS e PIS/COFINS reconciliam dentro da tolerância;
- IPI usa a política aprovada e não o preço comercial por padrão implícito;
- política ausente gera `TAX_POLICY_UNRESOLVED`;
- componente combinado não é dividido sem configuração;
- arquivo duplicado é indicado;
- prévia não altera contagens nem timestamps do banco;
- usuário sem `matrix.manage` recebe `403`;
- diagnósticos excessivos são truncados com totais corretos.

#### Comandos mínimos

- testes unitários de política e reconciliação;
- testes de integração de `/import/preview`;
- `npm run typecheck`;
- `npm run lint`;
- `git diff --check`.

#### Concluída quando

A prévia é suficiente para decidir com segurança se o arquivo pode ser confirmado e demonstra os
valores fiscais que o sistema persistirá, sem qualquer efeito de escrita.

#### Resultado e evidências

Implementação técnica concluída e política comercial aprovada aplicada em 2026-11-21.

- o contrato compartilhado de prévia agora expõe destino, público, faixa, formato, aba, perfil,
  linhas lidas e efetivas, itens, códigos únicos, duplicidades, preços zero, informação técnica
  ausente, colunas, política fiscal, resumo de tributos, impacto em produtos, imagens e totais de
  diagnósticos, mantendo os campos anteriores;
- `price-list-import-analysis.ts` centraliza a política por perfil, converte os números já validados
  para `Prisma.Decimal`, reconcilia valores monetários com tolerância explícita e produz diagnóstico
  `TAX_AMOUNT_MISMATCH` por produto, linha e componente;
- `PIS_COFINS` permanece combinado e o IPI de origem não é recalculado sobre preço comercial;
- os perfis planos preservam a compatibilidade anterior; o catálogo comercial usa a política
  resolvida `COMMERCIAL_CATALOG_V1_APPROVED_2026_11_21`;
- duplicidades preservam as linhas na análise parcial para que a prévia informe itens e códigos
  únicos corretamente, mas continuam sendo erro impeditivo;
- a comparação de produtos usa uma única leitura agrupada por códigos e informa produtos novos,
  existentes e o efeito previsto sobre informações técnicas;
- a prévia continua sem escrita e a confirmação persiste os modos aprovados: IPI fixo da fonte e
  ICMS/PIS-COFINS recalculados sobre o preço unitário;
- diagnósticos detalhados permanecem limitados a 100, com total e indicador de truncamento.

Arquivos centrais alterados:

- `src/shared/pricing.ts`;
- `src/server/modules/pricing/spreadsheet-parser.ts`;
- `src/server/modules/price-lists/price-list-import-analysis.ts`;
- `src/server/modules/price-lists/price-lists.service.ts`;
- `src/server/modules/price-lists/price-lists.types.ts`;
- `src/server/modules/price-lists/prisma-price-lists.repository.ts`;
- testes unitários e de integração relacionados.

Verificações executadas:

- `npm run typecheck`: aprovado;
- `npm run lint`: aprovado;
- as três fontes corrigidas reconciliaram 407/407 itens para ICMS e PIS/COFINS, sem divergências;
- o exemplo fiscal aprovado foi incluído nos testes do cálculo autoritativo.

---

### [x] TASK-005 — Extrair, normalizar e conciliar imagens do ODS

- Dependências: `TASK-002`, `TASK-003` e contrato de prévia da `TASK-004`.
- Seções principais: 11, 15, 19, 20, 22 e 24.3.
- Entrega: a prévia identifica imagens por produto e prepara ativos seguros, deduplicados e
  conciliados com a foto atual, ainda sem escrita.

#### Trabalho incluído

1. Resolver imagens ODS por âncora de linha/célula:
   - caminhos internos seguros;
   - linha e código do produto;
   - referências repetidas;
   - objetos sem produto correspondente;
   - mais de uma imagem candidata na mesma linha.
2. Definir seleção de representação:
   - preferir PNG quando houver PNG e EMF equivalentes;
   - reutilizar o mesmo arquivo quando várias linhas o referenciam;
   - converter EMF somente com conversor seguro e disponível no ambiente;
   - avisar e ignorar EMF sem alternativa/conversão;
   - nunca entregar EMF diretamente ao navegador.
3. Reutilizar o processador de mídia:
   - validar bytes reais;
   - limites individuais e agregados;
   - dimensões e pixels;
   - normalização WebP de exibição e miniatura;
   - hash de origem e variantes.
4. Evitar persistência na prévia:
   - processar em memória ou armazenamento temporário controlado;
   - não criar `MediaAsset`;
   - descartar buffers ao final;
   - não deixar arquivos temporários órfãos.
5. Consultar imagens atuais em lote e classificar:
   - nova imagem para produto sem foto;
   - mesmo hash, reutilizável;
   - imagem importada anterior diferente;
   - imagem manual diferente;
   - produto sem imagem na fonte;
   - imagem inválida/incompatível.
6. Implementar política de conflito:
   - `KEEP_CURRENT` como padrão para imagem manual;
   - substituição explícita somente com permissão;
   - ausência não remove foto atual;
   - política integra o fingerprint/hash lógico da prévia.
7. Expandir `imageSummary` e diagnósticos.
8. Garantir deduplicação por hash sem correlacionar produtos somente pelo nome do arquivo interno.

#### Arquivos prováveis

- novo extrator ODS de desenhos/imagens;
- `src/server/modules/media/image-processor.ts`;
- tipos e store de mídia;
- `src/server/modules/price-lists/price-lists.service.ts`;
- repositório para consulta agrupada de produtos/imagens;
- contratos compartilhados de prévia;
- fixtures ODS com PNG, EMF, duplicação e ataques.

#### Testes e verificações

- imagem é relacionada ao código da mesma linha;
- PNG é preferido ao EMF equivalente;
- EMF sem alternativa produz aviso e não quebra os demais itens;
- caminho externo ou traversal é rejeitado;
- imagem corrompida é diagnosticada;
- limites individual, total, pixels e quantidade são aplicados;
- 311 linhas com imagem do exemplo são classificadas de forma conciliável;
- conteúdo repetido é processado uma vez por hash;
- imagem manual diferente não é substituída pela política padrão;
- linha sem imagem não remove foto atual;
- prévia não cria mídia nem auditoria;
- fechar/cancelar análise libera recursos temporários.

#### Comandos mínimos

- testes unitários do extrator e processador;
- testes de integração da prévia com imagens;
- `npm run typecheck`;
- `npm run lint`;
- `git diff --check`.

#### Concluída quando

Cada imagem válida pode ser associada de forma determinística ao item, conflitos são visíveis e a
prévia permanece sem persistência ou resíduos.

#### Resultado e evidências

Concluída em 2026-11-20, mantendo a prévia sem qualquer persistência.

- `src/server/modules/pricing/spreadsheet-workbook.ts` passou a resolver molduras e imagens do
  `content.xml` por aba, linha e célula, validando caminhos internos, rejeitando referências externas
  ou traversal, respeitando linhas/células repetidas do ODS e reutilizando o mesmo buffer para
  referências repetidas;
- `src/server/modules/price-lists/price-list-import-images.ts` implementa seleção por moldura com
  preferência por PNG sobre EMF, deduplicação por SHA-256, limites de 1.000 imagens e 100 MB únicos,
  validação/normalização pelo processador de mídia existente e diagnóstico de conteúdo ausente,
  corrompido, incompatível, órfão ou ambíguo;
- EMF nunca é entregue ao navegador: a representação PNG equivalente é escolhida quando existe e
  EMF sem alternativa gera `EMF_IMAGE_IGNORED`, sem interromper as demais imagens;
- molduras repetidas com o mesmo conteúdo são consolidadas; conteúdos realmente diferentes na mesma
  linha geram o erro impeditivo `MULTIPLE_PRODUCT_IMAGES`;
- a consulta de produtos e mídias atuais ocorre em lote e classifica primeira foto, mesmo hash,
  conflito com importação anterior e conflito manual; foto manual divergente usa `KEEP_CURRENT` por
  padrão e ausência na fonte nunca remove a foto atual;
- a prévia expõe resumo, resultado por código e `imageFingerprint`, que inclui hash de origem e
  política de conflito, sem expor buffers e sem criar `MediaAsset`, versão ou auditoria;
- o processamento usa somente memória durante a requisição, não cria arquivos temporários e libera
  os buffers ao término da análise.

Validação com o exemplo local `Implementador.ods`, sem versionar nem modificar o arquivo comercial:

- 408 itens analisados;
- 611 representações internas consolidadas em 311 linhas com imagem;
- 311 imagens PNG válidas e 97 produtos sem imagem;
- 113 referências repetidas por hash;
- 13.619.444 bytes referenciados reduzidos a 5.938.589 bytes únicos;
- nenhuma imagem incompatível depois da consolidação das molduras equivalentes.

Testes adicionados e executados:

- `tests/unit/spreadsheet-upload.test.ts`: âncora de aba/linha/célula, linhas repetidas, bytes internos
  e referência externa insegura;
- `tests/unit/price-list-import-images.test.ts`: PNG sobre EMF, deduplicação, imagem manual preservada,
  mesmo hash reutilizado, ausência, EMF isolado, corrupção, órfã e múltiplas candidatas;
- `tests/integration/price-lists.integration.test.ts`: prévia HTTP de ODS com PNG e comprovação de que
  não cria versão, item persistido nem auditoria;
- `npm run typecheck`: aprovado;
- `npm run lint`: aprovado;
- cinco arquivos focados, incluindo o processador de mídia: 33 testes aprovados;
- validação real do catálogo: aprovada para as 311 linhas com imagem;
- `git diff --check`: aprovado nos arquivos rastreados da tarefa; arquivos novos também passaram no
  Prettier.

Não foi configurado conversor EMF, pois a fonte real possui PNG equivalente nas imagens válidas e a
especificação proíbe conversão sem ferramenta segura disponível. A persistência dos ativos preparados
permanece deliberadamente para a `TASK-006`.

---

### [x] TASK-006 — Confirmar e ativar a versão completa de forma transacional

- Dependências: `TASK-004` e `TASK-005`.
- Seções principais: 11.3, 14, 16, 17, 21, 22 e 23.
- Entrega: confirmação reprocessa o arquivo e cria versão, itens, tributos, imagens, sincronização e
  auditoria sem estado parcial.

#### Trabalho incluído

1. Reprocessar o arquivo completo na confirmação:
   - mesmo perfil;
   - mesmas políticas;
   - mesma política de conflito de imagem;
   - mesmo hash;
   - nenhum resultado fiscal confiado ao navegador.
2. Verificar concorrência e idempotência:
   - hash divergente da prévia;
   - arquivo já importado na lista;
   - versão sequencial concorrente;
   - lista alterada/desativada depois da prévia;
   - política fiscal alterada depois da prévia.
3. Preparar imagens antes da transação longa:
   - revalidar bytes e hashes;
   - manter vínculo inequívoco com o buffer confirmado;
   - não persistir produto ou mídia antes de todas as validações bloqueantes.
4. Persistir em uma transação:
   - `PriceListVersion` e arquivo original;
   - itens e informações técnicas;
   - disponibilidade por preço zero;
   - componentes fiscais;
   - ativos de mídia ainda inexistentes;
   - vínculo da imagem histórica com o item;
   - upsert/sincronização do produto atual;
   - foto atual conforme política;
   - ativação da versão;
   - auditoria resumida.
5. Preservar produto existente:
   - não limpar unidade ou campos fora da fonte;
   - não remover foto por ausência;
   - não substituir foto manual sem escolha explícita;
   - atualizar descrição, referência e informação técnica conforme política apresentada;
   - não modificar produto em erro posterior.
6. Manter escrita dupla legada apenas quando necessária e documentada.
7. Retornar resumo conciliável:
   - versão e itens;
   - itens indisponíveis;
   - componentes fiscais;
   - imagens criadas, reutilizadas, preservadas e incompatíveis;
   - avisos.
8. Garantir rollback integral em falhas injetadas em cada etapa relevante.

#### Arquivos prováveis

- `src/server/modules/price-lists/price-lists.service.ts`;
- `src/server/modules/price-lists/price-lists.types.ts`;
- `src/server/modules/price-lists/prisma-price-lists.repository.ts`;
- módulos de mídia/store;
- contratos compartilhados;
- testes de repositório e integração.

#### Testes e verificações

- confirmação recusa arquivo ou política diferente da prévia;
- arquivo duplicado não cria nova versão;
- versão válida persiste todos os 407 códigos únicos depois da correção da fonte;
- cada item possui os componentes fiscais esperados;
- preço zero é persistido e indisponível;
- informação técnica é fotografada;
- imagem histórica aponta para o ativo correto;
- imagens duplicadas reutilizam ativo;
- produto sem foto recebe imagem quando permitido;
- foto manual diferente permanece pela política padrão;
- ativação só acontece depois de todas as gravações;
- falha em item, imposto, mídia, produto, ativação ou auditoria reverte tudo;
- versão ativa anterior permanece em qualquer falha;
- auditoria não contém planilha, imagens ou preços em massa.

#### Comandos mínimos

- testes unitários e de repositório focados;
- testes de integração de preview/confirm;
- `npm run db:generate` quando necessário;
- `npm run typecheck`;
- `npm run lint`;
- `git diff --check`.

#### Concluída quando

Uma lista válida é importada e ativada como unidade atômica completa, e qualquer falha deixa banco,
produto atual e versão ativa exatamente no estado anterior.

#### Resultado e evidências

Implementação técnica concluída e homologação local liberada em 2026-11-21 após a aprovação da
política e a geração das três fontes de revenda corrigidas. A importação em produção continua sendo
uma operação separada da `TASK-011`.

- a prévia passou a emitir `confirmationFingerprint` sobre arquivo, perfil, política fiscal completa,
  política de imagens e estado da definição; a interface o reenvia na confirmação;
- a confirmação reprocessa planilha e imagens, rejeita hash/contexto divergente, política alterada,
  lista desativada/concorrentemente alterada, foto concorrente e arquivo já importado;
- imagens válidas são normalizadas antes da transação; dentro dela, ativos são deduplicados por hash
  e vinculados à fotografia histórica do item sem substituir foto manual divergente;
- `PriceListVersion`, arquivo original, itens, informação técnica, disponibilidade, componentes
  fiscais normalizados, mídias, produtos, escrita legada necessária, ativação e auditoria resumida
  usam a mesma transação Prisma com bloqueio da lista e numeração sequencial;
- produto existente preserva unidade, foto ausente nunca é removida e informação técnica ausente não
  apaga o valor atual; preço zero permanece fotografado como indisponível;
- a resposta conciliável informa itens, indisponíveis, componentes e imagens criadas, reutilizadas,
  preservadas e incompatíveis; a auditoria contém apenas contagens, códigos de aviso, hash e política;
- mídias referenciadas somente por `PriceListItem` passaram a ser legíveis pelo endpoint de variantes.

Testes e verificações executados:

- `tests/integration/price-lists.integration.test.ts`: catálogo ODS completo sob política fiscal
  resolvida de teste, fingerprint divergente, formatos legados, duplicidade e rollback;
- `tests/unit/price-list-import-transaction.test.ts`: persistência conjunta e rollback integral em
  falha injetada na auditoria;
- cinco arquivos focados: 27 testes aprovados;
- `npm run typecheck`: aprovado;
- `npm run lint`: aprovado;
- `npm run db:generate`: aprovado com Prisma 6.16.3.

As fontes corrigidas foram reprocessadas localmente com 407 códigos únicos e política resolvida; a
persistência transacional, os modos fiscais aprovados e o rollback foram verificados por integração.

---

### [x] TASK-007 — Expor produtos completos no catálogo e na estrutura da versão

- Dependências: `TASK-006`.
- Seções principais: 10, 11.3, 14.4, 18 e 25.
- Entrega: consultas administrativas e catálogo apresentam informação técnica, imagem e
  disponibilidade coerentes com a versão ativa.

#### Trabalho incluído

1. Expandir a estrutura administrativa da versão:
   - informação técnica;
   - disponibilidade;
   - componentes fiscais;
   - imagem histórica;
   - paginação e busca existentes;
   - compatibilidade com itens legados.
2. Expandir catálogo de produto avulso:
   - informação técnica atual;
   - imagem atual;
   - origem/lista/faixa;
   - preço e versão;
   - componentes fiscais aplicáveis;
   - status indisponível para preço zero.
3. Impedir inclusão de item indisponível no pedido sem ocultá-lo indevidamente da administração.
4. Preservar seleção da imagem atual global sem confundi-la com a imagem histórica da versão.
5. Evitar N+1 em componentes fiscais e mídias.
6. Atualizar contratos compartilhados e clientes de API.
7. Apresentar informação técnica em local definido na `TASK-001`/spec sem quebrar layout responsivo.

#### Arquivos prováveis

- `src/shared/pricing.ts`;
- `src/shared/catalog.ts`;
- `src/server/modules/price-lists/standalone-products.service.ts`;
- `src/server/modules/catalog/catalog.service.ts`;
- repositórios/seleções Prisma;
- `src/web/products-page.ts`;
- serviços web relacionados;
- testes unitários, integração e E2E de catálogo.

#### Testes e verificações

- item novo apresenta informação técnica correta;
- item legado continua consultável;
- imagem atual e imagem histórica não são trocadas;
- item de preço zero aparece como indisponível e não entra no carrinho;
- busca por código, descrição e referência continua funcionando;
- componentes fiscais refletem a versão ativa;
- trocar versão ativa atualiza preço/tributos sem alterar snapshot antigo;
- consultas permanecem paginadas e sem N+1;
- interface funciona em desktop e viewport reduzido.

#### Comandos mínimos

- testes focados de catálogo e produtos;
- E2E de produtos;
- `npm run typecheck`;
- `npm run lint`;
- `git diff --check`.

#### Concluída quando

Administradores e usuários comerciais consultam o produto completo e o sistema impede venda de item
indisponível sem perder sua rastreabilidade.

#### Resultado e evidências

Concluída em 2026-11-20.

- a estrutura administrativa da versão ativa passou a expor informação técnica histórica,
  disponibilidade comercial, imagem histórica e componentes fiscais ordenados, mantendo busca e
  paginação e derivando a disponibilidade de registros legados somente quando existe preço avulso;
- o catálogo de produtos passou a retornar informação técnica atual, foto atual, todas as ofertas das
  versões ativas com lista, faixa, versão, preço e componentes fiscais, além de disponibilidade
  agregada por produto, sem consultas por item;
- a consulta específica de produtos avulsos agora distingue foto atual de `versionImage`, devolve
  faixa e versão da lista, informação técnica atual com fallback histórico, disponibilidade e
  componentes fiscais;
- itens com preço zero ou `commerciallyAvailable = false` continuam visíveis na administração e no
  catálogo geral como indisponíveis, são removidos do catálogo de inclusão do pedido e são rejeitados
  novamente pela cotação no backend;
- a tela `/produtos` apresenta informação técnica, disponibilidade, lista, faixa, versão, preço e
  resumo fiscal sem adicionar colunas que prejudiquem o layout responsivo;
- seleções Prisma carregam componentes e mídias em lote; foto atual do `Product` e foto histórica do
  `PriceListItem` permanecem campos distintos.

Verificações executadas:

- `npm run typecheck`: aprovado;
- `npm run lint`: aprovado;
- 7 arquivos de testes focados de catálogo, produtos, estrutura e pedidos: 33 testes aprovados;
- `npm run test:e2e -- tests/e2e/products.spec.ts`: 2 testes aprovados em desktop e viewport móvel;
- `npx prettier --check` nos arquivos da tarefa: aprovado;
- `git diff --check`: aprovado nos arquivos da tarefa.

---

### [x] TASK-008 — Propagar componentes fiscais para cotação, aprovação, pedido e documentos

- Dependências: `TASK-002`, `TASK-006` e regras fechadas na `TASK-001`.
- Seções principais: 8.6, 14.3, 23, 24.4 e 25.
- Entrega: todos os consumidores comerciais usam a política fiscal fotografada e produzem o mesmo
  resultado decimal.

#### Trabalho incluído

1. Criar uma única função autoritativa de cálculo fiscal:
   - recebe preço de referência e negociado;
   - recebe componentes e seleção;
   - aplica modo, base, inclusão e arredondamento;
   - retorna detalhamento, total fiscal e preço final;
   - não depende do frontend.
2. Adaptar cotação de produto avulso:
   - carregar componentes da versão selecionada;
   - aplicar política de negociação aprovada;
   - rejeitar item indisponível;
   - retornar seleção e detalhamento estruturados;
   - manter compatibilidade com versões legadas.
3. Adaptar kits sem alterar regras não relacionadas:
   - componentes fiscais legados continuam funcionando;
   - usar representação compartilhada onde aplicável;
   - evitar regressão de preços mínimo/normal.
4. Adaptar rascunho e fingerprint da cotação:
   - componentes selecionados fazem parte do conteúdo protegido;
   - alteração de seleção, versão ou preço invalida cotação/aprovação anterior;
   - compatibilidade com rascunhos legados.
5. Adaptar aprovação de preço:
   - snapshot fiscal completo;
   - hash/fingerprint inclui os campos que alteram total;
   - nova cotação revalida componentes atuais;
   - registros antigos continuam legíveis.
6. Adaptar criação e persistência de pedido:
   - snapshot dos componentes efetivamente usados;
   - subtotal e total conferem com a cotação;
   - idempotência preservada;
   - nenhuma consulta à lista atual para reconstituir pedido histórico.
7. Adaptar apresentação no frontend de Pedidos:
   - código/descrição do tributo;
   - alíquota quando aplicável;
   - valor unitário;
   - seleção;
   - valor incluído ou somado;
   - total final.
8. Adaptar e-mail e exportações:
   - usar snapshot do pedido;
   - mesma precisão e arredondamento;
   - não recalcular com a versão ativa atual;
   - manter leitura de pedidos legados.
9. Remover ou isolar a regra antiga que aplica todo imposto sobre o preço negociado quando isso
   contradisser a política aprovada.

#### Arquivos prováveis

- `src/shared/orders.ts`;
- `src/shared/order-money.ts`;
- `src/shared/order-price-approvals.ts`;
- `src/server/modules/orders/orders.service.ts`;
- repositório e schemas de pedidos;
- módulo de aprovações de preço;
- renderizador e repositório de e-mail;
- exportações PDF/XLSX e detalhes do pedido;
- `src/web/orders-page.ts` e serviços;
- testes de cálculo, aprovação, pedido, e-mail e exportação.

#### Testes e verificações

- exemplos aprovados da `TASK-001` conferem em quantidade 1 e maior;
- preço negociado segue a política de cada imposto;
- IPI não usa base comercial incorreta;
- PIS/COFINS combinado é exibido e calculado sem divisão inventada;
- tributo incluído não é somado novamente;
- desmarcar tributo altera total e fingerprint;
- preço final da API, interface, pedido, aprovação, e-mail e exportação é idêntico;
- troca da versão ativa não altera pedido existente;
- aprovação antiga continua legível;
- idempotência não cria segundo pedido;
- kits e listas antigas mantêm resultados de regressão;
- aritmética decimal cobre limites e arredondamento.

#### Comandos mínimos

- testes unitários de cálculo fiscal e dinheiro;
- testes de integração de cotação, aprovação e pedido;
- testes de e-mail e exportação;
- E2E de Pedidos e Aprovações;
- `npm run typecheck`;
- `npm run lint`;
- `git diff --check`.

#### Concluída quando

Existe uma única interpretação fiscal no backend e todos os snapshots e documentos derivados
conferem com ela, sem recalcular históricos.

#### Resultado e evidências

Implementação estrutural concluída em 2026-11-20 e política aprovada integrada em 2026-11-21:

- `order-tax-calculator.ts` passou a ser a interpretação fiscal autoritativa do backend para os
  quatro modos do contrato, com decimal, arredondamento `HALF_UP`, seleção por código e distinção
  entre valor fiscal total e valor efetivamente somado;
- a cotação de produto avulso carrega os componentes do item da versão, preserva `PIS_COFINS`,
  rejeita indisponibilidade e mantém a projeção legada para listas antigas e kits;
- seleção, componentes calculados, preço final e total participam do token da cotação e do hash da
  aprovação; qualquer alteração exige nova cotação/aprovação;
- aprovações e pedidos gravam atomicamente as tabelas filhas de componentes fiscais, enquanto os
  campos fixos permanecem como projeção de compatibilidade;
- detalhes de aprovação, detalhes de pedido e o worker de e-mail leem o snapshot persistido, sem
  consultar ou recalcular pela lista ativa;
- carrinho, revisão e detalhe administrativo exibem componentes combinados, alíquota/valor,
  seleção e indicação de incluído ou somado;
- e-mail HTML/texto apresenta o detalhamento normalizado para pedidos novos e preserva a saída de
  pedidos legados;
- o projeto não possui exportação de pedidos PDF/XLSX; as exportações existentes são de cálculo de
  kits e não derivam de `Order`, portanto não houve consumidor histórico de pedido a adaptar.

Verificações executadas:

- `npm run typecheck`: aprovado;
- `npm run lint`: aprovado;
- 11 arquivos de testes unitários focados: 58 testes aprovados;
- integração de pedidos e aprovações: 24 testes aprovados;
- E2E de Pedidos e Aprovações: 11 testes aprovados.

O exemplo fiscal aprovado cobre seleção padrão, preço negociado e componente desmarcado. Listas
legadas preservam a precisão histórica; itens da política aprovada arredondam cada componente por
unidade para duas casas com `HALF_UP`.

---

### [x] TASK-009 — Entregar a experiência completa de importação na tela de Listas

- Dependências: `TASK-004`, `TASK-005` e `TASK-006`.
- Seções principais: 15, 17, 18, 19 e 25.
- Entrega: administrador seleciona `.ods`, revisa produtos, impostos e imagens e confirma somente
  quando todos os bloqueios estiverem resolvidos.

#### Trabalho incluído

1. Atualizar seletor de arquivo:
   - `.xls`, `.xlsx` e `.ods`;
   - limite configurado apresentado corretamente;
   - nome e tamanho;
   - lista de destino, público e faixa sempre visíveis.
2. Expandir estado e cliente de API:
   - contrato compatível com prévia antiga;
   - formato, aba, perfil e hash;
   - totais de produtos;
   - resumo fiscal;
   - resumo de imagens;
   - diagnósticos e truncamento;
   - política de conflito de imagem.
3. Organizar prévia em seções:
   - arquivo e perfil;
   - produtos e disponibilidade;
   - preços;
   - tributos e política;
   - imagens;
   - erros;
   - avisos.
4. Permitir localizar diagnósticos por aba, linha e campo.
5. Exibir conflitos de imagem:
   - nova, reutilizada, incompatível e manual divergente;
   - manter atual como padrão;
   - substituição explícita apenas para usuário autorizado;
   - alterar política invalida confirmação/prévia anterior conforme contrato.
6. Bloquear confirmação nos casos da seção 18.3.
7. Permitir confirmação com avisos não impeditivos:
   - preço zero indisponível;
   - informação técnica ausente;
   - produto sem imagem;
   - EMF sem alternativa, quando permitido pela spec.
8. Prevenir duplo envio e tratar hash divergente/concorrência.
9. Atualizar card da lista e estrutura depois do sucesso.
10. Preservar acessibilidade:
    - foco inicial e restauração;
    - teclado e `Esc` quando permitido;
    - `aria-live` para análise e confirmação;
    - nomes acessíveis;
    - conteúdo legível em telas estreitas;
    - sem tabela global causando overflow da página.

#### Arquivos prováveis

- `src/web/price-lists-page.ts`;
- `src/web/services/price-lists-api.ts`;
- estilos responsivos relacionados;
- contratos em `src/shared/pricing.ts`;
- testes unitários de apresentação e E2E de listas.

#### Testes e verificações

- seletor permite `.ods`;
- usuário sem `matrix.manage` não confirma;
- lista de destino permanece visível;
- perfil, aba e totais são apresentados;
- duplicidade exibe duas linhas e bloqueia;
- política fiscal pendente bloqueia;
- preço zero e informação ausente aparecem como avisos;
- resumos de tributos e imagens são compreensíveis;
- conflito manual preserva imagem por padrão;
- selecionar outro arquivo invalida a prévia;
- duplo clique não cria duas confirmações;
- sucesso atualiza versão ativa;
- erro mantém contexto para correção;
- teclado, foco, `aria-live`, desktop e viewport móvel passam.

#### Comandos mínimos

- testes unitários focados da página/contrato;
- E2E de listas em desktop e móvel;
- `npm run typecheck`;
- `npm run lint`;
- `git diff --check`.

#### Concluída quando

Um administrador consegue entender exatamente o que será importado e confirmar uma versão válida
sem depender de inspeção manual do banco ou de mensagens genéricas.

#### Resultado e evidências

Implementação estrutural concluída em 2026-11-20 e validada com a política resolvida em 2026-11-21:

- o seletor aceita `.xls`, `.xlsx` e `.ods`, mostra nome, tamanho e o limite efetivamente configurado
  pelo backend; valida extensão e tamanho antes de enviar e mantém destino, público e faixa visíveis;
- a prévia foi organizada em arquivo/perfil, produtos e disponibilidade, preços, tributos e política,
  imagens, erros impeditivos e avisos, incluindo hash, aba, perfil, contagens, colunas, truncamento e
  localização por aba, linha, coluna e campo;
- o resumo fiscal exibe modo, alíquota, conciliação e política pendente; a confirmação continua
  subordinada ao `valid` autoritativo do backend, portanto duplicidade, divergência e política fiscal
  não resolvida permanecem impeditivas, enquanto preço zero, informação técnica ausente e ausência de
  imagem aparecem como avisos;
- conflitos de imagem mostram novas, reutilizadas, incompatíveis, importadas divergentes e manuais;
  fotos manuais são preservadas por padrão e o administrador pode escolher explicitamente substituir
  todas as divergentes pela fonte;
- a política manual é enviada em cabeçalho limitado, participa do fingerprint das imagens e da
  confirmação, e qualquer alteração remove a prévia e exige nova análise; a persistência passou a
  reconhecer `REPLACE_MANUAL` somente após essa escolha autenticada por `matrix.manage`;
- seleção de outro arquivo invalida todo o estado anterior, confirmação usa trava de envio, erros de
  hash/concorrência preservam arquivo e contexto para nova análise, e sucesso recarrega o card e a
  versão ativa;
- painéis usam `aria-live`/`aria-busy`, controles possuem nomes acessíveis, `Esc` fecha os modais
  permitidos com restauração de foco, diagnósticos longos têm rolagem local e a prévia vira cartões em
  viewport estreito sem criar overflow global.

Verificações executadas:

- `npm run typecheck`: aprovado;
- `npm run lint`: aprovado;
- contratos, imagens e integração de listas: 19 testes aprovados;
- E2E focado de Listas em desktop e viewport móvel: 8 testes aprovados, incluindo `.ods`, resumos,
  localização de diagnóstico, política de imagem, permissão, confirmação recuperável e ausência de
  overflow;
- `git diff --check`: aprovado nos arquivos da tarefa.

A interface consome o código de política aprovado, mantém bloqueios para arquivos realmente inválidos
e foi coberta pelo E2E integral. Não houve importação de dados comerciais nem operação em produção.

---

### [!] TASK-010 — Validar regressão integral, documentação e quality gate

- Dependências: `TASK-001` a `TASK-009`.
- Seções principais: 21 a 25 e 27.
- Entrega: implementação comprovada localmente, migration ensaiada, referências fiscais conciliadas,
  documentação atualizada e pacote pronto para publicação controlada.

#### Trabalho incluído

1. Consolidar fixtures sanitizadas:
   - formatos planos válidos;
   - catálogo ODS com e sem imagem;
   - catálogo válido corrigido;
   - duplicidade `702182`;
   - preço zero;
   - informação técnica ausente;
   - PNG/EMF/reutilização;
   - ZIP malicioso, arquivo corrompido e limites.
2. Executar referências fiscais aprovadas:
   - parser;
   - prévia;
   - versão persistida;
   - catálogo;
   - cotação;
   - aprovação;
   - pedido;
   - e-mail;
   - exportação.
3. Ensaiar migration em MySQL descartável com snapshot representativo:
   - aplicar todas as migrations;
   - validar dados legados;
   - importar fixture nova;
   - verificar FKs e índices;
   - ensaiar rollback de aplicação compatível.
4. Verificar atomicidade com falhas injetadas em:
   - item;
   - componente fiscal;
   - mídia;
   - produto;
   - ativação;
   - auditoria;
   - pedido e snapshot fiscal.
5. Medir desempenho com a escala dos exemplos:
   - upload de 13,57 MB;
   - aproximadamente 408 itens;
   - centenas de imagens/referências;
   - consultas sem N+1;
   - tempo e memória documentados sem criar requisito arbitrário não aprovado.
6. Executar regressão funcional:
   - listas antigas;
   - cálculos e kits;
   - produtos;
   - pedidos e rascunhos;
   - aprovações;
   - e-mail;
   - exportações;
   - permissões;
   - responsividade.
7. Revisar segurança:
   - assinatura de arquivo;
   - Zip Slip e zip bomb;
   - conteúdo ativo e links externos;
   - limites de imagem;
   - escape de textos;
   - logs sem dados comerciais em massa;
   - autorização backend.
8. Atualizar documentação:
   - `README.md` e `CLAUDE.md` quando aplicável;
   - tela de listas;
   - produtos;
   - pedidos;
   - aprovações;
   - deploy e variáveis de ambiente;
   - política de importação e imagens;
   - pendências deliberadamente fora de escopo.
9. Preparar checklist operacional da `TASK-011`.
10. Executar quality gate completo.

#### Arquivos prováveis

- fixtures e testes de todas as camadas afetadas;
- `README.md`;
- `CLAUDE.md`;
- `.env.example`;
- `docs/telas/06-atualizacao-matriz.md`;
- `docs/telas/08-pedidos.md`;
- `docs/telas/10-produtos.md`;
- documentação de aprovações e deploy;
- esta spec e este `tasks.md` para evidências.

#### Testes e verificações

- todos os 24 critérios de aceite da seção 25 possuem evidência;
- migrations passam em MySQL com dados legados;
- referências aprovadas conferem em todas as saídas;
- os cinco formatos/exemplos locais geram diagnósticos esperados;
- importação válida é atômica;
- reimportação idêntica é rejeitada sem mutação;
- listas antigas não mudam resultado;
- histórico não é recalculado;
- limites e ataques são cobertos;
- E2E passa em desktop e móvel;
- nenhum arquivo comercial sensível novo foi versionado;
- documentação e comportamento conferem.

#### Comandos mínimos

- `npm run db:generate`;
- `npm run typecheck`;
- `npm run lint`;
- `npm run format:check`;
- `npm test`;
- `npm run test:integration`;
- `npm run test:e2e` ou conjunto E2E integral aprovado para o ambiente;
- `npm run build:app`;
- `git diff --check`.

#### Concluída quando

A entrega está comprovadamente pronta para publicação, com migration ensaiada, cálculos reconciliados,
regressões aprovadas, riscos operacionais documentados e nenhum bloqueio local pendente.

#### Resultado e evidências

Quality gate técnico inicial executado em 2026-11-20 e repetido após a aprovação fiscal em
2026-11-21. A política, as referências, a linha válida de `702182` e o build agregado estão
resolvidos. A tarefa permanece `[!]` somente até o gate ser repetido no commit candidato. A
publicação e a importação comercial continuam proibidas.

- fixtures sanitizadas e geradas em memória foram consolidadas em
  `tests/fixtures/price-list-workbooks.ts`: formatos planos XLS/XLSX, catálogo ODS corrigido,
  duplicidade `702182`, preço zero, informação técnica ausente, PNG, EMF, reutilização, link
  externo, Zip Slip, expansão excessiva e arquivo corrompido;
- os diretórios locais com fontes comerciais foram adicionados ao `.gitignore`; nenhum arquivo
  comercial, preço ou binário de imagem foi versionado;
- o benchmark seguro `npm run benchmark:price-list-import -- <arquivo>` imprime somente metadados,
  contagens, tempo, memória e código de erro. As cinco fontes ODS locais foram corretamente
  rejeitadas com `DUPLICATE_PRODUCT_CODE`; o exemplo de 13.574.629 bytes foi analisado em 698 ms,
  com variação de heap de 5,4 MiB nesta execução;
- todas as 32 migrations foram aplicadas em MySQL 8.4 efêmero e isolado, seguidas do seed
  estrutural. A verificação confirmou 32 finalizadas, zero revertidas, três tabelas fiscais, três
  FKs fiscais, nove índices únicos nessas tabelas e nove listas ativas do seed;
- atomicidade, compatibilidade e segurança estão cobertas por testes de falha injetada, migration,
  upload/contêiner, imagens, repositório, pedidos, aprovações, e-mail e histórico;
- regressões encontradas pelo gate foram corrigidas sem afrouxar validações: testes HTTP agora
  usam XLSX válido, snapshots simulados incluem tributos, asserções de schema não dependem de
  espaçamento, Login voltou a possuir título semântico e o dropdown de Comissões fica contido na
  viewport;
- a matriz dos 24 critérios, segurança, desempenho, rollback e gate reproduzível estão em
  `docs/quality-gate-importacao-listas.md`;
- `README.md`, `CLAUDE.md`, `.env.example`, documentação de Listas, Clientes e deploy foram
  alinhados ao limite configurável, ODS, perfil comercial, imagens, bloqueio fiscal e checklist da
  `TASK-011`.

Verificações executadas:

- `npm run db:generate`: aprovado com Prisma 6.16.3;
- `npm run typecheck`: aprovado;
- `npm run lint`: aprovado;
- `npm run format:check`: aprovado;
- `npm test`: 83 arquivos e 384 testes aprovados;
- `npm run test:integration`: 10 arquivos e 97 testes aprovados;
- `npm run test:e2e`: 231 testes aprovados e 9 pulados por condição de viewport;
- E2E focado de Listas após a atualização do contrato: 8 testes aprovados;
- confirmação de 407 produtos: três lotes de até 200, timeout transacional de 60 segundos e erro
  visível junto ao botão, com SQL validado no MySQL em transação revertida;
- `npm run build:app`: aprovado depois de encerrar o servidor de desenvolvimento, incluindo Prisma
  6.16.3, typecheck, Vite e compilação do servidor. O aviso de chunks Vite maiores que 500 kB
  permanece não bloqueante;
- migration e seed em MySQL 8.4 efêmero: aprovados;
- `git diff --check`: aprovado nos arquivos da entrega.

Para remover o bloqueio restante, criar/revisar o commit candidato e repetir este gate nesse commit.
A prévia comercial está `RESOLVED`; nenhuma operação de produção será realizada antes da `TASK-011`.

---

### [!] TASK-011 — Publicar e importar as listas de forma controlada em produção

- Dependências: `TASK-010` e autorização explícita para operação externa.
- Seções principais: 16, 21, 22, 25 e 29.
- Entrega: versão publicada, migration aplicada e listas aprovadas importadas manualmente após backup,
  prévia e reconciliação.
- Natureza: tarefa operacional externa; evidência local não permite marcá-la como concluída.

#### Pré-condições

1. Regras fiscais aprovadas e registradas.
2. Arquivos de produção corrigidos, especialmente a duplicidade `702182`.
3. Lista completa dos arquivos e sua definição de destino.
4. Quality gate da `TASK-010` aprovado.
5. Branch/commit de produção identificados.
6. Acesso válido à Hostinger e ao banco.
7. Janela operacional definida.
8. Backup recuperável criado e identificado.
9. Usuário com `matrix.manage` disponível.
10. Plano de interrupção e restauração revisado.

#### Trabalho incluído

1. Preparar ambiente:
   - configurar limite de planilha;
   - confirmar limites de proxy/plataforma maiores ou iguais ao limite da aplicação;
   - confirmar memória e versão Node compatíveis;
   - revisar variáveis sem expor segredos;
   - confirmar que nenhuma importação ocorre em build, migration, seed ou startup.
2. Criar e verificar backup antes de qualquer mutação.
3. Publicar o commit aprovado e acompanhar migration.
4. Executar smoke test antes de importar:
   - login;
   - listas e versões atuais;
   - produtos;
   - cotação/pedido simples;
   - imagem existente;
   - nenhum dado importado automaticamente.
5. Para cada lista aprovada:
   - selecionar a definição correta;
   - gerar prévia;
   - registrar contagens sem copiar preços sensíveis para logs públicos;
   - revisar faixa, público, tributos e imagens;
   - interromper diante de duplicidade, política pendente ou total incoerente;
   - confirmar uma única vez;
   - aguardar resposta definitiva;
   - consultar estado antes de repetir após timeout.
6. Reconciliar cada versão:
   - arquivo e hash;
   - quantidade de itens e códigos únicos;
   - preços zero indisponíveis;
   - componentes fiscais de amostras;
   - imagens criadas/reutilizadas/preservadas;
   - produto atual;
   - versão ativa;
   - auditoria.
7. Validar fluxo comercial com amostras aprovadas:
   - catálogo;
   - quantidade e faixa;
   - cotação;
   - preço negociado quando autorizado;
   - aprovação quando aplicável;
   - pedido de teste seguro;
   - e-mail/exportação quando houver procedimento aprovado.
8. Monitorar logs, erros, memória e tempo de resposta após a importação.
9. Registrar conclusão ou incidente com evidências não sensíveis.

#### Regras de interrupção

- migration falhou: não importar;
- prévia diverge das referências: não confirmar;
- política fiscal aparece pendente: não confirmar;
- código duplicado ou total incoerente: devolver arquivo para correção;
- timeout de confirmação: consultar versão/auditoria antes de repetir;
- falha parcial aparente: interromper, preservar evidências e verificar banco/backup;
- regressão sem corrupção: avaliar rollback de aplicação compatível;
- corrupção ou dados comerciais incorretos: avaliar restauração com autorização;
- nunca corrigir preço ou imposto diretamente por SQL sem procedimento específico aprovado.

#### Verificações

- backup existe antes do deploy;
- migration foi aplicada uma vez;
- aplicação inicia e autentica;
- nenhuma lista foi importada automaticamente;
- cada prévia é coerente com a definição de destino;
- confirmação é atômica;
- versões e auditorias são conciliadas;
- itens de preço zero não são vendáveis;
- imagens manuais foram preservadas conforme política;
- amostras fiscais conferem;
- fluxos consumidores continuam funcionais;
- logs permanecem estáveis.

#### Concluída quando

A versão aprovada está em produção, todas as listas autorizadas foram importadas manualmente e
reconciliadas após backup, e catálogo, cotação, pedidos e imagens permanecem funcionais.

#### Resultado e evidências

Preflight operacional atualizado em 2026-11-21 e interrompido antes de qualquer acesso ou mutação em
produção, conforme as regras desta tarefa.

- a `TASK-001` foi concluída para as três listas de revenda; Frotistas e Implementador permanecem
  adiadas por decisão explícita;
- as três cópias corrigidas possuem 407 itens, 407 códigos únicos e preservam `1/8 MPT` como a
  primeira ocorrência válida de `702182`;
- a `TASK-010` permanece `[!]` apenas pela ausência de um commit candidato e do gate final nesse
  commit, não por pendência fiscal ou técnica conhecida;
- não há commit candidato de produção: a branch local `main` aponta para
  `d9a0b4d2351a8249affe83e2a68c66f09c48fef2`, igual a `origin/main`, enquanto toda a implementação
  das tasks anteriores ainda está no worktree, com arquivos modificados e não rastreados;
- janela operacional, responsável, acesso válido à Hostinger, identificação de backup restaurável,
  usuário com `matrix.manage` e autorização de restauração não estão registrados no repositório;
- nenhum backup, deploy, migration de produção, smoke test ou importação foi executado nesta tentativa;
  nenhum dado externo foi alterado.

Para retomar, criar/revisar o commit candidato, reexecutar e aprovar a `TASK-010` nesse commit e
registrar os dados operacionais exigidos. Somente então seguir o checklist de
`docs/deploy-hostinger.md`, começando pelo backup restaurável e importando apenas as três listas de
revenda corrigidas.

## 7. Matriz de cobertura

| Área                                  | Tarefa principal                   | Validação final        |
| ------------------------------------- | ---------------------------------- | ---------------------- |
| Decisões fiscais e referências        | `TASK-001`                         | `TASK-010`, `TASK-011` |
| Modelo fiscal e migration             | `TASK-002`                         | `TASK-010`, `TASK-011` |
| Informação técnica e imagem histórica | `TASK-002`, `TASK-006`             | `TASK-007`, `TASK-010` |
| Upload `.ods` e limites               | `TASK-003`                         | `TASK-010`, `TASK-011` |
| Perfis e parser                       | `TASK-003`                         | `TASK-004`, `TASK-010` |
| Reconciliação fiscal e prévia         | `TASK-004`                         | `TASK-009`, `TASK-010` |
| Imagens ODS e conflitos               | `TASK-005`                         | `TASK-006`, `TASK-010` |
| Confirmação e atomicidade             | `TASK-006`                         | `TASK-010`, `TASK-011` |
| Catálogo e indisponibilidade          | `TASK-007`                         | `TASK-010`, `TASK-011` |
| Cotação, aprovação e pedido           | `TASK-008`                         | `TASK-010`, `TASK-011` |
| E-mail e exportações                  | `TASK-008`                         | `TASK-010`             |
| Interface de listas                   | `TASK-009`                         | `TASK-010`             |
| Segurança e desempenho                | `TASK-003`, `TASK-005`, `TASK-010` | `TASK-010`, `TASK-011` |
| Documentação e quality gate           | `TASK-010`                         | `TASK-010`             |
| Produção                              | `TASK-011`                         | `TASK-011`             |

## 8. Controle de escopo

Não criar tarefas separadas para:

- instalar uma dependência necessária a uma tarefa já definida;
- adicionar um único campo, DTO ou índice;
- criar apenas uma migration;
- adicionar um código de diagnóstico isolado;
- implementar somente um endpoint;
- criar um botão ou seção visual sem integrar o fluxo;
- escrever uma categoria isolada de testes;
- ajustar uma única mídia ou breakpoint;
- atualizar um documento;
- corrigir regressão descoberta dentro de uma tarefa ainda aberta;
- executar novamente um teste obrigatório;
- importar uma lista individual em produção fora da `TASK-011`.

Esses trabalhos pertencem às onze entregas definidas. Antes de criar uma tarefa adicional, registrar
neste arquivo:

1. por que o trabalho não cabe em nenhuma tarefa existente;
2. qual capacidade independente será entregue;
3. dependências;
4. risco de adiar;
5. impacto nos critérios de aceite;
6. justificativa para aumentar o número de tarefas.
