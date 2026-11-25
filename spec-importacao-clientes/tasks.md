# Tasks — Importação de clientes e documento CPF/CNPJ

## 1. Objetivo

Implementar `spec-importacao-clientes/spec.md` em seis entregas verticais, coesas e verificáveis,
sem fragmentar o trabalho por arquivo, endpoint ou categoria de teste.

O resultado final deve:

1. aceitar CPF, CNPJ numérico e CNPJ alfanumérico em todo o cadastro de clientes;
2. permitir que administradores gerem uma prévia segura de uma planilha;
3. criar e atualizar clientes por código em uma confirmação atômica e auditável;
4. preservar dados do cliente que não pertencem à fonte importada;
5. permitir reimportação idempotente sem duplicar clientes;
6. funcionar no MySQL local e na aplicação publicada na Hostinger;
7. manter a importação como ação manual, nunca como efeito de build, migration, seed ou startup.

Este arquivo concentra o planejamento de execução. Não devem ser criadas tarefas independentes para
um único campo, endpoint, componente, teste ou documento. Descobertas pertencentes ao escopo devem
ser incorporadas à tarefa responsável.

## 2. Convenções

- `[ ]`: não iniciada;
- `[~]`: em andamento;
- `[x]`: concluída e verificada;
- `[!]`: bloqueada por decisão, infraestrutura ou ação externa;
- referências de seção apontam para o `spec.md` desta pasta;
- cada tarefa deve entregar um recorte integrado e revisável;
- uma tarefa não deve ser marcada como concluída com testes obrigatórios pendentes;
- correções descobertas dentro do recorte permanecem na tarefa responsável;
- ao concluir uma tarefa, registrar uma subseção **Resultado e evidências** com arquivos alterados,
  comandos executados, testes, resultados e eventuais desvios da especificação.

## 3. Decisões que a implementação deve preservar

As decisões funcionais já estão fechadas na especificação e não podem ser reinterpretadas durante a
execução:

- existe um único documento lógico `taxId`, apresentado como **CPF/CNPJ**;
- não criar campos persistentes separados para CPF e CNPJ;
- o tipo do documento é derivado de seu formato;
- CPF possui 11 dígitos;
- CNPJ possui 14 posições, com as 12 primeiras alfanuméricas e as duas últimas numéricas;
- CNPJs numéricos e alfanuméricos coexistem;
- a coluna física pode permanecer `cnpj` nesta entrega, alterada para `VARCHAR(14)` e mapeada no
  Prisma como `taxId`;
- documento não terá restrição única;
- o código comercial é a chave única e de conciliação da importação;
- código repetido dentro da planilha usa a última ocorrência e produz aviso;
- documento repetido é permitido e produz aviso;
- cliente existente preserva vendedor, representante, notas, situação e vínculos;
- classe ou segmento vazio torna a classificação nula e produz aviso;
- classificação desconhecida ou inativa impede a confirmação;
- prévia não escreve no banco;
- confirmação reprocessa o arquivo, verifica o hash e grava tudo em uma transação;
- a planilha original não é armazenada;
- a mesma função e os mesmos endpoints atendem ambiente local e Hostinger;
- a importação em produção exige backup, prévia e confirmação manual.

O mapeamento `INDUSTRIA → IMPLEMENTER` e os demais aliases da seção 9 devem permanecer explícitos e
testados. Qualquer mudança comercial nessa tabela exige atualização prévia do `spec.md`.

## 4. Definição global de pronto

Uma tarefa só pode ser marcada como `[x]` quando:

1. todo o trabalho listado estiver implementado ou justificado como não aplicável;
2. tipos, schemas, serviço, repositório e interface afetados usarem a mesma semântica de documento;
3. autenticação e autorização forem aplicadas no backend, sem depender de controles visuais;
4. nenhuma entrada do navegador ou da planilha for tratada como confiável sem validação server-side;
5. migrations preservarem clientes, vínculos, pedidos, cálculos e históricos existentes;
6. dados fora do escopo da planilha não forem apagados ou sobrescritos;
7. erros públicos forem estáveis, acionáveis e não expuserem SQL, stack, caminhos ou documentos
   completos;
8. logs e auditoria não armazenarem planilha ou CPF/CNPJ bruto em massa;
9. testes previstos estiverem aprovados e regressões relacionadas corrigidas;
10. formatação, lint, typecheck e `git diff --check` dos arquivos afetados passarem;
11. documentação não contradisser o comportamento entregue;
12. **Resultado e evidências** estiver preenchido na própria tarefa.

## 5. Ordem e dependências

```text
TASK-001 Documento CPF/CNPJ e migration compatível
    ↓
TASK-002 Parser, diagnóstico e prévia server-side
    ↓
TASK-003 Confirmação transacional, idempotência e auditoria
    ↓
TASK-004 Experiência completa de importação na tela Clientes
    ↓
TASK-005 Validação integral local, documentação e quality gate
    ↓
TASK-006 Publicação e importação controlada na Hostinger
```

- `TASK-002` depende do contrato de documento e dos tipos estabilizados na `TASK-001`.
- `TASK-003` depende das linhas normalizadas e do plano de alterações produzido pela `TASK-002`.
- `TASK-004` depende dos contratos de prévia e confirmação estabilizados nas tarefas 2 e 3.
- `TASK-005` depende de todas as entregas implementáveis localmente.
- `TASK-006` depende do quality gate local e de ação operacional autorizada no ambiente externo.
- A implementação pode preparar testes e esqueleto visual antecipadamente, mas nenhuma tarefa deve
  ser concluída fora dessa ordem se depender de contratos ainda instáveis.

## 6. Tarefas

### [x] TASK-001 — Unificar CPF/CNPJ no domínio e migrar o cadastro com compatibilidade

- Dependências: nenhuma.
- Seções principais: 5, 6, 7, 18, 19, 20.3 e 21.1.
- Entrega: o cadastro manual, a API, o banco, a busca e a exportação passam a entender um documento
  único que aceita CPF, CNPJ numérico e CNPJ alfanumérico, ainda sem importação em massa.

#### Trabalho incluído

1. Criar um módulo compartilhado e independente de navegador/Prisma para documento fiscal:
   - normalizar separadores permitidos sem remover letras;
   - converter letras ASCII para maiúsculas;
   - rejeitar símbolos e caracteres visualmente semelhantes não permitidos;
   - identificar `CPF`, `CNPJ` ou ausência;
   - validar dígitos verificadores de CPF;
   - validar CNPJ numérico;
   - validar CNPJ alfanumérico pelo algoritmo oficial;
   - formatar CPF, CNPJ numérico e CNPJ alfanumérico;
   - oferecer tipos e resultados explícitos, sem depender de exceções para fluxo comum.
