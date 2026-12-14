/**
 * Read-only Live Deployment Environment Readiness Check.
 * Verifies Supabase credentials, server signing secrets, and object storage configuration.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

function loadEnvLocalIfPresent(): void {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let value = trimmed.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

function main(): void {
  loadEnvLocalIfPresent();

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const supabaseAnonKey = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    ''
  ).trim();
  const supabaseServiceRole = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

  const qrSecret = (process.env.QR_SIGNING_SECRET || '').trim();
  const erpSecret = (process.env.ERP_ENCRYPTION_SECRET || '').trim();
  const participantSecret = (process.env.PARTICIPANT_SESSION_SECRET || '').trim();
  const bootstrapSecret = (process.env.SUPER_ADMIN_BOOTSTRAP_SECRET || '').trim();

  const hasR2 = Boolean(
    process.env.R2_ACCOUNT_ID?.trim() &&
      process.env.R2_ACCESS_KEY_ID?.trim() &&
      process.env.R2_SECRET_ACCESS_KEY?.trim() &&
      process.env.R2_BUCKET_NAME?.trim()
  );
  const hasFirebaseStorageFallback = Boolean(
    process.env.FIREBASE_ADMIN_SERVICE_ACCOUNT_JSON?.trim() ||
      (process.env.FIREBASE_ADMIN_CLIENT_EMAIL?.trim() &&
        process.env.FIREBASE_ADMIN_PRIVATE_KEY?.trim() &&
        (process.env.FIREBASE_ADMIN_PROJECT_ID?.trim() || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim()))
  );

  console.log('=== FESTIO Live Deployment Readiness Check ===');

  const checkSecret = (name: string, val: string, minLen = 32, required = true) => {
    if (!val) {
      console.log(`  [${required ? 'FAIL' : 'INFO'}] ${name}: NOT SET`);
      return !required;
    }
    if (val.length < minLen) {
      console.log(`  [WARN] ${name}: SET (${val.length} chars; recommended >= ${minLen})`);
      return false;
    }
    console.log(`  [ OK ] ${name}: SET (${val.length} chars)`);
    return true;
  };

  const urlOk = checkSecret('NEXT_PUBLIC_SUPABASE_URL', supabaseUrl, 12, true);
  const anonOk = checkSecret('NEXT_PUBLIC_SUPABASE_ANON_KEY / PUBLISHABLE_KEY', supabaseAnonKey, 20, true);
  const serviceOk = checkSecret('SUPABASE_SERVICE_ROLE_KEY', supabaseServiceRole, 20, true);

  const qrOk = checkSecret('QR_SIGNING_SECRET', qrSecret, 32, true);
  checkSecret('ERP_ENCRYPTION_SECRET', erpSecret, 32, false);
  const erpEffectiveOk = Boolean(erpSecret || qrSecret || participantSecret || bootstrapSecret || supabaseServiceRole);
  console.log(
    `  [${erpEffectiveOk ? ' OK ' : 'FAIL'}] ERP Token Encryption Key: ${
      erpSecret.length >= 32
        ? 'Dedicated ERP_ENCRYPTION_SECRET active'
        : erpEffectiveOk
          ? 'Fallback key available (set dedicated ERP_ENCRYPTION_SECRET recommended)'
          : 'MISSING (set ERP_ENCRYPTION_SECRET or QR_SIGNING_SECRET)'
    }`
  );

  const partOk = checkSecret('PARTICIPANT_SESSION_SECRET', participantSecret, 32, true);
  checkSecret('SUPER_ADMIN_BOOTSTRAP_SECRET', bootstrapSecret, 16, false);

  console.log(
    `  [${hasR2 || hasFirebaseStorageFallback ? ' OK ' : 'WARN'}] Object Storage: ${
      hasR2
        ? hasFirebaseStorageFallback
          ? 'Cloudflare R2 Primary + Firebase Admin Storage Fallback'
          : 'Cloudflare R2 Primary'
        : hasFirebaseStorageFallback
          ? 'Firebase Admin Storage Fallback Only'
          : 'NOT CONFIGURED (set R2_* or FIREBASE_ADMIN_*)'
    }`
  );

  if (!urlOk || !anonOk || !serviceOk || !qrOk || !partOk || !erpEffectiveOk) {
    process.exitCode = 1;
  }
}

main();
