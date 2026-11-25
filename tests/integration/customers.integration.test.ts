import pino from 'pino';
import request from 'supertest';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';

import { createApp } from '../../src/server/app.js';
import type { AppConfig } from '../../src/server/config/env.js';
import { ROLE_CODES } from '../../src/shared/auth.js';
import { AuthService } from '../../src/server/modules/auth/auth.service.js';
import type { AccessUserRecord } from '../../src/server/modules/auth/auth.types.js';
import { CustomersService } from '../../src/server/modules/customers/customers.service.js';
import {
  fakePasswordService,
  InMemoryAuthRepository,
} from '../helpers/in-memory-auth.repository.js';
import {
  customerClasses,
  customerSegments,
  InMemoryCustomersRepository,
  sampleCustomer,
} from '../helpers/in-memory-customers.repository.js';

const testConfig: AppConfig = {
  NODE_ENV: 'test',
  PORT: 3000,
  APP_URL: 'http://localhost:5173',
  DATABASE_URL: 'mysql://unused:unused@localhost:3306/unused',
  SESSION_SECRET: 'integration-secret-with-at-least-32-characters',
  SESSION_TTL_HOURS: 8,
  LOGIN_MAX_ATTEMPTS: 5,
  LOGIN_WINDOW_MINUTES: 15,
  LOGIN_BLOCK_MINUTES: 15,
  LOG_LEVEL: 'silent',
  SPREADSHEET_MAX_BYTES: 10 * 1024 * 1024,
};

function access(
  permissions: AccessUserRecord['rolePermissions'],
  roleCode: string = ROLE_CODES.administrator,
): AccessUserRecord {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Administradora',
    email: 'admin@fluair.test',
    passwordHash: 'hash:senha-correta',
    active: true,
    roleCode,
    rolePermissions: permissions,
    permissionOverrides: [],
  };
}

function setup(user: AccessUserRecord) {
  const authRepository = new InMemoryAuthRepository();
  authRepository.addUser(user);
  const authService = new AuthService(authRepository, fakePasswordService, {
    secret: testConfig.SESSION_SECRET,
    sessionTtlMilliseconds: testConfig.SESSION_TTL_HOURS * 60 * 60 * 1_000,
    loginWindowMilliseconds: testConfig.LOGIN_WINDOW_MINUTES * 60 * 1_000,
    loginBlockMilliseconds: testConfig.LOGIN_BLOCK_MINUTES * 60 * 1_000,
    loginMaxAttempts: testConfig.LOGIN_MAX_ATTEMPTS,
    dummyPasswordHash: 'hash:dummy',
  });
  const repository = new InMemoryCustomersRepository();
  const app = createApp({
    config: testConfig,
    logger: pino({ level: 'silent' }),
    authService,
    customersService: new CustomersService(repository),
  });
  return { app, repository };
}

async function authenticatedAgent(app: ReturnType<typeof createApp>, user: AccessUserRecord) {
  const agent = request.agent(app);
  await agent
    .post('/api/v1/auth/login')
    .set('Origin', testConfig.APP_URL)
    .send({ email: user.email, password: 'senha-correta' })
    .expect(200);
  return agent;
}

function customerWorkbook(rows: string[][]): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Clientes');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

