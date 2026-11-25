# Especificação — Importação completa de listas de preço

## 1. Status do documento

- Status: aprovado para implementação e homologação das três listas de revenda.
- Data da aprovação comercial: 2026-11-21.
- Próxima etapa: aplicar a política aprovada, validar as fontes corrigidas e repetir o quality gate.
- Escopo: importação versionada de listas de preço com produtos avulsos, informações técnicas,
  tributos e imagens embutidas, preservando os formatos já suportados.
- Este documento não autoriza implementação nem alteração de dados de produção.
- `Frotistas.ods` e `Implementador.ods` permanecem fora da importação desta entrega até o cliente
  fornecer fontes com faixas comerciais válidas.

## 2. Objetivo

Evoluir a administração de listas de preço para importar corretamente os catálogos comerciais
fornecidos pelo cliente, incluindo:

- código, descrição e referência do produto;
- informações técnicas;
- preço unitário da lista;
- alíquotas e valores monetários de tributos;
- imagens embutidas na planilha;
- público e faixa comercial definidos na lista de destino;
- origem, versão, linha e arquivo utilizados na importação.

A solução deve continuar aceitando os formatos de planilha já suportados e deve poder receber novas
famílias de listas sem depender de nomes de arquivo, nomes de aba ou posições absolutas codificadas
para um único exemplo.

O fluxo continuará usando prévia sem escrita, confirmação explícita do mesmo arquivo, criação de uma
versão imutável e ativação transacional.

## 3. Contexto atual

- A tela `/listas` administra listas `KIT_COMPONENT` e `STANDALONE_PRODUCT`.
- O usuário seleciona previamente a definição da lista de destino. Público e faixa pertencem a essa
  definição, não devem ser inferidos silenciosamente pelo nome do arquivo.
- O frontend aceita somente `.xls` e `.xlsx`.
- O backend rejeita extensões diferentes de `.xls` e `.xlsx` e limita a planilha a 10 MB.
- O parser atual de produto avulso exige, em uma única linha de cabeçalho:
  - código;
  - descrição;
  - referência;
  - valor ou preço;
  - IPI.
- PIS, Cofins e ICMS são opcionais no formato atual.
- O modelo `PriceListItem` guarda preço unitário e alíquotas de PIS, Cofins, IPI e ICMS, mas não
  guarda o valor monetário de origem de cada tributo.
- O serviço de pedidos calcula todos os tributos como percentual do preço unitário ou negociado.
- `Product` já possui uma imagem atual por meio de `MediaAsset`, porém a importação da lista não
  extrai imagens da planilha.
- Informações técnicas permanecem apenas dentro de `rawData`, sem campo de domínio, resposta de API
  ou apresentação própria.
- O arquivo original, seu hash e a versão imutável já são preservados no banco.

## 4. Fontes analisadas

A análise inicial considerou os arquivos presentes em `listas-exemplo/`:

| Arquivo               | Aba                        | Tamanho aproximado | Imagens embutidas |
| --------------------- | -------------------------- | -----------------: | ----------------- |
| `Frotistas.ods`       | `FROTISTA 2026`            |              70 KB | Não               |
| `Implementador.ods`   | `Geral Implementador 2026` |           13,57 MB | Sim               |
| `repo_ate49_pcs.ods`  | `ROSIÇÃO ATÉ 49 PÇS 2026`  |              64 KB | Não               |
| `repo_mais50_pcs.ods` | `REPOSIÇÃO + 50 PÇS 2026`  |              69 KB | Não               |
| `repo_mais100.ods`    | `REPOSIÇÃO +100 PÇS 2026`  |              67 KB | Não               |

Os arquivos analisados não representam todas as listas que serão recebidas. A implementação deve
tratar esta família como um perfil conhecido e deve rejeitar estruturas futuras desconhecidas com
diagnóstico claro, sem tentar adivinhar mapeamentos.

## 5. Características comuns das fontes

As cinco planilhas possuem:

- uma única aba de dados;
- 419 linhas no intervalo utilizado;
- 408 linhas com código de produto;
- 407 códigos únicos;
- o mesmo conjunto de códigos, descrições e referências;
- o mesmo valor monetário de IPI para o mesmo código, independentemente da lista;
- duas linhas separadoras sem código, nas linhas 68 e 145;
- três linhas finais de cálculo sem código de produto;
- uma alíquota global de IPI de 3,25%;
- uma alíquota global de ICMS de 12%;
- uma alíquota combinada de PIS/COFINS de 9,25%;
- preço unitário e valores monetários dos três grupos de tributos em cada linha.

As listas `Implementador` e `repo_mais100_pcs` também contêm colunas auxiliares à direita, utilizadas
para anotações ou comparações como `antes`, `agora` e `dif`. Essas colunas não integram o cadastro do
produto nem o preço oficial da versão.

## 6. Perfil de importação do catálogo comercial

### 6.1 Identificação do perfil

O novo perfil será identificado conceitualmente como `COMMERCIAL_CATALOG_V1`.

O parser deve reconhecer o perfil pelo conteúdo da planilha, nunca pelo nome do arquivo ou da aba.
Os sinais mínimos são:

- cabeçalhos contíguos equivalentes a `Código`, `Descrição`, `Referência` e
  `Informações Técnicas`;
- uma área superior com os rótulos `IPI`, `ICMS` e `PIS/COFINS`;
- uma área superior com suas alíquotas;
- um rótulo de `Preço Unitário`;
- quatro colunas numéricas após as informações técnicas, correspondentes a valor de IPI, valor de
  ICMS, valor de PIS/COFINS e preço unitário;
