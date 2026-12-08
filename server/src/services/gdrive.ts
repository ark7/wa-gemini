import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AppRepository } from '../db/repositories.js';
import type { MediaType } from '../types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export type BrowseMediaFilter = 'all' | MediaType;

export interface ServiceAccountCredentials {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  driveId?: string;
  parents?: string[];
  thumbnailLink?: string;
  mediaType?: MediaType;
}

export interface DriveBrowseResult {
  folder: DriveFileItem;
  parentId: string | null;
  folders: DriveFileItem[];
  files: DriveFileItem[];
  sharedDrives: Array<{ id: string; name: string }>;
}

export function classifyMediaType(mimeType: string, fileName?: string): MediaType {
  const mime = (mimeType || '').toLowerCase();
  const ext = (fileName || '').toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|svg)$/.test(ext)) {
    return 'image';
  }
  if (mime.startsWith('video/') || /\.(mp4|mov|webm|mkv|avi|3gp)$/.test(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || /\.(mp3|ogg|opus|m4a|wav|aac|oga)$/.test(ext)) {
    return 'audio';
  }
  if (mime === 'application/pdf' || ext.endsWith('.pdf')) {
    return 'pdf';
  }
  return 'document';
}

function toBase64Url(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

export function parseServiceAccountJson(raw: string): ServiceAccountCredentials {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Service Account JSON belum diisi.');
  }
  let parsed: Partial<ServiceAccountCredentials>;
  try {
    parsed = JSON.parse(trimmed) as Partial<ServiceAccountCredentials>;
  } catch {
    throw new Error('Format Service Account JSON tidak valid.');
  }
  if (!parsed.client_email || !parsed.private_key) {
    throw new Error('Service Account JSON wajib memiliki "client_email" dan "private_key".');
  }
  return {
    client_email: String(parsed.client_email),
    private_key: String(parsed.private_key).replace(/\\n/g, '\n'),
    token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
  };
}

export function parseGoogleOAuthClientJson(raw: string): {
  clientId: string;
  clientSecret: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('File JSON OAuth Client kosong.');
  }
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    throw new Error('Format file JSON OAuth Google tidak valid.');
  }

  const section =
    (parsed.installed as Record<string, unknown> | undefined) ||
    (parsed.web as Record<string, unknown> | undefined) ||
    parsed;
  const clientId = String(section?.client_id || '').trim();
  const clientSecret = String(section?.client_secret || '').trim();
  if (!clientId) {
    throw new Error(
      'File JSON wajib mengandung "client_id" (unduh dari Google Cloud Console > Credentials > OAuth Client ID).',
    );
  }
  return { clientId, clientSecret };
}

export function createServiceAccountJwt(
  sa: ServiceAccountCredentials,
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const header = toBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = toBase64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/drive',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const signingInput = `${header}.${payload}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(sa.private_key);
  return `${signingInput}.${toBase64Url(signature)}`;
}

export class GoogleDriveService {
  private cachedToken: { token: string; expiresAt: number } | null = null;
  private readonly pendingOAuthStates = new Map<
    string,
    { codeVerifier: string; redirectUri: string; expiresAt: number }
  >();

  constructor(private readonly repo: AppRepository) {}

  clearTokenCache() {
    this.cachedToken = null;
  }

  private resolveBundledOAuthClient(): { clientId: string; clientSecret: string } | null {
    const rawEnvJson = process.env.GOOGLE_OAUTH_CLIENT_JSON?.trim();
    if (rawEnvJson) {
      try {
        return parseGoogleOAuthClientJson(rawEnvJson);
      } catch {
        return null;
      }
    }

    const envClientId = process.env.GOOGLE_OAUTH_CLIENT_ID?.trim();
    if (envClientId) {
      return {
        clientId: envClientId,
        clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || '',
      };
    }

    if (process.env.WA_GEMINI_OAUTH_JSON_PATH !== undefined) {
      const explicitPath = process.env.WA_GEMINI_OAUTH_JSON_PATH.trim();
      if (!explicitPath || !fs.existsSync(explicitPath)) {
        return null;
      }
      try {
        return parseGoogleOAuthClientJson(fs.readFileSync(explicitPath, 'utf8'));
      } catch {
        return null;
      }
    }

    const envProjectRoot = process.env.WA_GEMINI_PROJECT_ROOT?.trim();
    const candidates = [
      envProjectRoot
        ? path.join(path.resolve(envProjectRoot), 'config', 'google-oauth-client.json')
        : '',
      path.resolve(__dirname, '..', '..', '..', 'config', 'google-oauth-client.json'),
      path.resolve(process.cwd(), '..', 'config', 'google-oauth-client.json'),
      path.resolve(process.cwd(), 'config', 'google-oauth-client.json'),
    ].filter(Boolean);
    for (const candidate of candidates) {
      if (!fs.existsSync(candidate)) continue;
      try {
        return parseGoogleOAuthClientJson(fs.readFileSync(candidate, 'utf8'));
      } catch {
        // Ignore malformed bundled file and keep checking fallbacks
      }
    }
    return null;
  }