describe('API de clientes', () => {
  it('gera prévia conciliada sem escrever no banco ou na auditoria', async () => {
    const user = access(['customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);
    const before = structuredClone([...context.repository.customers.entries()]);
    const file = customerWorkbook([
      ['Cód', 'Razão Social', 'CPF/CNPJ', 'Cidade/Município', 'UF', 'Classe', 'Segmento'],
      [
        sampleCustomer.code,
        sampleCustomer.legalName,
        '04.252.011/0001-10',
        sampleCustomer.city!,
        sampleCustomer.state!,
        'INDÚSTRIA',
        'FROTISTA',
      ],
      ['novo-1', 'Versão substituída', '529.982.247-25', 'Curitiba', 'PR', 'REVENDA', 'AUTOPEÇAS'],
      [
        'NOVO-1',
        'Cliente novo',
        '04.252.011/0001-10',
        'Porto Alegre',
        'RS',
        'INDUSTRIA',
        'FROTISTA',
      ],
    ]);

    await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent('clientes.xlsx'))
      .send(file)
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.preview).toMatchObject({
          fileName: 'clientes.xlsx',
          fileSize: file.length,
          valid: true,
          sourceRowCount: 3,
          effectiveRowCount: 2,
          createCount: 1,
          updateCount: 0,
          unchangedCount: 1,
          duplicateCodeCount: 1,
          duplicateTaxIdCount: 1,
        });
        expect(body.data.preview.fileHash).toMatch(/^[a-f0-9]{64}$/);
        expect(body.data.preview.warnings).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ code: 'DUPLICATE_CODE' }),
            expect.objectContaining({ code: 'DUPLICATE_TAX_ID' }),
          ]),
        );
        expect(JSON.stringify(body.data.preview.changes)).not.toContain('04252011000110');
      });

    expect([...context.repository.customers.entries()]).toEqual(before);
    expect(context.repository.audits).toEqual([]);
  });

  it('retorna 200 e valid false para erro de conteúdo, mas rejeita upload inválido por HTTP', async () => {
    const user = access(['customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);
    const invalid = customerWorkbook([
      ['Cód', 'Razão Social', 'Classe', 'Segmento'],
      ['C9', 'Cliente inválido', 'CLASSE NOVA', 'FROTISTA'],
    ]);

    await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .send(invalid)
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.preview.valid).toBe(false);
        expect(body.data.preview.errors).toContainEqual(
          expect.objectContaining({ code: 'CLASSIFICATION_UNKNOWN', row: 2 }),
        );
      });

    const inactive = customerWorkbook([
      ['Cód', 'Razão Social', 'Classe', 'Segmento'],
      ['C10', 'Cliente inativo', 'REVENDA', 'FROTISTA'],
    ]);
    await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .send(inactive)
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.preview.valid).toBe(false);
        expect(body.data.preview.errors).toContainEqual(
          expect.objectContaining({ code: 'CLASSIFICATION_INACTIVE' }),
        );
      });

    await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.csv')
      .send(Buffer.from('x'))
      .expect(400)
      .expect(({ body }) => expect(body.error.code).toBe('INVALID_SPREADSHEET_EXTENSION'));

    await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .send(Buffer.alloc(0))
      .expect(400)
      .expect(({ body }) => expect(body.error.code).toBe('EMPTY_SPREADSHEET'));

    await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .send(Buffer.alloc(10 * 1024 * 1024 + 1))
      .expect(413)
      .expect(({ body }) => expect(body.error.code).toBe('REQUEST_TOO_LARGE'));
  });

  it('restringe a prévia a administrador antes de processar o arquivo', async () => {
    const operator = access(['customer.manage'], ROLE_CODES.calculationOperator);
    const context = setup(operator);
    const agent = await authenticatedAgent(context.app, operator);
    await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .send(Buffer.from('não deveria ser processado'))
      .expect(403)
      .expect(({ body }) => expect(body.error.code).toBe('ROLE_DENIED'));
  });

  it('confirma atomicamente, preserva campos externos e converge na reimportacao', async () => {
    const user = access(['customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);
    const file = customerWorkbook([
      ['CODIGO', 'RAZAO SOCIAL', 'CPF/CNPJ', 'Cidade', 'UF', 'Classe', 'Segmento'],
      [sampleCustomer.code, 'Cliente Atualizado', '04.252.011/0001-10', 'Campinas', 'SP', '', ''],
      [
        'NOVO-IMPORTADO',
        'Cliente Importado',
        '04.252.011/0001-10',
        'Curitiba',
        'PR',
        'INDUSTRIA',
        'AUTOPECAS',
      ],
    ]);
    const preview = await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent('../clientes.xlsx'))
      .send(file)
      .expect(200);
    const fileHash = preview.body.data.preview.fileHash as string;

    await agent
      .post('/api/v1/customers/import/confirm')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', encodeURIComponent('../clientes.xlsx'))
      .set('X-Expected-File-Hash', fileHash)
      .set('X-Request-Id', 'customer-import-confirm')
      .send(file)
      .expect(201)
      .expect(({ body }) => {
        expect(body.data.imported).toMatchObject({
          fileName: 'clientes.xlsx',
          fileHash,
          createdCount: 1,
          updatedCount: 1,
          unchangedCount: 0,
        });
      });

    expect(context.repository.customers.get(sampleCustomer.id)).toMatchObject({
      legalName: 'Cliente Atualizado',
      city: 'Campinas',
      customerClass: null,
      customerSegment: null,
      segment: null,
      seller: sampleCustomer.seller,
      representative: sampleCustomer.representative,
      internalNote: sampleCustomer.internalNote,
      orderNote: sampleCustomer.orderNote,
      active: true,
    });
    const created = [...context.repository.customers.values()].find(
      (customer) => customer.code === 'NOVO-IMPORTADO',
    )!;
    expect(created).toMatchObject({
      taxId: sampleCustomer.taxId,
      active: true,
      customerClass: customerClasses.implementer,
      customerSegment: customerSegments.autoParts,
      segment: 'AUTO-PECAS',
    });
    expect(context.repository.audits[0]).toMatchObject({
      action: 'CUSTOMERS_IMPORTED',
      entityType: 'customer_import',
      entityId: fileHash,
      requestId: 'customer-import-confirm',
      metadata: {
        fileName: 'clientes.xlsx',
        fileHash,
        sourceRowCount: 2,
        effectiveRowCount: 2,
        createdCount: 1,
        updatedCount: 1,
        unchangedCount: 0,
      },
    });
    expect(JSON.stringify(context.repository.audits[0])).not.toContain(sampleCustomer.taxId);

    const unchangedUpdatedAt = created.updatedAt.toISOString();
    const secondPreview = await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .send(file)
      .expect(200);
    expect(secondPreview.body.data.preview).toMatchObject({
      createCount: 0,
      updateCount: 0,
      unchangedCount: 2,
    });
    await agent
      .post('/api/v1/customers/import/confirm')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .set('X-Expected-File-Hash', fileHash)
      .send(file)
      .expect(201)
      .expect(({ body }) =>
        expect(body.data.imported).toMatchObject({
          createdCount: 0,
          updatedCount: 0,
          unchangedCount: 2,
        }),
      );
    expect(
      [...context.repository.customers.values()]
        .find((customer) => customer.code === 'NOVO-IMPORTADO')!
        .updatedAt.toISOString(),
    ).toBe(unchangedUpdatedAt);
    expect(context.repository.audits).toHaveLength(2);
  });

  it('rejeita hash divergente ou conteudo invalido sem escrever', async () => {
    const user = access(['customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);
    const valid = customerWorkbook([
      ['CODIGO', 'RAZAO SOCIAL'],
      ['NOVO-1', 'Cliente novo'],
    ]);
    const before = structuredClone([...context.repository.customers.entries()]);
    await agent
      .post('/api/v1/customers/import/confirm')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .set('X-Expected-File-Hash', '0'.repeat(64))
      .send(valid)
      .expect(409)
      .expect(({ body }) => expect(body.error.code).toBe('CUSTOMER_IMPORT_PREVIEW_HASH_MISMATCH'));

    const invalid = customerWorkbook([
      ['CODIGO', 'RAZAO SOCIAL', 'Classe'],
      ['NOVO-1', 'Cliente novo', 'CLASSE DESCONHECIDA'],
    ]);
    const preview = await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .send(invalid)
      .expect(200);
    await agent
      .post('/api/v1/customers/import/confirm')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .set('X-Expected-File-Hash', String(preview.body.data.preview.fileHash))
      .send(invalid)
      .expect(422)
      .expect(({ body }) => expect(body.error.code).toBe('CUSTOMER_IMPORT_INVALID'));
    expect([...context.repository.customers.entries()]).toEqual(before);
    expect(context.repository.audits).toEqual([]);
  });

  it('desfaz clientes e auditoria quando a confirmacao falha no meio', async () => {
    const user = access(['customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);
    const file = customerWorkbook([
      ['CODIGO', 'RAZAO SOCIAL'],
      ['NOVO-1', 'Cliente novo um'],
      ['NOVO-2', 'Cliente novo dois'],
    ]);
    const preview = await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .send(file)
      .expect(200);
    const before = structuredClone([...context.repository.customers.entries()]);
    context.repository.failImportAfterRows = 1;
    await agent
      .post('/api/v1/customers/import/confirm')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .set('X-Expected-File-Hash', String(preview.body.data.preview.fileHash))
      .send(file)
      .expect(500);
    expect([...context.repository.customers.entries()]).toEqual(before);
    expect(context.repository.audits).toEqual([]);
  });

  it('traduz conflito concorrente de codigo para 409 sem sucesso parcial', async () => {
    const user = access(['customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);
    const file = customerWorkbook([
      ['CODIGO', 'RAZAO SOCIAL'],
      ['NOVO-1', 'Cliente novo'],
    ]);
    const preview = await agent
      .post('/api/v1/customers/import/preview')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .send(file)
      .expect(200);
    const before = structuredClone([...context.repository.customers.entries()]);
    context.repository.importCodeConflict = true;

    await agent
      .post('/api/v1/customers/import/confirm')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .set('X-Expected-File-Hash', String(preview.body.data.preview.fileHash))
      .send(file)
      .expect(409)
      .expect(({ body }) => expect(body.error.code).toBe('CUSTOMER_IMPORT_CODE_CONFLICT'));

    expect([...context.repository.customers.entries()]).toEqual(before);
    expect(context.repository.audits).toEqual([]);
  });

  it('restringe tambem a confirmacao a administrador', async () => {
    const operator = access(['customer.manage'], ROLE_CODES.calculationOperator);
    const context = setup(operator);
    const agent = await authenticatedAgent(context.app, operator);
    await agent
      .post('/api/v1/customers/import/confirm')
      .set('Origin', testConfig.APP_URL)
      .set('Content-Type', 'application/octet-stream')
      .set('X-File-Name', 'clientes.xlsx')
      .set('X-Expected-File-Hash', '0'.repeat(64))
      .send(Buffer.from('nao deveria ser processado'))
      .expect(403);
  });

  it('lista somente classes e segmentos ativos, ordenados por nome', async () => {
    const user = access(['customer.view']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);

    await agent
      .get('/api/v1/customers/classifications')
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.customerClasses).toEqual([
          customerClasses.endConsumer,
          customerClasses.implementer,
        ]);
        expect(body.data.customerSegments).toEqual([
          customerSegments.autoParts,
          customerSegments.fleetOwner,
        ]);
        expect(body.data.customerClasses).not.toContainEqual(customerClasses.inactiveReseller);
        expect(body.data.customerSegments).not.toContainEqual(
          customerSegments.inactiveServiceStation,
        );
      });
  });

  it('protege as opções de classificação por autenticação e permissão de clientes', async () => {
    const withoutPermission = access([]);
    const context = setup(withoutPermission);

    await request(context.app)
      .get('/api/v1/customers/classifications')
      .expect(401)
      .expect(({ body }) => expect(body.error.code).toBe('AUTH_REQUIRED'));

    const deniedAgent = await authenticatedAgent(context.app, withoutPermission);
    await deniedAgent
      .get('/api/v1/customers/classifications')
      .expect(403)
      .expect(({ body }) => expect(body.error.code).toBe('PERMISSION_DENIED'));

    const manager = access(['customer.manage']);
    const managerContext = setup(manager);
    const managerAgent = await authenticatedAgent(managerContext.app, manager);
    await managerAgent.get('/api/v1/customers/classifications').expect(200);
  });

  it('lista e filtra clientes persistidos com paginação e filtros', async () => {
    const user = access(['customer.view']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);
    const response = await agent
      .get(
        `/api/v1/customers?search=figueiredo&status=active&customerClassId=${customerClasses.implementer.id}&customerSegmentId=${customerSegments.fleetOwner.id}`,
      )
      .expect(200);

    expect(response.body.data.customers).toHaveLength(1);
    expect(response.body.data.customers[0]).toMatchObject({
      code: sampleCustomer.code,
      legalName: sampleCustomer.legalName,
      customerClass: customerClasses.implementer,
      customerSegment: customerSegments.fleetOwner,
      active: true,
    });
    expect(response.body.data.filters.segments).toContain('FROTISTA');
    expect(response.body.data.pagination).toMatchObject({ page: 1, total: 1, totalPages: 1 });
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('returns one customer by id for order prefill', async () => {
    const user = access(['customer.view']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);

    await agent
      .get(`/api/v1/customers/${sampleCustomer.id}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.customer).toMatchObject({
          id: sampleCustomer.id,
          code: sampleCustomer.code,
          legalName: sampleCustomer.legalName,
          orderNote: sampleCustomer.orderNote,
        });
      });

    await agent.get('/api/v1/customers/90000000-0000-4000-8000-000000000009').expect(404);
  });

  it('consulta os cálculos e itens vinculados ao cliente', async () => {
    const user = access(['customer.view']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);

    await agent
      .get(`/api/v1/customers/${sampleCustomer.id}/calculation-links`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.customer).toMatchObject({
          id: sampleCustomer.id,
          code: sampleCustomer.code,
          legalName: sampleCustomer.legalName,
        });
        expect(body.data.calculations).toEqual([]);
      });
  });

  it('exporta a classificação normalizada e aplica seus filtros', async () => {
    const user = access(['customer.view']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);

    await agent
      .get(`/api/v1/customers/export?customerSegmentId=${customerSegments.fleetOwner.id}`)
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.customers).toHaveLength(1);
        expect(body.data.customers[0]).toMatchObject({
          id: sampleCustomer.id,
          customerClass: customerClasses.implementer,
          customerSegment: customerSegments.fleetOwner,
          seller: sampleCustomer.seller,
          representative: sampleCustomer.representative,
        });
      });

    await agent
      .get(`/api/v1/customers/export?customerSegmentId=${customerSegments.autoParts.id}`)
      .expect(200)
      .expect(({ body }) => expect(body.data.customers).toEqual([]));
  });

  it('cria, edita e desativa cliente com auditoria', async () => {
    const user = access(['customer.view', 'customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);
    const created = await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .set('x-request-id', 'create-customer-test')
      .send({
        code: 'c02000',
        legalName: '  Cliente Novo Ltda  ',
        taxId: '04.252.011/0001-10',
        city: '  Curitiba  ',
        state: 'pr',
        segment: 'IMPLEMENTADOR',
        customerClassCode: 'implementer',
        customerSegmentId: customerSegments.fleetOwner.id,
        seller: 'Allan',
        representative: '',
        internalNote: 'Cliente prefere contato por e-mail.',
        orderNote: 'Separar a mercadoria por centro de custo.',
      })
      .expect(201);

    const id = created.body.data.customer.id as string;
    expect(created.body.data.customer).toMatchObject({
      code: 'C02000',
      legalName: 'Cliente Novo Ltda',
      taxId: '04252011000110',
      city: 'Curitiba',
      state: 'PR',
      representative: null,
      customerClass: customerClasses.implementer,
      customerSegment: customerSegments.fleetOwner,
      internalNote: 'Cliente prefere contato por e-mail.',
      orderNote: 'Separar a mercadoria por centro de custo.',
    });

    await agent
      .patch(`/api/v1/customers/${id}`)
      .set('Origin', testConfig.APP_URL)
      .send({
        code: 'C02000',
        legalName: 'Cliente Atualizado Ltda',
        taxId: '11.222.333/0001-81',
        city: 'Joinville',
        state: 'sc',
        segment: 'FROTISTA',
        customerClassId: customerClasses.endConsumer.id,
        customerSegmentCode: 'auto_parts',
        seller: 'Fernando',
        representative: 'Five',
        internalNote: 'Observação interna atualizada.',
        orderNote: 'Nova observação para os próximos pedidos.',
      })
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.customer).toMatchObject({
          legalName: 'Cliente Atualizado Ltda',
          taxId: '11222333000181',
          city: 'Joinville',
          state: 'SC',
          representative: 'Five',
          customerClass: customerClasses.endConsumer,
          customerSegment: customerSegments.autoParts,
          internalNote: 'Observação interna atualizada.',
          orderNote: 'Nova observação para os próximos pedidos.',
        });
      });

    await agent
      .post(`/api/v1/customers/${id}/deactivate`)
      .set('Origin', testConfig.APP_URL)
      .send({})
      .expect(200)
      .expect(({ body }) => expect(body.data.customer.active).toBe(false));

    expect(context.repository.audits.map((audit) => audit.action)).toEqual([
      'CUSTOMER_CREATED',
      'CUSTOMER_UPDATED',
      'CUSTOMER_DEACTIVATED',
    ]);
  });

  it('aceita CPF e CNPJ alfanumérico e normaliza busca com máscara', async () => {
    const user = access(['customer.view', 'customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);

    const cpfCustomer = await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .send({
        code: 'CPF-1',
        legalName: 'Cliente Pessoa Física',
        taxId: '529.982.247-25',
        city: '',
        state: '',
        segment: '',
        seller: '',
        representative: '',
        internalNote: '',
        orderNote: '',
      })
      .expect(201);
    expect(cpfCustomer.body.data.customer.taxId).toBe('52998224725');

    const alphaCustomer = await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .send({
        code: 'ALPHA-1',
        legalName: 'Cliente CNPJ Alfanumérico',
        taxId: '00.000.000/e08g-12',
        city: '',
        state: '',
        segment: '',
        seller: '',
        representative: '',
        internalNote: '',
        orderNote: '',
      })
      .expect(201);
    expect(alphaCustomer.body.data.customer.taxId).toBe('00000000E08G12');

    await agent
      .get('/api/v1/customers?search=529.982.247-25&status=all')
      .expect(200)
      .expect(({ body }) => expect(body.data.customers[0].code).toBe('CPF-1'));
    await agent
      .get('/api/v1/customers?search=00.000.000%2Fe08g-12&status=all')
      .expect(200)
      .expect(({ body }) => expect(body.data.customers[0].code).toBe('ALPHA-1'));
  });

  it('mantém o alias cnpj compatível, mas rejeita aliases divergentes', async () => {
    const user = access(['customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);
    const base = {
      code: 'LEGACY-1',
      legalName: 'Cliente Legado',
      city: '',
      state: '',
      segment: '',
      seller: '',
      representative: '',
      internalNote: '',
      orderNote: '',
    };

    await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .send({ ...base, cnpj: '04.252.011/0001-10' })
      .expect(201)
      .expect(({ body }) => {
        expect(body.data.customer.taxId).toBe('04252011000110');
        expect(body.data.customer.cnpj).toBe('04252011000110');
      });

    await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .send({ ...base, code: 'CONFLICT-1', taxId: '52998224725', cnpj: '04252011000110' })
      .expect(400);
  });

  it('pré-cadastra cliente para o pedido usando somente razão social, classe e segmento', async () => {
    const user = access(['customer.view', 'customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);

    const response = await agent
      .post('/api/v1/customers/pre-registration')
      .set('Origin', testConfig.APP_URL)
      .set('x-request-id', 'pre-register-customer-test')
      .send({
        legalName: '  Cliente do Pedido Ltda  ',
        customerClassId: customerClasses.implementer.id,
        customerSegmentId: customerSegments.fleetOwner.id,
      })
      .expect(201);

    expect(response.body.data.customer).toMatchObject({
      legalName: 'Cliente do Pedido Ltda',
      customerClass: customerClasses.implementer,
      customerSegment: customerSegments.fleetOwner,
      active: true,
      taxId: null,
      city: null,
      state: null,
    });
    expect(response.body.data.customer.code).toMatch(/^PRE-[A-F0-9]{16}$/);
    expect(context.repository.audits.at(-1)).toMatchObject({
      action: 'CUSTOMER_PRE_REGISTERED',
      requestId: 'pre-register-customer-test',
    });
  });

  it('valida os três campos e restringe o pré-cadastro a administrador', async () => {
    const administrator = access(['customer.manage']);
    const context = setup(administrator);
    const agent = await authenticatedAgent(context.app, administrator);

    await agent
      .post('/api/v1/customers/pre-registration')
      .set('Origin', testConfig.APP_URL)
      .send({ legalName: 'Cliente incompleto' })
      .expect(400)
      .expect(({ body }) => {
        expect(body.error.fieldErrors.customerClassId).toBeDefined();
        expect(body.error.fieldErrors.customerSegmentId).toBeDefined();
      });

    const operator = access(['customer.manage'], ROLE_CODES.calculationOperator);
    const operatorContext = setup(operator);
    const operatorAgent = await authenticatedAgent(operatorContext.app, operator);
    await operatorAgent
      .post('/api/v1/customers/pre-registration')
      .set('Origin', testConfig.APP_URL)
      .send({
        legalName: 'Cliente sem acesso',
        customerClassId: customerClasses.implementer.id,
        customerSegmentId: customerSegments.fleetOwner.id,
      })
      .expect(403)
      .expect(({ body }) => expect(body.error.code).toBe('ROLE_DENIED'));
  });

  it('rejeita classificações inexistentes, inativas ou identificadas de forma ambígua', async () => {
    const user = access(['customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);
    const input = {
      code: 'C02002',
      legalName: 'Cliente classificado',
      segment: '',
      seller: '',
      representative: '',
    };

    await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .send({ ...input, customerClassCode: customerClasses.inactiveReseller.code })
      .expect(422)
      .expect(({ body }) => expect(body.error.code).toBe('CUSTOMER_CLASS_INACTIVE'));

    await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .send({ ...input, customerSegmentId: '40000000-0000-4000-8000-999999999999' })
      .expect(422)
      .expect(({ body }) => expect(body.error.code).toBe('CUSTOMER_SEGMENT_NOT_FOUND'));

    await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .send({
        ...input,
        customerClassId: customerClasses.implementer.id,
        customerClassCode: customerClasses.implementer.code,
      })
      .expect(400)
      .expect(({ body }) => expect(body.error.code).toBe('VALIDATION_ERROR'));

    await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .send({ ...input, customerClassId: 'classe-inválida' })
      .expect(400)
      .expect(({ body }) => expect(body.error.fieldErrors.customerClassId).toBeDefined());

    await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .send({ ...input, customerSegmentCode: 'segmento inválido!' })
      .expect(400)
      .expect(({ body }) => expect(body.error.fieldErrors.customerSegmentCode).toBeDefined());

    expect(context.repository.customers).toHaveLength(1);
    expect(context.repository.audits).toEqual([]);
  });

  it('preserva classificações quando uma edição legada omite os novos campos', async () => {
    const user = access(['customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);

    await agent
      .patch(`/api/v1/customers/${sampleCustomer.id}`)
      .set('Origin', testConfig.APP_URL)
      .send({
        code: sampleCustomer.code,
        legalName: sampleCustomer.legalName,
        segment: sampleCustomer.segment,
        seller: 'Fernando',
        representative: 'Five',
        internalNote: sampleCustomer.internalNote,
        orderNote: sampleCustomer.orderNote,
      })
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.customer.customerClass).toEqual(customerClasses.implementer);
        expect(body.data.customer.customerSegment).toEqual(customerSegments.fleetOwner);
        expect(body.data.customer.seller).toBe('Fernando');
        expect(body.data.customer.representative).toBe('Five');
      });

    await agent
      .patch(`/api/v1/customers/${sampleCustomer.id}`)
      .set('Origin', testConfig.APP_URL)
      .send({
        code: sampleCustomer.code,
        legalName: sampleCustomer.legalName,
        segment: sampleCustomer.segment,
        customerClassId: null,
        customerSegmentCode: '',
        seller: 'Fernando',
        representative: 'Five',
        internalNote: sampleCustomer.internalNote,
        orderNote: sampleCustomer.orderNote,
      })
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.customer.customerClass).toBeNull();
        expect(body.data.customer.customerSegment).toBeNull();
      });
  });

  it('permite consulta, mas bloqueia alteração para usuário comum', async () => {
    const user = access(['customer.view'], ROLE_CODES.calculationOperator);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);

    await agent.get('/api/v1/customers').expect(200);
    await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .send({
        code: 'C02001',
        legalName: 'Sem permissão',
        segment: '',
        seller: '',
        representative: '',
      })
      .expect(403)
      .expect(({ body }) => expect(body.error.code).toBe('ROLE_DENIED'));
  });

  it('bloqueia alterações para usuário comum mesmo com customer.manage', async () => {
    const user = access(['customer.view', 'customer.manage'], ROLE_CODES.calculationOperator);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);

    await agent.get('/api/v1/customers').expect(200);
    await agent
      .patch(`/api/v1/customers/${sampleCustomer.id}`)
      .set('Origin', testConfig.APP_URL)
      .send({ legalName: 'Alteração indevida' })
      .expect(403)
      .expect(({ body }) => expect(body.error.code).toBe('ROLE_DENIED'));
  });

  it('rejeita código duplicado com mensagem de campo', async () => {
    const user = access(['customer.manage']);
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);
    await agent
      .post('/api/v1/customers')
      .set('Origin', testConfig.APP_URL)
      .send({
        code: sampleCustomer.code,
        legalName: 'Duplicado',
        segment: '',
        seller: '',
        representative: '',
      })
      .expect(409)
      .expect(({ body }) => {
        expect(body.error.code).toBe('CUSTOMER_CODE_ALREADY_USED');
        expect(body.error.fieldErrors.code).toBeDefined();
      });
  });
});

describe('integração do sistema de comissões', () => {
  it('protege a página e a API com a permissão individual de comissões', async () => {
    const withoutAccess = access(['customer.manage']);
    const deniedContext = setup(withoutAccess);

    await request(deniedContext.app)
      .get('/comissoes')
      .expect(302)
      .expect('Location', '/login?returnTo=%2Fcomissoes');

    const deniedAgent = await authenticatedAgent(deniedContext.app, withoutAccess);
    await deniedAgent.get('/comissoes').expect(302).expect('Location', '/sem-acesso');
    await deniedAgent
      .get('/api/v1/commissions/customers')
      .expect(403)
      .expect(({ body }) => expect(body.error.code).toBe('PERMISSION_DENIED'));
  });

  it('carrega e mantém no banco os clientes usados pelas comissões', async () => {
    const user: AccessUserRecord = {
      ...access([]),
      permissionOverrides: [{ code: 'commission.access', allowed: true }],
    };
    const context = setup(user);
    const agent = await authenticatedAgent(context.app, user);

    await agent
      .get('/comissoes')
      .expect(200)
      .expect('Content-Type', /html/)
      .expect(({ text }) => {
        expect(text).toContain("apiRequest('/api/v1/commissions/customers')");
        expect(text).not.toContain('const INIT_DB=');
        expect(text).toContain('onclick="backToSystem()">Voltar ao sistema</button>');
        expect(text).toContain('onclick="logoutCommission()">Sair</button>');
      });

    await agent
      .get('/api/v1/commissions/customers')
      .expect(200)
      .expect(({ body }) => {
        expect(body.data.customers).toHaveLength(1);
        expect(body.data.customers[0]).toMatchObject({
          code: sampleCustomer.code,
          segment: 'FROTISTA',
          seller: 'Marcelo Ort',
          representative: null,
          customerClass: customerClasses.implementer,
          customerSegment: customerSegments.fleetOwner,
        });
      });

    const created = await agent
      .post('/api/v1/commissions/customers')
      .set('Origin', testConfig.APP_URL)
      .send({
        code: 'C03000',
        legalName: 'Cliente das Comissões',
        segment: 'FROTISTA',
        seller: 'Fernando',
        representative: '',
      })
      .expect(201);

    expect(created.body.data.customer).toMatchObject({
      segment: 'FROTISTA',
      seller: 'Fernando',
      representative: null,
    });

    await agent
      .post(`/api/v1/commissions/customers/${created.body.data.customer.id as string}/deactivate`)
      .set('Origin', testConfig.APP_URL)
      .send({})
      .expect(200)
      .expect(({ body }) => expect(body.data.customer.active).toBe(false));

    expect(context.repository.audits.map((audit) => audit.action)).toEqual([
      'CUSTOMER_CREATED',
      'CUSTOMER_DEACTIVATED',
    ]);
  });
});
