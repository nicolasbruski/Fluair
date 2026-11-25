# Referências fiscais da importação de listas

## Política aprovada

A política `COMMERCIAL_CATALOG_V1_APPROVED_2026_11_21` usa:

- `IPI` como valor monetário unitário fixo da fonte;
- `ICMS` de 12% sobre o preço da lista ou negociado;
- `PIS_COFINS` combinado de 9,25% sobre o preço da lista ou negociado;
- todos os componentes acrescidos ao preço e selecionados por padrão;
- arredondamento de cada componente por unidade, com duas casas e meio para cima;
- tolerância de R$ 0,01 na reconciliação da fonte.

## Exemplo sanitizado autoritativo

O exemplo não reproduz preço, descrição ou imagem comercial.

| Entrada | Valor |
| --- | ---: |
| Preço da lista | R$ 100,00 |
| Preço negociado | R$ 80,00 |
| IPI fixo da fonte | R$ 3,25 |
| ICMS | 12,00% |
| PIS/COFINS | 9,25% |

Com todos os componentes selecionados:

| Componente | Base unitária | Valor unitário |
| --- | ---: | ---: |
| IPI | não aplicável | R$ 3,25 |
| ICMS | R$ 80,00 | R$ 9,60 |
| PIS/COFINS | R$ 80,00 | R$ 7,40 |
| Tributos acrescidos |  | R$ 20,25 |
| Preço final unitário |  | R$ 100,25 |

Para quantidade 3, o preço final é `3 × R$ 100,25 = R$ 300,75`. Se o IPI for desmarcado, o preço
final unitário passa a R$ 97,00 e o total para quantidade 3 passa a R$ 291,00.

## Reconciliação das fontes corrigidas

As três cópias de revenda foram verificadas localmente sem registrar preços ou linhas no Git:

| Fonte corrigida | Itens | Códigos únicos | Duplicidades | ICMS conciliado | PIS/COFINS conciliado |
| --- | ---: | ---: | ---: | ---: | ---: |
| Revenda 0–49 | 407 | 407 | 0 | 407 | 407 |
| Revenda 50–99 | 407 | 407 | 0 | 407 | 407 |
| Revenda 100+ | 407 | 407 | 0 | 407 | 407 |

Nenhuma das três fontes apresentou divergência fiscal impeditiva. O IPI não é comparado ao preço
comercial porque seu valor unitário de origem é a autoridade aprovada.

## Cobertura de casos especiais

- o código `702182` preserva a primeira ocorrência, `1/8 MPT`, somente nas cópias corrigidas;
- o item de preço zero permanece indisponível;
- informação técnica ausente continua sendo aviso;
- a fixture sanitizada de imagem cobre associação, deduplicação e preservação histórica, pois as
  três fontes de revenda aprovadas não possuem imagens;
- as fontes Frotistas e Implementador não participam desta entrega.

Esses resultados são cobertos pelos testes de análise da importação, cálculo fiscal de pedidos,
integração da confirmação e fixtures ODS sanitizadas.
