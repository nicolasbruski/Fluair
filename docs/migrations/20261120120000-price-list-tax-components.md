# Migration 20261120120000 — componentes fiscais de listas

## Compatibilidade

A migration é somente aditiva. Ela não remove nem recalcula as colunas fiscais fixas já existentes
em `price_list_items`, `order_items` e `order_price_approval_items`.

Quando o pipeline de componentes for ativado nas tarefas de importação e pedidos, as tabelas
normalizadas serão a representação autoritativa para registros que possuam esses filhos:

- `price_list_item_tax_components` para a evidência imutável da versão da lista;
- `order_item_tax_components` para o snapshot aplicado ao pedido;
- `order_price_approval_item_tax_components` para o snapshot da aprovação.

Registros sem filhos normalizados — inclusive históricos e registros criados pela aplicação atual
antes da ativação do novo pipeline — continuam sendo lidos pelas colunas fixas legadas. Não há
dual-write nesta etapa; ele só pode ser introduzido no serviço que passar a criar os componentes,
com os componentes normalizados como autoridade e as colunas fixas como projeção temporária.

`commercially_available` permanece nulo nos itens antigos. Isso significa “não fotografado”, não
“disponível”. Leitores legados continuam aplicando suas regras atuais; novos importadores devem
persistir a decisão explicitamente e nunca converter preço zero em ausência de preço.

## Rollback

Uma versão anterior da aplicação pode operar com o schema novo porque todas as colunas e tabelas são
aditivas e as colunas antigas permanecem intactas. Esse é o rollback operacional preferido.

O rollback físico do schema só é seguro antes de existirem registros nas novas tabelas ou depois de
exportá-los e confirmar que nenhuma versão, aprovação ou pedido novo depende deles. Depois que houver
dados normalizados, remover as tabelas causaria perda histórica e não deve ser automatizado.

A FK da imagem histórica usa `RESTRICT`. A origem da informação técnica atual é um identificador
opaco e auditável, sem cascata, para continuar identificável mesmo se uma versão for removida em um
ambiente ainda sem histórico protegido. Componentes da versão são excluídos somente junto com o
respectivo item, e snapshots fiscais somente junto com seu item de pedido ou aprovação.
