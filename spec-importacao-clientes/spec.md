# Especificação — Importação de clientes e documento CPF/CNPJ

## 1. Status do documento

- Status: especificação aprovada e decomposta em `tasks.md`.
- Data: 2026-11-18.
- Próxima etapa: executar `TASK-001` — documento CPF/CNPJ e migration compatível.
- Escopo: cadastro principal de clientes, importação em massa, CPF, CNPJ numérico e CNPJ
  alfanumérico, execução local e publicação na Hostinger.

## 2. Objetivo

Permitir que um administrador importe clientes em massa por planilha na tela `/clientes`, com prévia,
validação, confirmação explícita, gravação transacional, idempotência por código e auditoria.

O mesmo trabalho deve atualizar o cadastro de clientes para aceitar um documento principal que pode
ser:

- CPF numérico com 11 posições;
- CNPJ numérico tradicional com 14 posições;
- CNPJ alfanumérico com 14 posições.

A solução deve funcionar sem diferenças funcionais entre o MySQL local e o MySQL usado pela
aplicação Node.js/Express na Hostinger.

## 3. Contexto atual

- A tela `/clientes` possui busca, filtros, paginação, criação, edição, ativação, desativação e
  exportação CSV.
- O cadastro principal não oferece importação em massa.
- O módulo de Comissões possui um importador legado que espera cinco colunas posicionais e não é
  compatível com a planilha atual.
- O backend já usa `xlsx`/SheetJS para ler planilhas.
- A importação de listas de preço já estabelece um padrão reutilizável de:
  - upload binário limitado a 10 MB;
  - cálculo de SHA-256;
  - prévia sem escrita;
  - confirmação vinculada ao hash da prévia;
  - persistência transacional e auditoria.
- O modelo `Customer` armazena `cnpj` como `CHAR(14)` e o backend atual remove qualquer caractere que
  não seja numérico.
- A interface atual apresenta e mascara o campo exclusivamente como CNPJ.
- O código do cliente possui restrição única e deve continuar sendo a identidade comercial usada
  para conciliar uma importação.
- A publicação na Hostinger executa as migrations pendentes durante o build quando
  `HOSTINGER_DEPLOY=true`.

## 4. Fonte inicial e formato esperado

A primeira fonte suportada é `excel-exemplo/clientes.xlsx`, aba `Clientes`, com as colunas:

| Cabeçalho da planilha | Campo lógico        | Obrigatório                                     |
| --------------------- | ------------------- | ----------------------------------------------- |
| `Cód`                 | `code`              | Sim                                             |
| `Razão Social`        | `legalName`         | Sim                                             |
| `CPF/CNPJ`            | `taxId`             | Sim para esta fonte; opcional no cadastro geral |
| `Cidade/Município`    | `city`              | Não                                             |
| `UF`                  | `state`             | Não                                             |
| `Classe`              | `customerClassId`   | Não                                             |
| `Segmento`            | `customerSegmentId` | Não                                             |

A planilha possui atualmente 1.633 linhas de dados. O parser não deve fixar esse total nem depender
da posição física das colunas.

## 5. Decisões de domínio

### 5.1 Um único campo de documento

O cliente terá um único campo lógico `taxId`, exibido como **CPF/CNPJ**.

Não serão criadas colunas separadas `cpf` e `cnpj`, porque o cadastro representa um documento fiscal
principal por cliente. Duas colunas permitiriam estados desnecessários e contraditórios, como CPF e
CNPJ preenchidos simultaneamente.

O tipo será inferido pelo valor normalizado:

- 11 caracteres, todos numéricos: `CPF`;
- 14 caracteres, sendo as primeiras 12 posições alfanuméricas e as duas últimas numéricas: `CNPJ`;
- vazio: documento não informado;
- qualquer outro formato: inválido.

O DTO pode expor `taxIdType: 'CPF' | 'CNPJ' | null` como valor derivado quando isso simplificar a
interface. Esse tipo não precisa ser persistido, pois seria redundante com o formato do documento.

### 5.2 Compatibilidade física da coluna