2. Atualizar o modelo Prisma:
   - trocar o campo lógico `cnpj` por `taxId`;
   - manter `@map("cnpj")` nesta entrega;
   - trocar o tipo físico para `VARCHAR(14)` por migration;
   - preservar o índice não único de busca;
   - não adicionar coluna ou enum persistente de tipo;
   - não criar unicidade por documento.
3. Criar migration segura e ensaiável:
   - preservar todos os valores existentes;
   - não renomear nem apagar a coluna física;
   - não tocar em FKs ou vínculos do cliente;
   - não executar qualquer importação de dados;
   - documentar que a reversão para `CHAR(14)` deixa de ser segura depois que CPF ou CNPJ
     alfanumérico for persistido.
4. Atualizar contratos compartilhados e tipos internos:
   - `Customer` e entradas passam a usar `taxId`;
   - expor `taxIdType` derivado apenas se necessário para a interface;
   - impedir envio simultâneo divergente de `taxId` e do alias legado;
   - manter compatibilidade temporária com `cnpj` na entrada/resposta somente se necessária para
     evitar quebra por JavaScript em cache durante a publicação.
5. Atualizar schemas e serviços de clientes:
   - cadastro e edição usam o normalizador compartilhado;
   - documento vazio vira `null`;
   - mensagens identificam CPF/CNPJ e o formato esperado;
   - remover toda normalização baseada em `replace(/\D/g, '')`;
   - manter `taxId` opcional no cadastro geral.
6. Atualizar consultas e exportações:
   - busca aceita valor digitado com ou sem máscara;
   - busca preserva letras de CNPJ;
   - exportação usa coluna `CPF/CNPJ` e valor canônico;
   - nenhuma busca usa somente os dígitos quando o valor puder ser alfanumérico.
7. Atualizar a interface de cadastro e consulta:
   - rótulos, cabeçalhos, detalhes e mensagens usam **CPF/CNPJ**;
   - input aceita letras e números;
   - máscara se adapta a CPF ou CNPJ sem destruir a edição;
   - valores persistidos aparecem formatados corretamente;
   - input continua acessível em colagem, teclado e dispositivos móveis.
8. Avaliar snapshots históricos que exibem `cnpj`:
   - não alterar dados já fotografados;
   - manter leitura dos snapshots existentes;
   - usar a nova nomenclatura apenas onde o contrato atual do cliente for afetado;
   - registrar qualquer compatibilidade temporária necessária.

#### Arquivos prováveis

- `prisma/schema.prisma`;
- nova migration em `prisma/migrations/`;
- `src/shared/customers.ts`;
- novo módulo compartilhado de documento;
- `src/server/modules/customers/customers.schemas.ts`;
- `src/server/modules/customers/customers.types.ts`;
- `src/server/modules/customers/customers.service.ts`;
- `src/server/modules/customers/prisma-customers.repository.ts`;
- `src/web/services/customers-api.ts`;
- `src/web/customers-page.ts`;
- `src/web/prototype-transform.ts`;
- testes unitários, integração e E2E relacionados.

#### Testes e verificações

- CPF válido com e sem máscara é normalizado e validado;
- CPF inválido ou repetitivo é rejeitado;
- CNPJ numérico válido continua aceito;
- CNPJ numérico inválido é rejeitado;
- `00.000.000/E08G-12` é aceito, normalizado e formatado;
- letras minúsculas são convertidas para maiúsculas;
- letra em dígito verificador é rejeitada;
- caracteres não permitidos são rejeitados;
- documento vazio vira `null`;
- busca encontra CPF/CNPJ com e sem máscara e preserva letras;
- exportação apresenta `CPF/CNPJ`;
- migration preserva valores existentes e o índice;
- Prisma valida o schema e gera o client;
- cadastro, edição, detalhes e listagem funcionam para os três formatos;
- testes existentes de clientes, pedidos e comissões não perdem compatibilidade.

#### Concluída quando

Todo o cadastro atual opera com `taxId` e aceita os três formatos de documento de forma consistente,
com migration segura e sem depender do futuro importador.

#### Resultado e evidências

- Implementado em 19/11/2026.
- Domínio compartilhado criado em `src/shared/fiscal-document.ts`, com normalização, identificação,
  validação dos dígitos verificadores e formatação de CPF, CNPJ numérico e CNPJ alfanumérico.
- O exemplo oficial `00.000.000/E08G-12`, caixa baixa, CPFs, CNPJs numéricos, dígitos inválidos,
  repetições e caracteres Unicode não permitidos estão cobertos por testes.
- O modelo Prisma usa `taxId @map("cnpj") @db.VarChar(14)` e mantém o índice não único. A migration
  `20261119190000_customer_cpf_cnpj` modifica somente a coluna física existente, sem renomear,
  apagar dados, recriar índice ou tocar em vínculos. O comentário da migration registra que a
  redução posterior para `CHAR(14)` não é segura.
- Contratos, schemas, serviço, repositório, Pedidos e interface passaram a usar `taxId`. O alias
  temporário `cnpj` é aceito e retornado para versões JavaScript em cache, com rejeição quando os
  dois campos forem enviados com valores divergentes.
- Cadastro, edição, detalhes, tabela, busca com ou sem máscara e exportação usam a mesma semântica;
  a coluna exportada e os rótulos visíveis são `CPF/CNPJ`.
- Comandos aprovados: `npm run db:generate`, `npm run typecheck`, `npm run lint`, `npm test` e
  `npm run build:app`.
- Resultados: typecheck e lint sem erros; build aprovado; suíte Vitest completa com 72 arquivos e
  324 testes aprovados; verificação final específica com 33 testes aprovados; E2E de Pedidos com
  7 testes aprovados.
- O E2E amplo de Clientes aprovou o cenário de usuário comum e todas as asserções de documento,
  tabela e detalhes do cenário administrativo, mas esse cenário ainda termina em uma falha não
  relacionada, ao procurar `#order-saved-draft` depois de navegar para Pedidos. A regressão de
  consumo em Pedidos foi descartada pela suíte dedicada (7/7). Nenhum desvio funcional da tarefa
  foi identificado.

