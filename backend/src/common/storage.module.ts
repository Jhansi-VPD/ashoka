import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Global,
  Injectable,
  Module,
  NotFoundException,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ExamStatus, UserRole } from '@prisma/client';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type { Response } from 'express';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { AuthUser, CurrentUser, Roles } from '../auth/decorators';
import { PrismaService } from '../prisma/prisma.service';
import { ALLOWED_ASSIGNMENT_EXTENSIONS, validateAssignmentFileUpload } from './domain.util';

const DISALLOWED_MIME_FRAGMENTS = ['javascript', 'x-msdownload', 'x-sh', 'x-executable', 'html', 'svg'];

const CONTENT_TYPE_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  csv: 'text/csv; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

@Injectable()
export class StorageService {
  private client: SupabaseClient | null = null;
  readonly bucket: string;
  private localObjects = new Map<string, Buffer>();
  private bucketEnsured = false;
  private readonly localRoot: string;

  constructor() {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
    this.bucket = process.env.SUPABASE_STORAGE_BUCKET || 'ashoka-private-docs';
    this.localRoot = resolve(process.cwd(), '.local-storage', this.bucket);
    if (url && key && !url.includes('[PROJECT-REF]')) {
      this.client = createClient(url, key, { auth: { persistSession: false } });
    }
  }

  normalizeSafeStoragePath(storagePath: string): string {
    const clean = String(storagePath ?? '')
      .replace(/\\/g, '/')
      .replace(/^\/+/, '')
      .trim();
    if (!clean || clean.includes('\0') || clean.split('/').some((seg) => !seg || seg === '.' || seg === '..')) {
      throw new BadRequestException('Invalid storage path');
    }
    return clean;
  }

  private resolveSafeLocalFile(storagePath: string): string {
    const clean = this.normalizeSafeStoragePath(storagePath);
    const full = resolve(this.localRoot, clean);
    if (!full.startsWith(this.localRoot)) {
      throw new BadRequestException('Unsafe storage path');
    }
    return full;
  }

  private async ensurePrivateBucket(): Promise<void> {
    if (!this.client || this.bucketEnsured) return;
    const { data, error } = await this.client.storage.getBucket(this.bucket);
    if (data && !error) {
      this.bucketEnsured = true;
      return;
    }
    const { error: createErr } = await this.client.storage.createBucket(this.bucket, { public: false });
    if (!createErr || /already exists/i.test(createErr.message)) {
      this.bucketEnsured = true;
    }
  }

  buildAuthenticatedDownloadUrl(storagePath: string): string {
    const clean = this.normalizeSafeStoragePath(storagePath);
    return `/api/v1/files/object?bucket=${encodeURIComponent(this.bucket)}&path=${encodeURIComponent(clean)}`;
  }

  async getSignedUrl(storagePath: string, expiresInSeconds = 300): Promise<string> {
    if (!this.client) {
      return this.buildAuthenticatedDownloadUrl(storagePath);
    }
    const { data, error } = await this.client.storage
      .from(this.bucket)
      .createSignedUrl(storagePath, expiresInSeconds);
    if (error || !data?.signedUrl) {
      return this.buildAuthenticatedDownloadUrl(storagePath);
    }
    return data.signedUrl;
  }

  async putObject(storagePath: string, body: Buffer, contentType = 'application/pdf'): Promise<void> {
    if (!body || body.length === 0) {
      throw new BadRequestException('Uploaded file content is empty');
    }
    const clean = this.normalizeSafeStoragePath(storagePath);
    if (!this.client) {
      this.localObjects.set(clean, body);
      try {
        const filePath = this.resolveSafeLocalFile(clean);
        mkdirSync(resolve(filePath, '..'), { recursive: true });
        writeFileSync(filePath, body);
      } catch {
        // In-memory map remains authoritative during test runs if disk is read-only.
      }
      return;
    }
    await this.ensurePrivateBucket();
    const { error } = await this.client.storage
      .from(this.bucket)
      .upload(clean, body, { contentType, upsert: true });
    if (error) {
      throw new Error(`Storage upload failed for ${clean}: ${error.message}`);
    }
  }

