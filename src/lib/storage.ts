import { randomUUID } from 'node:crypto';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

import { env } from '@/env';

export const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/aac',
  'audio/x-m4a',
] as const;

export type AllowedAudioMimeType = (typeof ALLOWED_AUDIO_MIME_TYPES)[number];

const ALLOWED_AUDIO_MIME_SET: ReadonlySet<string> = new Set(
  ALLOWED_AUDIO_MIME_TYPES,
);

export const MAX_PRESIGNED_GET_TTL_SEC = 900;
export const MAX_PRESIGNED_PUT_TTL_SEC = 900;

export type StorageKeyPrefix = 'submissions' | 'voice-notes' | 'mad-lab';

export type StorageEnvInput = Readonly<{
  endpoint?: string;
  region?: string;
  bucket?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
}>;

export type StorageConfig = Readonly<{
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  forcePathStyle: boolean;
}>;

export type HeadAudioObjectResult =
  | Readonly<{
      exists: true;
      contentLength: number | null;
      contentType: string | null;
      etag: string | null;
    }>
  | Readonly<{ exists: false }>;

/** Normalizes a MIME type string by removing parameters (e.g. `;codecs=opus`) and lowercasing. */
export function normalizeMimeType(raw: string): string {
  const base = raw.split(';', 1)[0] ?? '';
  return base.trim().toLowerCase();
}

export function isAllowedAudioMimeType(
  raw: string,
): raw is AllowedAudioMimeType {
  return ALLOWED_AUDIO_MIME_SET.has(normalizeMimeType(raw));
}

function assertAllowedMimeType(raw: string): string {
  const normalized = normalizeMimeType(raw);
  if (!ALLOWED_AUDIO_MIME_SET.has(normalized)) {
    throw new Error(`Unsupported audio MIME type: ${raw}`);
  }
  return normalized;
}

/** Resolves a presigned GET TTL in seconds, bounded strictly to `1..900` (15 minutes max). */
export function resolvePresignedGetTtl(requestedSec?: number): number {
  const value = requestedSec ?? env.PRESIGNED_GET_TTL_SEC;
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`Presigned GET TTL must be an integer >= 1: ${value}`);
  }
  return Math.min(value, MAX_PRESIGNED_GET_TTL_SEC);
}

/** Resolves a presigned PUT TTL in seconds, bounded strictly to `1..900` (15 minutes max). */
export function resolvePresignedPutTtl(requestedSec?: number): number {
  const value = requestedSec ?? env.PRESIGNED_PUT_TTL_SEC;
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`Presigned PUT TTL must be an integer >= 1: ${value}`);
  }
  return Math.min(value, MAX_PRESIGNED_PUT_TTL_SEC);
}

/** Generates a random UUID-backed object key (never derived from user or submission IDs). */
export function generateStorageObjectKey(prefix: StorageKeyPrefix): string {
  return `${prefix}/${randomUUID()}`;
}

function resolveStringOverride(
  overrides: StorageEnvInput | undefined,
  key: 'endpoint' | 'bucket' | 'accessKeyId' | 'secretAccessKey',
  fallback: string | undefined,
): string | undefined {
  if (overrides && key in overrides) {
    return overrides[key];
  }
  return fallback;
}

/** Resolves S3-compatible storage config and fails closed when any required setting is missing. */
export function getStorageConfig(overrides?: StorageEnvInput): StorageConfig {
  const endpoint = resolveStringOverride(
    overrides,
    'endpoint',
    env.S3_ENDPOINT,
  );
  const region = overrides?.region ?? env.S3_REGION;
  const bucket = resolveStringOverride(overrides, 'bucket', env.S3_BUCKET);
  const accessKeyId = resolveStringOverride(
    overrides,
    'accessKeyId',
    env.S3_ACCESS_KEY_ID,
  );
  const secretAccessKey = resolveStringOverride(
    overrides,
    'secretAccessKey',
    env.S3_SECRET_ACCESS_KEY,
  );
  const forcePathStyle = overrides?.forcePathStyle ?? env.S3_FORCE_PATH_STYLE;

  const missing: string[] = [];
  if (!endpoint) missing.push('S3_ENDPOINT');
  if (!bucket) missing.push('S3_BUCKET');
  if (!accessKeyId) missing.push('S3_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('S3_SECRET_ACCESS_KEY');

  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    throw new Error(
      `Object storage is not configured. Missing required env vars: ${missing.join(', ')}`,
    );
  }

  return {
    endpoint,
    region,
    bucket,
    accessKeyId,
    secretAccessKey,
    forcePathStyle,
  };
}

