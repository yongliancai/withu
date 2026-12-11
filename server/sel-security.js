// WithU 兒童 SEL v3 — 安全標頭、嚴格同源＋JSON CSRF 守衛與分層限流器（必修 3、9＋裁決 A）

import crypto from 'node:crypto';
import { RATE_LIMITS, normalizeLoginCode } from '../shared/sel-contract.js';
import { SelError } from './sel-config.js';

const MUTATING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

export function selSecurityHeaders(config) {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data:",
    "media-src 'none'",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');

  return function selSecurityHeadersMiddleware(req, res, next) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'microphone=(), camera=(), geolocation=(), payment=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', csp);
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      res.setHeader('Cache-Control', 'no-store');
    }
    if (config.isHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    }
    next();
  };
}

export function createCsrfGuard(config, logger = null) {
  const allowedOrigin = config.publicOrigin;

  return function csrfGuardMiddleware(req, res, next) {
    if (!MUTATING_METHODS.has(req.method)) return next();

    // 1. Content-Type 主類型必須嚴格為 application/json
    const rawContentType = String(req.headers['content-type'] || '');
    const mediaType = rawContentType.split(';')[0].trim().toLowerCase();
    if (mediaType !== 'application/json') {
      logger?.warn({
        source: 'security',
        errorCode: 'CSRF_REJECTED',
        httpStatus: 403,
        routePattern: req.baseUrl || '/api',
      });
      return next(new SelError('CSRF_REJECTED'));
    }

    // 2. 嚴格同源檢查
    const originHeader = req.headers.origin;
    const secFetchSite = String(req.headers['sec-fetch-site'] || '').trim().toLowerCase();
    const hasCookie = Boolean(req.headers.cookie && String(req.headers.cookie).trim().length > 0);
    const hasBearer =
      typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ');

    if (originHeader !== undefined) {
      if (String(originHeader).trim() !== allowedOrigin) {
        logger?.warn({
          source: 'security',
          errorCode: 'CSRF_REJECTED',
          httpStatus: 403,
          routePattern: req.baseUrl || '/api',
        });
        return next(new SelError('CSRF_REJECTED'));
      }
      return next();
    }

    // 無 Origin 時必具 Sec-Fetch-Site: same-origin（僅無 Cookie 之純 Bearer API 測試呼叫例外）
    if (secFetchSite === 'same-origin') {
      return next();
    }
    if (!hasCookie && hasBearer) {
      return next();
    }

    logger?.warn({
      source: 'security',
      errorCode: 'CSRF_REJECTED',
      httpStatus: 403,
      routePattern: req.baseUrl || '/api',
    });
    return next(new SelError('CSRF_REJECTED'));
  };
}

export function extractClientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || 'unknown');
}

