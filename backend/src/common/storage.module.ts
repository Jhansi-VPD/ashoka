import { Global, Injectable, Module } from '@nestjs/common';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

@Injectable()
export class StorageService {
  private client: SupabaseClient | null = null;
  private bucket: string;

  constructor() {
    const url = process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
    this.bucket = process.env.SUPABASE_STORAGE_BUCKET || 'ashoka-private-docs';
    if (url && key && !url.includes('[PROJECT-REF]')) {
      this.client = createClient(url, key, { auth: { persistSession: false } });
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