- coluna `Imagem` opcional antes de `Código`.

Se dois perfis forem compatíveis simultaneamente, a prévia deve retornar erro estrutural de perfil
ambíguo. Se nenhum perfil for compatível, deve retornar erro de formato não reconhecido.

### 6.2 Mapeamento lógico

| Conteúdo da fonte               | Campo lógico                              | Obrigatório          |
| ------------------------------- | ----------------------------------------- | -------------------- |
| `Imagem`                        | imagem de origem                          | Não                  |
| `Código`                        | `code`                                    | Sim                  |
| `Descrição`                     | `description`                             | Sim                  |
| `Referência`                    | `reference`                               | Sim para este perfil |
| `Informações Técnicas`          | `technicalInformation`                    | Não                  |
| valor de IPI                    | componente fiscal `IPI.unitAmount`        | Sim para este perfil |
| valor de ICMS                   | componente fiscal `ICMS.unitAmount`       | Sim para este perfil |
| valor de PIS/COFINS             | componente fiscal `PIS_COFINS.unitAmount` | Sim para este perfil |
| `Preço Unitário`                | `unitPrice`                               | Sim                  |
| alíquota superior de IPI        | componente fiscal `IPI.rate`              | Sim                  |
| alíquota superior de ICMS       | componente fiscal `ICMS.rate`             | Sim                  |
| alíquota superior de PIS/COFINS | componente fiscal `PIS_COFINS.rate`       | Sim                  |

### 6.3 Coluna de imagem opcional

Quando `Imagem` existir, ela desloca as demais colunas uma posição para a direita. O parser deve
resolver as colunas pelo bloco de cabeçalhos reconhecido, e não por uma constante global como coluna
`A`, `B` ou `H`.

A ausência da coluna `Imagem` é válida. A presença da coluna sem imagem em determinada linha também
é válida e gera, no máximo, aviso de cobertura.

### 6.4 Linhas consideradas produtos

Uma linha será candidata a produto quando possuir código não vazio na coluna mapeada.

- linha completamente vazia: ignorar;
- linha separadora sem código: ignorar e contabilizar como linha não efetiva;
- rodapé sem código: ignorar;
- linha com descrição ou valores, mas sem código: aviso ou erro conforme a presença de conteúdo que
  pareça representar produto;
- linha com código: validar todos os campos obrigatórios;
- colunas desconhecidas fora do bloco reconhecido: ignorar com aviso resumido;
- número da linha original deve acompanhar todos os diagnósticos.

### 6.5 Compatibilidade com formatos existentes

O perfil plano atual continuará suportado. A evolução não pode obrigar listas antigas a adotar o
novo cabeçalho nem interpretar colunas existentes com semântica diferente.

O parser deve possuir perfis explícitos, no mínimo:

- `FLAT_STANDALONE_V1`: formato atual com cabeçalhos na mesma linha;
- `FLAT_KIT_COMPONENT_V1`: formato atual de componentes com preços mínimo e normal;
- `COMMERCIAL_CATALOG_V1`: novo catálogo com cabeçalho em múltiplas linhas, tributos monetários e
  imagem opcional.

## 7. Formatos de arquivo

### 7.1 Extensões aceitas

A importação de listas passará a aceitar:

- `.xlsx`;
- `.xls`;
- `.ods`.

O frontend, o backend, as mensagens de erro e a documentação devem apresentar o mesmo conjunto.

### 7.2 Validação de conteúdo

A extensão e o `Content-Type` não são suficientes. O backend deve validar a assinatura e a estrutura
interna compatíveis com o formato declarado.

Para `.ods`, validar pelo menos:

- contêiner ZIP legível;
- `mimetype` compatível com OpenDocument Spreadsheet;
- `content.xml` presente e legível;
- referências internas de imagens restritas ao próprio arquivo;
- ausência de caminhos relativos que escapem do arquivo;
- limites de expansão e quantidade de entradas.

Arquivo protegido, corrompido, vazio ou incompatível deve falhar antes da análise de negócio.

### 7.3 Limites

O limite atual de 10 MB não comporta `Implementador.ods`, com 13.574.629 bytes. O limite de upload de
planilhas deverá ser configurável por ambiente, com valor inicial recomendado de 30 MB.

Além do tamanho compactado, aplicar limites independentes para:

- total descompactado do arquivo;
- quantidade de entradas do ZIP;
- quantidade de abas;
- quantidade de linhas e colunas processadas;
- quantidade de imagens;
- tamanho individual e total das imagens extraídas;
- quantidade total de pixels processados;
- tempo máximo de análise, quando a infraestrutura permitir.

O mesmo limite deve ser usado pelo middleware HTTP e pela validação de domínio. Não pode haver um
limite de 30 MB no serviço e outro de 10 MB na rota.

## 8. Modelo fiscal

### 8.1 Problema identificado

O sistema atual guarda alíquotas e calcula cada tributo sobre o preço unitário ou negociado. Esse
modelo não representa integralmente as fontes analisadas.

ICMS e PIS/COFINS conferem com o preço unitário das listas:

- `ICMS.unitAmount = unitPrice × 12%`;
- `PIS_COFINS.unitAmount = unitPrice × 9,25%`.

O IPI não confere com `unitPrice × 3,25%` em 407 das 408 linhas. Seu valor é igual para o mesmo
produto em todas as listas, mesmo quando o preço unitário varia. Portanto, não é permitido importar
apenas a alíquota de IPI e recalcular seu valor sobre o preço comercial.