Na primeira entrega, o campo Prisma será renomeado logicamente para `taxId`, mas poderá continuar
mapeado para a coluna física `cnpj` por meio de `@map("cnpj")`.

A migration obrigatória altera somente o tipo físico de `CHAR(14)` para `VARCHAR(14)`. Essa decisão:

- permite armazenar CPF com 11 posições sem semântica de preenchimento fixo;
- permite letras em CNPJ;
- preserva os valores já existentes;
- reduz o risco de incompatibilidade durante a troca de versão na Hostinger;
- evita que a migration remova uma coluna ainda esperada por uma instância antiga.

Uma futura renomeação física para `tax_id` pode ser feita em outra publicação, após a nova versão
estar estabilizada. Ela não integra este escopo.

### 5.3 Unicidade do documento

`taxId` continuará com índice de busca, mas sem restrição única.

Documentos repetidos em códigos de cliente diferentes serão permitidos e apresentados como aviso na
prévia. O código comercial permanece a chave única do cliente.

### 5.4 Identidade da importação

O campo `code`, normalizado em maiúsculas, será a chave de conciliação:

- código inexistente: criar cliente;
- código existente: atualizar o cliente existente;
- importar novamente os mesmos dados: não criar duplicidade;
- código repetido dentro do arquivo: consolidar e usar a última ocorrência, registrando aviso.

## 6. Regras de CPF e CNPJ

### 6.1 Normalização

O normalizador compartilhado deve:

1. remover espaços externos;
2. remover apenas os separadores aceitos: ponto, barra, hífen e espaços internos;
3. converter letras ASCII para maiúsculas;
4. preservar números e letras;
5. rejeitar outros símbolos e caracteres Unicode visualmente semelhantes;
6. retornar `null` para entrada vazia.

É proibido continuar usando `replace(/\D/g, '')`, pois essa operação destrói as letras de um CNPJ
alfanumérico.

### 6.2 CPF

Um CPF válido deve:

- possuir 11 dígitos;
- não ser composto pela repetição do mesmo dígito;
- possuir os dois dígitos verificadores válidos.

Formato de apresentação: `000.000.000-00`.

### 6.3 CNPJ numérico

Um CNPJ numérico válido deve:

- possuir 14 dígitos;
- não ser composto pela repetição do mesmo dígito;
- possuir os dois dígitos verificadores válidos.

Formato de apresentação: `00.000.000/0000-00`.

### 6.4 CNPJ alfanumérico

Um CNPJ alfanumérico válido deve:

- possuir 14 posições;
- aceitar letras `A-Z` e números nas primeiras 12 posições;
- aceitar somente números nas duas últimas posições;
- validar os dígitos verificadores conforme a regra oficial baseada no valor ASCII menos 48 e
  módulo 11;
- coexistir com CNPJs exclusivamente numéricos.

O primeiro CNPJ alfanumérico divulgado oficialmente, `00.000.000/E08G-12`, deve integrar a suíte de
testes como exemplo válido.

Formato de apresentação: aplicar a máscara `AA.AAA.AAA/AAAA-00` sobre os 14 caracteres, sem remover
letras.

Referências normativas e técnicas:

- Receita Federal — CNPJ Alfanumérico:
  https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/acoes-e-programas/programas-e-atividades/cnpj-alfanumerico
- Instrução Normativa RFB nº 2.229/2024:
  https://normas.receita.fazenda.gov.br/sijut2consulta/link.action?idAto=141102
- Receita Federal — primeiro CNPJ alfanumérico:
  https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/julho/receita-federal-gera-o-primeiro-cnpj-em-formato-alfanumerico

### 6.5 Consistência entre entradas

Cadastro manual, edição, busca, importação e exportação devem usar o mesmo módulo compartilhado de
normalização, identificação, validação e formatação de documentos.

Não pode existir uma validação permissiva na importação e outra incompatível no formulário manual.

## 7. Escopo funcional

### 7.1 Incluído