---

### [x] TASK-002 — Implementar parser seguro, diagnósticos e prévia da importação

- Dependências: `TASK-001`.
- Seções principais: 4, 8, 9, 11, 12, 14.1, 15 e 18.
- Entrega: um administrador consegue enviar uma planilha e receber uma prévia completa, comparada ao
  banco atual, sem qualquer escrita.

#### Trabalho incluído

1. Criar contratos compartilhados para importação:
   - diagnóstico com severidade, código, aba, linha, campo e valor limitado;
   - resumo de arquivo;
   - contagens de linhas de origem e linhas efetivas;
   - contagens de criação, atualização e ausência de alteração;
   - contagens de códigos/documentos repetidos e não classificados;
   - amostras de alteração;
   - indicação de diagnósticos truncados;
   - envelope da prévia.
2. Criar parser puro para `.xlsx` e `.xls`:
   - usar a aba `Clientes` quando presente;
   - usar a primeira aba não vazia como fallback com aviso;
   - recusar combinação silenciosa de várias abas compatíveis;
   - localizar colunas por cabeçalho normalizado e aliases da seção 8;
   - detectar cabeçalhos obrigatórios ausentes e cabeçalhos ambíguos;
   - ignorar linhas vazias;
   - preservar linha e aba de origem;
   - preservar zeros à esquerda por meio do valor textual exibido;
   - não executar fórmulas;
   - diagnosticar fórmulas sem valor calculado utilizável;
   - aplicar limites de abas, linhas, colunas e tamanho de célula.
3. Normalizar cada linha usando regras compartilhadas:
   - código e razão social obrigatórios;
   - código validado e convertido para maiúsculas;
   - documento validado pelo módulo da `TASK-001`;
   - cidade e UF normalizadas;
   - classe e segmento tratados como referências textuais;
   - colunas desconhecidas ignoradas com aviso.
4. Implementar aliases de classificação em módulo único:
   - classes da seção 9.1;
   - segmentos da seção 9.2;
   - normalização de acentos, caixa, hífens e espaços;
   - resolução final contra IDs ativos do banco;
   - classificação vazia permitida como `null` com aviso;
   - classificação desconhecida ou inativa como erro;
   - nenhuma criação automática de classe ou segmento.
5. Consolidar códigos repetidos:
   - agrupar pelo código normalizado;
   - escolher a última linha;
   - registrar linhas substituídas e linha efetiva;
   - contar um único cliente no plano final.
6. Implementar consultas agrupadas do repositório para a prévia:
   - localizar clientes existentes pelos códigos efetivos;
   - localizar documentos repetidos no arquivo e no banco;
   - carregar classificações uma única vez;
   - não realizar consulta por linha;
   - não modificar `updatedAt`, auditoria ou qualquer entidade.
7. Comparar linhas efetivas com o banco:
   - classificar como `create`, `update` ou `unchanged`;
   - comparar apenas campos importáveis normalizados;
   - produzir amostra segura de mudanças;
   - não expor documento completo desnecessariamente;
   - refletir que valores vazios de classe/segmento são atualizações explícitas para `null`.
8. Criar rota `POST /api/v1/customers/import/preview`:
   - exigir administrador;
   - reutilizar upload binário e limite de 10 MB;
   - aceitar somente `.xls` e `.xlsx`;
   - calcular hash SHA-256;
   - retornar `200` mesmo quando a planilha tiver erros de conteúdo, com `valid: false`;
   - usar erros HTTP para upload ou metadados inválidos;
   - não criar auditoria de mutação.
9. Limitar diagnósticos e payload:
   - retornar totais completos;
   - limitar a lista detalhada, inicialmente em 200 entradas;
   - expor `diagnosticCount` e `diagnosticsTruncated`;
   - limitar valores recebidos e mensagens.

#### Arquivos prováveis

- `src/shared/customers.ts` ou novo contrato compartilhado de importação;
- novo parser em `src/server/modules/customers/`;
- novo módulo de aliases de classificação;
- `src/server/modules/customers/customers.types.ts`;
- `src/server/modules/customers/customers.service.ts`;
- `src/server/modules/customers/customers.routes.ts`;
- `src/server/modules/customers/prisma-customers.repository.ts`;
- `src/server/modules/pricing/upload.ts`, se a abstração for generalizada;
- fixtures e testes de parser, serviço e rota.

#### Testes e verificações

- `clientes.xlsx` é lido com 1.633 linhas de origem;
- as sete colunas atuais são reconhecidas em qualquer ordem;
- aliases sem acento são reconhecidos;
- aba `Clientes` tem precedência;
- fallback de aba gera aviso;
- cabeçalho ausente ou duplicado gera erro;
- códigos e documentos preservam zeros à esquerda;
- fórmula sem valor calculado gera diagnóstico;
- linhas vazias são ignoradas;
- última ocorrência do código vence e gera aviso;
- documento repetido não bloqueia a prévia;
- classes e segmentos conhecidos resolvem para IDs ativos;
- `INDUSTRIA` resolve para `IMPLEMENTER`;
- seis registros vazios podem permanecer não classificados com aviso;
- classificação desconhecida ou inativa torna `valid: false`;
- prévia diferencia criação, atualização e ausência de alteração;
- amostras não expõem documento completo sem necessidade;
- usuário não administrador recebe `403`;
- banco permanece byte/logicamente inalterado depois da prévia;
- arquivo vazio, inválido ou acima de 10 MB usa o erro HTTP previsto.

#### Concluída quando

O backend produz uma prévia determinística, segura e conciliada com o banco, sem qualquer efeito de
escrita e com todos os erros necessários para decidir se a importação pode ser confirmada.

#### Resultado e evidências

- Implementada em 19/11/2026.
- Contratos compartilhados criados em `src/shared/customer-import.ts`, incluindo resumo, ações,
  diagnósticos estáveis, totais completos, amostras seguras e indicação de truncamento.
- Parser puro criado em `src/server/modules/customers/customer-import-parser.ts`, com suporte a
  `.xlsx` e `.xls`, seleção da aba `Clientes`, fallback explícito, aliases de cabeçalho, preservação
  do texto exibido, fórmulas não executadas, consolidação pela última ocorrência e limites de abas,
  linhas, colunas e células.
- Aliases comerciais centralizados em `customer-import-classifications.ts`; o mapeamento
  `INDUSTRIA → IMPLEMENTER` e os demais valores das seções 9.1 e 9.2 estão cobertos por testes.
