import { ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { MulterError } from 'multer';
import { HttpExceptionFilter } from './http-exception.filter.js';

function mockHost() {
  const response = {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
  };
  const request = { method: 'GET', url: '/test' };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;
  return { host, response };
}

describe('HttpExceptionFilter', () => {
  let filter: HttpExceptionFilter;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [HttpExceptionFilter],
    }).compile();
    filter = module.get<HttpExceptionFilter>(HttpExceptionFilter);
  });

  it('formats HttpException responses consistently', () => {
    const { host, response } = mockHost();

    filter.catch(
      new HttpException('Not here', HttpStatus.NOT_FOUND),
      host,
    );

    expect(response.status).toHaveBeenCalledWith(404);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 404,
        message: 'Not here',
        path: '/test',
      }),
    );
  });

  it('keeps validation error message arrays', () => {
    const { host, response } = mockHost();

    filter.catch(
      new HttpException(
        { message: ['name must be a string', 'email is invalid'] },
        HttpStatus.BAD_REQUEST,
      ),
      host,
    );

    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 400,
        message: ['name must be a string', 'email is invalid'],
      }),
    );
  });

  it('returns 413 for multer file size limit errors', () => {
    const { host, response } = mockHost();

    filter.catch(new MulterError('LIMIT_FILE_SIZE'), host);

    expect(response.status).toHaveBeenCalledWith(413);
    expect(response.json).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 413,
        message: 'File too large',
      }),
    );
  });

  it('returns 400 for other multer errors without internal details', () => {
    const { host, response } = mockHost();

    filter.catch(new MulterError('LIMIT_UNEXPECTED_FILE'), host);

    expect(response.status).toHaveBeenCalledWith(400);
    const body = response.json.mock.calls[0][0];
    expect(body.message).toBe('Invalid file upload');
    expect(JSON.stringify(body)).not.toContain('LIMIT_UNEXPECTED_FILE');
  });

  it('hides unexpected error details behind a generic 500', () => {
    const { host, response } = mockHost();

    filter.catch(new Error('db password is hunter2'), host);

    expect(response.status).toHaveBeenCalledWith(500);
    const body = response.json.mock.calls[0][0];
    expect(body.message).toBe('Internal server error');
    expect(JSON.stringify(body)).not.toContain('hunter2');
  });
});
