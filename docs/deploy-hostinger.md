# Deploy na Hostinger pelo GitHub

Este projeto deve ser publicado como uma aplicação Node.js/Express, e não como um site Vite
estático. O Express serve tanto a API quanto os arquivos de `dist/web`.

## 1. Preparar o MySQL

No painel da Hostinger, abra **Websites > Dashboard > Databases > Management** e crie um banco,
um usuário e uma senha. Guarde os nomes completos fornecidos pelo painel, inclusive o prefixo da
conta.

A URL usada pela aplicação tem este formato:

```text
mysql://USUARIO:SENHA@127.0.0.1:3306/BANCO
```

Use `127.0.0.1`, não `localhost`. Caracteres reservados da senha, como `@`, `:`, `/`, `#` e `%`,
devem estar codificados para URL.

## 2. Primeiro deploy: banco novo e primeiro administrador

Em **Websites > Create Website > Web App > Import Git Repository**, selecione o repositório e a
branch `main`. Use:

- Node.js: `22.x`;
- diretório raiz: `.`;
- comando de build: `npm run build` (detectado automaticamente pela Hostinger);
- diretório de saída: `dist`;
- arquivo de entrada, se solicitado: `dist/src/server/server.js`;
- comando de inicialização, se solicitado: `npm start`.

Cadastre estas variáveis no painel antes do primeiro deploy:

```dotenv
NODE_ENV=production
PORT=3000
APP_URL=https://SEU-DOMINIO
DATABASE_URL=mysql://USUARIO:SENHA@127.0.0.1:3306/BANCO
SESSION_SECRET=SEGREDO_ALEATORIO_COM_PELO_MENOS_32_CARACTERES
LOG_LEVEL=info
ORDER_PRICE_APPROVAL_VALIDITY_DAYS=7
SPREADSHEET_MAX_BYTES=31457280
ORDER_NOTIFICATION_RECIPIENTS=EMAIL_QUE_RECEBE_OS_PEDIDOS
EMAIL_DELIVERY_ENABLED=false
EMAIL_WORKER_ENABLED=false
HOSTINGER_DEPLOY=true
HOSTINGER_INITIAL_SETUP=true
ADMIN_NAME=NOME_DO_PRIMEIRO_ADMINISTRADOR
ADMIN_EMAIL=EMAIL_DO_PRIMEIRO_ADMINISTRADOR
ADMIN_PASSWORD=SENHA_FORTE_DO_PRIMEIRO_ADMINISTRADOR
```

Para gerar `SESSION_SECRET` localmente:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Com `HOSTINGER_DEPLOY=true`, o comando `build` compila a aplicação e aplica todas as migrations.
No primeiro deploy, `HOSTINGER_INITIAL_SETUP=true` também executa o seed e cria o primeiro
administrador. Se esse deploy for repetido, o seed e a criação do mesmo administrador são
idempotentes; a senha existente não é alterada.

Após o primeiro deploy bem-sucedido:

1. remova `HOSTINGER_INITIAL_SETUP`, `ADMIN_NAME`, `ADMIN_EMAIL` e `ADMIN_PASSWORD` das variáveis
   da Hostinger;
2. mantenha `HOSTINGER_DEPLOY=true`;
3. faça um novo deploy e teste o login.

Nos deploys seguintes, `npm run build` compila o projeto e aplica apenas migrations pendentes.

## 3. Habilitar os e-mails com cron

Primeiro, valide um domínio remetente no Resend. Depois configure:

```dotenv
EMAIL_PROVIDER=resend
EMAIL_DELIVERY_ENABLED=true
EMAIL_WORKER_ENABLED=false
EMAIL_API_KEY=CHAVE_DA_RESEND
EMAIL_FROM=pedidos@SEU-DOMINIO
EMAIL_FROM_NAME=Fluair
EMAIL_REPLY_TO=EMAIL_PARA_RESPOSTAS
ORDER_NOTIFICATION_RECIPIENTS=EMAIL_QUE_RECEBE_OS_PEDIDOS
```

Reinicie a aplicação. `EMAIL_WORKER_ENABLED=false` impede o temporizador contínuo, que não é
garantido na hospedagem Cloud, mas os pedidos continuam entrando na fila do banco.

No painel, abra **Advanced > Cron Jobs** e agende a execução a cada minuto. A Hostinger preenche o
caminho inicial do Node.js; o comando completo deve seguir este modelo, substituindo usuário e
domínio:

```text
/opt/alt/alt-nodejs22/root/bin/node --env-file=/home/u123456789/domains/exemplo.com/hbuilds/config/.env /home/u123456789/domains/exemplo.com/hbuilds/current/nodejs/dist/src/server/scripts/process-order-emails.js
```