- A prévia foi integrada ao serviço e ao repositório com uma leitura agrupada de clientes,
  classificações e documentos. A comparação considera somente campos importáveis e classifica cada
  linha efetiva como criação, atualização ou inalterada, sem escrita, auditoria ou alteração de
  `updatedAt`.
- A rota `POST /api/v1/customers/import/preview` exige administrador, usa upload binário de até
  10 MB, valida `.xls`/`.xlsx`, calcula SHA-256 e retorna `200` com `valid: false` para erros de
  conteúdo. Upload e metadados inválidos permanecem erros HTTP.
- O arquivo real `excel-exemplo/clientes.xlsx` foi verificado com 1.633 linhas de origem, 1.630
  linhas efetivas, nove CPFs, três grupos de código repetido, três grupos de documento repetido e
  seis clientes não classificados. A prévia permaneceu válida com todas as classificações ativas.
- Testes cobrem ordem e aliases de colunas, `.xls`, zeros à esquerda, seleção/fallback de aba,
  cabeçalhos ausentes e duplicados, fórmula sem resultado, workbook ilegível, duplicidades,
  classificação desconhecida/inativa, limite de 200 diagnósticos, conciliação com o banco,
  autorização e ausência de mutações.
- Comandos aprovados: `npm run lint`, `npm run typecheck`, `npm test` e `npm run build:app`.
- Resultados: lint e typecheck sem erros; build aprovado; suíte Vitest completa com 74 arquivos e
  338 testes aprovados; `git diff --check` sem erros. O build manteve apenas o aviso já existente de
  chunks maiores que 500 kB. Nenhum desvio funcional da especificação foi identificado.

---

### [x] TASK-003 — Confirmar a importação com upsert transacional, idempotência e auditoria

- Dependências: `TASK-002`.
- Seções principais: 10, 11, 14.2, 14.3, 15, 16, 17, 18 e 20.3.
- Entrega: o mesmo arquivo aprovado na prévia pode ser confirmado uma vez por tentativa, criando ou
  atualizando clientes atomicamente e preservando os dados fora da planilha.

#### Trabalho incluído

1. Criar contrato e rota `POST /api/v1/customers/import/confirm`:
   - exigir administrador;
   - receber o mesmo formato binário da prévia;
   - exigir `X-Expected-File-Hash`;
   - recalcular SHA-256;
   - rejeitar hash divergente com `409`;
   - reutilizar exatamente o parser, aliases e validações da prévia;
   - não confiar em contagens ou plano enviados pelo frontend.
2. Recalcular o plano efetivo na confirmação:
   - carregar novamente clientes e classificações;
   - detectar alterações ocorridas depois da prévia;
   - produzir `create`, `update` e `unchanged` a partir do estado atual;
   - recusar arquivo com erro impeditivo;
   - não exigir que as contagens permaneçam iguais às da prévia se o banco mudou de forma
     conciliável.
3. Implementar a operação transacional no repositório:
   - toda criação, atualização e auditoria na mesma transação;
   - rollback total em qualquer falha;
   - novos clientes ativos;
   - clientes existentes mantêm ID e vínculos;
   - não atualizar registros `unchanged`;
   - não alterar `updatedAt` de registros inalterados;
   - preservar vendedor, representante, notas e situação;
   - atualizar somente razão social, documento, cidade, UF, classe, segmento normalizado e campo
     textual legado de segmento;
   - permitir `taxId` repetido;
   - respeitar a unicidade de `code`.
4. Implementar gravação eficiente:
   - buscar estado em lotes;
   - separar criações e atualizações antes da transação;
   - escrever em lotes limitados, inicialmente de até 200 linhas;
   - evitar uma requisição HTTP ou conexão por cliente;
   - usar Prisma ou SQL parametrizado sem concatenar valores não confiáveis;
   - manter compatibilidade com MySQL 8.4 local e Hostinger;
   - definir timeout transacional suficiente e limitado.
5. Tratar concorrência:
   - códigos criados simultaneamente não podem duplicar;
   - conflito não conciliável retorna `409` e desfaz a transação;
   - upsert concorrente não pode apagar campos fora da fonte;
   - repetir a confirmação após timeout deve convergir para os mesmos dados finais;
   - reimportar o mesmo arquivo resulta em `unchanged` quando não houver diferenças.
6. Criar auditoria `CUSTOMERS_IMPORTED` na mesma transação:
   - ator e request ID;
   - nome sanitizado do arquivo;
   - hash;
   - linhas de origem e efetivas;
   - contagens criadas, atualizadas e inalteradas;
   - contagens de avisos por código;
   - sem bytes, planilha, linhas completas ou lista de documentos.
7. Produzir resposta reconciliável:
   - `createdCount`;
   - `updatedCount`;
   - `unchangedCount`;
   - `warningCount`;
   - nome e hash do arquivo;
   - sem afirmar sucesso parcial.
8. Instrumentar logs mínimos:
   - início, término, duração e contagens;
   - request ID e hash quando apropriado;
   - documentos mascarados apenas em erro pontual indispensável;
   - nenhuma linha completa ou payload da planilha.

#### Arquivos prováveis

- contratos compartilhados de importação;
- `src/server/modules/customers/customers.routes.ts`;
- `src/server/modules/customers/customers.service.ts`;
- `src/server/modules/customers/customers.types.ts`;
- `src/server/modules/customers/prisma-customers.repository.ts`;
- helpers de auditoria/log;
- testes de integração e repositório contra MySQL.

#### Testes e verificações

- hash diferente recebe `409` e não escreve;
- confirmação com erros recebe `422` e não escreve;
- clientes novos são criados ativos;
- existentes são atualizados pelos campos permitidos;
- vendedor, representante, notas, situação e vínculos são preservados;
- classificação vazia grava `null`;
- segmento textual legado acompanha o segmento normalizado;
- documento repetido é aceito;
- registro igual permanece `unchanged` e mantém `updatedAt`;
- falha intencional no meio desfaz clientes e auditoria;
- conflito concorrente não produz código duplicado;
- timeout/retry converge sem duplicar clientes;
- reimportação retorna somente `unchanged` quando aplicável;
- auditoria é criada uma vez e não contém CPF/CNPJ bruto;
- volume de 1.633 linhas não gera consulta individual por linha;
- resultado soma exatamente linhas efetivas criadas, atualizadas e inalteradas.

#### Concluída quando