const globalForS3 = globalThis as unknown as {
  s3Client: S3Client | undefined;
};

export function createS3Client(config?: StorageConfig): S3Client {
  if (config) {
    return new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  if (!globalForS3.s3Client) {
    const resolved = getStorageConfig();
    globalForS3.s3Client = new S3Client({
      region: resolved.region,
      endpoint: resolved.endpoint,
      forcePathStyle: resolved.forcePathStyle,
      credentials: {
        accessKeyId: resolved.accessKeyId,
        secretAccessKey: resolved.secretAccessKey,
      },
    });
  }

  return globalForS3.s3Client;
}

export async function createPresignedPutUrl(
  params: Readonly<{
    key: string;
    contentType: string;
    expiresInSec?: number;
  }>,
  options?: Readonly<{ client?: S3Client; bucket?: string }>,
): Promise<string> {
  const mimeType = assertAllowedMimeType(params.contentType);
  const bucket = options?.bucket ?? getStorageConfig().bucket;
  const client = options?.client ?? createS3Client();
  const expiresIn = resolvePresignedPutTtl(params.expiresInSec);

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: params.key,
    ContentType: mimeType,
  });

  return getSignedUrl(client, command, { expiresIn });
}

export async function createPresignedGetUrl(
  params: Readonly<{
    key: string;
    expiresInSec?: number;
  }>,
  options?: Readonly<{ client?: S3Client; bucket?: string }>,
): Promise<string> {
  const bucket = options?.bucket ?? getStorageConfig().bucket;
  const client = options?.client ?? createS3Client();
  const expiresIn = resolvePresignedGetTtl(params.expiresInSec);

  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: params.key,
  });

  return getSignedUrl(client, command, { expiresIn });
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const maybeError = error as {
    name?: string;
    $metadata?: { httpStatusCode?: number };
  };
  return (
    maybeError.name === 'NotFound' ||
    maybeError.name === 'NoSuchKey' ||
    maybeError.$metadata?.httpStatusCode === 404
  );
}

export async function headAudioObject(
  key: string,
  options?: Readonly<{ client?: S3Client; bucket?: string }>,
): Promise<HeadAudioObjectResult> {
  const bucket = options?.bucket ?? getStorageConfig().bucket;
  const client = options?.client ?? createS3Client();

  try {
    const response = await client.send(
      new HeadObjectCommand({ Bucket: bucket, Key: key }),
    );
    return {
      exists: true,
      contentLength:
        typeof response.ContentLength === 'number'
          ? response.ContentLength
          : null,
      contentType: response.ContentType ?? null,
      etag: response.ETag ?? null,
    };
  } catch (error) {
    if (isNotFoundError(error)) {
      return { exists: false };
    }
    throw error;
  }
}

export async function deleteAudioObject(
  key: string,
  options?: Readonly<{ client?: S3Client; bucket?: string }>,
): Promise<void> {
  const bucket = options?.bucket ?? getStorageConfig().bucket;
  const client = options?.client ?? createS3Client();

  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

export async function putAudioObjectBytes(
  params: Readonly<{
    key: string;
    contentType: string;
    body: Uint8Array;
  }>,
  options?: Readonly<{ client?: S3Client; bucket?: string }>,
): Promise<void> {
  const mimeType = assertAllowedMimeType(params.contentType);
  const bucket = options?.bucket ?? getStorageConfig().bucket;
  const client = options?.client ?? createS3Client();

  await client.send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: params.key,
      ContentType: mimeType,
      Body: params.body,
    }),
  );
}

export async function getAudioObjectBytes(
  key: string,
  options?: Readonly<{ client?: S3Client; bucket?: string }>,
): Promise<Uint8Array> {
  const bucket = options?.bucket ?? getStorageConfig().bucket;
  const client = options?.client ?? createS3Client();

  const response = await client.send(
    new GetObjectCommand({ Bucket: bucket, Key: key }),
  );
  if (!response.Body) {
    throw new Error(`Empty response body for object key: ${key}`);
  }
  return response.Body.transformToByteArray();
}