- botão **Importar clientes** na tela `/clientes` para administradores;
- upload de `.xlsx` e `.xls`;
- leitura da primeira aba compatível ou da aba `Clientes` quando presente;
- cabeçalhos identificados por nome e aliases, independentemente da ordem;
- prévia completa antes de qualquer escrita;
- confirmação explícita do mesmo arquivo previamente analisado;
- criação e atualização idempotentes por código;
- mapeamento de classe e segmento;
- avisos de duplicidade e dados ausentes;
- transação única para a confirmação;
- auditoria da importação;
- resultado final com totais conciliáveis;
- suporte a CPF, CNPJ numérico e CNPJ alfanumérico;
- atualização de formulário, tabela, detalhes, busca e exportação;
- testes unitários, integração e E2E;
- execução local e implantação pela rotina existente da Hostinger;
- atualização da documentação funcional e técnica afetada.

### 7.2 Fora de escopo

- importar CSV nesta primeira entrega;
- criar dois documentos simultâneos para o mesmo cliente;
- consultar automaticamente Receita Federal ou serviços externos;
- validar situação cadastral do CPF ou CNPJ em fonte externa;
- tornar CPF/CNPJ único no banco;
- armazenar a planilha original no banco ou em disco;
- agendar importações;
- importar automaticamente durante build, migration, seed ou inicialização;
- permitir que usuário sem perfil de administrador confirme a importação;
- desfazer uma importação já confirmada por um botão de rollback;
- renomear fisicamente a coluna `cnpj` para `tax_id` nesta entrega;
- alterar o histórico fotografado de pedidos e cálculos já existentes.

## 8. Cabeçalhos e aliases

O parser deve normalizar cabeçalhos removendo espaços externos, acentos e diferenças de caixa.

Aliases iniciais:

| Campo       | Cabeçalhos aceitos                                     |
| ----------- | ------------------------------------------------------ |
| `code`      | `Cód`, `Cod`, `Código`, `Codigo`                       |
| `legalName` | `Razão Social`, `Razao Social`, `Cliente`, `Nome`      |
| `taxId`     | `CPF/CNPJ`, `CPF CNPJ`, `Documento`, `CNPJ`, `CPF`     |
| `city`      | `Cidade/Município`, `Cidade`, `Município`, `Municipio` |
| `state`     | `UF`, `Estado`                                         |
| classe      | `Classe`                                               |
| segmento    | `Segmento`                                             |

Regras:

- `code` e `legalName` são obrigatórios;
- dois cabeçalhos que resolvam para o mesmo campo geram erro estrutural;
- coluna desconhecida é ignorada e informada como aviso;
- linhas completamente vazias são ignoradas;
- número da linha original deve acompanhar todo diagnóstico;
- fórmulas devem ser lidas pelo valor calculado disponível; fórmulas sem valor utilizável geram erro;
- células numéricas usadas como código ou documento devem preservar zeros à esquerda conforme o
  texto exibido pela planilha;
- a ausência da aba `Clientes` permite usar a primeira aba não vazia, com aviso;
- múltiplas abas compatíveis não devem ser combinadas silenciosamente.

## 9. Mapeamento de classificações

O parser deve resolver classes e segmentos por aliases declarados em um único módulo. A associação
final deve ser feita com os IDs ativos carregados do banco, nunca com IDs fixos no código.

### 9.1 Classes

| Valor da planilha            | Código interno |
| ---------------------------- | -------------- |
| `REVENDA`                    | `RESELLER`     |
| `INDUSTRIA` ou `INDÚSTRIA`   | `IMPLEMENTER`  |
| `CONSUMIDOR FINAL`           | `END_CONSUMER` |
| `EXPORTACAO` ou `EXPORTAÇÃO` | `EXPORT`       |

`INDUSTRIA → IMPLEMENTER` é uma decisão de compatibilidade com o modelo comercial atual, no qual a
lista de componentes para esse público é associada à classe `IMPLEMENTER`.

### 9.2 Segmentos