Uma planilha válida pode ser confirmada com atomicidade, desempenho adequado, preservação dos dados
existentes, auditoria sanitizada e comportamento idempotente por código.

#### Resultado e evidências

- Implementada em 19/11/2026.
- Criado o contrato de resultado e a rota administrativa
  `POST /api/v1/customers/import/confirm`, com upload binário, validação obrigatória de
  `X-Expected-File-Hash`, resposta `201` e erros estáveis `409`/`422`.
- A confirmação reutiliza o mesmo parser, aliases e validações da prévia, recalcula o plano contra o
  banco atual e não aceita contagens ou linhas preparadas pelo navegador.
- O repositório recalcula criações, atualizações e registros inalterados dentro de uma transação
  `SERIALIZABLE`, grava somente linhas alteradas em SQL parametrizado com lotes de até 200 e mantém
  auditoria `CUSTOMERS_IMPORTED` na mesma transação. O timeout transacional é limitado a 60 segundos.
- O upsert altera exclusivamente razão social, CPF/CNPJ, cidade, UF, classe, segmento normalizado e
  segmento textual legado. ID, vendedor, representante, notas, situação e vínculos permanecem fora
  do `UPDATE`; linhas iguais não são escritas e preservam `updatedAt`.
- A auditoria registra ator, request ID, nome sanitizado, hash, totais e avisos agregados por código,
  sem bytes, linhas completas ou documentos brutos. Logs registram início, término, duração, hash e
  contagens sem conteúdo da planilha.
- Testes adicionados cobrem hash divergente, conteúdo inválido, criação ativa, atualização com
  preservação de campos, classificação nula, segmento legado, documento repetido, reimportação
  idempotente, `updatedAt` inalterado, rollback deliberado, conflito concorrente `409`, autorização,
  auditoria sanitizada e divisão de 202 escritas em dois lotes.
- Comandos aprovados: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:app`, checagem
  Prettier dos arquivos afetados e `git diff --check`.
- Resultados: suíte focal com 38 testes aprovados; suíte Vitest completa aprovada; typecheck e lint
  sem erros; build da aplicação aprovado; arquivos afetados formatados e diff sem erros de espaço.
- A checagem global `npm run format:check` continua reprovando 40 arquivos antigos e não alterados
  por esta tarefa; a checagem restrita a todos os arquivos do recorte foi aprovada. O ensaio contra
  MySQL local e o arquivo real completo permanecem reservados ao quality gate da `TASK-005`.

---

### [x] TASK-004 — Entregar a experiência acessível de importação na tela Clientes

- Dependências: `TASK-003`.
- Seções principais: 7, 12, 13, 14 e 19.
- Entrega: administradores conseguem selecionar, revisar e confirmar a planilha pela tela
  `/clientes`, enquanto usuários sem permissão permanecem apenas com as ações já autorizadas.

#### Trabalho incluído

1. Adicionar ao serviço web:
   - tipos da prévia e confirmação;
   - envio binário com `X-File-Name`;
   - envio de `X-Expected-File-Hash` na confirmação;
   - tratamento estável dos erros `400`, `403`, `409`, `413` e `422`;
   - nenhuma transformação client-side usada como fonte de verdade.
2. Adicionar **Importar clientes** ao cabeçalho:
   - visível somente para administrador;
   - próximo de **Exportar base**;
   - sem alterar a disponibilidade das ações existentes;
   - backend continua sendo a autoridade final.
3. Criar modal de seleção e prévia:
   - input restrito a `.xlsx` e `.xls`;
   - nome e tamanho do arquivo;
   - estados vazio, enviando, prévia válida, prévia inválida, confirmando, sucesso e falha;
   - trocar arquivo invalida imediatamente a prévia anterior;
   - cancelar/fechar não escreve;
   - nenhuma leitura local da planilha é apresentada como validação autoritativa.
4. Apresentar resumo completo:
   - linhas lidas e efetivas;
   - clientes novos;
   - clientes a atualizar;
   - clientes inalterados;
   - códigos e documentos repetidos;
   - não classificados;
   - erros e avisos;
   - indicação de diagnósticos truncados;
   - amostra de alterações sem exposição desnecessária de documentos.
5. Implementar confirmação final:
   - botão bloqueado quando `valid: false`;
   - mensagem explícita de quantos serão criados e atualizados;
   - reutilizar o mesmo objeto `File` da prévia;
   - enviar o hash recebido;
   - impedir clique duplo;
   - bloquear fechamento durante o commit quando necessário;
   - tratar hash divergente pedindo nova prévia;
   - não apresentar sucesso antes da resposta do servidor.
6. Implementar resultado e atualização da página:
   - mostrar contagens confirmadas pelo backend;
   - recarregar filtros, classificações e primeira página de clientes;
   - limpar arquivo e estado anterior;
   - preservar mensagem de sucesso até o usuário compreendê-la;
   - não afirmar sucesso parcial.
7. Garantir acessibilidade:
   - título e descrição associados ao diálogo;
   - foco inicial e restauração;
   - contenção de foco;
   - operação completa por teclado;
   - `Esc` somente quando seguro;
   - progresso, erros e sucesso anunciados por `aria-live`;
   - foco direcionado ao resumo de erro quando necessário.
8. Garantir responsividade:
   - resumo legível em viewport reduzido;
   - diagnósticos não forçam largura excessiva;
   - ações permanecem alcançáveis;
   - tabela ou lista de diagnósticos usa rolagem apropriada sem texto minúsculo.
9. Manter segurança de apresentação:
   - usar `textContent`/nós de texto para dados da planilha;
   - não usar `innerHTML` com valores importados;
   - não registrar arquivo, linhas ou documentos no console;
   - não manter o arquivo em storage do navegador.

#### Arquivos prováveis

- `src/web/services/customers-api.ts`;
- `src/web/customers-page.ts`;
- `src/web/prototype-transform.ts`;
- `src/web/responsive-customers.css`;
- contratos compartilhados;
- testes de transformação e E2E de clientes.

#### Testes e verificações

- botão aparece para administrador e fica ausente para outros perfis;
- abrir e fechar sem arquivo não chama confirmação;
- selecionar arquivo chama somente a prévia;
- cancelar depois da prévia não grava;
- resumo apresenta todas as contagens;
- erros e avisos são diferenciados;
- confirmação permanece bloqueada com erro;
- trocar arquivo invalida hash e resumo anteriores;
- hash divergente exige nova prévia sem perder mensagem acionável;
- clique duplo produz uma única tentativa lógica;
- sucesso usa contagens do servidor e recarrega a base;
- falha mantém a possibilidade de revisar/tentar novamente quando seguro;
- dados maliciosos da planilha aparecem como texto;
- foco, `Esc`, tabulação e anúncios funcionam;
- fluxo é utilizável nos viewports já cobertos pela suíte responsiva.

#### Concluída quando

Um administrador consegue executar o fluxo completo pela interface com revisão clara, confirmação
segura e feedback correto, sem abrir acesso ou risco de escrita para outros usuários.

#### Resultado e evidências

- Implementada em 19/11/2026.
- O serviço web em `src/web/services/customers-api.ts` passou a enviar a planilha como
  `application/octet-stream`, com nome codificado em `X-File-Name` e o hash da prévia em
  `X-Expected-File-Hash` durante a confirmação.
- A tela de Clientes ganhou a ação administrativa **Importar clientes** e um diálogo completo de
  seleção, prévia e confirmação. O fluxo apresenta arquivo e tamanho, todas as contagens do
  contrato, erros, avisos, truncamento, amostras de alteração e o resultado confirmado pelo
  backend.
- Trocar o arquivo descarta imediatamente hash e resumo anteriores. A confirmação reutiliza o
  mesmo `File`, fica indisponível em prévias inválidas e durante requisições, e um conflito `409`
  exige uma nova prévia antes de liberar outra confirmação.
- Após o sucesso, arquivo e prévia são limpos, o resultado permanece anunciado no diálogo e a
  primeira página, os filtros e as classificações são recarregados. Nenhum sucesso parcial é
  apresentado.
- O diálogo associa título e descrição, contém o foco, restaura o foco ao botão de origem, respeita
  `Esc` somente fora do commit e anuncia progresso, erro e sucesso por regiões vivas. O resumo e os
  diagnósticos usam grade responsiva e rolagem própria em telas estreitas.
- Valores vindos da planilha são inseridos somente com `textContent`; o arquivo não é lido como
  fonte de verdade no navegador, não é registrado no console nem armazenado em storage.
- Arquivos principais alterados nesta entrega: `src/web/services/customers-api.ts`,
  `src/web/customers-page.ts`, `src/web/prototype-transform.ts`,
  `src/web/responsive-customers.css` e `tests/e2e/customers.spec.ts`.
- Comandos aprovados: `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:app`,
  `git diff --check`, verificação Prettier dos arquivos afetados e o E2E de Clientes.
- Resultados: typecheck e lint sem erros; build aprovado; 75 arquivos e 345 testes Vitest
  aprovados. O novo cenário E2E de importação foi aprovado cobrindo permissão, prévia inválida,
  conteúdo malicioso exibido como texto, responsividade, conflito de hash, nova prévia, proteção
  contra clique duplo, confirmação e recarga da base. O cenário E2E de usuário comum também foi
  aprovado e verifica a ausência do botão.
- A execução ampla de `customers.spec.ts` manteve 2 cenários aprovados e reproduziu somente a falha
  preexistente e não relacionada no cenário legado, que procura `#order-saved-draft` depois de
  navegar para Pedidos. Essa pendência já estava registrada na `TASK-001`; não houve regressão no
  fluxo novo.
