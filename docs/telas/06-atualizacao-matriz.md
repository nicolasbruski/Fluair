# Tela de Administração de Listas de Preço

## Identificação

- Rota: `/listas`
- Permissões: `matrix.view` para consulta e `matrix.manage` para alterações
- Estado: implementada para listas `KIT_COMPONENT` e `STANDALONE_PRODUCT`

## Objetivo

Administrar definições e versões de listas de preço sem depender de códigos fixos no frontend. A
tela separa listas de componentes de kit e listas de produtos avulsos.

## Funcionalidades

- listar nome, código, tipo, público, faixa, situação e versão ativa;
- criar uma definição de qualquer um dos dois tipos suportados;
- editar nome, faixa e classes ou segmentos compatíveis com o tipo;
- ativar ou desativar a definição;
- selecionar um arquivo dentro da lista correta;
- gerar prévia com hash, contagem, erros e avisos sem persistência;
- confirmar explicitamente a importação para criar e ativar uma versão imutável;
- manter todo o histórico e permitir escolher uma versão existente como ativa.

## API efetiva

- `GET /api/v1/price-lists`
- `POST /api/v1/price-lists`
- `PATCH /api/v1/price-lists/:id`
- `POST /api/v1/price-lists/:id/activate`
- `POST /api/v1/price-lists/:id/deactivate`
- `PUT /api/v1/price-lists/:id/active-version`
- `POST /api/v1/price-lists/:id/import/preview`
- `POST /api/v1/price-lists/:id/import/confirm`

A prévia devolve `confirmationFingerprint`, calculado com o hash do arquivo, perfil detectado,
política fiscal completa, política/resultado de imagens e estado da definição da lista. A interface
o reenvia no cabeçalho `x-preview-fingerprint`; a confirmação reprocessa o arquivo e recusa contexto
divergente, lista desativada/alterada ou foto concorrente.

Consultas aceitam `matrix.view` ou `matrix.manage`; mutações exigem `matrix.manage`. Toda mutação é
auditada. A API legada `/api/v1/matrices` foi removida porque limitava a administração aos três
perfis iniciais e duplicava o fluxo atual.

## Regras por tipo

- `KIT_COMPONENT`: associa classes e exige código, descrição, preço mínimo e preço normal. PIS,
  Cofins, ICMS e IPI são opcionais, valem para toda a versão e, quando informados nas linhas, devem
  ser iguais em todos os componentes. Colunas ausentes recebem alíquota zero.
- `STANDALONE_PRODUCT`: associa segmentos e exige código, descrição, referência, preço unitário e
  IPI informativo marcado como já incluído. A coluna ICMS é importada por produto e por versão da
  lista; arquivos anteriores sem a coluna recebem alíquota zero.
- Classes não podem ser associadas a lista avulsa, nem segmentos a lista de componentes.
- Faixas são opcionais, inclusivas e podem ter limite superior aberto.
- Importação duplicada na mesma lista é rejeitada.
- Erro ou aviso de prévia não altera a versão ativa.
- A confirmação prepara e revalida as imagens antes da transação. Versão, arquivo original, itens,
  informação técnica, disponibilidade, componentes fiscais, ativos novos, imagens históricas,
  sincronização de produtos, ativação e auditoria são confirmados ou revertidos juntos.
- Foto manual divergente é preservada; ausência de foto na fonte não remove a foto atual. Ativos com
  o mesmo hash são reutilizados e a imagem da versão permanece vinculada ao item importado.
- O resumo de sucesso informa itens, indisponíveis, componentes fiscais e imagens criadas,
  reutilizadas, preservadas ou incompatíveis, sem registrar preços ou binários na auditoria.

As tabelas antigas continuam temporariamente para leitura histórica, rollback e escrita dupla das
listas migradas. Elas não definem as opções exibidas pela interface.

## Comportamento responsivo

- Os cards passam de duas para uma coluna conforme o espaço e empilham cabeçalho, público, faixa,
  versão, importação, prévia e ações sem truncar dados longos.
- O formulário usa uma coluna no celular; públicos e ações mantêm alvos de toque adequados.
- A estrutura preserva sua tabela comparativa com fonte legível e rolagem somente dentro do modal.
  Busca e paginação empilham em telas estreitas, enquanto título, fechamento e ações continuam
  alcançáveis em baixa altura.
- Estados carregando, vazio, erro e ausência de versão ativa ocupam a largura do card sem provocar
  overflow horizontal global.

## Fora do escopo atual

Recálculo em massa de todos os kits, fila de processamento e remoção física das tabelas históricas
continuam fora deste recorte.

## Operação segura do novo catálogo

- O seletor e a API aceitam `.xls`, `.xlsx` e `.ods` até `SPREADSHEET_MAX_BYTES` (30 MiB por
  padrão). Extensão não substitui a validação do conteúdo.
- O perfil comercial é reconhecido pelos cabeçalhos e pela estrutura, nunca pelo nome da aba ou do
  arquivo.
- Preço zero e informação técnica/imagem ausente são avisos; duplicidade, divergência, limite e
  hash/fingerprint diferente são impeditivos.
- Fotos manuais divergentes permanecem por padrão. A substituição exige escolha explícita de quem
  possui `matrix.manage` e uma nova prévia.
- Somente as três cópias corrigidas de revenda estão autorizadas nesta entrega. Elas preservam a
  primeira ocorrência `702182` (`1/8 MPT`) e usam a política fiscal aprovada em 2026-11-21.
  `Frotistas.ods` e `Implementador.ods` permanecem fora do escopo até receberem faixas válidas.