| Valor da planilha                        | Código interno    |
| ---------------------------------------- | ----------------- |
| `AUTO-PECAS` ou `AUTOPEÇAS`              | `AUTO_PARTS`      |
| `AUTORIZADA`                             | `AUTHORIZED`      |
| `CONSUMIDOR FINAL`                       | `END_CONSUMER`    |
| `DISTRIBUIDOR`                           | `DISTRIBUTOR`     |
| `FROTISTA`                               | `FLEET_OWNER`     |
| `IMPLEMENTADOR`                          | `IMPLEMENTER`     |
| `POSTO DE SERVICO` ou `POSTO DE SERVIÇO` | `SERVICE_STATION` |
| `EXPORTACAO` ou `EXPORTAÇÃO`             | `EXPORT`          |

### 9.3 Ausências e divergências

- classe ou segmento vazio: importar como não classificado e emitir aviso;
- valor conhecido cujo cadastro esteja inativo: erro impeditivo;
- valor desconhecido: erro impeditivo;
- a prévia deve identificar a linha, o valor recebido e os valores aceitos;
- não criar automaticamente novas classificações durante a importação.

## 10. Estratégia de atualização

### 10.1 Cliente novo

Um código inexistente gera cliente ativo com os valores normalizados da planilha.

Campos que não existem na fonte, como vendedor, representante, observações internas e observações do
pedido, são gravados como `null` no cliente novo.

### 10.2 Cliente existente

Para código existente, a importação pode atualizar somente:

- razão social;
- CPF/CNPJ;
- cidade;
- UF;
- classe;
- segmento normalizado e o campo textual legado correspondente.

Deve preservar:

- vendedor;
- representante;
- observação interna;
- observação de pedido;
- situação ativa ou desativada;
- identificador e datas históricas de criação;
- vínculos com cálculos, pedidos e demais entidades.

Um valor vazio de classe ou segmento na planilha atualiza a classificação para `null`, pois a fonte
declara explicitamente a ausência. Campos que não estejam presentes no arquivo não devem ser
limpos.

### 10.3 Sem alteração

Quando todos os campos importáveis forem iguais aos valores persistidos após normalização, o cliente
será contado como `unchanged` e não deverá receber `updatedAt` artificialmente novo.

## 11. Duplicidades

### 11.1 Código repetido dentro do arquivo

- consolidar pelo código normalizado;
- usar a última linha como fonte efetiva;
- registrar todas as linhas envolvidas;
- mostrar aviso com a linha escolhida;
- contar um único cliente na prévia e na confirmação.

### 11.2 Documento repetido

- permitir documentos repetidos entre códigos diferentes;
- mostrar aviso;
- não unir clientes pelo documento;
- não atualizar um cliente usando apenas correspondência de CPF/CNPJ.

### 11.3 Mesmo arquivo

O hash do arquivo serve para vincular prévia e confirmação, não para bloquear permanentemente uma
reimportação. Como o fluxo é idempotente por código, reimportar o mesmo arquivo deve resultar em
registros `unchanged` quando o banco já contiver os mesmos dados.

## 12. Diagnósticos

Cada diagnóstico deve conter:

- severidade `ERROR` ou `WARNING`;
- código estável;
- mensagem em português;
- nome da aba quando aplicável;
- linha original quando aplicável;
- coluna/campo quando aplicável;
- valor recebido de forma limitada e segura.

Erros impedem a confirmação. Avisos não impedem.

Diagnósticos mínimos:

- arquivo vazio ou extensão inválida;
- arquivo acima do limite;
- workbook ilegível;
- aba ausente ou ambígua;
- cabeçalho obrigatório ausente;
- cabeçalho duplicado;
- linha sem código ou razão social;
- código com formato ou comprimento inválido;
- CPF/CNPJ inválido;
- UF inválida;
- classificação desconhecida ou inativa;
- código duplicado consolidado;
- documento duplicado;
- classificação vazia;
- coluna desconhecida ignorada.

O retorno deve ser limitado contra respostas excessivas. A prévia pode retornar todos os totais e,
por exemplo, os primeiros 200 diagnósticos, além de `diagnosticsTruncated` e `diagnosticCount`.

## 13. Fluxo da interface

### 13.1 Abertura

1. Administrador acessa `/clientes`.
2. O cabeçalho mostra **Importar clientes** próximo de **Exportar base**.
3. Usuários sem capacidade de gerenciamento não veem nem conseguem acionar a importação.
4. O botão abre modal acessível com seletor de `.xlsx` ou `.xls`.