### 8.2 Representação lógica obrigatória

Cada item de lista deve poder possuir zero ou mais componentes fiscais. O contrato lógico mínimo de
um componente é:

- `code`: identificador estável do tributo;
- `rate`: alíquota informada pela fonte, quando disponível;
- `sourceUnitAmount`: valor monetário unitário informado pela fonte, quando disponível;
- `calculationMode`: regra autoritativa de cálculo;
- `includedInPrice`: se o valor já está incluído no preço unitário;
- `sourceLabel`: rótulo original limitado para auditoria;
- `sourceColumn`: coluna original, quando aplicável.

Códigos inicialmente suportados:

- `PIS`;
- `COFINS`;
- `PIS_COFINS`;
- `ICMS`;
- `IPI`.

A estrutura deve ser extensível sem obrigar uma migration de coluna para cada novo componente fiscal.
Isso não significa aceitar códigos arbitrários enviados pela planilha: cada perfil mantém uma lista
fechada de códigos reconhecidos.

### 8.3 Modos de cálculo

Modos mínimos:

- `RATE_ON_UNIT_PRICE`: aplica a alíquota ao preço da lista ou ao preço negociado, conforme política
  comercial definida;
- `FIXED_SOURCE_UNIT_AMOUNT`: usa o valor monetário unitário importado;
- `RATE_ON_SOURCE_TAX_BASE`: aplica a alíquota a uma base fiscal própria importada, se fontes futuras
  fornecerem essa base;
- `INCLUDED_IN_PRICE`: mantém o componente informativo sem somá-lo novamente.

Não é permitido escolher o modo apenas comparando números e assumindo que uma coincidência define a
regra fiscal. A regra deve estar configurada no perfil ou na definição da lista e deve ser
fotografada na versão importada.

### 8.4 PIS/COFINS combinado

As fontes atuais informam somente `PIS/COFINS` combinado, com 9,25%. O sistema não pode fabricar uma
separação entre PIS e Cofins sem confirmação de negócio.

A política aprovada preserva `PIS_COFINS` como um único componente de 9,25%. O sistema não divide o
valor em PIS e Cofins.

### 8.5 Valores importados e valores calculados

A prévia deve reconciliar, com tolerância monetária configurada:

- valor de ICMS informado contra preço e alíquota;
- valor de PIS/COFINS informado contra preço e alíquota;
- valor de IPI informado contra a política fiscal configurada.

Uma diferença acima da tolerância deve identificar código, linha, imposto, valor recebido e valor
esperado. A severidade depende da política:

- modo percentual conhecido: erro impeditivo;
- valor fixo de origem: não comparar contra o preço comercial;
- política fiscal não configurada: erro impeditivo para confirmação/ativação.

Os valores originais devem ser preservados com precisão decimal. É proibido usar `Number` ou
`parseFloat` como autoridade monetária após a validação da entrada.

Para `COMMERCIAL_CATALOG_V1`, a política aprovada é:

- `IPI`: `FIXED_SOURCE_UNIT_AMOUNT`; o valor monetário unitário da planilha é autoritativo, a
  alíquota de 3,25% é preservada como evidência e não há reconciliação contra o preço comercial;
- `ICMS`: `RATE_ON_UNIT_PRICE` de 12%; o valor da fonte é reconciliado contra o preço da lista e o
  pedido recalcula sobre o preço negociado;
- `PIS_COFINS`: `RATE_ON_UNIT_PRICE` combinado de 9,25%; o valor da fonte é reconciliado contra o
  preço da lista e o pedido recalcula sobre o preço negociado;
- os três componentes são acrescidos ao preço, pois não estão incluídos no preço unitário;
- os três componentes vêm selecionados por padrão no pedido;
- cada componente é arredondado por unidade para duas casas decimais, com `ROUND_HALF_UP`;
- alíquotas e valores comerciais autoritativos usam duas casas decimais; telas e documentos exibem
  duas casas, embora o schema possa manter capacidade técnica maior para compatibilidade;
- a tolerância da reconciliação de ICMS e `PIS_COFINS` é de R$ 0,01 depois do arredondamento por
  componente e por unidade.

### 8.6 Pedido e preço negociado

O serviço de pedidos deve consumir a política fiscal fotografada na versão da lista, e não uma regra
global que possa mudar retroativamente.

Para cada componente selecionado, a cotação deve fotografar:

- código;
- modo de cálculo;
- alíquota;
- base utilizada;
- valor unitário;
- indicador de seleção;
- indicador de inclusão no preço.

Pedido, aprovação de preço, e-mail e exportações devem apresentar os mesmos valores calculados pelo
backend.

Alterar uma regra fiscal futura não pode modificar pedidos ou aprovações já persistidos.

Quando houver preço negociado, ICMS e `PIS_COFINS` são recalculados sobre ele. O IPI permanece com o
valor unitário importado. Para quantidade maior que um, o total de cada componente é o valor
unitário aprovado multiplicado pela quantidade.

## 9. Decisões fiscais aprovadas

O responsável do projeto aprovou em 2026-11-21, por registro nesta conversa:

1. os 9,25% permanecem como `PIS_COFINS` combinado;
2. o valor monetário unitário de IPI da planilha é autoritativo e sua alíquota é apenas evidência;
3. o IPI permanece fixo quando o preço é negociado;
4. ICMS e `PIS_COFINS` são recalculados sobre o preço negociado;
5. ICMS, `PIS_COFINS` e IPI são acrescidos ao preço unitário;
6. os três componentes vêm selecionados por padrão;
7. valores e alíquotas comerciais usam duas casas, com arredondamento por componente/unidade,
   `ROUND_HALF_UP`, tolerância de R$ 0,01 e apresentação com duas casas.