  private resolveOAuthClientConfig(): {
    clientId: string;
    clientSecret: string;
    source: 'custom' | 'bundled' | 'none';
    bundled: boolean;
  } {
    const bundledCreds = this.resolveBundledOAuthClient();
    const bundled = Boolean(bundledCreds?.clientId);
    const settings = this.repo.getSettings();
    const customClientId = settings.gdrive_oauth_client_id?.trim() || '';
    const customClientSecret = settings.gdrive_oauth_client_secret?.trim() || '';

    if (customClientId) {
      return {
        clientId: customClientId,
        clientSecret: customClientSecret,
        source: 'custom',
        bundled,
      };
    }
    if (bundledCreds?.clientId) {
      return {
        clientId: bundledCreds.clientId,
        clientSecret: bundledCreds.clientSecret,
        source: 'bundled',
        bundled: true,
      };
    }
    return {
      clientId: '',
      clientSecret: '',
      source: 'none',
      bundled: false,
    };
  }

  getOAuthClientMeta(): {
    clientId: string;
    clientSecretSet: boolean;
    bundled: boolean;
    source: 'custom' | 'bundled' | 'none';
  } {
    const resolved = this.resolveOAuthClientConfig();
    return {
      clientId: resolved.clientId,
      clientSecretSet: Boolean(resolved.clientSecret),
      bundled: resolved.bundled,
      source: resolved.source,
    };
  }

  private pruneExpiredStates() {
    const now = Date.now();
    for (const [key, val] of this.pendingOAuthStates.entries()) {
      if (now > val.expiresAt) {
        this.pendingOAuthStates.delete(key);
      }
    }
  }

  getOAuthConsentUrl(redirectUri: string): { url: string; state: string } {
    this.pruneExpiredStates();
    const { clientId } = this.resolveOAuthClientConfig();
    if (!clientId) {
      throw new Error(
        'OAuth Client ID belum diisi. Upload file client_secret.json atau isi Client ID terlebih dahulu.',
      );
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

    this.pendingOAuthStates.set(state, {
      codeVerifier,
      redirectUri,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'openid email profile https://www.googleapis.com/auth/drive',
      access_type: 'offline',
      prompt: 'consent select_account',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });
    return {
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      state,
    };
  }

  private async fetchGoogleUserProfile(accessToken: string): Promise<{
    email: string;
    name: string;
    picture: string;
  }> {
    try {
      const resp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!resp.ok) {
        return { email: '', name: '', picture: '' };
      }
      const profile = (await resp.json()) as {
        email?: string;
        name?: string;
        picture?: string;
      };
      return {
        email: String(profile.email || '').trim(),
        name: String(profile.name || '').trim(),
        picture: String(profile.picture || '').trim(),
      };
    } catch {
      return { email: '', name: '', picture: '' };
    }
  }

