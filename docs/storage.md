# Object Storage Setup (S3-Compatible / Cloudflare R2 / MinIO)

Phase 1 uses standard S3-compatible APIs via `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` (no vendor-specific SDKs or Supabase Storage).

---

## 1. Environment Variables

Configure these server-only variables (validated via Valibot in `src/env.ts`):

| Variable                | Default                   | Notes                                                                               |
| :---------------------- | :------------------------ | :---------------------------------------------------------------------------------- |
| `S3_ENDPOINT`           | _(required at call time)_ | R2: `https://<account_id>.r2.cloudflarestorage.com`; MinIO: `http://localhost:9000` |
| `S3_REGION`             | `auto`                    | Use `auto` for Cloudflare R2, `us-east-1` (or configured region) for MinIO          |
| `S3_BUCKET`             | _(required at call time)_ | Dedicated private bucket for pilot audio                                            |
| `S3_ACCESS_KEY_ID`      | _(required at call time)_ | Scoped Read/Write/Delete key for this bucket only                                   |
| `S3_SECRET_ACCESS_KEY`  | _(required at call time)_ | Secret key paired with `S3_ACCESS_KEY_ID`                                           |
| `S3_FORCE_PATH_STYLE`   | `false`                   | Set `true` for MinIO / local path-style endpoints                                   |
| `MAX_AUDIO_BYTES`       | `5242880` (5 MB)          | Enforced server-side during `confirmUpload` HEAD verification                       |
| `PRESIGNED_PUT_TTL_SEC` | `600` (10 min)            | Presigned upload URL lifetime (max `900`)                                           |
| `PRESIGNED_GET_TTL_SEC` | `600` (10 min)            | Presigned playback URL lifetime (max `900` / 15 min)                                |

`S3_*` variables are optional at Next.js boot so existing public routes continue to build/run locally without R2 credentials. Any storage helper call in `src/lib/storage.ts` fails closed with an explicit error if required variables are missing.

---

## 2. Bucket CORS Policy

Cloudflare R2 does not support Presigned POST; uploads use **Presigned PUT** directly from the browser. Apply this CORS policy to the bucket (replace `<ALLOWED_ORIGINS>` before pilot launch):

```json
[
  {
    "AllowedOrigins": ["<ALLOWED_ORIGINS>"],
    "AllowedMethods": ["GET", "HEAD", "PUT"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

> **Note:** Keep `ALLOWED_ORIGINS` strictly scoped to the pilot domain(s) (and `http://localhost:3000` only on dev buckets).

---

## 3. Privacy & Lifecycle Settings

- **Private bucket only:** Never enable public bucket access or custom public domains for student audio or teacher voice notes.
- **Random UUID object keys:** Keys follow `submissions/<uuid>` and `voice-notes/<uuid>` (`generateStorageObjectKey()`), never derived from user or submission IDs.
- **Disable object versioning / soft-delete:** Ensure deleted objects are hard-deleted promptly. If provider-level soft-delete cannot be disabled, configure the shortest possible lifecycle purge rule and document it before pilot launch.
- **Orphan & outbox cleanup:** Hard deletes enqueue keys in `storage_deletion_outbox` inside the same DB transaction before deleting DB rows; `pnpm storage:purge` (Step 2) retries pending deletions and removes completed rows older than 90 days.

---

## 4. Upload & Playback Flow

1. **Create Submission (`createSubmission`):** Validate consent + declared MIME type against `ALLOWED_AUDIO_MIME_TYPES` (`audio/webm`, `audio/mp4`, `audio/ogg`, `audio/wav`, `audio/mpeg`, `audio/aac`, `audio/x-m4a`), strip parameters such as `;codecs=opus` via `normalizeMimeType()`, insert `submissions` row with `status = 'uploading'`, and issue a Presigned PUT bound to the normalized `Content-Type`.
2. **Client Upload:** Send HTTP `PUT` with the **identical** `Content-Type` header used to sign the URL.
3. **Confirm Upload (`confirmUpload`):** Server calls `headAudioObject(key)`, verifies object exists, `contentLength <= MAX_AUDIO_BYTES`, and normalized `contentType` matches the submission's allowlisted MIME type. On violation, delete the object and mark `status = 'failed'`.
4. **Playback (`wavesurfer.js`):** Issue a Presigned GET with TTL `PRESIGNED_GET_TTL_SEC` (hard-capped at `900s` / 15 min). On playback load failure (e.g. expired URL on a long-open tab), request a fresh Presigned GET URL and retry once; proactively refresh URLs before expiration.