## 10. Informações técnicas

`Informações Técnicas` deve deixar de existir somente dentro de `rawData`.

Requisitos:

- persistir no item da versão, preservando o texto correspondente àquela importação;
- expor no DTO de estrutura da versão;
- disponibilizar no catálogo de produtos avulsos;
- sincronizar a informação atual do `Product` quando a política de atualização permitir;
- preservar quebras de conteúdo como espaços simples e limitar tamanho;
- tratar valor vazio como aviso, não como erro impeditivo;
- não apagar uma informação atual do produto por causa de uma fonte que não possua a coluna;
- quando a coluna existir explicitamente e a célula estiver vazia, a política de sincronização deve
  ser declarada na prévia e não pode ser silenciosa.

Para histórico confiável, `PriceListItem.technicalInformation` é obrigatório mesmo que também exista
um valor atual em `Product`.

## 11. Imagens embutidas

### 11.1 Cobertura observada

`Implementador.ods` contém:

- 373 arquivos em `Pictures/`;
- 198 arquivos PNG;
- 175 arquivos EMF;
- referências de imagem em 311 linhas de produto;
- reutilização da mesma mídia em mais de uma linha;
- produtos sem imagem.

Os pares PNG/EMF podem representar alternativas de renderização do mesmo desenho. A importação deve
preferir uma representação raster compatível, sem criar duas fotos para o mesmo produto.

### 11.2 Extração

No perfil ODS, o extrator deve:

1. localizar o objeto gráfico ancorado à célula/linha do produto;
2. resolver apenas caminhos internos seguros;
3. correlacionar a imagem com o código da mesma linha;
4. preferir PNG quando houver PNG e EMF equivalentes;
5. converter somente quando não existir alternativa raster compatível e houver conversor seguro
   definido para o ambiente;
6. rejeitar imagem corrompida ou acima dos limites sem afetar produtos não relacionados;
7. calcular hash do conteúdo;
8. deduplicar conteúdo repetido;
9. passar a imagem escolhida pelo processador de mídia existente;
10. produzir variantes de exibição e miniatura no formato padrão do sistema.

EMF não deve ser enviado diretamente ao navegador nem persistido como variante de exibição. Se um
produto possuir apenas EMF e não houver conversão suportada, a prévia deve registrar aviso de imagem
incompatível e manter o item sem nova imagem.

### 11.3 Associação e histórico

A imagem extraída deve ser associada ao `PriceListItem` da versão para preservar a evidência da
fonte. O `Product.currentImage` continuará sendo a foto atual do catálogo.

Política padrão de sincronização:

- produto sem foto atual + imagem válida na lista: definir como foto atual;
- foto atual com o mesmo hash: reutilizar o ativo existente;
- foto atual diferente e originada de importação anterior: apresentar substituição na prévia;
- foto atual diferente e definida manualmente: manter a foto manual por padrão e registrar conflito;
- substituição de foto manual: somente com escolha explícita e permissão de gerenciamento;
- item sem imagem na nova lista: não remover a foto atual.

A confirmação deve fotografar a política escolhida. A reativação de uma versão antiga da lista não
deve trocar automaticamente a foto atual do produto.

### 11.4 Origem da mídia

O domínio de mídia deve permitir distinguir, diretamente ou por vínculo auditável:

- upload manual;
- imagem importada de lista;
- versão da lista e item que originaram a imagem.

## 12. Qualidade dos dados observados

### 12.1 Código duplicado

O código `702182` aparece nas linhas 246 e 247 de todas as listas. As linhas possuem a mesma
descrição, referência e preço, mas as informações técnicas divergem entre `1/8 MPT` e `1/8 NPT`.

Essa duplicidade é erro impeditivo. O importador não deve:

- escolher a primeira linha;
- escolher a última linha;
- somar valores;
- criar sufixo artificial;
- sobrescrever silenciosamente.

O cliente deve corrigir o código ou declarar qual linha é válida.

Para as três fontes de revenda, foi aprovada a primeira ocorrência: a linha 246, com informação
técnica `1/8 MPT`, permanece; a linha 247, `1/8 NPT`, é removida somente das cópias corrigidas. Os
originais são preservados. Essa decisão não cria uma regra genérica de “primeiro vence”: qualquer
outra duplicidade continua impeditiva.

### 12.2 Preço zero

O código `705480`, linha 251, possui preço unitário zero.

O item deve ser preservado na versão, mas não pode ficar disponível para venda por R$ 0,00. A
prévia deve emitir aviso destacado e o catálogo/pedido deve tratá-lo como indisponível até que uma
versão ativa forneça preço positivo ou exista regra comercial explícita que autorize zero.

Preço zero não pode ser convertido em ausência de produto nem em preço nulo.

### 12.3 Informação técnica ausente

O código `300021`, linha 210, não possui informação técnica. A importação é permitida com aviso.

### 12.4 Linhas estruturais

- linhas 68 e 145: separadores sem produto;
- três últimas linhas: rodapé de cálculos sem código;
- colunas auxiliares à direita: não importáveis.

Esses elementos não devem gerar códigos inválidos nem produtos vazios.

## 13. Definição da lista, público e faixa

A definição de lista selecionada na tela continua sendo a autoridade para:

- tipo da lista;
- público/segmento;
- quantidade mínima;
- quantidade máxima;
- situação ativa da definição.