### 13.2 Prévia

1. Usuário escolhe o arquivo.
2. A tela envia o arquivo ao endpoint de prévia.
3. Enquanto processa, controles incompatíveis ficam desabilitados.
4. A resposta apresenta:
   - nome e tamanho do arquivo;
   - total de linhas lidas;
   - total efetivo após consolidar códigos;
   - clientes a criar;
   - clientes a atualizar;
   - clientes sem alteração;
   - duplicidades de código;
   - duplicidades de documento;
   - clientes não classificados;
   - erros e avisos por linha;
   - amostra das alterações relevantes.
5. Selecionar outro arquivo invalida a prévia anterior.
6. Fechar ou cancelar não escreve no banco.

### 13.3 Confirmação

1. **Confirmar importação** só fica disponível sem erros impeditivos.
2. A interface pede uma confirmação final com os totais de criação e atualização.
3. O mesmo `File` e o hash retornado pela prévia são enviados ao endpoint de confirmação.
4. Clique duplo deve produzir uma única tentativa lógica na interface.
5. A resposta informa criados, atualizados, inalterados e avisos.
6. A tabela de clientes é recarregada e a página retorna ao primeiro resultado coerente.
7. A interface não afirma sucesso parcial: ou a transação inteira foi confirmada, ou nada foi
   alterado.

### 13.4 Acessibilidade e responsividade

- foco inicial e restauração de foco;
- contenção de foco no modal;
- fechamento por botão e `Esc` quando não houver confirmação em andamento;
- rótulos associados ao input;
- estados anunciados por `aria-live`;
- diagnósticos navegáveis por teclado;
- resumo legível em desktop e telas estreitas;
- nenhuma tabela deve exigir texto ilegível para caber na tela.

## 14. Contratos HTTP

### 14.1 Prévia

`POST /api/v1/customers/import/preview`

- permissão: administrador;
- `Content-Type: application/octet-stream`;
- header `X-File-Name` com nome codificado;
- corpo: bytes do arquivo;
- limite: 10 MB;
- não escreve dados de cliente nem auditoria de mutação.

Resposta `200 OK`, estrutura conceitual:

```json
{
  "data": {
    "preview": {
      "fileName": "clientes.xlsx",
      "fileSize": 123456,
      "fileHash": "sha256",
      "valid": true,
      "sourceRowCount": 1633,
      "effectiveRowCount": 1630,
      "createCount": 100,
      "updateCount": 1200,
      "unchangedCount": 330,
      "duplicateCodeCount": 3,
      "duplicateTaxIdCount": 3,
      "unclassifiedCount": 6,
      "errors": [],
      "warnings": [],
      "changes": []
    }
  }
}
```

Os números acima são ilustrativos, exceto `sourceRowCount`, que corresponde ao arquivo inicial
inspecionado. Os totais reais devem ser calculados contra o banco no momento da prévia.

### 14.2 Confirmação

`POST /api/v1/customers/import/confirm`

- permissão: administrador;
- mesmo formato de upload;
- header `X-Expected-File-Hash` obrigatório;
- reprocessa e revalida o arquivo;
- rejeita hash diferente com `409`;
- recalcula criação, atualização e ausência de alteração contra o estado atual do banco;
- confirma tudo em uma transação.

Resposta `201 Created`:

```json
{
  "data": {
    "imported": {
      "fileName": "clientes.xlsx",
      "fileHash": "sha256",
      "createdCount": 100,
      "updatedCount": 1200,
      "unchangedCount": 330,
      "warningCount": 12
    }
  }
}
```

### 14.3 Erros HTTP

- `400`: upload ou metadados inválidos;
- `401`: sessão ausente ou expirada;
- `403`: usuário sem permissão;
- `409`: arquivo diferente da prévia ou conflito concorrente;
- `413`: arquivo acima do limite;
- `422`: conteúdo da planilha inválido;
- `500`: falha inesperada sem exposição de detalhes internos.

## 15. Componentes de backend

A implementação deve separar:

