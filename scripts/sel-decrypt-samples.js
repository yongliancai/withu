#!/usr/bin/env node
// WithU 兒童 SEL v3 — 研究員離線樣本解密 CLI（M2 WP-2C）
// 【嚴禁部署至伺服器】本工具僅於研究員離線本機搭配私鑰執行，供雙人工編碼核對使用。

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { RAW_SAMPLE_ENCRYPTION_ALG } from '../shared/sel-contract.js';

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;
const HEX_FINGERPRINT_RE = /^[0-9a-f]{16}$/i;
const AES_KEY_BYTES = 32;
const GCM_IV_BYTES = 12;
const GCM_AUTH_TAG_BYTES = 16;

export const DECODED_CSV_HEADERS = Object.freeze([
  'sample_id',
  'session_id',
  'class_id',
  'study_code',
  'unit',
  'step_id',
  'turn_index',
  'masked_text',
  'char_count',
  'captured_at',
  'created_at',
  'expires_at',
]);

export class DecryptSampleError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'DecryptSampleError';
    this.code = code || 'DECRYPT_ERROR';
    this.details = details && typeof details === 'object' ? { ...details } : {};
  }
}

export function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (FORMULA_PREFIX_RE.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function computePublicKeyFingerprint(keyOrPem) {
  let keyObj;
  try {
    if (keyOrPem instanceof crypto.KeyObject) {
      keyObj = keyOrPem;
    } else if (typeof keyOrPem === 'string' || Buffer.isBuffer(keyOrPem)) {
      const text = Buffer.isBuffer(keyOrPem) ? keyOrPem.toString('utf8') : keyOrPem;
      keyObj = text.includes('PRIVATE KEY')
        ? crypto.createPrivateKey(text)
        : crypto.createPublicKey(text);
    } else {
      throw new Error('unsupported key input');
    }
    const pubKey = keyObj.type === 'private' ? crypto.createPublicKey(keyObj) : keyObj;
    if (pubKey.type !== 'public') {
      throw new Error('not a public key');
    }
    const spkiDer = pubKey.export({ type: 'spki', format: 'der' });
    return crypto.createHash('sha256').update(spkiDer).digest('hex').slice(0, 16);
  } catch (err) {
    throw new DecryptSampleError('DECRYPT_INVALID_KEY', `無法推導公鑰指紋：${err.message}`);
  }
}

function decodeStrictBase64(value, fieldName) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new DecryptSampleError('DECRYPT_INVALID_ENVELOPE', `封包缺少必要欄位：${fieldName}`, {
      field: fieldName,
    });
  }
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) || trimmed.length % 4 !== 0) {
    throw new DecryptSampleError('DECRYPT_INVALID_ENVELOPE', `欄位 ${fieldName} 非合法 Base64。`, {
      field: fieldName,
    });
  }
  return Buffer.from(trimmed, 'base64');
}

// 供測試與規格驗證使用之信封加密純函式（RSA-OAEP-256 + AES-256-GCM）
export function encryptSampleEnvelope({ payload, publicKeyPem, metadata = {} }) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new DecryptSampleError('DECRYPT_INVALID_PAYLOAD', '加密 payload 必須為 JSON 物件。');
  }
  let publicKey;
  try {
    publicKey =
      publicKeyPem instanceof crypto.KeyObject
        ? publicKeyPem
        : crypto.createPublicKey(publicKeyPem);
  } catch {
    throw new DecryptSampleError('DECRYPT_INVALID_KEY', '公鑰 PEM 格式不合法。');
  }
  if (publicKey.type !== 'public' || publicKey.asymmetricKeyType !== 'rsa') {
    throw new DecryptSampleError('DECRYPT_INVALID_KEY', '僅支援 RSA 公鑰。');
  }
  const bits = publicKey.asymmetricKeyDetails?.modulusLength || 0;
  if (bits < 2048) {
    throw new DecryptSampleError('DECRYPT_INVALID_KEY', 'RSA 公鑰長度必須至少為 2048-bit。');
  }

  const pubkeyFingerprint = computePublicKeyFingerprint(publicKey);
  const dek = crypto.randomBytes(AES_KEY_BYTES);
  const iv = crypto.randomBytes(GCM_IV_BYTES);

  try {
    const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
    const cipher = crypto.createCipheriv('aes-256-gcm', dek, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    const wrappedDek = crypto.publicEncrypt(
      {
        key: publicKey,
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: 'sha256',
      },
      dek
    );

    return {
      sampleId: metadata.sampleId ?? `smp_${crypto.randomUUID()}`,
      sessionId: metadata.sessionId ?? '',
      classId: metadata.classId ?? '',
      studyCode: metadata.studyCode ?? '',
      unit: metadata.unit ?? null,
      stepId: metadata.stepId ?? '',
      turnIndex: metadata.turnIndex ?? 0,
      encryptionAlg: RAW_SAMPLE_ENCRYPTION_ALG,
      pubkeyFingerprint,
      wrappedDekB64: wrappedDek.toString('base64'),
      ivB64: iv.toString('base64'),
      authTagB64: authTag.toString('base64'),
      ciphertextB64: ciphertext.toString('base64'),
      createdAt: metadata.createdAt ?? '',
      expiresAt: metadata.expiresAt ?? '',
    };
  } finally {
    dek.fill(0);
  }
}

