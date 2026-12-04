import { BadRequestException, Global, Injectable, Module } from '@nestjs/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { ALLOWED_ASSIGNMENT_EXTENSIONS, validateAssignmentFileUpload } from './domain.util';

const DISALLOWED_MIME_FRAGMENTS = ['javascript', 'x-msdownload', 'x-sh', 'x-executable', 'html', 'svg'];

@Injectable()
export class StorageService {
  private client: SupabaseClient | null = null;
  private bucket: string;
  private localObjects = new Map<string, Buffer>();
  private bucketEnsured = false;

  constructor() {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
    this.bucket = process.env.SUPABASE_STORAGE_BUCKET || 'ashoka-private-docs';
    if (url && key && !url.includes('[PROJECT-REF]')) {
      this.client = createClient(url, key, { auth: { persistSession: false } });
    }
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

  async getSignedUrl(storagePath: string, expiresInSeconds = 300): Promise<string> {
    if (!this.client) {
      return `local-private://${this.bucket}/${storagePath}`;
    }
    const { data, error } = await this.client.storage
      .from(this.bucket)
      .createSignedUrl(storagePath, expiresInSeconds);
    if (error || !data?.signedUrl) {
      return `private-ref://${this.bucket}/${storagePath}`;
    }
    return data.signedUrl;
  }

  async putObject(storagePath: string, body: Buffer, contentType = 'application/pdf'): Promise<void> {
    if (!body || body.length === 0) {
      throw new BadRequestException('Uploaded file content is empty');
    }
    if (!this.client) {
      this.localObjects.set(storagePath, body);
      return;
    }
    await this.ensurePrivateBucket();
    const { error } = await this.client.storage
      .from(this.bucket)
      .upload(storagePath, body, { contentType, upsert: true });
    if (error) {
      throw new Error(`Storage upload failed for ${storagePath}: ${error.message}`);
    }
  }

  async objectExists(storagePath: string): Promise<boolean> {
    if (!this.client) {
      return this.localObjects.has(storagePath);
    }
    const slash = storagePath.lastIndexOf('/');
    const folder = slash >= 0 ? storagePath.slice(0, slash) : '';
    const file = slash >= 0 ? storagePath.slice(slash + 1) : storagePath;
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
      (fileCheck.ext === 'pdf'
        ? 'application/pdf'
        : fileCheck.ext === 'png'
          ? 'image/png'
          : fileCheck.ext === 'jpg' || fileCheck.ext === 'jpeg'
            ? 'image/jpeg'
            : 'application/octet-stream');
    const storageUri = this.buildPrivateUri(input.folder, input.ownerId, input.fileName);
    await this.putObject(storageUri, buffer, contentType);
    return { storageUri, byteLength: buffer.length, ext: fileCheck.ext, contentType };
  }

  async getLocalObject(storagePath: string): Promise<Buffer | null> {
    return this.localObjects.get(storagePath) ?? null;
  }

  buildPrivateUri(folder: string, ownerId: string, fileName: string): string {
    return `${folder}/${ownerId}/${Date.now()}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
  }
}

@Global()
@Module({
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