1. `customer-tax-id` compartilhado:
   - normalização;
   - identificação do tipo;
   - validação de CPF;
   - validação de CNPJ numérico e alfanumérico;
   - formatação para apresentação quando apropriado.
2. parser puro da planilha:
   - seleção da aba;
   - resolução de cabeçalhos;
   - extração e normalização de linhas;
   - diagnósticos estruturais;
   - consolidação de códigos duplicados.
3. serviço de prévia:
   - resolução de classificações;
   - comparação com clientes existentes;
   - contagem de ações;
   - diagnóstico de documentos duplicados.
4. serviço de confirmação:
   - revalidação completa;
   - verificação do hash;
   - preparação do lote efetivo;
   - chamada transacional ao repositório.
5. repositório:
   - leitura agrupada por códigos e documentos;
   - criação e atualização em lotes;
   - preservação de campos fora da fonte;
   - auditoria.

O parser não deve acessar Prisma. O repositório não deve conhecer células, cabeçalhos ou regras de
formatação de Excel.

## 16. Persistência, transação e desempenho

### 16.1 Atomicidade

Todos os clientes criados, clientes atualizados e o registro de auditoria da importação devem ser
confirmados na mesma transação MySQL.

Qualquer falha deve desfazer toda a importação.

### 16.2 Eficiência

O backend deve evitar uma consulta por linha:

- buscar clientes existentes por códigos em lotes;
- carregar classificações uma vez;
- buscar documentos repetidos em lotes;
- separar `create`, `update` e `unchanged` antes da transação;
- executar gravações em lotes de tamanho limitado, recomendado inicialmente em 200 registros;
- não realizar 1.633 requisições HTTP individuais;
- não depender de processamento assíncrono ou fila para o volume inicial.

Se o Prisma não oferecer uma operação em lote adequada para atualizações heterogêneas, o repositório
pode usar SQL parametrizado com `INSERT ... ON DUPLICATE KEY UPDATE` em lotes dentro da transação,
desde que:

- continue preservando campos não importados;
- não concatene valores não confiáveis na consulta;
- mantenha compatibilidade com MySQL 8.4 local e o MySQL da Hostinger;
- tenha testes de integração contra MySQL.

### 16.3 Concorrência

A confirmação deve recalcular o plano efetivo dentro do fluxo de confirmação. Uma alteração ocorrida
depois da prévia não pode ser sobrescrita com base em estado obsoleto.

Conflitos de código concorrentes devem resultar em erro `409` e rollback completo, salvo quando a
operação puder ser reconciliada de forma determinística pelo upsert previsto.

## 17. Auditoria e privacidade

A confirmação deve criar auditoria `CUSTOMERS_IMPORTED` com:

- usuário;
- request ID;
- nome sanitizado do arquivo;
- hash SHA-256;
- linhas de origem e linhas efetivas;
- quantidade criada, atualizada e inalterada;
- quantidade de avisos por código;
- data e duração quando disponível.

Não armazenar na auditoria:

- bytes do arquivo;
- planilha completa;
- lista completa de CPF/CNPJ;
- linhas completas;
- conteúdo bruto de erro de biblioteca.

Logs devem usar documentos mascarados quando for indispensável identificar uma linha. O frontend não
deve registrar CPF/CNPJ no console.

## 18. Segurança

- prévia e confirmação exigem o mesmo nível de autorização do cadastro manual: administrador;
- autorização deve ser aplicada no backend;
- nome, extensão e tamanho do arquivo devem ser validados;
- o arquivo deve ser processado somente em memória;
- fórmulas e valores da planilha nunca devem ser executados como código;
- conteúdo importado deve ser exibido apenas por APIs seguras de texto, sem `innerHTML` não
  sanitizado;
- limites devem existir para quantidade de abas, linhas, colunas, tamanho de célula e diagnósticos;
- mensagens públicas não devem expor SQL, stack trace ou caminhos internos;
- nenhuma mudança deve ampliar o acesso do módulo de Comissões ao gerenciamento principal.

## 19. Alterações na interface e contratos existentes