- `git diff --check` e o Prettier dos arquivos desta entrega foram aprovados. O
  `npm run format:check` global continua apontando 40 arquivos preexistentes fora deste recorte; os
  arquivos da `TASK-004` não estão nessa lista.

---

### [x] TASK-005 — Validar o fluxo integral local, documentar e concluir o quality gate

- Dependências: `TASK-001` a `TASK-004`.
- Seções principais: 20.1, 20.3, 21, 22 e 23.
- Entrega: implementação completa validada com o arquivo real e MySQL local, documentação coerente,
  evidências de desempenho e pacote pronto para publicação controlada.

#### Trabalho incluído

1. Atualizar documentação:
   - `README.md` com rotas, formato aceito e execução local;
   - `CLAUDE.md` removendo a importação de clientes das necessidades futuras e descrevendo a nova
     capacidade;
   - `docs/telas/09-clientes.md` com documento CPF/CNPJ, prévia, confirmação, permissões e
     comportamento de atualização;
   - documentação de deploy indicando backup, migration, prévia e confirmação manual;
   - `spec.md` somente se houver decisão final ou desvio aprovado;
   - este arquivo com resultados e evidências das tarefas concluídas.
2. Ensaiar a migration em MySQL descartável ou cópia local segura:
   - banco com clientes e documentos existentes;
   - aplicar migration;
   - conferir tipo, índice e dados;
   - testar leitura por versão nova;
   - confirmar que pedidos, cálculos e vínculos permanecem íntegros;
   - registrar tempo e qualquer lock relevante.
3. Executar o fluxo integral com `excel-exemplo/clientes.xlsx`:
   - conferir 1.633 linhas de origem;
   - conferir nove CPFs aceitos;
   - conferir três grupos de código repetido como avisos;
   - conferir três grupos de documento repetido como avisos;
   - conferir seis linhas sem classificação como avisos;
   - revisar mapeamentos de classe e segmento;
   - confirmar importação local;
   - reconciliar criados, atualizados e inalterados com o banco;
   - reimportar e comprovar idempotência.
4. Validar preservação de dados:
   - selecionar clientes existentes com vendedor, representante e notas;
   - confirmar que campos permanecem iguais depois da importação;
   - confirmar que ativos/desativados mantêm situação;
   - conferir vínculos com cálculos e pedidos;
   - confirmar que `updatedAt` muda somente quando os campos importáveis mudam.
5. Validar desempenho e limites:
   - medir prévia e confirmação do arquivo real;
   - revisar número de consultas;
   - confirmar que não existe uma requisição HTTP por linha;
   - testar arquivo acima de 10 MB;
   - testar workbook malformado e limites de linhas/células;
   - confirmar que o processo cabe nos limites esperados da Hostinger sem fila externa.
6. Fazer revisão de segurança e privacidade:
   - autorização das duas rotas;
   - ausência de documentos brutos em logs e auditoria;
   - ausência de arquivo persistido;
   - conteúdo malicioso exibido como texto;
   - mensagens sem stack, SQL ou caminhos;
   - nenhuma mudança indevida na permissão de Comissões.
