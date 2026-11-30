/**
 * Real Cloudinary smoke test for private verification documents.
 *
 * Runs ONLY when invoked explicitly:
 *   npm run test:cloudinary        (requires `npm run build` first)
 *   node scripts/cloudinary-smoke.mjs
 *
 * Uses real credentials from .env (CLOUDINARY_*), uploads a tiny synthetic
 * PDF to shafaf/verifications as an `authenticated` asset, verifies signed
 * delivery, unsigned rejection, TTL, and expired-token rejection, then
 * always deletes the test asset. Never prints secrets or signed URLs.
 */
import 'dotenv/config';
import { existsSync } from 'node:fs';

const SERVICE_PATH = new URL(
  '../dist/cloudinary/cloudinary.service.js',
  import.meta.url,
);

if (!existsSync(SERVICE_PATH)) {
  console.error('dist/ not found — run `npm run build` first.');
  process.exit(1);
}

const { CloudinaryService, SIGNED_DOCUMENT_URL_TTL_SECONDS } = await import(
  SERVICE_PATH
);

// Minimal structurally valid PDF (synthetic, not a real document) —
// Cloudinary validates PDF uploads, so a correct xref table is required.
function buildPdf() {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << >> >>',
    '<< /Length 44 >>\nstream\nBT /F1 12 Tf 100 700 Td (Test) Tj ET\nendstream',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefStart = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

const PDF_BUFFER = buildPdf();

const ENV_MAP = {
  'cloudinary.cloudName': 'CLOUDINARY_CLOUD_NAME',
  'cloudinary.apiKey': 'CLOUDINARY_API_KEY',
  'cloudinary.apiSecret': 'CLOUDINARY_API_SECRET',
};

const configStub = {
  getOrThrow: (key) => {
    const envName = ENV_MAP[key];
    const value = envName ? process.env[envName] : undefined;
    if (!value) {
      throw new Error(`Missing env var ${envName ?? key}`);
    }
    return value;
  },
};

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
};

const service = new CloudinaryService(configStub);
service.onModuleInit();

const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
let uploaded = null;

const unsignedUrl = (publicId, resourceType) =>
  `https://res.cloudinary.com/${cloudName}/${resourceType}/upload/${publicId}`;

try {
  // 1. Upload a private document.
  uploaded = await service.uploadPrivateDocument(PDF_BUFFER);
  check(
    'uploadPrivateDocument returns publicId in shafaf/verifications',
    uploaded.publicId.startsWith('shafaf/verifications/'),
    uploaded.publicId.split('/').slice(0, 2).join('/'),
  );

  // 2. Verify the asset is stored as `authenticated` via the Admin API.
  const resource = await service.client.api.resource(uploaded.publicId, {
    resource_type: uploaded.resourceType,
    type: 'authenticated',
  });
  check(
    'asset is stored with delivery type "authenticated"',
    resource.type === 'authenticated',
    `type=${resource.type}`,
  );

  // 3. Signed URL has a ~15 minute expiry computed from now.
  const signedUrl = service.getSignedDocumentUrl(
    uploaded.publicId,
    uploaded.resourceType,
  );
  const expiresAt = Number(
    new URL(signedUrl).searchParams.get('expires_at'),
  );
  const ttlSeconds = expiresAt - Math.floor(Date.now() / 1000);
  check(
    'signed URL expiry is ~15 minutes from now',
    Math.abs(ttlSeconds - SIGNED_DOCUMENT_URL_TTL_SECONDS) <= 5,
    `ttl=${ttlSeconds}s`,
  );

  // 4. Signed URL downloads the exact uploaded bytes.
  const signedRes = await fetch(signedUrl);
  const signedBody = Buffer.from(await signedRes.arrayBuffer());
  check(
    'signed URL returns HTTP 200 with the uploaded PDF bytes',
    signedRes.status === 200 && signedBody.equals(PDF_BUFFER),
    `status=${signedRes.status} bytes=${signedBody.length}`,
  );

  // 5. Unsigned delivery URL must NOT serve the authenticated asset.
  const unsignedRes = await fetch(
    unsignedUrl(uploaded.publicId, uploaded.resourceType),
  );
  check(
    'unsigned URL cannot download the private document',
    unsignedRes.status !== 200,
    `status=${unsignedRes.status}`,
  );

  // 6. A genuinely expired signed token must be rejected. We mint one with
  // expires_at in the past through the same private_download_url mechanism —
  // this tests real expiry behavior without waiting 15 minutes.
  const expiredUrl = service.client.utils.private_download_url(
    uploaded.publicId,
    '',
    {
      resource_type: uploaded.resourceType,
      type: 'authenticated',
      expires_at: Math.floor(Date.now() / 1000) - 60,
    },
  );
  const expiredRes = await fetch(expiredUrl);
  check(
    'expired signed URL is rejected by Cloudinary',
    expiredRes.status !== 200,
    `status=${expiredRes.status}`,
  );
} catch (error) {
  check('smoke test execution', false, error?.message ?? String(error));
} finally {
  // 7. Always delete the test asset, pass or fail.
  if (uploaded) {
    try {
      const del = await service.deleteImage(
        uploaded.publicId,
        uploaded.resourceType,
      );
      check('test asset deleted from Cloudinary', del.deleted === true);
    } catch (error) {
      check(
        'test asset deleted from Cloudinary',
        false,
        error?.message ?? String(error),
      );
    }
  }
}

const failed = results.filter((r) => !r.ok);
console.log(
  `\n${results.length - failed.length}/${results.length} checks passed`,
);
process.exit(failed.length ? 1 : 0);