Todas as ocorrências visíveis de `CNPJ` no cadastro de clientes devem ser avaliadas e, quando
representarem o documento do cliente, renomeadas para `CPF/CNPJ`:

- cabeçalho da tabela;
- formulário de criação e edição;
- modal de detalhes;
- exportação CSV;
- placeholder e mensagens de validação;
- busca;
- tipos compartilhados e serviço de API.

Durante uma transição curta, o backend pode aceitar `cnpj` como alias de entrada e expor o alias de
resposta se necessário para evitar incompatibilidade com JavaScript em cache. O valor canônico será
`taxId`, e ambos não poderão ser enviados com valores divergentes.

O campo textual legado `segment` continuará sendo atualizado a partir do segmento normalizado para
manter compatibilidade com Comissões.

## 20. Implantação local e Hostinger

### 20.1 Ambiente local

1. Aplicar a migration no MySQL local.
2. Gerar novamente o Prisma Client.
3. Executar testes de migration e integração.
4. Iniciar API e frontend localmente.
5. Gerar prévia com `excel-exemplo/clientes.xlsx`.
6. Conferir contagens e amostras.
7. Confirmar a importação.
8. Reimportar o mesmo arquivo e confirmar que não há novos clientes e que os registros iguais ficam
   `unchanged`.
9. Conferir tabela, busca, detalhes e exportação.

### 20.2 Hostinger

1. Criar backup do banco pelo mecanismo disponível no painel antes do deploy.
2. Publicar o código pela branch definida para produção.
3. Manter `HOSTINGER_DEPLOY=true` para aplicar a migration pendente.
4. Confirmar que aplicação e login continuam funcionais após o deploy.
5. Acessar `/clientes` como administrador.
6. Enviar a planilha e revisar a prévia no banco de produção.
7. Confirmar manualmente a importação.
8. Validar totais e consultar amostras sem expor documentos em evidências públicas.

A migration não deve importar dados. A função não deve depender de caminho local, volume persistente,
cron, worker ou variável específica da Hostinger.

### 20.3 Rollback operacional

- antes da confirmação, cancelar é suficiente porque a prévia não escreve;
- uma falha durante a confirmação produz rollback automático da transação;
- depois de uma confirmação bem-sucedida, recuperação integral depende do backup do banco;
- desativar a interface de importação em rollback de aplicação não deve remover clientes já
  importados;
- a migration de `CHAR(14)` para `VARCHAR(14)` não deve ser revertida automaticamente, pois o banco
  pode passar a conter CPF ou CNPJ alfanumérico incompatível com o tipo antigo.

## 21. Testes obrigatórios

### 21.1 Unitários — documento

- CPF válido com e sem máscara;
- CPF com dígito inválido;
- CPF com dígitos repetidos;
- CNPJ numérico válido com e sem máscara;
- CNPJ numérico inválido;
- CNPJ alfanumérico oficial válido;
- CNPJ alfanumérico com letra minúscula normalizada;
- CNPJ com letra nos dígitos verificadores rejeitado;
- símbolo não permitido rejeitado;
- entrada vazia normalizada para `null`;
- formatação correta de CPF, CNPJ numérico e CNPJ alfanumérico.

### 21.2 Unitários — parser

- arquivo inicial completo;
- colunas em ordem diferente;
- aliases e acentos;
- aba `Clientes` e fallback para primeira aba;
- cabeçalho ausente ou duplicado;
- linhas vazias;
- código e documento com zeros à esquerda;
- célula com fórmula sem valor disponível;
- código repetido com última linha vencedora;
- classificação vazia, conhecida, desconhecida e inativa;
- limite de células e diagnósticos.

### 21.3 Integração — API e banco

- administrador acessa prévia e confirmação;
- usuário não administrador recebe `403`;
- prévia não altera o banco;
- hash diferente recebe `409`;
- criação em lote;
- atualização preserva vendedor, representante, notas e estado ativo;
- linha igual permanece `unchanged` sem alterar `updatedAt`;
- classificação vazia grava `null`;
- documento repetido é permitido;
- reimportação é idempotente;
- erro no meio da gravação desfaz tudo;
- concorrência não cria código duplicado;
- auditoria não contém documentos brutos;
- migration preserva CNPJs existentes e aceita CPF e CNPJ alfanumérico.