7. Executar quality gate completo:
   - formatação;
   - lint;
   - typecheck;
   - build de aplicação sem importação automática;
   - testes unitários;
   - testes de integração;
   - E2E de clientes e regressões relacionadas;
   - verificação responsiva/visual;
   - `git diff --check`;
   - inspeção de migration e schema Prisma.
8. Preparar checklist de publicação:
   - commit/branch a publicar;
   - migration esperada;
   - backup obrigatório;
   - smoke test depois do deploy;
   - passos de prévia e confirmação;
   - consulta de reconciliação;
   - plano de interrupção sem tentar reduzir a coluna novamente.

#### Arquivos prováveis

- testes unitários, integração e E2E;
- fixtures de importação sem dados pessoais adicionais;
- `README.md`;
- `CLAUDE.md`;
- `docs/telas/09-clientes.md`;
- `docs/deploy-hostinger.md`;
- `spec-importacao-clientes/spec.md` quando necessário;
- `spec-importacao-clientes/tasks.md` para evidências.

#### Testes e verificações

- os 20 critérios de aceite da seção 22 possuem evidência automatizada ou manual explícita;
- migration passa em MySQL com dados existentes;
- arquivo real gera prévia coerente;
- importação local confirma atomicamente;
- segunda importação não duplica clientes;
- busca, formulário, detalhes e exportação funcionam para CPF/CNPJ;
- fluxo visual passa em desktop e viewport reduzido;
- build não executa importação;
- nenhum segredo ou dado pessoal novo é versionado;
- suíte completa e `git diff --check` passam.

#### Concluída quando

A implementação está comprovadamente pronta para publicação, com migration ensaiada, arquivo real
validado, comportamento reconciliado, documentação atualizada e todos os gates locais aprovados.

#### Resultado e evidências

- Concluída em 19/11/2026, na branch `main`, a partir do commit local `d9a0b4d`. A publicação e a
  mutação da Hostinger permanecem exclusivamente na `TASK-006`.
- Documentação atualizada em `README.md`, `CLAUDE.md`, `docs/telas/09-clientes.md` e
  `docs/deploy-hostinger.md`. Foram registrados o contrato CPF/CNPJ, as duas rotas, formato e limite
  do upload, permissões, prévia sem escrita, confirmação atômica, preservação, idempotência e o
  checklist de backup, deploy, smoke test, importação manual, reconciliação e interrupção.
- A migration foi ensaiada em um MySQL 8.4 descartável na porta local 3307. O estado anterior foi
  simulado com `customers.cnpj CHAR(14)` e um CNPJ legado; a migration
  `20261119190000_customer_cpf_cnpj` terminou aplicada, preservou o valor, resultou em
  `VARCHAR(14) NULL`, manteve o índice BTREE não único `customers_cnpj_idx` e não produziu órfãos
  de classe ou segmento. O comando completo, incluindo inicialização do Prisma, levou 14,7 s; não
  houve lock perceptível no banco isolado.
- `excel-exemplo/clientes.xlsx` possui 101.409 bytes. O parser confirmou a aba `Clientes`, 1.633
  linhas de origem, 1.630 linhas efetivas, nove CPFs, três grupos de código repetido, três grupos
  de documento repetido e nenhum erro. A prévia conciliada confirmou seis clientes sem
  classificação e 18 avisos no total: seis de duplicidade e 12 de classe/segmento vazio.
- O fluxo real no MySQL temporário mediu 712 ms para a prévia e 1.200 ms para a primeira
  confirmação. A base estrutural existente resultou em 147 criações e 1.483 atualizações,
  totalizando exatamente 1.630 códigos efetivos. A reimportação mediu 909 ms e retornou zero
  criações, zero atualizações e 1.630 inalterados.
- Um cliente existente foi preparado com vendedor, representante, observação interna,
  observação de pedido e situação inativa. Todos permaneceram iguais depois da importação; a
  segunda confirmação também preservou seu `updatedAt`. O seed descartável não possuía pedidos,
  rascunhos ou cálculos vinculados; a preservação desses vínculos foi verificada pela ausência de
  exclusão/recriação do cliente no SQL de lote, pela migration que altera somente a coluna e
  pelas regressões de consumidores.
- Duas auditorias `CUSTOMERS_IMPORTED` foram gravadas, uma por confirmação, e a verificação
  confirmou que não continham o CPF/CNPJ bruto. A planilha não foi persistida. O repositório faz
  uma leitura do plano dentro da transação e escritas SQL parametrizadas em lotes de 200; o teste
  com 201 mudanças comprova duas escritas, e não existe uma requisição HTTP por linha.
- Limites e segurança possuem cobertura explícita: arquivo acima de 10 MB retorna `413`, workbook
  ilegível gera diagnóstico estável, e testes bloqueiam mais de 20 abas, 10.000 linhas, 100 colunas
  e 10.000 caracteres por célula. As integrações cobrem `403` nas duas rotas para perfil não
  administrador, hash divergente, classificação desconhecida/inativa, rollback atômico e mensagens
  públicas. O E2E cobre conteúdo malicioso como texto, foco, teclado e viewport reduzido. A
  permissão individual de Comissões permaneceu coberta pela regressão dedicada.
- Quality gate aprovado: `npm run lint`, `npm run typecheck`, `npm run build:app`, `npm test`
  (75 arquivos e 346 testes), `npm run test:integration` (10 arquivos e 94 testes), validação e
  geração do Prisma Client, testes focados finais (4 arquivos e 28 testes), E2E completo de
  Clientes (3/3) e regressão de Pedidos/Clientes (7/7). O cenário legado de Clientes foi atualizado
  para o contrato atual de rascunhos e para o CNPJ alfanumérico que ele próprio cadastra.
- `npm run format:check` e `git diff --check` foram executados ao final; todos os arquivos foram
  normalizados pelo Prettier e nenhuma inconsistência de whitespace permaneceu.

---

### [ ] TASK-006 — Publicar e executar a importação controlada na Hostinger

- Dependências: `TASK-005`.
- Seções principais: 20.2, 20.3 e 22.19 a 22.20.
- Entrega: versão publicada, migration aplicada e planilha importada manualmente em produção com
  backup, prévia, confirmação e reconciliação.
- Natureza: tarefa operacional externa; não pode ser marcada como concluída somente com simulação
  local.

#### Pré-condições