export function createRateLimiter({
  now = () => Date.now(),
  authPepper = 'sel-rate-limit-pepper',
  limits = RATE_LIMITS,
} = {}) {
  const buckets = new Map();
  // 追蹤每個 classCode 關聯的學生主要桶與學生 IP 桶，供教師安全重設（絕不記明文）
  const classPrimaryKeys = new Map(); // classCode -> Set<bucketKey>
  const classStudentIpKeys = new Map(); // classCode -> Set<ipBucketKey>

  function digestCode(rawLoginCode) {
    const normalized = normalizeLoginCode(rawLoginCode) || String(rawLoginCode || '').trim().toUpperCase();
    return crypto.createHmac('sha256', authPepper).update(normalized).digest('hex').slice(0, 24);
  }

  function getActiveBucket(key, t) {
    const b = buckets.get(key);
    if (!b) return null;
    if (b.resetAt <= t) {
      buckets.delete(key);
      return null;
    }
    return b;
  }

  function checkBucket(key, maxFailures, t) {
    const b = getActiveBucket(key, t);
    if (!b || b.count < maxFailures) {
      return { blocked: false, retryAfterSec: 0 };
    }
    return {
      blocked: true,
      retryAfterSec: Math.max(1, Math.ceil((b.resetAt - t) / 1000)),
    };
  }

  function incrementBucket(key, maxFailures, windowMs, t) {
    let b = getActiveBucket(key, t);
    if (!b) {
      b = { count: 0, resetAt: t + windowMs };
      buckets.set(key, b);
    }
    b.count += 1;
    const blocked = b.count >= maxFailures;
    return {
      blocked,
      count: b.count,
      retryAfterSec: Math.max(1, Math.ceil((b.resetAt - t) / 1000)),
    };
  }

  function studentPrimaryKey(classCode, rawLoginCode) {
    return `stu_pri:${String(classCode || '').trim()}:${digestCode(rawLoginCode)}`;
  }

  function studentIpKey(clientIp) {
    return `student_login_ip:${String(clientIp || 'unknown')}`;
  }

  function teacherPrimaryKey(teacherId, clientIp) {
    return `tch_pri:${String(teacherId || '').trim()}:${String(clientIp || 'unknown')}`;
  }

  function teacherIpKey(clientIp) {
    return `teacher_login_ip:${String(clientIp || 'unknown')}`;
  }

  function trackClassKey(map, classCode, key) {
    const code = String(classCode || '').trim();
    if (!code) return;
    let set = map.get(code);
    if (!set) {
      set = new Set();
      map.set(code, set);
    }
    set.add(key);
  }

  return Object.freeze({
    checkStudentLogin(classCode, rawLoginCode, clientIp) {
      const t = now();
      const pri = checkBucket(
        studentPrimaryKey(classCode, rawLoginCode),
        limits.STUDENT_PRIMARY.maxFailures,
        t
      );
      if (pri.blocked) return pri;
      return checkBucket(studentIpKey(clientIp), limits.STUDENT_IP.maxFailures, t);
    },

    recordStudentLoginFailure(classCode, rawLoginCode, clientIp) {
      const t = now();
      const priKey = studentPrimaryKey(classCode, rawLoginCode);
      const ipKey = studentIpKey(clientIp);
      trackClassKey(classPrimaryKeys, classCode, priKey);
      trackClassKey(classStudentIpKeys, classCode, ipKey);

      const pri = incrementBucket(
        priKey,
        limits.STUDENT_PRIMARY.maxFailures,
        limits.STUDENT_PRIMARY.windowMs,
        t
      );
      const ip = incrementBucket(ipKey, limits.STUDENT_IP.maxFailures, limits.STUDENT_IP.windowMs, t);
      if (pri.blocked || ip.blocked) {
        return {
          blocked: true,
          retryAfterSec: Math.max(pri.retryAfterSec, ip.retryAfterSec),
        };
      }
      return { blocked: false, retryAfterSec: 0 };
    },

    checkTeacherLogin(teacherId, clientIp) {
      const t = now();
      const pri = checkBucket(
        teacherPrimaryKey(teacherId, clientIp),
        limits.TEACHER_PRIMARY.maxFailures,
        t
      );
      if (pri.blocked) return pri;
      return checkBucket(teacherIpKey(clientIp), limits.TEACHER_IP.maxFailures, t);
    },

    checkTeacherIp(clientIp) {
      const t = now();
      return checkBucket(teacherIpKey(clientIp), limits.TEACHER_IP.maxFailures, t);
    },

    recordTeacherIpFailure(clientIp) {
      const t = now();
      const ip = incrementBucket(
        teacherIpKey(clientIp),
        limits.TEACHER_IP.maxFailures,
        limits.TEACHER_IP.windowMs,
        t
      );
      if (ip.blocked) {
        return {
          blocked: true,
          retryAfterSec: ip.retryAfterSec,
        };
      }
      return { blocked: false, retryAfterSec: 0 };
    },

    recordTeacherLoginFailure(teacherId, clientIp) {
      const t = now();
      const pri = incrementBucket(
        teacherPrimaryKey(teacherId, clientIp),
        limits.TEACHER_PRIMARY.maxFailures,
        limits.TEACHER_PRIMARY.windowMs,
        t
      );
      const ip = incrementBucket(
        teacherIpKey(clientIp),
        limits.TEACHER_IP.maxFailures,
        limits.TEACHER_IP.windowMs,
        t
      );
      if (pri.blocked || ip.blocked) {
        return {
          blocked: true,
          retryAfterSec: Math.max(pri.retryAfterSec, ip.retryAfterSec),
        };
      }
      return { blocked: false, retryAfterSec: 0 };
    },

    // 重設授權班級受影響之學生登入限流（絕不影響教師登入桶）
    resetClassRateLimits(classId, classCode, scope = 'class_and_ip') {
      const code = String(classCode || '').trim();
      let clearedBucketCount = 0;

      const priSet = classPrimaryKeys.get(code);
      if (priSet) {
        for (const k of priSet) {
          if (buckets.delete(k)) clearedBucketCount += 1;
        }
        classPrimaryKeys.delete(code);
      }

      if (scope === 'class_and_ip') {
        const ipSet = classStudentIpKeys.get(code);
        if (ipSet) {
          for (const k of ipSet) {
            if (buckets.delete(k)) clearedBucketCount += 1;
          }
          classStudentIpKeys.delete(code);
        }
      }

      return { classId, clearedBucketCount };
    },

    clearAll() {
      buckets.clear();
      classPrimaryKeys.clear();
      classStudentIpKeys.clear();
    },
  });
}