O importador não deve inferir esses campos pelo nome do arquivo. A prévia deve mostrar claramente a
lista de destino e sua faixa antes da confirmação.

As definições aprovadas, sem inferência pelo nome do arquivo, são:

- `repo_ate49_pcs.ods` → `RESELLER_PRODUCTS_0_49`, faixa de 0 a 49;
- `repo_mais50_pcs.ods` → `RESELLER_PRODUCTS_50_99`, faixa de 50 a 99;
- `repo_mais100.ods` → `RESELLER_PRODUCTS_100_PLUS`, faixa aberta a partir de 100;
- as três listas atendem os segmentos de revenda `AUTO_PARTS`, `SERVICE_STATION`, `DISTRIBUTOR` e
  `AUTHORIZED`;
- `Frotistas.ods` e `Implementador.ods` não serão importados nesta entrega porque as fontes ainda não
  possuem faixas comerciais aprovadas.

Sobreposição de faixas ou público incompatível deve ser detectada na administração da definição da
lista, independentemente da importação do arquivo.

## 14. Modelo de dados lógico

### 14.1 Item da versão

O item de lista deve preservar no mínimo:

- versão da lista;
- código;
- descrição;
- referência;
- informação técnica;
- preço unitário;
- situação comercial derivada, incluindo indisponibilidade por preço zero;
- linha de origem;
- dados brutos limitados;
- imagem da versão, quando houver;
- componentes fiscais da versão.

### 14.2 Componentes fiscais

Recomenda-se uma entidade filha normalizada de `PriceListItem`, conceitualmente
`PriceListItemTaxComponent`, em vez de novas colunas fixas para cada imposto.

Campos conceituais:

- identificador;
- item da lista;
- código fiscal;
- alíquota opcional;
- valor unitário informado opcional;
- base fiscal opcional;
- modo de cálculo;
- incluído no preço;
- rótulo e posição de origem;
- ordem de apresentação.

Constraint mínima: um código fiscal por item e versão, salvo decisão explícita para múltiplas
incidências do mesmo código.

### 14.3 Snapshot no pedido

O snapshot fiscal de pedido e de aprovação de preço deve aceitar os componentes realmente aplicados,
sem depender exclusivamente das colunas fixas atuais de PIS, Cofins, ICMS e IPI.

A migration deve preservar pedidos existentes. Colunas legadas podem continuar temporariamente para
leitura e compatibilidade, mas uma única representação deve ser definida como autoridade para novos
pedidos.

### 14.4 Produto atual

`Product` pode receber:

- `technicalInformation` atual;
- a imagem atual já existente;
- metadados de última origem, se necessários para resolver conflito.

Preço e impostos continuam pertencendo à versão da lista, nunca ao `Product` genérico.

## 15. Prévia da importação

A prévia deve continuar sem escrita no banco e retornar, no mínimo:

- arquivo, tamanho, hash e formato detectado;
- aba selecionada;
- perfil de importação detectado;
- lista de destino, tipo, público e faixa;
- total de linhas lidas;
- total de linhas efetivas;
- total de itens;
- total de códigos únicos;
- quantidade de duplicidades;
- quantidade de preços zero;
- quantidade sem informações técnicas;
- colunas reconhecidas e ignoradas;
- política fiscal aplicável;
- alíquotas globais encontradas;
- reconciliação de valores de tributos;
- quantidade de imagens referenciadas;
- imagens válidas, incompatíveis, ausentes e duplicadas por hash;
- produtos que receberiam foto pela primeira vez;
- conflitos com fotos atuais;
- erros e avisos por linha;
- indicador de truncamento dos diagnósticos.

Selecionar outro arquivo, outra lista de destino ou outra política de conflito de imagem invalida a
prévia anterior.

## 16. Confirmação

A confirmação deve:

1. exigir `matrix.manage`;
2. receber o mesmo arquivo analisado;
3. validar o hash retornado na prévia;
4. repetir todas as validações estruturais e de negócio;
5. rejeitar política fiscal não resolvida;
6. rejeitar qualquer erro impeditivo;
7. preparar imagens e hashes com limites antes de manter transação longa;
8. criar uma única versão sequencial;
9. criar itens, componentes fiscais e vínculos de imagens;
10. sincronizar produtos atuais conforme a política apresentada;
11. ativar a nova versão somente após todas as gravações obrigatórias;
12. registrar auditoria;
13. realizar rollback integral se qualquer escrita falhar.

Não pode existir sucesso parcial em que a versão seja ativada sem tributos ou em que produtos sejam
atualizados sem a versão correspondente.

## 17. Contratos HTTP

As rotas atuais podem ser mantidas:

- `POST /api/v1/price-lists/:id/import/preview`;
- `POST /api/v1/price-lists/:id/import/confirm`.

O contrato de upload binário e hash pode continuar, acrescentando metadados limitados para políticas
que dependam de escolha explícita, como conflito de imagem.

A resposta da prévia será expandida sem remover os campos já consumidos pelo frontend:

```json
{
  "data": {
    "preview": {
      "fileName": "Implementador.ods",
      "fileSize": 13574629,
      "fileHash": "sha256",
      "format": "ODS",
      "sheetName": "Geral Implementador 2026",
      "profile": "COMMERCIAL_CATALOG_V1",
      "valid": false,
      "sourceRowCount": 419,
      "effectiveRowCount": 408,
      "itemCount": 408,
      "uniqueCodeCount": 407,
      "zeroPriceCount": 1,
      "taxSummary": [],
      "imageSummary": {},
      "errors": [],
      "warnings": [],
      "diagnosticCount": 0,
      "diagnosticsTruncated": false
    }
  }
}
```