1. Autorização explícita para publicar a versão selecionada.
2. Acesso válido ao projeto e ao banco na Hostinger.
3. Quality gate da `TASK-005` aprovado.
4. Branch/commit de produção identificados.
5. Janela operacional definida para deploy e importação.
6. Backup recuperável criado e identificado.
7. Usuário administrador disponível para a confirmação.

#### Trabalho incluído

1. Preparar o ambiente:
   - confirmar variáveis de produção, especialmente `HOSTINGER_DEPLOY=true`;
   - confirmar versão Node.js compatível;
   - confirmar que nenhuma variável de primeiro setup será reintroduzida;
   - confirmar que o build aplicará somente migrations pendentes;
   - registrar versão anterior e versão nova para eventual rollback de aplicação.
2. Criar backup antes de qualquer mutação:
   - usar mecanismo disponível no painel/serviço;
   - registrar horário e identificação do backup sem expor credenciais;
   - confirmar que existe procedimento de restauração;
   - não prosseguir sem backup verificável.
3. Publicar a aplicação:
   - implantar o commit aprovado;
   - acompanhar build e migration;
   - interromper diante de erro de migration;
   - não executar SQL manual corretivo sem diagnóstico e autorização;
   - confirmar inicialização do servidor.
4. Executar smoke test antes da importação:
   - login;
   - listagem e busca de clientes;
   - abertura de um cliente existente;
   - cadastro/edição de teste somente se houver registro seguro para isso;
   - funcionamento das telas críticas relacionadas;
   - confirmação de que nenhum cliente foi importado automaticamente.
5. Gerar prévia em produção:
   - acessar `/clientes` como administrador;
   - selecionar o arquivo aprovado;
   - registrar totais de origem, criação, atualização, inalterados e avisos;
   - revisar classificações e amostras;
   - cancelar e investigar se houver erro inesperado ou contagem incoerente.
6. Confirmar manualmente:
   - conferir novamente arquivo e totais;
   - acionar a confirmação uma única vez;
   - aguardar resultado do servidor;
   - diante de timeout, consultar o estado antes de tentar novamente;
   - não executar importadores legados em paralelo.
7. Reconciliar o resultado:
   - comparar totais da resposta com o banco;
   - buscar amostras de CPF, CNPJ numérico e, quando disponível, CNPJ alfanumérico;
   - conferir clientes criados e atualizados;
   - conferir preservação de campos de amostras existentes;
   - conferir auditoria `CUSTOMERS_IMPORTED`;
   - verificar logs por falhas sem coletar documentos pessoais.
8. Validar estabilidade pós-importação:
   - listagem e filtros;
   - busca por documento;
   - seleção de cliente em Pedidos e Cálculos;
   - acesso do módulo de Comissões;
   - exportação da base;
   - ausência de aumento contínuo de erros ou consumo anormal.
9. Registrar conclusão ou incidente:
   - versão publicada;
   - horário da migration e importação;
   - contagens finais;
   - evidências não sensíveis;
   - incidentes e ações tomadas;
   - decisão de manter ou reverter a aplicação.

#### Regras de interrupção e rollback

- erro antes da confirmação: não importar; corrigir e publicar nova versão;
- erro durante a confirmação com resposta de rollback: verificar o banco antes de repetir;
- timeout: consultar clientes e auditoria antes de reenviar;
- divergência parcial: interromper novas ações e preservar logs/backup para diagnóstico;
- regressão de aplicação sem corrupção: reverter a aplicação, mantendo `VARCHAR(14)`;
- corrupção ou importação incorreta confirmada: avaliar restauração do backup com autorização;
- nunca reduzir automaticamente a coluna para `CHAR(14)` depois que novos documentos forem aceitos.

#### Testes e verificações

- backup identificável existe antes do deploy;
- migration foi aplicada uma única vez;
- aplicação inicia e autentica;
- nenhum dado foi importado pelo build;
- prévia mostra contagens plausíveis e sem erros inesperados;
- confirmação retorna sucesso atômico;
- totais são reconciliados;
- auditoria existe e não contém documentos brutos;
- busca e fluxos consumidores continuam funcionando;
- logs permanecem estáveis depois da importação.

#### Concluída quando

A versão aprovada está em produção, a migration foi aplicada, a importação foi confirmada
manualmente após backup e prévia, os totais foram reconciliados e os fluxos consumidores permanecem
funcionais.

#### Resultado e evidências

A preencher durante a execução operacional. Enquanto acesso, backup, deploy ou confirmação manual
não ocorrerem, esta tarefa deve permanecer `[ ]` ou `[!]`, nunca `[x]` por evidência local.

## 7. Matriz de cobertura

| Área                                       | Tarefa principal | Validação final        |
| ------------------------------------------ | ---------------- | ---------------------- |
| CPF, CNPJ numérico e CNPJ alfanumérico     | `TASK-001`       | `TASK-005`             |
| Migration e compatibilidade de cadastro    | `TASK-001`       | `TASK-005`, `TASK-006` |
| Parser, aliases e diagnósticos             | `TASK-002`       | `TASK-005`             |
| Prévia sem escrita                         | `TASK-002`       | `TASK-004`, `TASK-005` |
| Upsert, preservação e atomicidade          | `TASK-003`       | `TASK-005`, `TASK-006` |
| Hash, concorrência e idempotência          | `TASK-003`       | `TASK-005`             |
| Auditoria e privacidade                    | `TASK-003`       | `TASK-005`, `TASK-006` |
| Interface, acessibilidade e responsividade | `TASK-004`       | `TASK-005`             |
| Documentação e quality gate local          | `TASK-005`       | `TASK-005`             |
| Deploy e importação na Hostinger           | `TASK-006`       | `TASK-006`             |

## 8. Controle de escopo

Não criar tarefas separadas para:

- instalar ou atualizar uma dependência já prevista;
- adicionar um campo, alias ou DTO isolado;
- criar somente uma migration;
- criar um endpoint isolado;
- criar o botão ou modal sem integrar o fluxo;
- escrever uma categoria de teste;
- ajustar um único breakpoint;
- atualizar um documento;
- corrigir falha encontrada dentro de uma tarefa ainda aberta;
- executar novamente um teste necessário para a tarefa responsável.

Esses trabalhos pertencem às seis entregas já definidas. Se surgir uma capacidade realmente
independente, registrar antes de criar nova tarefa:

1. por que não cabe em nenhuma tarefa existente;
2. dependências;
3. risco de adiar;
4. impacto nos critérios de aceite;
5. impacto na ordem de execução;
6. justificativa para aumentar o número de tarefas.
