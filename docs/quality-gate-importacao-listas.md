# Quality gate da importação de listas de preço

## Situação

O recorte técnico inicial foi validado em 20/11/2026. Em 21/11/2026, o responsável do projeto
aprovou a política fiscal, as faixas das três listas de revenda e a primeira ocorrência do código
`702182` (`1/8 MPT`). Três cópias corrigidas foram geradas localmente em
`listas-exemplo/corrigidas/`, mantendo os originais e os arquivos comerciais fora do Git.
`Frotistas.ods` e `Implementador.ods` foram adiados até receberem faixas comerciais válidas.

## Evidência das fontes locais

O benchmark seguro imprime somente nome, tamanho, perfil/erro, contagens, tempo e variação de heap;
nunca imprime linhas, preços, imagens ou dados brutos. Execute:

```text
npm run benchmark:price-list-import -- <arquivo.xls|xlsx|ods>
```

Na execução de 21/11/2026, cada cópia corrigida foi reconhecida como
`COMMERCIAL_CATALOG_V1`, com 407 itens, 407 códigos únicos e nenhuma duplicidade. ICMS e
`PIS_COFINS` reconciliaram os 407 itens dentro da tolerância, sem divergências; IPI permaneceu no
modo fixo da fonte. Os tempos locais ficaram entre 188 ms e 200 ms. Esses números são uma medição,
não um SLA. O limite padrão de 30 MiB continua sem relaxar os limites de ZIP, linhas, colunas,
células ou imagens.

## Fixtures sanitizadas

`tests/fixtures/price-list-workbooks.ts` gera em memória, sem dados comerciais:

- listas planas válidas em XLS e XLSX;
- catálogo ODS corrigido e uma variante com duas linhas `702182`;
- preço zero e informação técnica ausente;
- referências PNG, EMF e reutilização da mesma imagem;
- referência externa, Zip Slip, expansão excessiva e arquivo corrompido.

Os arquivos comerciais locais ficam fora do Git por regras explícitas no `.gitignore`.

## Ensaio de migration

Todas as 32 migrations foram aplicadas, na ordem, em MySQL 8.4 efêmero. O seed estrutural foi
executado depois. A verificação retornou 32 migrations finalizadas, nenhuma revertida, três tabelas
fiscais, três FKs fiscais, nove índices únicos nessas tabelas e nove listas estruturais ativas.
Os testes de migration validam leitura legada, constraints, ausência de backfill fiscal inventado e
preservação das colunas antigas. O rollback suportado é de aplicação; o schema aditivo deve
permanecer até uma janela específica de remoção.

## Cobertura dos 24 critérios de aceite

| # | Evidência local | Estado |
|---:|---|---|
| 1–4 | upload, parser, fixtures XLS/XLSX/ODS e regressão dos perfis antigos | aprovado |
| 5–8 | parser/análise, snapshots, diagnósticos de duplicidade, preço zero e indisponibilidade | aprovado |
| 9 | modelo, migration e persistência dos componentes fiscais normalizados | aprovado |
| 10–12 | IPI fixo da fonte, ICMS/PIS_COFINS sobre preço negociado, componentes aditivos e selecionados por padrão | aprovado com política de 2026-11-21 |
| 13–17 | extração, validação, deduplicação, conflito manual e imagem histórica | aprovado |
| 18 | snapshots fiscais de aprovação e pedido | aprovado |
| 19 | e-mail usa o snapshot persistido; não existe exportação de `Order` neste projeto | aprovado / exportação não aplicável |
| 20–22 | prévia sem escrita, transação atômica, falhas injetadas e auditoria resumida | aprovado |
| 23 | unitários, migrations, integração e E2E desktop/móvel | aprovado localmente |
| 24 | dual-read, campos legados preservados e testes de histórico | aprovado |

Os resultados sintéticos de referência e as três fontes corrigidas estão conciliados. Ainda é
necessário repetir o gate integral no commit candidato antes da publicação da task 11.

Na repetição de 21/11/2026, typecheck, lint, formatação, 384 testes unitários/integração Vitest,
97 testes da suíte de integração e 231 testes E2E passaram. O E2E focado de Listas passou novamente
após o contrato da política aprovada ser atualizado. Depois de encerrar o servidor de desenvolvimento,
o comando agregado `npm run build:app` passou por `prisma generate`, typecheck, Vite e compilação do
servidor. O aviso de chunks maiores que 500 kB permanece não bloqueante.

A confirmação de catálogos comerciais foi ajustada para gravar os produtos em lotes de até 200 e
usar janela transacional de 60 segundos. A instrução foi validada no MySQL dentro de transação
revertida, e o teste de 407 itens confirma três lotes. Erros de confirmação agora aparecem junto ao
botão que iniciou a operação.

## Segurança e atomicidade

- assinatura e extensão são conciliadas antes do parser;
- ODS exige ZIP, `mimetype` e `content.xml` válidos;
- caminhos absolutos, travessia, links externos, expansão e limites são rejeitados;
- fórmulas não são executadas e textos chegam escapados à interface/e-mail;
- imagens passam por limites próprios; EMF nunca é servido diretamente ao catálogo;
- o backend exige `matrix.manage` e não confia em valores fiscais enviados pelo navegador;
- testes injetam falha em item, produto, mídia, ativação e auditoria e verificam rollback;
- logs e auditoria guardam hashes, contagens e códigos de diagnóstico, não planilhas, imagens ou
  listas de preços em massa.

## Gate reproduzível

```text
npm run db:generate
npm run typecheck
npm run lint
npm run format:check
npm test
npm run test:integration
npm run test:e2e
npm run build:app
git diff --check
```

Antes da task 11, repita o gate no commit candidato, registre backup restaurável e siga o checklist
em `docs/deploy-hostinger.md`. Somente as três fontes corrigidas de revenda entram nessa operação.