O cron roda em UTC. Cada execução envia até 100 itens elegíveis e termina; falhas transitórias são
reagendadas pela própria fila. Confira o resultado em **Cron Jobs > View Output**.

## 4. Verificação após publicar

1. abra a URL HTTPS e entre com o administrador inicial;
2. confira no phpMyAdmin se as tabelas e dados iniciais existem;
3. crie um registro de teste e confirme que ele persiste após reiniciar a aplicação;
4. depois de habilitar o Resend, gere um pedido de teste e verifique o cron e o status do envio;
5. mantenha o deploy automático da `main` desligado até concluir esses testes; depois, habilite-o.

## 5. Publicar a importação de clientes

Esta mudança amplia a coluna física `customers.cnpj` para `VARCHAR(14)`. Não tente reduzi-la para
`CHAR(14)` depois que CPF ou CNPJ alfanumérico puder ter sido gravado. O deploy aplica somente a
migration; nenhuma planilha é importada automaticamente.

Checklist controlado:

1. registre a branch e o commit aprovados para publicação;
2. crie e identifique um backup restaurável do banco antes do deploy;
3. mantenha `HOSTINGER_DEPLOY=true` e confirme que `HOSTINGER_INITIAL_SETUP` e as variáveis do
   administrador inicial não foram reintroduzidas;
4. publique e confirme no log que a migration
   `20261119190000_customer_cpf_cnpj` foi aplicada uma única vez;
5. faça smoke test de login, listagem, busca e abertura de cliente, Pedidos, Cálculos e Comissões;
6. confira que nenhum cliente foi importado pelo build;
7. em `/clientes`, como administrador, selecione a planilha aprovada e gere somente a prévia;
8. registre contagens de origem, efetivas, criações, atualizações, inalterados e avisos sem copiar
   documentos pessoais; interrompa se houver erro ou total incoerente;
9. confirme manualmente uma única vez e aguarde a resposta. Em timeout, consulte clientes e a
   auditoria `CUSTOMERS_IMPORTED` antes de tentar novamente;
10. reconcilie `criados + atualizados + inalterados` com as linhas efetivas e valide amostras de
    criados, atualizados, campos preservados, busca por CPF/CNPJ e exportação;
11. monitore logs e consumo sem registrar planilha ou documentos brutos.

Consultas de reconciliação devem usar somente contagens e códigos comerciais autorizados. Uma
falha antes da confirmação não exige rollback de dados. Uma falha confirmada exige interromper
novas tentativas, preservar logs e backup e verificar se a transação foi revertida. Reverta apenas
a aplicação quando o banco estiver íntegro; restaure o backup somente com autorização operacional.

## 6. Publicar a importação completa de listas de preço

Não execute este roteiro enquanto a task 1 e o quality gate da task 10 estiverem bloqueados. O build,
as migrations, o seed e a inicialização nunca importam planilhas automaticamente.

1. registre branch, commit, janela, responsável e plano de interrupção;
2. confirme Node 22, MySQL 8, `SPREADSHEET_MAX_BYTES` e limite do proxy/plataforma igual ou maior;
3. crie backup restaurável e identifique o teste de restauração;
4. aplique a migration e confirme uma única execução de `20261120120000_price_list_tax_components`;
5. faça smoke test de login, listas/versões atuais, produtos, cotação, pedido e imagem existente;
6. para cada fonte aprovada, escolha a definição correta, gere somente a prévia e confira formato,
   perfil, faixa, público, contagens, tributos, imagens, erros e avisos;
7. interrompa diante de duplicidade, total incoerente, política diferente de
   `COMMERCIAL_CATALOG_V1_APPROVED_2026_11_21` ou divergência das referências fiscais; não corrija
   preço/imposto por SQL;
8. confirme uma vez. Em timeout, consulte versão e auditoria antes de repetir;
9. reconcilie hash, códigos únicos, indisponíveis, componentes fiscais, imagens, produto atual,
   versão ativa e auditoria sem copiar preços para logs públicos;
10. valide catálogo, faixa/quantidade, cotação, aprovação, pedido e e-mail com as amostras
    formalmente aprovadas; monitore erros, memória e latência.

Nesta publicação, importe somente as cópias corrigidas de `repo_ate49_pcs.ods`,
`repo_mais50_pcs.ods` e `repo_mais100.ods`. Não importe Frotistas ou Implementador até que novas
fontes com faixas comerciais válidas sejam aprovadas.

Se a migration falhar, não importe. Se houver regressão sem corrupção, desabilite novas
confirmações e reverta a aplicação mantendo o schema aditivo. Se houver dado incorreto ou corrupção,
interrompa, preserve evidências e avalie restauração somente com autorização operacional.