Os valores ilustram o arquivo inicial e não devem ser usados como constantes no código.

## 18. Interface da tela de listas

### 18.1 Seleção

- aceitar `.xls`, `.xlsx` e `.ods`;
- mostrar limite configurado;
- manter a importação dentro do card da lista de destino;
- informar tipo, público e faixa antes da seleção;
- não sugerir que o nome do arquivo escolhe a lista.

### 18.2 Resultado da prévia

Organizar a prévia em seções:

- arquivo e perfil;
- produtos;
- preços;
- tributos;
- imagens;
- problemas impeditivos;
- avisos.

O usuário deve conseguir localizar cada problema por aba, linha e campo. Resumos não substituem a
lista de diagnósticos.

### 18.3 Confirmação

O botão de confirmação fica desabilitado quando houver:

- código duplicado;
- campo obrigatório inválido;
- valor monetário inválido;
- divergência fiscal impeditiva;
- política fiscal pendente;
- formato ou perfil ambíguo;
- conflito de imagem que exija escolha ainda não realizada.

Avisos de imagem ausente, informação técnica ausente e preço zero não precisam bloquear a criação da
versão, desde que preço zero resulte em item indisponível para venda.

## 19. Diagnósticos mínimos

Erros e avisos devem usar códigos estáveis. Conjunto inicial:

- `INVALID_SPREADSHEET_EXTENSION`;
- `SPREADSHEET_TOO_LARGE`;
- `INVALID_SPREADSHEET_SIGNATURE`;
- `ODS_ARCHIVE_LIMIT_EXCEEDED`;
- `INVALID_SPREADSHEET`;
- `EMPTY_WORKBOOK`;
- `IMPORT_PROFILE_NOT_FOUND`;
- `IMPORT_PROFILE_AMBIGUOUS`;
- `REQUIRED_HEADER_NOT_FOUND`;
- `DUPLICATE_HEADER_MAPPING`;
- `INVALID_PRODUCT_CODE`;
- `DUPLICATE_PRODUCT_CODE`;
- `INVALID_PRICE`;
- `ZERO_PRICE_ITEM`;
- `TECHNICAL_INFORMATION_MISSING`;
- `UNKNOWN_COLUMN_IGNORED`;
- `TAX_RATE_MISSING`;
- `INVALID_TAX_RATE`;
- `INVALID_TAX_AMOUNT`;
- `TAX_AMOUNT_MISMATCH`;
- `TAX_POLICY_UNRESOLVED`;
- `IMAGE_REFERENCE_INVALID`;
- `IMAGE_FORMAT_NOT_ALLOWED`;
- `IMAGE_LIMIT_EXCEEDED`;
- `IMAGE_CURRENT_CONFLICT`;
- `IMAGE_MISSING`;
- `PRICE_LIST_FILE_ALREADY_IMPORTED`;
- `PRICE_LIST_PREVIEW_HASH_MISMATCH`.

Respostas devem limitar a quantidade de diagnósticos detalhados, mas preservar totais e informar
`diagnosticsTruncated`.

## 20. Segurança

- Não confiar em valores fiscais calculados pelo navegador.
- Revalidar todo o arquivo na confirmação.
- Não executar macros, fórmulas externas, objetos OLE ou conteúdo incorporado ativo.
- Não buscar imagens, vínculos ou fórmulas em URLs externas.
- Impedir Zip Slip e expansão excessiva do ODS.
- Validar formato real de cada imagem antes do `sharp`.
- Aplicar limites de bytes, pixels e dimensões.
- Escapar textos da planilha na interface.
- Não registrar arquivo integral, imagem, preços completos ou dados brutos em logs comuns.
- Usar aritmética decimal nas regras monetárias.
- Aplicar autorização `matrix.manage` no backend.
- Preservar proteção de origem/CSRF dos endpoints mutáveis.
- Não permitir que a extração escreva arquivos em caminhos fornecidos pelo documento.

## 21. Auditoria e observabilidade

A auditoria `PRICE_LIST_VERSION_IMPORTED` deve incluir, de forma resumida:

- lista e versão;
- hash e formato do arquivo;
- perfil detectado;
- quantidade de itens e códigos únicos;
- quantidade de itens indisponíveis por preço zero;
- códigos fiscais importados;
- política fiscal fotografada;
- quantidade de imagens criadas, reutilizadas e conflitantes;
- política de conflito aplicada;
- ator e `requestId`.

Logs estruturados devem registrar tempos e contagens por etapa:

- leitura do arquivo;
- detecção do perfil;
- parsing de itens;
- reconciliação fiscal;
- extração e processamento de imagens;
- persistência.

Não registrar bytes de imagens, planilha integral ou todos os valores comerciais.

## 22. Desempenho e transação

- Parsing e validação devem operar com limites explícitos.
- Imagens repetidas devem ser processadas uma vez por hash.
- A prévia não persiste mídia temporária no banco.
- Operações pesadas de decodificação podem ocorrer antes da transação, desde que a confirmação
  continue vinculada ao mesmo hash e os dados persistidos sejam derivados do mesmo buffer validado.
- A transação deve abranger a versão, itens, componentes fiscais, vínculos finais, ativação e
  auditoria.
- O sistema não deve manter uma transação de banco aberta durante conversão de centenas de imagens
  quando a conversão puder ser concluída e validada previamente.
