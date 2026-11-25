# Tela de Clientes

## Identificação

- Rota: `/clientes`
- Permissões: `customer.view` e `customer.manage`
- Estado: implementada com persistência MySQL, CPF/CNPJ e importação administrativa

## Dados e migração

A base inicial contém 1.507 clientes preservados do sistema de Comissões. Classe e segmento são
entidades normalizadas com IDs e códigos estáveis; o rótulo textual de segmento permanece apenas
para compatibilidade comercial e comissões. Valores ausentes continuam como “Não classificado”.

Clientes não são carregados de constantes JavaScript ou armazenamento do navegador e nunca são
apagados fisicamente. Código, razão social, vendedor, representante, observações, situação e campos
de comissão existentes são preservados.

O campo lógico `taxId`, exibido como **CPF/CNPJ**, aceita CPF, CNPJ numérico e CNPJ alfanumérico.
O tipo é derivado do formato; não existem campos persistentes separados. A coluna física legada
continua chamada `cnpj`, agora como `VARCHAR(14)`, e não possui unicidade.

## Funcionalidades

- busca por código, razão social, CPF/CNPJ com ou sem máscara, segmento, vendedor ou representante;
- filtros por classe, segmento, vendedor, representante/venda direta e situação;
- paginação;
- criação e edição com classes e segmentos ativos carregados da API;
- ativação e desativação;
- exportação CSV com classificação normalizada;
- importação manual `.xlsx`/`.xls` com prévia, diagnósticos e confirmação atômica;
- estado explícito para cliente não classificado.

## Importação

A ação **Importar clientes** aparece somente para administradores e fica ao lado de **Exportar
base**. A seleção envia o arquivo ao backend para uma prévia sem escrita. O diálogo apresenta linhas
lidas e efetivas, criações, atualizações, inalterados, duplicidades, não classificados, erros,
avisos e amostras de alteração. Trocar o arquivo invalida imediatamente a prévia anterior.

A confirmação fica bloqueada diante de erros, reutiliza o mesmo `File` e envia o hash recebido na
prévia. O servidor reprocessa o arquivo, verifica o hash e grava tudo em uma transação. Em conflito
ou hash divergente, uma nova prévia é obrigatória. O código comercial concilia registros; a última
linha de um código duplicado vence. Documento duplicado e classificação vazia geram avisos. Uma
classificação desconhecida ou inativa impede a confirmação.

Para clientes existentes, somente razão social, CPF/CNPJ, cidade, UF, classe e segmento podem ser
atualizados. Vendedor, representante, notas, situação e vínculos permanecem intactos. Depois do
sucesso, a tela recarrega classificações, filtros e a primeira página. A planilha não é armazenada
no servidor ou no navegador; a auditoria registra apenas metadados e contagens.

## API e segurança

- `GET /api/v1/customers`
- `GET /api/v1/customers/export`
- `GET /api/v1/customers/classifications`
- `POST /api/v1/customers`
- `POST /api/v1/customers/pre-registration`
- `POST /api/v1/customers/import/preview`
- `POST /api/v1/customers/import/confirm`
- `PATCH /api/v1/customers/:id`
- `POST /api/v1/customers/:id/activate`
- `POST /api/v1/customers/:id/deactivate`

Consultas e exportação exigem `customer.view` ou `customer.manage`; mutações exigem
`customer.manage` e geram auditoria. Referências inexistentes, inativas ou incompatíveis são
rejeitadas pelo backend.

As duas rotas de importação exigem adicionalmente o perfil `ADMINISTRATOR`; esconder o botão no
frontend não é o controle de segurança. O corpo é binário, limitado por
`SPREADSHEET_MAX_BYTES` (30 MiB por padrão), com nome em
`X-File-Name`; a confirmação exige `X-Expected-File-Hash`.

O pré-cadastro iniciado em Pedidos é restrito a administradores e exige somente razão social,
classe e segmento. O backend gera um código provisório com prefixo `PRE-`; o cadastro completo pode
ser complementado e ter o código comercial substituído posteriormente nesta tela.

## Integração

Pedidos usa somente clientes ativos e revalida segmento e classe em cada consulta de catálogo ou
cotação. A troca de cliente invalida o carrinho anterior. Cálculos exigem cliente ativo e classe
autorizada no salvamento, fotografando cliente e classe no histórico. Comissões continua usando o
rótulo de segmento, vendedor e representante e aceita o segmento normalizado como fallback.

Como Pedidos ainda não é persistido, não existe fotografia de cliente em entidade de pedido neste
recorte; ela deverá ser definida junto ao modelo definitivo de pedidos.

O nome do cliente na tabela abre “Itens vinculados”. A consulta usa
`GET /api/v1/customers/:id/calculation-links` e mostra cada kit/cálculo associado, versão, lista,
classe fotografada, autor e data do vínculo, além dos itens da composição com quantidades e preços.
Cada vínculo mostra também o último preço unitário negociado em um pedido `SUBMITTED` daquele
cliente para a versão exata do cálculo, com número e data do pedido. Quando ainda não houve venda,
a interface informa explicitamente que o kit não foi vendido.