export function decryptSampleEnvelope(envelope, privateKeyOrPem, expectedFingerprint = null) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) {
    throw new DecryptSampleError('DECRYPT_INVALID_ENVELOPE', '封包格式必須為 JSON 物件。');
  }

  if (envelope.encryptionAlg !== RAW_SAMPLE_ENCRYPTION_ALG) {
    throw new DecryptSampleError(
      'DECRYPT_UNSUPPORTED_ALG',
      `不支援的加密演算法：${String(envelope.encryptionAlg || '(empty)')}，預期為 ${RAW_SAMPLE_ENCRYPTION_ALG}。`
    );
  }

  let privateKey;
  try {
    privateKey =
      privateKeyOrPem instanceof crypto.KeyObject
        ? privateKeyOrPem
        : crypto.createPrivateKey(privateKeyOrPem);
  } catch {
    throw new DecryptSampleError('DECRYPT_INVALID_KEY', '無法載入私鑰 PEM。');
  }

  if (privateKey.type !== 'private' || privateKey.asymmetricKeyType !== 'rsa') {
    throw new DecryptSampleError('DECRYPT_INVALID_KEY', '僅支援 RSA 私鑰。');
  }

  const derivedFingerprint = (expectedFingerprint || computePublicKeyFingerprint(privateKey)).toLowerCase();
  const envelopeFingerprint =
    typeof envelope.pubkeyFingerprint === 'string' ? envelope.pubkeyFingerprint.trim().toLowerCase() : '';

  if (!HEX_FINGERPRINT_RE.test(envelopeFingerprint)) {
    throw new DecryptSampleError('DECRYPT_INVALID_ENVELOPE', '封包缺少合法的 pubkeyFingerprint。');
  }
  const fpA = Buffer.from(derivedFingerprint, 'utf8');
  const fpB = Buffer.from(envelopeFingerprint, 'utf8');
  if (fpA.length !== fpB.length || !crypto.timingSafeEqual(fpA, fpB)) {
    throw new DecryptSampleError(
      'DECRYPT_FINGERPRINT_MISMATCH',
      `公鑰指紋不符（封包=${envelopeFingerprint}，私鑰推導=${derivedFingerprint}），已拒絕解密。`
    );
  }

  const wrappedDek = decodeStrictBase64(envelope.wrappedDekB64, 'wrappedDekB64');
  const iv = decodeStrictBase64(envelope.ivB64, 'ivB64');
  const authTag = decodeStrictBase64(envelope.authTagB64, 'authTagB64');
  const ciphertext = decodeStrictBase64(envelope.ciphertextB64, 'ciphertextB64');

  if (iv.length !== GCM_IV_BYTES) {
    throw new DecryptSampleError('DECRYPT_INVALID_ENVELOPE', `AES-GCM IV 長度必須為 ${GCM_IV_BYTES} bytes。`);
  }
  if (authTag.length !== GCM_AUTH_TAG_BYTES) {
    throw new DecryptSampleError(
      'DECRYPT_INVALID_ENVELOPE',
      `AES-GCM authTag 長度必須為 ${GCM_AUTH_TAG_BYTES} bytes。`
    );
  }

  let dek = null;
  try {
    try {
      dek = crypto.privateDecrypt(
        {
          key: privateKey,
          padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
          oaepHash: 'sha256',
        },
        wrappedDek
      );
    } catch {
      throw new DecryptSampleError('DECRYPT_UNWRAP_FAILED', 'RSA-OAEP-256 解封 DEK 失敗，請確認私鑰或封包完整性。');
    }

    if (dek.length !== AES_KEY_BYTES) {
      throw new DecryptSampleError('DECRYPT_UNWRAP_FAILED', `解封後 DEK 長度異常（預期 ${AES_KEY_BYTES} bytes）。`);
    }

    let plaintextBuf;
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', dek, iv);
      decipher.setAuthTag(authTag);
      plaintextBuf = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
      throw new DecryptSampleError(
        'DECRYPT_AUTH_TAG_FAILED',
        'AES-256-GCM 驗證標籤或密文解密失敗，封包可能遭竄改。'
      );
    }

    let parsedPayload;
    try {
      parsedPayload = JSON.parse(plaintextBuf.toString('utf8'));
    } catch {
      throw new DecryptSampleError('DECRYPT_INVALID_PAYLOAD', '解密後內容非合法 JSON。');
    }

    if (!parsedPayload || typeof parsedPayload !== 'object' || Array.isArray(parsedPayload)) {
      throw new DecryptSampleError('DECRYPT_INVALID_PAYLOAD', '解密後 JSON 必須為物件。');
    }

    return {
      sampleId: envelope.sampleId ?? '',
      sessionId: envelope.sessionId ?? '',
      classId: envelope.classId ?? '',
      studyCode: envelope.studyCode ?? '',
      unit: envelope.unit ?? '',
      stepId: envelope.stepId ?? '',
      turnIndex: envelope.turnIndex ?? '',
      maskedText: typeof parsedPayload.maskedText === 'string' ? parsedPayload.maskedText : '',
      charCount: parsedPayload.charCount ?? '',
      capturedAt: parsedPayload.capturedAt ?? '',
      createdAt: envelope.createdAt ?? '',
      expiresAt: envelope.expiresAt ?? '',
    };
  } finally {
    if (dek && Buffer.isBuffer(dek)) {
      dek.fill(0);
    }
  }
}

