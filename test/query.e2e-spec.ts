import {
  Controller,
  Get,
  INestApplication,
  Module,
  Query,
  ValidationPipe,
} from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test, TestingModule } from '@nestjs/testing';
import { Injectable } from '@nestjs/common';
import request from 'supertest';
import { PaginationQueryDto } from './../src/common/dto/pagination-query.dto.js';
import { HttpExceptionFilter } from './../src/common/filters/http-exception.filter.js';
import {
  buildQuery,
  paginationMeta,
  type BuiltQuery,
} from './../src/common/utils/query.util.js';
import { vi } from 'vitest';

const OPTIONS = {
  searchableFields: ['name', 'description'],
  filterableFields: ['role', 'status'],
  sortableFields: ['name', 'createdAt'],
};

@Injectable()
class FakeRepository {
  search = vi.fn(async (_built: BuiltQuery) => ({
    data: [{ _id: '1', name: 'Sample' }],
    total: 42,
  }));
}

@Controller('items')
class ItemsQueryController {
  constructor(private readonly repo: FakeRepository) {}

  @Get()
  async findAll(@Query() query: PaginationQueryDto) {
    const { data, total } = await this.repo.search(
      buildQuery(query, OPTIONS),
    );
    return { data, meta: paginationMeta(total, query) };
  }
}

@Module({
  controllers: [ItemsQueryController],
  providers: [FakeRepository],
})
class QueryTestModule {}

describe('Query utilities (e2e)', () => {
  let app: INestApplication;
  let repo: FakeRepository;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [QueryTestModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    app.getHttpAdapter().getInstance().set('query parser', 'extended');
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    repo = app.get(FakeRepository);
    repo.search.mockClear();
  });

  afterEach(async () => {
    await app.close();
  });

  it('applies default pagination and returns a consistent envelope', async () => {
    const res = await request(app.getHttpServer()).get('/items').expect(200);

    expect(repo.search).toHaveBeenCalledWith({
      filter: {},
      sort: {},
      skip: 0,
      limit: 10,
    });
    expect(res.body.meta).toEqual({
      page: 1,
      limit: 10,
      total: 42,
      totalPages: 5,
    });
    expect(res.body.data).toHaveLength(1);
  });

  it('paginates with page and limit', async () => {
    await request(app.getHttpServer())
      .get('/items?page=2&limit=5')
      .expect(200);

    expect(repo.search).toHaveBeenCalledWith(
      expect.objectContaining({ skip: 5, limit: 5 }),
    );
  });

  it('builds a case-insensitive regex search across allowed fields', async () => {
    await request(app.getHttpServer())
      .get('/items?search=wireless')
      .expect(200);

    expect(repo.search).toHaveBeenCalledWith(
      expect.objectContaining({
        filter: {
          $or: [
            { name: { $regex: 'wireless', $options: 'i' } },
            { description: { $regex: 'wireless', $options: 'i' } },
          ],
        },
      }),
    );
  });

  it('escapes regex special characters in search', async () => {
    await request(app.getHttpServer())
      .get('/items?search=a.b')
      .expect(200);

    expect(repo.search).toHaveBeenCalledWith(
      expect.objectContaining({
        filter: expect.objectContaining({
          $or: expect.arrayContaining([
            { name: { $regex: 'a\\.b', $options: 'i' } },
          ]),
        }),
      }),
    );
  });

  it('applies equality filters for whitelisted fields', async () => {
    await request(app.getHttpServer())
      .get('/items?filters[role]=admin&filters[status]=active')
      .expect(200);

    expect(repo.search).toHaveBeenCalledWith(
      expect.objectContaining({
        filter: expect.objectContaining({ role: 'admin', status: 'active' }),
      }),
    );
  });

  it('ignores filter values that are not primitives (operator injection)', async () => {
    await request(app.getHttpServer())
      .get('/items?filters[role][$ne]=user&filters[status]=active')
      .expect(200);

    expect(repo.search).toHaveBeenCalledWith(
      expect.objectContaining({
        filter: { status: 'active' },
      }),
    );
  });

  it('sorts only by whitelisted fields', async () => {
    await request(app.getHttpServer())
      .get('/items?sortBy=name&sortOrder=desc')
      .expect(200);

    expect(repo.search).toHaveBeenCalledWith(
      expect.objectContaining({ sort: { name: -1 } }),
    );
  });

  it('drops sorting on non-whitelisted fields', async () => {
    await request(app.getHttpServer())
      .get('/items?sortBy=password')
      .expect(200);

    expect(repo.search).toHaveBeenCalledWith(
      expect.objectContaining({ sort: {} }),
    );
  });

  it.each([
    '/items?page=0',
    '/items?page=abc',
    '/items?limit=101',
    '/items?sortOrder=sideways',
    '/items?filters=notanobject',
  ])('rejects invalid query params: %s', async (url) => {
    await request(app.getHttpServer()).get(url).expect(400);
  });
});