  async exchangeOAuthCode(
    code: string,
    redirectUri: string,
    state?: string,
  ): Promise<{ connected: boolean; email: string; name: string; picture: string }> {
    this.pruneExpiredStates();
    if (!state) {
      throw new Error(
        'Parameter state Google Sign-In tidak ditemukan. Silakan klik "Sign in with Google" ulang.',
      );
    }
    const pending = this.pendingOAuthStates.get(state);
    this.pendingOAuthStates.delete(state);
    if (!pending || Date.now() > pending.expiresAt) {
      throw new Error(
        'Sesi Google Sign-In tidak valid atau sudah kedaluwarsa. Silakan klik "Sign in with Google" lagi.',
      );
    }

    const { clientId, clientSecret } = this.resolveOAuthClientConfig();
    if (!clientId) {
      throw new Error('OAuth Client ID belum diisi.');
    }

    const tokenBody = new URLSearchParams({
      code,
      client_id: clientId,
      redirect_uri: pending.redirectUri || redirectUri,
      grant_type: 'authorization_code',
      code_verifier: pending.codeVerifier,
    });
    if (clientSecret) {
      tokenBody.set('client_secret', clientSecret);
    }

    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenBody,
    });

    const data = (await resp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!resp.ok || !data.access_token) {
      throw new Error(
        `Google Sign-In token exchange gagal: ${data.error_description || data.error || resp.status}`,
      );
    }

    const profile = await this.fetchGoogleUserProfile(data.access_token);
    const updatePatch: Record<string, string> = {
      gdrive_auth_mode: 'oauth',
      gdrive_oauth_email: profile.email,
      gdrive_oauth_name: profile.name,
      gdrive_oauth_picture: profile.picture,
    };
    if (data.refresh_token) {
      updatePatch.gdrive_oauth_refresh_token = data.refresh_token;
    }
    this.repo.updateSettings(updatePatch);

    this.cachedToken = {
      token: data.access_token,
      expiresAt: Date.now() + ((data.expires_in || 3600) - 60) * 1000,
    };
    return {
      connected: true,
      email: profile.email,
      name: profile.name,
      picture: profile.picture,
    };
  }

  async revokeAndDisconnect(): Promise<void> {
    const settings = this.repo.getSettings();
    const tokenToRevoke =
      settings.gdrive_oauth_refresh_token?.trim() || this.cachedToken?.token || '';
    if (tokenToRevoke) {
      try {
        await fetch(
          `https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(tokenToRevoke)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          },
        );
      } catch {
        // Best-effort token revocation; clear local credentials regardless
      }
    }

    this.repo.updateSettings({
      gdrive_auth_mode: 'oauth',
      gdrive_oauth_refresh_token: '',
      gdrive_oauth_email: '',
      gdrive_oauth_name: '',
      gdrive_oauth_picture: '',
    });
    this.clearTokenCache();
  }

  async createWorkspaceRootFolder(name = 'WA-Gemini-Workspace'): Promise<DriveFileItem> {
    const cleanName = name.trim() || 'WA-Gemini-Workspace';
    const folder = await this.ensureSubfolder('root', cleanName);
    this.repo.updateSettings({ gdrive_root_folder_id: folder.id });
    return folder;
  }

  async getAccessToken(): Promise<string> {
    if (this.cachedToken && Date.now() < this.cachedToken.expiresAt) {
      return this.cachedToken.token;
    }

    const settings = this.repo.getSettings();
    const { clientId, clientSecret } = this.resolveOAuthClientConfig();
    const refreshToken = settings.gdrive_oauth_refresh_token?.trim();
    if (!clientId || !refreshToken) {
      throw new Error('Akun Google belum login. Klik "Sign in with Google" terlebih dahulu.');
    }

    const body = new URLSearchParams({
      client_id: clientId,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    if (clientSecret) {
      body.set('client_secret', clientSecret);
    }

    const resp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    const data = (await resp.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };
    if (!resp.ok || !data.access_token) {
      throw new Error(
        `Refresh token Google Sign-In gagal: ${data.error_description || data.error || resp.status}`,
      );
    }
    this.cachedToken = {
      token: data.access_token,
      expiresAt: Date.now() + ((data.expires_in || 3600) - 60) * 1000,
    };
    return data.access_token;
  }

  private async driveFetch(url: string, init?: RequestInit): Promise<Response> {
    const token = await this.getAccessToken();
    const resp = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(init?.headers || {}),
      },
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Google Drive API error (${resp.status}): ${errText.slice(0, 300)}`);
    }
    return resp;
  }

  async getFolderInfo(folderId: string): Promise<DriveFileItem> {
    const cleanId = folderId.trim();
    if (!cleanId) throw new Error('Folder ID / Shared Drive ID belum diisi.');
    if (cleanId === 'root') {
      return {
        id: 'root',
        name: 'My Drive',
        mimeType: 'application/vnd.google-apps.folder',
      };
    }
    const params = new URLSearchParams({
      fields: 'id,name,mimeType,driveId,parents',
      supportsAllDrives: 'true',
    });
    const resp = await this.driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?${params.toString()}`,
    );
    return (await resp.json()) as DriveFileItem;
  }

  async getFileMetadata(fileId: string): Promise<DriveFileItem> {
    const cleanId = fileId.trim();
    if (!cleanId) throw new Error('File ID tidak valid.');
    const params = new URLSearchParams({
      fields: 'id,name,mimeType,size,modifiedTime,driveId,parents,thumbnailLink',
      supportsAllDrives: 'true',
    });
    const resp = await this.driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cleanId)}?${params.toString()}`,
    );
    const meta = (await resp.json()) as DriveFileItem;
    return {
      ...meta,
      mediaType: classifyMediaType(meta.mimeType, meta.name),
    };
  }

  async listSharedDrives(): Promise<Array<{ id: string; name: string }>> {
    try {
      const params = new URLSearchParams({
        pageSize: '50',
        fields: 'drives(id,name)',
      });
      const resp = await this.driveFetch(
        `https://www.googleapis.com/drive/v3/drives?${params.toString()}`,
      );
      const data = (await resp.json()) as { drives?: Array<{ id: string; name: string }> };
      return data.drives || [];
    } catch {
      return [];
    }
  }

  async browseFolder(options?: {
    folderId?: string;
    q?: string;
    mediaFilter?: BrowseMediaFilter;
  }): Promise<DriveBrowseResult> {
    const settings = this.repo.getSettings();
    const targetId =
      options?.folderId?.trim() ||
      settings.gdrive_media_folder_id?.trim() ||
      settings.gdrive_root_folder_id?.trim() ||
      'root';

    const [folder, sharedDrives] = await Promise.all([
      this.getFolderInfo(targetId),
      this.listSharedDrives(),
    ]);

    const escapedParent = targetId.replace(/'/g, "\\'");
    const parts = [
      `'${escapedParent}' in parents`,
      'trashed = false',
      "(mimeType = 'application/vnd.google-apps.folder' or mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/vnd.google-apps.spreadsheet' or not mimeType contains 'application/vnd.google-apps.')",
    ];
    if (options?.q?.trim()) {
      const escapedSearch = options.q.trim().replace(/'/g, "\\'");
      parts.push(`name contains '${escapedSearch}'`);
    }

    const params = new URLSearchParams({
      q: parts.join(' and '),
      fields: 'files(id,name,mimeType,size,modifiedTime,driveId,parents,thumbnailLink)',
      orderBy: 'folder,name',
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });

    const resp = await this.driveFetch(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    );
    const data = (await resp.json()) as { files?: DriveFileItem[] };
    const allItems = data.files || [];

    const folders: DriveFileItem[] = [];
    const files: DriveFileItem[] = [];
    const filter = options?.mediaFilter || 'all';

    for (const item of allItems) {
      if (item.mimeType === 'application/vnd.google-apps.folder') {
        folders.push(item);
      } else {
        const mediaType = classifyMediaType(item.mimeType, item.name);
        if (filter === 'all' || filter === mediaType) {
          files.push({ ...item, mediaType });
        }
      }
    }

    const parentId =
      targetId === 'root' ? null : folder.parents?.[0] || 'root';

    return {
      folder,
      parentId,
      folders,
      files,
      sharedDrives,
    };
  }

  async listFiles(folderId: string): Promise<DriveFileItem[]> {
    const q = `'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`;
    const params = new URLSearchParams({
      q,
      fields: 'files(id,name,mimeType,size,modifiedTime,driveId)',
      orderBy: 'modifiedTime desc',
      pageSize: '200',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    const resp = await this.driveFetch(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    );
    const data = (await resp.json()) as { files?: DriveFileItem[] };
    return data.files || [];
  }

  async ensureSubfolder(parentId: string, name: string): Promise<DriveFileItem> {
    const escapedName = name.replace(/'/g, "\\'");
    const q = `'${parentId.replace(/'/g, "\\'")}' in parents and name = '${escapedName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const params = new URLSearchParams({
      q,
      fields: 'files(id,name,mimeType,driveId)',
      supportsAllDrives: 'true',
      includeItemsFromAllDrives: 'true',
    });
    const listResp = await this.driveFetch(
      `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    );
    const listData = (await listResp.json()) as { files?: DriveFileItem[] };
    if (listData.files && listData.files.length > 0) {
      return listData.files[0];
    }

    const createResp = await this.driveFetch(
      'https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name,mimeType,driveId',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          mimeType: 'application/vnd.google-apps.folder',
          parents: [parentId],
        }),
      },
    );
    return (await createResp.json()) as DriveFileItem;
  }

  async uploadFile(input: {
    parentId: string;
    name: string;
    mimeType: string;
    content: Buffer | string;
    existingFileId?: string;
  }): Promise<DriveFileItem> {
    const boundary = `wa_gemini_boundary_${crypto.randomUUID().replace(/-/g, '')}`;
    const bodyBuffer =
      typeof input.content === 'string' ? Buffer.from(input.content, 'utf8') : input.content;

    const metadata = input.existingFileId
      ? { name: input.name, mimeType: input.mimeType }
      : { name: input.name, mimeType: input.mimeType, parents: [input.parentId] };

    const part1 = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\nContent-Type: ${input.mimeType}\r\n\r\n`,
      'utf8',
    );
    const partEnd = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const multipartBody = Buffer.concat([part1, bodyBuffer, partEnd]);

    const url = input.existingFileId
      ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(input.existingFileId)}?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,size,modifiedTime`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,size,modifiedTime';

    const resp = await this.driveFetch(url, {
      method: input.existingFileId ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBody,
    });
    return (await resp.json()) as DriveFileItem;
  }

  async downloadFile(fileId: string): Promise<Buffer> {
    const resp = await this.driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
    );
    const arr = await resp.arrayBuffer();
    return Buffer.from(arr);
  }

  async exportFile(fileId: string, exportMimeType: string): Promise<Buffer> {
    const params = new URLSearchParams({
      mimeType: exportMimeType,
    });
    const resp = await this.driveFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}/export?${params.toString()}`,
    );
    const arr = await resp.arrayBuffer();
    return Buffer.from(arr);
  }
}