- Falha de qualquer escrita obrigatória deve preservar a versão ativa anterior.

## 23. Compatibilidade e migration

- Preservar todas as versões e itens existentes.
- Não recalcular pedidos, aprovações ou cálculos históricos.
- Manter leitura de itens antigos que só possuam colunas fiscais legadas.
- Definir migração ou adaptação de leitura para transformar campos antigos em componentes lógicos.
- Evitar apagar colunas legadas na mesma publicação que introduzir a nova representação.
- Se houver escrita dupla temporária, documentar qual representação é autoritativa e testar
  divergências.
- Rollback de aplicação deve ser considerado antes de tornar novos campos obrigatórios.
- A importação antiga deve continuar funcionando depois da migration.

## 24. Estratégia de testes

### 24.1 Fixtures

Não versionar os arquivos comerciais originais se houver restrição de confidencialidade. Criar
fixtures sanitizadas que preservem:

- estrutura de múltiplas linhas;
- formato `.ods`;
- versão com e sem coluna de imagem;
- PNG e EMF referenciados;
- imagem reutilizada em várias linhas;
- tributos globais e valores por item;
- separadores e rodapé;
- colunas auxiliares;
- código duplicado;
- preço zero;
- informação técnica vazia.

### 24.2 Testes unitários do parser

- detectar cada perfil conhecido;
- não depender do nome do arquivo ou da aba;
- mapear formato com e sem imagem;
- preservar código como texto;
- ler preço e valores com separador brasileiro;
- ler percentuais armazenados como número formatado ou texto;
- ignorar separadores e rodapés;
- ignorar colunas auxiliares com aviso;
- rejeitar perfil ambíguo;
- rejeitar código duplicado;
- preservar preço zero e emitir aviso;
- preservar informação técnica;
- reconciliar ICMS e PIS/COFINS;
- não recalcular IPI sobre preço comercial quando a política for valor fixo;
- limitar diagnósticos.

### 24.3 Testes de ODS e imagens

- validar assinatura e estrutura;
- rejeitar ZIP corrompido;
- rejeitar Zip Slip;
- rejeitar arquivo expandido acima do limite;
- mapear imagem à linha correta;
- preferir PNG ao EMF equivalente;
- avisar EMF sem alternativa compatível;
- deduplicar por hash;
- não remover imagem atual quando a linha não possuir imagem;
- manter imagem manual em conflito pela política padrão;
- criar vínculo histórico no item;
- limitar bytes, pixels e quantidade.

### 24.4 Testes fiscais

- percentual sobre preço da lista;
- percentual sobre preço negociado, quando configurado;
- valor unitário fixo;
- valor incluído no preço;
- componente combinado PIS/COFINS;
- seleção e desseleção por imposto;
- arredondamento decimal;
- divergência acima e abaixo da tolerância;
- snapshot imutável no pedido;
- alteração futura da política não altera pedido existente;
- aprovação, pedido, e-mail e exportação usam o mesmo detalhamento.

### 24.5 Testes de repositório e integração

- migration preserva dados atuais;
- prévia não escreve;
- confirmação revalida hash;
- importação cria versão, itens, tributos e imagens;
- falha intermediária reverte tudo;
- versão anterior permanece ativa em erro;
- arquivo duplicado é rejeitado;
- produto novo recebe informação e imagem;
- produto existente respeita política de conflito;
- preço zero fica indisponível no catálogo e pedido;
- permissões de consulta e gerenciamento;
- limites HTTP e de domínio são coerentes.

### 24.6 Testes E2E

- selecionar `.ods` válido;
- visualizar perfil e resumo;
- visualizar duplicidade impeditiva;
- visualizar preço zero e informação técnica ausente;
- visualizar resumo de tributos;
- visualizar resumo de imagens;
- confirmação desabilitada com política fiscal pendente;
- confirmar uma fixture válida;
- consultar estrutura importada;
- consultar produto com informação técnica e imagem;
- montar pedido e conferir tributos;
- layout responsivo e navegação por teclado.

### 24.7 Regressão com fontes aprovadas

Depois que o cliente corrigir a duplicidade e confirmar as regras fiscais, registrar resultados de
referência para pelo menos:

- um produto com imagem;
- um produto sem imagem;
- um produto compartilhado entre todas as listas;
- um item com preço alto;
- um item com preço baixo;
- um item com informação técnica ausente;
- totais de impostos em um pedido de quantidade 1 e quantidade maior;
- preço negociado, conforme a política aprovada.

## 25. Critérios de aceite

1. O sistema aceita `.xls`, `.xlsx` e `.ods` válidos na tela e na API.
2. O arquivo `Implementador.ods` cabe no limite configurado sem remover proteções de expansão.
3. O parser detecta o novo perfil sem usar nome de arquivo ou aba.
4. O formato antigo continua importando sem regressão.
5. Código, descrição, referência, informação técnica e preço são fotografados na versão.
6. Separadores, rodapés e colunas auxiliares não criam produtos.
7. O código duplicado é apresentado por linha e impede confirmação.
8. Preço zero é preservado, sinalizado e não fica disponível para venda.
9. A versão preserva alíquota e valor monetário de origem dos tributos.
10. O IPI não é recalculado sobre o preço comercial sem política fiscal aprovada.
11. PIS/COFINS combinado não é separado por suposição.
12. A confirmação fica bloqueada quando a política fiscal necessária estiver pendente.
13. Imagens PNG embutidas são associadas ao código correto.
14. EMF não é entregue diretamente como imagem do catálogo.
15. Imagens repetidas são deduplicadas.
16. Uma imagem manual existente não é substituída silenciosamente.
17. Item e versão preservam a imagem de origem quando importada.
18. Pedido e aprovação fotografam os componentes fiscais efetivamente usados.
19. E-mail e exportações conferem com a cotação persistida.
20. Prévia não escreve dados e confirmação realiza alteração atômica.
21. Erro de imagem, item, tributo ou persistência não ativa uma versão parcial.
22. Auditoria registra formato, perfil, itens, política fiscal e resumo de imagens.
23. Testes unitários, de migration, integração e E2E cobrem os fluxos críticos.
24. Nenhum pedido ou versão histórica existente é alterado retroativamente.