### 21.4 E2E

- botão visível somente para administrador;
- cancelar seleção ou prévia não grava;
- resumo e diagnósticos aparecem corretamente;
- confirmação desabilitada diante de erro;
- clique duplo não duplica tentativa;
- sucesso recarrega a base e mostra totais corretos;
- CPF e CNPJ alfanumérico aparecem formatados;
- busca encontra documento com ou sem máscara;
- modal funciona por teclado e em viewport reduzido.

### 21.5 Quality gate

- `npm run format:check`;
- `npm run lint`;
- `npm run typecheck`;
- `npm run build:app`;
- `npm run test`;
- `npm run test:integration`;
- testes E2E relacionados a clientes;
- ensaio da migration em MySQL com dados existentes;
- `git diff --check`.

## 22. Critérios de aceite

1. Um administrador consegue selecionar `clientes.xlsx` na tela `/clientes`.
2. A prévia não altera o banco e apresenta totais de criação, atualização e ausência de alteração.
3. O parser reconhece as sete colunas atuais independentemente da ordem.
4. CPF, CNPJ numérico e CNPJ alfanumérico válidos são aceitos no formulário e na importação.
5. A interface não remove letras do CNPJ.
6. Os nove CPFs existentes na planilha inicial são reconhecidos como CPF.
7. Códigos repetidos são consolidados deterministicamente e aparecem como aviso.
8. Documentos repetidos são permitidos e aparecem como aviso.
9. As seis linhas atualmente sem classe e segmento podem ser importadas como não classificadas.
10. Classificações conhecidas são ligadas aos IDs normalizados corretos.
11. Classificação desconhecida ou inativa impede a confirmação.
12. Cliente existente é atualizado sem perder vendedor, representante, notas, situação ou vínculos.
13. Reimportar o mesmo arquivo não cria registros duplicados.
14. A confirmação aceita somente o mesmo arquivo analisado na prévia.
15. A confirmação é atômica: falha não produz importação parcial.
16. O resultado final informa quantidades conciliáveis e cria auditoria sem documentos pessoais
    brutos.
17. Usuário não administrador não consegue acessar as rotas nem confirmar importação.
18. A aplicação funciona localmente sem recursos externos adicionais.
19. O deploy da Hostinger aplica a migration sem importar dados automaticamente.
20. Após o deploy, a importação é iniciada e confirmada manualmente pela interface.

## 23. Arquivos e áreas provavelmente afetados

- `prisma/schema.prisma`;
- nova migration em `prisma/migrations/`;
- `src/shared/customers.ts`;
- novo módulo compartilhado de CPF/CNPJ;
- `src/server/modules/customers/customers.schemas.ts`;
- `src/server/modules/customers/customers.types.ts`;
- `src/server/modules/customers/customers.service.ts`;
- `src/server/modules/customers/customers.routes.ts`;
- `src/server/modules/customers/prisma-customers.repository.ts`;
- novo parser de planilha de clientes;
- `src/server/modules/pricing/upload.ts`, somente se a abstração compartilhada precisar ser
  generalizada sem quebrar listas e cálculos;
- `src/web/services/customers-api.ts`;
- `src/web/customers-page.ts`;
- `src/web/prototype-transform.ts`;
- estilos responsivos de clientes;
- testes unitários, integração e E2E de clientes;
- `README.md`, `CLAUDE.md` e `docs/telas/09-clientes.md`.

## 24. Restrições para o futuro `tasks.md`

O plano de tarefas deverá:

- organizar entregas verticais verificáveis, não uma tarefa por arquivo;
- manter migration, domínio de documento e compatibilidade como uma entrega coerente;
- separar parser/prévia da confirmação transacional quando isso reduzir risco;
- incluir interface e E2E junto do fluxo funcional correspondente;
- deixar validação local, ensaio MySQL e preparação da Hostinger como etapa final explícita;
- não marcar a implantação em produção como concluída sem backup, prévia e confirmação manual;
- registrar evidências e desvios na própria tarefa quando implementada.
