const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');

const localDirectory = path.resolve(__dirname, '../..', process.env.UPLOAD_DIR || 'uploads');
const types = { jpg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf' };
const safeKey = /^[a-f0-9-]{36}\.(jpg|png|pdf)$/;

function createDocumentStorage({ client, bucket, directory = localDirectory } = {}) {
  function filename(key) {
    if (!safeKey.test(key)) throw new Error('Invalid document storage key');
    return path.join(directory, key);
  }
  const command = (operation, key, properties) => {
    filename(key);
    return client.send(new operation({ Bucket: bucket, Key: key, ...properties }), {
      abortSignal: AbortSignal.timeout(10000),
    });
  };
  return {
    async put(key, buffer) {
      if (client) {
        await command(PutObjectCommand, key, {
          Body: buffer, ContentType: types[key.split('.').pop()], IfNoneMatch: '*',
          CacheControl: 'private, no-store',
        });
        return;
      }
      await fs.mkdir(directory, { recursive: true, mode: 0o700 });
      await fs.writeFile(filename(key), buffer, { flag: 'wx', mode: 0o600 });
    },
    async open(key) {
      if (client) {
        try {
          const object = await command(GetObjectCommand, key);
          return { size: object.ContentLength, stream: object.Body };
        } catch (error) {
          if (error.name !== 'NoSuchKey' && error.name !== 'NotFound') throw error;
        }
      }
      // Existing disk files are still readable while an operator copies them to the bucket.
      const buffer = await fs.readFile(filename(key));
      return { size: buffer.length, stream: Readable.from(buffer) };
    },
    async remove(key) {
      if (client) {
        await command(DeleteObjectCommand, key);
        return;
      }
      await fs.unlink(filename(key));
    },
  };
}

function configuredStorage() {
  const { DOCUMENT_S3_BUCKET: bucket, DOCUMENT_S3_ENDPOINT: endpoint, DOCUMENT_S3_REGION,
    DOCUMENT_S3_ACCESS_KEY_ID: accessKeyId, DOCUMENT_S3_SECRET_ACCESS_KEY: secretAccessKey } = process.env;
  if (!(bucket || endpoint || accessKeyId || secretAccessKey || DOCUMENT_S3_REGION)) return createDocumentStorage();
  if (!bucket || !endpoint || !accessKeyId || !secretAccessKey || new URL(endpoint).protocol !== 'https:') {
    throw new Error('Configure DOCUMENT_S3_BUCKET, an HTTPS DOCUMENT_S3_ENDPOINT, and bucket-scoped credentials');
  }
  const client = new S3Client({
    endpoint, region: DOCUMENT_S3_REGION || 'auto', forcePathStyle: true, maxAttempts: 2,
    credentials: { accessKeyId, secretAccessKey },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
  return createDocumentStorage({ client, bucket });
}

module.exports = { createDocumentStorage, configuredStorage };