  async objectExists(storagePath: string): Promise<boolean> {
    const clean = this.normalizeSafeStoragePath(storagePath);
    if (!this.client) {
      return this.localObjects.has(clean) || existsSync(this.resolveSafeLocalFile(clean));
    }
    const slash = clean.lastIndexOf('/');
    const folder = slash >= 0 ? clean.slice(0, slash) : '';
    const file = slash >= 0 ? clean.slice(slash + 1) : clean;
    const { data, error } = await this.client.storage.from(this.bucket).list(folder, { search: file, limit: 1 });
    if (error || !data) return false;
    return data.some((item) => item.name === file);
  }

  async uploadValidatedBase64(input: {
    folder: string;
    ownerId: string;
    fileName: string;
    contentBase64: string;
    mimeType?: string;
    maxSizeMb?: number;
    allowedExtensions?: string[];
  }): Promise<{ storageUri: string; byteLength: number; ext: string; contentType: string }> {
    const raw = String(input.contentBase64 ?? '').trim();
    const stripped = raw.includes(',') && raw.startsWith('data:') ? raw.split(',').slice(1).join(',') : raw;
    if (!stripped) {
      throw new BadRequestException('Actual file content is required for upload');
    }
    const normalized = stripped.replace(/\s+/g, '');
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(normalized) || normalized.length % 4 !== 0) {
      throw new BadRequestException('Malformed base64 file payload');
    }
    const buffer = Buffer.from(normalized, 'base64');
    if (buffer.length === 0) {
      throw new BadRequestException('Decoded file content cannot be empty');
    }
    const allowed = input.allowedExtensions && input.allowedExtensions.length > 0
      ? input.allowedExtensions
      : ALLOWED_ASSIGNMENT_EXTENSIONS;
    const fileCheck = validateAssignmentFileUpload(input.fileName, buffer.length, input.maxSizeMb ?? 10, allowed);
    if (!fileCheck.valid) {
      throw new BadRequestException(fileCheck.message);
    }
    const mime = (input.mimeType || '').toLowerCase();
    if (mime && DISALLOWED_MIME_FRAGMENTS.some((frag) => mime.includes(frag))) {
      throw new BadRequestException(`Disallowed file MIME type "${mime}"`);
    }
    if (fileCheck.ext === 'pdf' && !buffer.subarray(0, 5).toString('ascii').startsWith('%PDF-')) {
      throw new BadRequestException('Invalid PDF file content');
    }
    const contentType =
      input.mimeType ||
      CONTENT_TYPE_BY_EXT[fileCheck.ext] ||
      'application/octet-stream';
    const storageUri = this.buildPrivateUri(input.folder, input.ownerId, input.fileName);
    await this.putObject(storageUri, buffer, contentType);
    return { storageUri, byteLength: buffer.length, ext: fileCheck.ext, contentType };
  }

  async getLocalObject(storagePath: string): Promise<Buffer | null> {
    const clean = this.normalizeSafeStoragePath(storagePath);
    const inMem = this.localObjects.get(clean);
    if (inMem) return inMem;
    const diskPath = this.resolveSafeLocalFile(clean);
    if (existsSync(diskPath)) {
      const buf = readFileSync(diskPath);
      this.localObjects.set(clean, buf);
      return buf;
    }
    return null;
  }

  async getObjectBuffer(storagePath: string): Promise<{ buffer: Buffer; contentType: string; fileName: string } | null> {
    const clean = this.normalizeSafeStoragePath(storagePath);
    const fileName = basename(clean) || 'document.bin';
    const ext = fileName.includes('.') ? fileName.split('.').pop()!.toLowerCase() : '';
    const contentType = CONTENT_TYPE_BY_EXT[ext] ?? 'application/octet-stream';

    if (!this.client) {
      const buf = await this.getLocalObject(clean);
      return buf ? { buffer: buf, contentType, fileName } : null;
    }

    const { data, error } = await this.client.storage.from(this.bucket).download(clean);
    if (error || !data) {
      const localFallback = await this.getLocalObject(clean);
      return localFallback ? { buffer: localFallback, contentType, fileName } : null;
    }
    const arr = await data.arrayBuffer();
    return { buffer: Buffer.from(arr), contentType, fileName };
  }

  buildPrivateUri(folder: string, ownerId: string, fileName: string): string {
    return `${folder}/${ownerId}/${Date.now()}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  }
}

@ApiTags('Private File Downloads')
@ApiBearerAuth()
@Controller('files')
export class FilesController {
  constructor(
    private readonly storage: StorageService,
    private readonly prisma: PrismaService
  ) {}

  private async assertAccess(user: AuthUser, cleanPath: string): Promise<void> {
    const parts = cleanPath.split('/');
    if (parts.length < 3) {
      throw new ForbiddenException('Invalid private file reference');
    }
    const [folder, ownerId] = parts;

    if (user.role === UserRole.SUPER_ADMIN) {
      return;
    }

    if (user.role === UserRole.STUDENT) {
      if (!user.studentId) throw new ForbiddenException('Student profile not linked');
      if (folder === 'assignments' || folder === 'assignment-materials') {
        const recipient = await this.prisma.assignmentRecipient.findFirst({
          where: {
            studentId: user.studentId,
            assignment: { attachments: { some: { storageKey: cleanPath } } },
          },
          select: { id: true },
        });
        if (!recipient) throw new ForbiddenException('Not authorized to access this assignment attachment');
        return;
      }
      if (ownerId !== user.studentId) {
        throw new ForbiddenException('Students may only download their own files');
      }
      if (folder === 'hall-tickets') {
        const ticket = await this.prisma.hallTicket.findFirst({
          where: { studentId: user.studentId, documentUri: cleanPath, status: { in: ['Published', 'Verified'] } },
          select: { id: true },
        });
        if (!ticket) throw new ForbiddenException('Hall ticket is not published or accessible');
      } else if (folder === 'marks-memos') {
        const memo = await this.prisma.marksMemo.findFirst({
          where: { studentId: user.studentId, documentUri: cleanPath, exam: { status: ExamStatus.RESULTS_PUBLISHED } },
          select: { id: true },
        });
        if (!memo) throw new ForbiddenException('Marks memo is not published');
      } else if (folder === 'certificates') {
        const cert = await this.prisma.certificate.findFirst({
          where: { studentId: user.studentId, storageUri: cleanPath },
          select: { id: true },
        });
        if (!cert) throw new ForbiddenException('Certificate not found');
      }
      return;
    }

    if (user.role === UserRole.FACULTY) {
      if (!user.facultyId) throw new ForbiddenException('Faculty profile not linked');
      if ((folder === 'assignments' || folder === 'assignment-materials') && ownerId === user.facultyId) {
        return;
      }
      if (folder === 'assignment-submissions') {
        const sub = await this.prisma.assignmentSubmission.findFirst({
          where: {
            studentId: ownerId,
            files: { some: { storageKey: cleanPath } },
            assignment: { facultyId: user.facultyId },
          },
          select: { id: true },
        });
        if (sub) return;
      }
      if (folder === 'student-documents') {
        const docSub = await this.prisma.studentDocumentSubmission.findFirst({
          where: { studentId: ownerId, storageUri: cleanPath },
          include: { student: { select: { batchId: true } }, request: { select: { createdBy: true, targetBatchId: true } } },
        });
        if (docSub) {
          const alloc = await this.prisma.facultyAllocation.findFirst({
            where: {
              facultyId: user.facultyId,
              status: 'Active',
              batchId: docSub.student.batchId,
            },
            select: { id: true },
          });
          if (alloc || docSub.request.createdBy === user.name) return;
        }
      }
      throw new ForbiddenException('Faculty is not authorized to access this private file');
    }

    if (user.role === UserRole.ACCOUNTS && folder === 'receipts') {
      return;
    }

    if (user.role === UserRole.EXAMINATION && (folder === 'hall-tickets' || folder === 'marks-memos')) {
      return;
    }

    throw new ForbiddenException('Role not authorized to access this file');
  }

  @Roles(UserRole.SUPER_ADMIN, UserRole.EXAMINATION, UserRole.ACCOUNTS, UserRole.FACULTY, UserRole.STUDENT)
  @Get('object')
  async downloadPrivateObject(
    @CurrentUser() user: AuthUser,
    @Query('path') rawPath: string,
    @Res() res: Response
  ) {
    const cleanPath = this.storage.normalizeSafeStoragePath(rawPath);
    await this.assertAccess(user, cleanPath);
    const obj = await this.storage.getObjectBuffer(cleanPath);
    if (!obj) {
      throw new NotFoundException('Requested file was not found in private storage');
    }
    res.setHeader('Content-Type', obj.contentType);
    res.setHeader('Content-Disposition', `inline; filename="${obj.fileName.replace(/"/g, '')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(obj.buffer);
  }
}

@Global()
@Module({
  controllers: [FilesController],
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