export function formatDecryptedCsv(records) {
  const lines = [DECODED_CSV_HEADERS.map(escapeCsvCell).join(',')];
  for (const r of records) {
    const byHeader = {
      sample_id: r.sampleId,
      session_id: r.sessionId,
      class_id: r.classId,
      study_code: r.studyCode,
      unit: r.unit,
      step_id: r.stepId,
      turn_index: r.turnIndex,
      masked_text: r.maskedText,
      char_count: r.charCount,
      captured_at: r.capturedAt,
      created_at: r.createdAt,
      expires_at: r.expiresAt,
    };
    lines.push(DECODED_CSV_HEADERS.map((h) => escapeCsvCell(byHeader[h])).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function formatDecryptedJsonl(records) {
  if (records.length === 0) return '';
  return `${records.map((r) => JSON.stringify(r)).join('\n')}\n`;
}

function resolveOutputFormat(explicitFormat, outPath) {
  if (explicitFormat) {
    const lower = String(explicitFormat).trim().toLowerCase();
    if (lower !== 'csv' && lower !== 'jsonl') {
      throw new DecryptSampleError('DECRYPT_INVALID_ARGS', '--format 僅支援 csv 或 jsonl。');
    }
    return lower;
  }
  const ext = path.extname(String(outPath || '')).toLowerCase();
  if (ext === '.jsonl' || ext === '.ndjson') return 'jsonl';
  return 'csv';
}

export function decryptSamplesFile({ inputPath, privateKeyPath, outPath, format = null } = {}) {
  if (!inputPath || typeof inputPath !== 'string') {
    throw new DecryptSampleError('DECRYPT_INVALID_ARGS', '必須提供 --input <export.enc.jsonl>。');
  }
  if (!privateKeyPath || typeof privateKeyPath !== 'string') {
    throw new DecryptSampleError('DECRYPT_INVALID_ARGS', '必須提供 --private-key <researcher_private.pem>。');
  }
  if (!outPath || typeof outPath !== 'string') {
    throw new DecryptSampleError('DECRYPT_INVALID_ARGS', '必須提供 --out <decoded.csv|decoded.jsonl>。');
  }

  const resolvedInput = path.resolve(inputPath.trim());
  const resolvedKey = path.resolve(privateKeyPath.trim());
  const resolvedOut = path.resolve(outPath.trim());
  const resolvedFormat = resolveOutputFormat(format, resolvedOut);

  if (!fs.existsSync(resolvedInput) || !fs.statSync(resolvedInput).isFile()) {
    throw new DecryptSampleError('DECRYPT_INVALID_ARGS', '找不到輸入檔 --input。');
  }
  if (!fs.existsSync(resolvedKey) || !fs.statSync(resolvedKey).isFile()) {
    throw new DecryptSampleError('DECRYPT_INVALID_ARGS', '找不到私鑰檔 --private-key。');
  }

  const privateKeyPem = fs.readFileSync(resolvedKey, 'utf8');
  let privateKey;
  try {
    privateKey = crypto.createPrivateKey(privateKeyPem);
  } catch {
    throw new DecryptSampleError('DECRYPT_INVALID_KEY', '無法解析私鑰 PEM 檔案。');
  }
  if (privateKey.type !== 'private' || privateKey.asymmetricKeyType !== 'rsa') {
    throw new DecryptSampleError('DECRYPT_INVALID_KEY', '私鑰必須為 RSA 私鑰。');
  }

  const expectedFingerprint = computePublicKeyFingerprint(privateKey);
  const rawContent = fs.readFileSync(resolvedInput, 'utf8').replace(/^\uFEFF/, '');
  const lines = rawContent.split(/\r?\n/);

  const records = [];
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    let envelope;
    try {
      envelope = JSON.parse(trimmed);
    } catch {
      throw new DecryptSampleError('DECRYPT_INVALID_ENVELOPE', `第 ${i + 1} 行非合法 JSON。`, {
        line: i + 1,
      });
    }
    try {
      const decoded = decryptSampleEnvelope(envelope, privateKey, expectedFingerprint);
      records.push(decoded);
    } catch (err) {
      if (err instanceof DecryptSampleError) {
        throw new DecryptSampleError(err.code, `第 ${i + 1} 行解密失敗：${err.message}`, {
          ...err.details,
          line: i + 1,
        });
      }
      throw err;
    }
  }

  const outputText =
    resolvedFormat === 'jsonl' ? formatDecryptedJsonl(records) : formatDecryptedCsv(records);

  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  fs.writeFileSync(resolvedOut, outputText, { encoding: 'utf8', mode: 0o600 });
  try {
    fs.chmodSync(resolvedOut, 0o600);
  } catch {
    // Windows 檔案權限為最佳努力
  }

  return {
    ok: true,
    decryptedCount: records.length,
    format: resolvedFormat,
    pubkeyFingerprint: expectedFingerprint,
    outPath: resolvedOut,
  };
}

export function parseDecryptCliArgs(argv) {
  const args = Array.isArray(argv) ? argv : [];
  const options = {};
  const allowed = new Set(['input', 'private-key', 'out', 'format']);

  for (let i = 0; i < args.length; i += 1) {
    const token = args[i];
    if (token === '--help' || token === '-h') {
      options.help = true;
      continue;
    }
    if (!token.startsWith('--')) {
      throw new DecryptSampleError('DECRYPT_INVALID_ARGS', `不支援的位置參數：${token}`);
    }
    const eqIdx = token.indexOf('=');
    const key = eqIdx >= 0 ? token.slice(2, eqIdx) : token.slice(2);
    const inlineVal = eqIdx >= 0 ? token.slice(eqIdx + 1) : undefined;
    if (!allowed.has(key)) {
      throw new DecryptSampleError('DECRYPT_INVALID_ARGS', `未知參數：--${key}`);
    }
    if (inlineVal !== undefined) {
      options[key] = inlineVal;
    } else {
      const next = args[i + 1];
      if (next === undefined || next.startsWith('--')) {
        throw new DecryptSampleError('DECRYPT_INVALID_ARGS', `參數 --${key} 缺少數值。`);
      }
      options[key] = next;
      i += 1;
    }
  }
  return options;
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectExecution) {
  try {
    const opts = parseDecryptCliArgs(process.argv.slice(2));
    if (opts.help) {
      process.stdout.write(
        '用法：node scripts/sel-decrypt-samples.js --input <export.enc.jsonl> --private-key <researcher_private.pem> --out <decoded.csv|decoded.jsonl> [--format csv|jsonl]\n'
      );
      process.exit(0);
    }
    const summary = decryptSamplesFile({
      inputPath: opts.input,
      privateKeyPath: opts['private-key'],
      outPath: opts.out,
      format: opts.format || null,
    });
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    process.exit(0);
  } catch (err) {
    const code = err instanceof DecryptSampleError ? err.code : 'DECRYPT_FAILED';
    const message = err instanceof Error ? err.message : '解密失敗。';
    process.stderr.write(`${JSON.stringify({ ok: false, code, message })}\n`);
    process.exit(1);
  }
}
