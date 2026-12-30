import { Controller, Get, Inject, Param, Res } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ModuleScope, Public } from '../../core/auth/decorators.js';
import { NotFoundError } from '../../core/http/errors.js';
import { PrismaService } from '../../core/prisma/prisma.service.js';
import { STORAGE_DRIVER, type StorageDriver } from '../../core/storage/storage.driver.js';

/**
 * Serves objects marked `visibility: 'public'` and `status: 'ready'` from the configured public
 * bucket (so a single private bucket works at zero cost without public bucket ACLs). Private file
 * keys are never served here even when both buckets point to the same underlying S3 bucket.
 */
@ApiTags('files')
@Controller('public-files')
@ModuleScope('files')
export class PublicFilesController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_DRIVER) private readonly storage: StorageDriver,
  ) {}

  @Public()
  @Get('{*key}')
  async serve(@Param('key') rawKey: string | string[], @Res() res: Response): Promise<void> {
    const joined = Array.isArray(rawKey) ? rawKey.join('/') : rawKey;
    const key = joined
      .split('/')
      .map((part) => {
        try {
          return decodeURIComponent(part);
        } catch {
          return part;
        }
      })
      .join('/');

    if (!key || key.includes('..') || key.includes('\\') || key.startsWith('/')) {
      throw new NotFoundError('File not found');
    }

    const record = await this.prisma.file.findFirst({
      where: { key, visibility: 'public', status: 'ready' },
      select: { key: true, mime: true },
    });
    if (!record) throw new NotFoundError('File not found');

    const object = await this.storage.read('public', record.key);
    if (!object) throw new NotFoundError('File not found');

    res.setHeader('Content-Type', record.mime || object.mime || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.status(200).send(Buffer.from(object.body));
  }
}