## 26. Fora de escopo

- corrigir automaticamente os arquivos comerciais do cliente;
- escolher qual linha duplicada é correta;
- inventar base fiscal do IPI;
- separar PIS e Cofins sem confirmação;
- obter imagens em sites ou serviços externos;
- executar OCR sobre imagens;
- importar macros, objetos OLE ou links externos;
- aceitar qualquer planilha desconhecida por heurística permissiva;
- criar listas ou públicos automaticamente pelo nome do arquivo;
- recalcular pedidos e aprovações históricos;
- importar listas automaticamente durante deploy, migration, seed ou inicialização;
- agendar importações recorrentes;
- excluir fisicamente versões antigas;
- criar `tasks.md` nesta etapa.

## 27. Áreas prováveis de alteração

### Banco e contratos

- `prisma/schema.prisma`;
- nova migration em `prisma/migrations/`;
- `src/shared/pricing.ts`;
- `src/shared/orders.ts`;
- `src/shared/order-price-approvals.ts`;
- contratos de mídia, se a origem da imagem precisar ser exposta.

### Parser e upload

- `src/server/modules/pricing/upload.ts`;
- `src/server/modules/pricing/spreadsheet-parser.ts`;
- novo extrator específico de ODS/imagens;
- configuração de ambiente para limites;
- `src/server/modules/price-lists/price-lists.routes.ts`.

### Listas e catálogo

- `src/server/modules/price-lists/price-lists.service.ts`;
- `src/server/modules/price-lists/price-lists.types.ts`;
- `src/server/modules/price-lists/prisma-price-lists.repository.ts`;
- `src/server/modules/price-lists/standalone-products.service.ts`;
- `src/server/modules/catalog/catalog.service.ts`;
- módulo de mídia para vínculo e origem de importação.

### Pedidos e aprovações

- serviço de cotação e criação de pedidos;
- persistência de itens e componentes fiscais;
- snapshots de aprovação de preço;
- renderização de e-mail;
- exportações e detalhamento do pedido.

### Frontend

- `src/web/price-lists-page.ts`;
- `src/web/services/price-lists-api.ts`;
- apresentação de informação técnica no catálogo quando aplicável;
- apresentação fiscal do pedido;
- estados responsivos e acessíveis da prévia.

### Testes e documentação

- testes unitários do parser;
- fixtures sanitizadas `.ods`;
- testes de migration e repositório;
- testes de integração de listas, mídia e pedidos;
- testes E2E de listas, produtos e pedidos;
- `docs/telas/06-atualizacao-matriz.md`;
- `docs/telas/08-pedidos.md`;
- `docs/telas/10-produtos.md`;
- documentação de deploy e limites de upload.

## 28. Direção para o futuro `tasks.md`

O plano deverá ser decomposto somente depois da validação desta especificação e das decisões fiscais.
Ordem recomendada:

1. fechar regras fiscais e políticas de preço negociado;
2. definir contratos de item, componente fiscal e imagem histórica;
3. criar migration compatível e testes estruturais;
4. tornar limites configuráveis e aceitar `.ods` com validação segura;
5. implementar detecção de perfis e o novo parser sem imagens;
6. implementar reconciliação fiscal e prévia expandida;
7. implementar extração, normalização e deduplicação de imagens;
8. implementar persistência transacional da versão completa;
9. adaptar catálogo, cotação, pedido e aprovação ao novo modelo fiscal;
10. adaptar interface de listas e diagnósticos;
11. adaptar e-mail, exportações e documentação;
12. executar regressão, E2E e quality gate com fixtures sanitizadas e referências aprovadas.

Cada tarefa deverá conter:

- objetivo observável;
- dependências;
- arquivos prováveis;
- migration e contratos afetados;
- testes obrigatórios;
- critérios objetivos de conclusão;
- comandos de verificação;
- decisões pendentes que impedem iniciar a tarefa.

## 29. Situação da aprovação

### Decisões encerradas em 2026-11-21

- política fiscal, precisão, arredondamento, tolerância e seleção padrão;
- linha válida do código `702182` nas fontes de revenda;
- faixas e públicos das três listas de revenda;
- adiamento explícito das fontes de Frotistas e Implementador.

### Pendências operacionais

- gerar e validar as três cópias corrigidas;
- registrar e aprovar os resultados fiscais de referência;
- repetir o quality gate no commit candidato;
- executar backup, deploy e importação somente pela `TASK-011`.

### Não bloqueantes para gerar o futuro plano

- nome físico final das tabelas de componentes fiscais;
- valor exato do limite de upload, desde que seja configurável e comporte o exemplo;
- apresentação visual final do resumo de imagens;
- texto final das mensagens, preservando os códigos de erro e a ação necessária;
- localização exata da informação técnica nas telas de catálogo e pedido;
- estratégia interna de conversão de EMF quando não existir PNG alternativo.
