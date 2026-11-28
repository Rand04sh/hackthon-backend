import {
  Body,
  Controller,
  Get,
  HttpException,
  HttpStatus,
  INestApplication,
  Module,
  Post,
  ValidationPipe,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Type } from 'class-transformer';
import { IsInt, IsNotEmpty, IsString, Min } from 'class-validator';
import request from 'supertest';
import { HttpExceptionFilter } from './../src/common/filters/http-exception.filter.js';

class CreateItemDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  price: number;
}

@Controller('items')
class ItemsController {
  @Post()
  create(@Body() dto: CreateItemDto) {
    return dto;
  }

  @Get('teapot')
  teapot(): never {
    throw new HttpException('I am a teapot', HttpStatus.I_AM_A_TEAPOT);
  }

  @Get('boom')
  boom(): never {
    throw new Error('sensitive internal detail');
  }
}

@Module({ controllers: [ItemsController] })
class TestModule {}

describe('Common infrastructure (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [TestModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('accepts a valid body and transforms types', () => {
    return request(app.getHttpServer())
      .post('/items')
      .send({ name: 'book', price: '10' })
      .expect(201)
      .expect((res) => {
        expect(res.body.name).toBe('book');
        expect(res.body.price).toBe(10);
      });
  });

  it('rejects non-whitelisted properties', () => {
    return request(app.getHttpServer())
      .post('/items')
      .send({ name: 'book', price: 10, hacker: true })
      .expect(400)
      .expect((res) => {
        expect(res.body.statusCode).toBe(400);
        expect(res.body.message).toEqual(
          expect.arrayContaining([
            expect.stringContaining('hacker'),
          ]),
        );
      });
  });

  it('rejects invalid bodies with a consistent error shape', () => {
    return request(app.getHttpServer())
      .post('/items')
      .send({ price: -5 })
      .expect(400)
      .expect((res) => {
        expect(res.body).toMatchObject({
          statusCode: 400,
          path: '/items',
        });
        expect(res.body.timestamp).toBeDefined();
        expect(res.body.message).toEqual(expect.any(Array));
      });
  });

  it('formats HttpException responses consistently', () => {
    return request(app.getHttpServer())
      .get('/items/teapot')
      .expect(418)
      .expect((res) => {
        expect(res.body).toMatchObject({
          statusCode: 418,
          message: 'I am a teapot',
          path: '/items/teapot',
        });
      });
  });

  it('hides unexpected error details behind a generic 500', () => {
    return request(app.getHttpServer())
      .get('/items/boom')
      .expect(500)
      .expect((res) => {
        expect(res.body).toMatchObject({
          statusCode: 500,
          message: 'Internal server error',
          path: '/items/boom',
        });
        expect(JSON.stringify(res.body)).not.toContain(
          'sensitive internal detail',
        );
      });
  });
});
