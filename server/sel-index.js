// WithU 兒童 SEL v3 — 兒童版獨立 Express 入口（零成人路由、預設 stub 與留存關閉）

import express from 'express';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { SelError, formatErrorResponse, formatTaipeiIso, loadSelConfig } from './sel-config.js';
import { createSelLogger } from './sel-logger.js';
import { createSelDb } from './sel-db.js';
import { createCsrfGuard, createRateLimiter, selSecurityHeaders } from './sel-security.js';
import { createSelAuth } from './sel-auth.js';
import { createSelProvider } from './sel-provider.js';
import { createSelEngine } from './sel-engine.js';
import { createSelStudentRouter } from './sel-student-routes.js';
import { createSelTeacherRouter } from './sel-teacher-routes.js';

export function createSelApp(options = {}) {
  const config = loadSelConfig(options);

  const db = createSelDb({
    dataDir: config.dataDir,
    dbPath: config.dbPath,
    defaultContentPackPath: config.contentPackPath,
    defaultContentPack: options.defaultContentPack || null,
    now: config.now,
  });

  const logger = createSelLogger({
    db,
    stream: options.logStream ?? process.stdout,
    silent: Boolean(options.silentLogs),
    now: config.now,
  });

  logger.info({
    source: 'db',
    sqliteDriver: db.driver,
  });

  // 啟動立即執行一次到期抽樣清掃，並掛載可安全清除之 6 小時定期清掃 timer
  function runRetentionPurge() {
    try {
      const { purgedCount } = db.purgeExpiredRawCodingSamples(formatTaipeiIso(config.now()));
      if (purgedCount > 0) {
        logger.info({
          source: 'retention_purge',
          purgedCount,
        });
        db.runIncrementalVacuum();
      }
      return purgedCount;
    } catch {
      return 0;
    }
  }
  runRetentionPurge();

  let retentionPurgeTimer = null;
  if (config.retentionPurgeIntervalMs > 0) {
    retentionPurgeTimer = setInterval(() => {
      runRetentionPurge();
    }, config.retentionPurgeIntervalMs);
    if (typeof retentionPurgeTimer.unref === 'function') {
      retentionPurgeTimer.unref();
    }
  }

  const rateLimiter = createRateLimiter({
    now: config.now,
    authPepper: config.authPepper,
    limits: options.rateLimits,
  });

  const provider =
    options.provider ||
    createSelProvider({
      config,
      onOutboundCall: options.onOutboundCall || null,
      faults: options.providerFaults || {},
      mockOpenAiClient: options.mockOpenAiClient || null,
    });

  const engine = createSelEngine({
    db,
    config,
    provider,
    logger,
  });

  const auth = createSelAuth({
    db,
    config,
    rateLimiter,
    logger,
    onStudentSuperseded: (studentId) => engine.handleStudentSuperseded(studentId),
    ensureClassroomFresh: (classId) => engine.ensureClassroomFresh(classId),
  });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  // 安全標頭
  app.use(selSecurityHeaders(config));
  app.use(cookieParser());

  // 嚴格同源與 JSON CSRF 守衛（僅作用於變更方法，須先於 JSON parser 或之後皆拒非 JSON）
  const csrfGuard = createCsrfGuard(config, logger);
  app.use('/api/sel', csrfGuard);
  app.use('/api/teacher', csrfGuard);

  // 解析 JSON（解析失敗回統一 INVALID_PAYLOAD，絕不記錄或回傳 req.body）
  app.use(express.json({ limit: '64kb' }));
  app.use((err, req, res, next) => {
    if (err && (err.type === 'entity.parse.failed' || err instanceof SyntaxError)) {
      return next(new SelError('INVALID_PAYLOAD', '請求 JSON 格式不正確。'));
    }
    return next(err);
  });

  // 最小公開健康檢查（絕不洩漏 providerMode 或 freeTextRetentionEnabled）
  app.get('/api/health', (req, res) => {
    return res.status(200).json({ ok: true, app: 'withu-sel-kids' });
  });

  // 兒童版專屬路由（零成人路由）
  app.use('/api/sel', createSelStudentRouter({ config, db, auth, engine, logger }));
  app.use('/api/teacher', createSelTeacherRouter({ config, db, auth, engine, rateLimiter, logger }));

  // 所有其餘 /api/*（包含成人版 /api/meet, /api/feed, /api/push/*, /api/portrait/*, /api/rels/*, /api/auth/cohort）一律 404
  app.use('/api', (req, res) => {
    const formatted = formatErrorResponse(new SelError('NOT_FOUND'));
    return res.status(formatted.status).json(formatted.body);
  });

  // 兒童版專屬靜態目錄 public/sel/
  if (config.publicDir && fs.existsSync(config.publicDir)) {
    app.use(express.static(config.publicDir));
  }

  // 統一錯誤處理（嚴禁回傳或記錄學生原文、堆疊或供應商原始錯誤文字）
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof SelError && err.code === 'RATE_LIMITED' && err.details?.retryAfterSec) {
      res.setHeader('Retry-After', String(err.details.retryAfterSec));
    }

    const formatted = formatErrorResponse(err);
    logger.log({
      level: formatted.status >= 500 ? 'error' : 'warn',
      source: 'http',
      errorCode: formatted.body.error.code,
      httpStatus: formatted.status,
      routePattern: req.route?.path ? `${req.baseUrl || ''}${req.route.path}` : req.baseUrl || '/api',
    });

    return res.status(formatted.status).json(formatted.body);
  });

  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    if (retentionPurgeTimer) {
      clearInterval(retentionPurgeTimer);
      retentionPurgeTimer = null;
    }
    engine.shutdown();
    db.close();
  }

  return {
    app,
    config,
    db,
    logger,
    rateLimiter,
    auth,
    provider,
    engine,
    runRetentionPurge,
    close,
  };
}

// CLI 直接啟動支援
const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  const instance = createSelApp();
  const server = instance.app.listen(instance.config.port, () => {
    instance.logger.info({
      source: 'system',
      httpStatus: 200,
      routePattern: '/api/health',
      sqliteDriver: instance.db.driver,
    });
  });

  const handleShutdown = () => {
    server.close(() => {
      instance.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', handleShutdown);
  process.on('SIGTERM', handleShutdown);
}
