// WithU 兒童 SEL v3 — 學生 9 碼登入碼驗證、單一有效登入踢舊與教師分班權限中介層（必修 3、8）

import crypto from 'node:crypto';
import {
  LOGIN_CODE_CHARSET,
  LOGIN_CODE_LENGTH,
  isValidLoginCode,
  normalizeLoginCode,
} from '../shared/sel-contract.js';
import { SelError, formatTaipeiIso } from './sel-config.js';
import { extractClientIp } from './sel-security.js';

export const STUDENT_COOKIE_NAME = 'sel_student_sid';
export const TEACHER_COOKIE_NAME = 'sel_teacher_sid';

export function hashLoginCode(rawLoginCode, pepper) {
  const normalized = normalizeLoginCode(rawLoginCode);
  return crypto.createHmac('sha256', String(pepper)).update(`login:${normalized}`).digest('hex');
}

export function hashToken(rawToken, pepper) {
  return crypto.createHmac('sha256', String(pepper)).update(`tok:${String(rawToken)}`).digest('hex');
}

export function generateLoginCode() {
  let chars = '';
  for (let i = 0; i < LOGIN_CODE_LENGTH; i += 1) {
    chars += LOGIN_CODE_CHARSET[crypto.randomInt(0, LOGIN_CODE_CHARSET.length)];
  }
  return `${chars.slice(0, 3)}-${chars.slice(3, 6)}-${chars.slice(6, 9)}`;
}

export function generateSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

function timingSafeHexEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function setAuthCookie(res, name, token, maxAgeMs, isHttps) {
  res.cookie(name, token, {
    httpOnly: true,
    secure: Boolean(isHttps),
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  });
}

export function clearAuthCookie(res, name, isHttps) {
  res.clearCookie(name, {
    httpOnly: true,
    secure: Boolean(isHttps),
    sameSite: 'lax',
    path: '/',
  });
}

export function createSelAuth({
  db,
  config,
  rateLimiter,
  logger = null,
  onStudentSuperseded = null,
  ensureClassroomFresh = null,
} = {}) {
  function isClassroomOpenNow(cls) {
    if (!cls || !cls.classroomOpen) return false;
    if (cls.classroomClosesAt && Date.parse(cls.classroomClosesAt) <= config.now()) {
      if (typeof ensureClassroomFresh === 'function') {
        ensureClassroomFresh(cls.id);
      }
      return false;
    }
    return true;
  }

  function loginStudent({ classCode, loginCode, clientIp }) {
    if (typeof classCode !== 'string' || !classCode.trim() || typeof loginCode !== 'string' || !loginCode.trim()) {
      throw new SelError('INVALID_PAYLOAD', undefined, { field: 'credentials' });
    }

    const trimmedClassCode = classCode.trim();
    const limitCheck = rateLimiter.checkStudentLogin(trimmedClassCode, loginCode, clientIp);
    if (limitCheck.blocked) {
      throw new SelError('RATE_LIMITED', undefined, { retryAfterSec: limitCheck.retryAfterSec });
    }

    // 驗證 9 碼 31 字元登入碼格式（與 study_code 完全分離，以 study_code 登入會失敗）
    if (!isValidLoginCode(loginCode)) {
      const fail = rateLimiter.recordStudentLoginFailure(trimmedClassCode, loginCode, clientIp);
      logger?.warn({ source: 'auth', errorCode: fail.blocked ? 'RATE_LIMITED' : 'INVALID_CREDENTIALS', httpStatus: fail.blocked ? 429 : 401, routePattern: '/api/sel/auth/login' });
      if (fail.blocked) {
        throw new SelError('RATE_LIMITED', undefined, { retryAfterSec: fail.retryAfterSec });
      }
      throw new SelError('INVALID_CREDENTIALS');
    }

    const cls = db.getClassByCode(trimmedClassCode);
    const codeHash = hashLoginCode(loginCode, config.authPepper);
    const student = cls ? db.getStudentByClassAndLoginHash(cls.id, codeHash) : null;

    if (!cls || !student) {
      const fail = rateLimiter.recordStudentLoginFailure(trimmedClassCode, loginCode, clientIp);
      logger?.warn({ source: 'auth', errorCode: fail.blocked ? 'RATE_LIMITED' : 'INVALID_CREDENTIALS', httpStatus: fail.blocked ? 429 : 401, routePattern: '/api/sel/auth/login' });
      if (fail.blocked) {
        throw new SelError('RATE_LIMITED', undefined, { retryAfterSec: fail.retryAfterSec });
      }
      throw new SelError('INVALID_CREDENTIALS');
    }

    // 檢查課堂是否開放（AC-TIME-01：課堂關閉時登入回 403 CLASSROOM_CLOSED）
    if (!isClassroomOpenNow(cls)) {
      throw new SelError('CLASSROOM_CLOSED');
    }

    const rawToken = generateSessionToken();
    const tokenHash = hashToken(rawToken, config.authPepper);
    const expiresAt = formatTaipeiIso(config.now() + config.limits.STUDENT_COOKIE_TTL_MS);
    const { supersededPrevious } = db.createStudentAuthSession({
      tokenHash,
      studentId: student.id,
      expiresAt,
    });

    if (supersededPrevious && typeof onStudentSuperseded === 'function') {
      onStudentSuperseded(student.id);
    }

    return {
      token: rawToken,
      tokenHash,
      student,
      cls,
    };
  }

  function loginTeacher({ teacherId, token, clientIp }) {
    if (config.teacherIps.length > 0 && !config.teacherIps.includes(clientIp)) {
      throw new SelError('FORBIDDEN_ROLE');
    }
    if (typeof teacherId !== 'string' || !teacherId.trim() || typeof token !== 'string' || !token.trim()) {
      throw new SelError('INVALID_PAYLOAD', undefined, { field: 'credentials' });
    }

    const trimmedTeacherId = teacherId.trim();
    const limitCheck = rateLimiter.checkTeacherLogin(trimmedTeacherId, clientIp);
    if (limitCheck.blocked) {
      throw new SelError('RATE_LIMITED', undefined, { retryAfterSec: limitCheck.retryAfterSec });
    }

    const teacher = db.getTeacherById(trimmedTeacherId);
    const tokenHash = hashToken(token, config.authPepper);
    if (!teacher || !teacher.active || !timingSafeHexEqual(teacher.tokenHash, tokenHash)) {
      const fail = rateLimiter.recordTeacherLoginFailure(trimmedTeacherId, clientIp);
      logger?.warn({ source: 'auth', errorCode: fail.blocked ? 'RATE_LIMITED' : 'INVALID_CREDENTIALS', httpStatus: fail.blocked ? 429 : 401, routePattern: '/api/teacher/auth/login' });
      if (fail.blocked) {
        throw new SelError('RATE_LIMITED', undefined, { retryAfterSec: fail.retryAfterSec });
      }
      throw new SelError('INVALID_CREDENTIALS');
    }

    const rawSessionToken = generateSessionToken();
    const sessionTokenHash = hashToken(rawSessionToken, config.authPepper);
    const expiresAt = formatTaipeiIso(config.now() + config.limits.TEACHER_COOKIE_TTL_MS);
    db.createTeacherAuthSession({
      tokenHash: sessionTokenHash,
      teacherId: teacher.teacherId,
      expiresAt,
    });

    return {
      sessionToken: rawSessionToken,
      sessionTokenHash,
      teacher: {
        teacherId: teacher.teacherId,
        role: teacher.role,
        allowedClassIds: teacher.allowedClassIds,
      },
    };
  }

  function requireStudentAuth(req, res, next) {
    const rawCookie = req.cookies?.[STUDENT_COOKIE_NAME];
    if (!rawCookie || typeof rawCookie !== 'string') {
      return next(new SelError('UNAUTHENTICATED'));
    }
    const tokenHash = hashToken(rawCookie, config.authPepper);
    const authSession = db.getStudentAuthSession(tokenHash);
    if (!authSession) {
      return next(new SelError('UNAUTHENTICATED'));
    }
    if (authSession.revokedAt) {
      if (authSession.isSuperseded) {
        return next(new SelError('SESSION_SUPERSEDED'));
      }
      return next(new SelError('UNAUTHENTICATED'));
    }
    if (Date.parse(authSession.expiresAt) <= config.now()) {
      return next(new SelError('UNAUTHENTICATED'));
    }

    const student = db.getStudentById(authSession.studentId);
    if (!student) {
      return next(new SelError('UNAUTHENTICATED'));
    }
    const cls = db.getClassById(student.classId);
    if (!cls) {
      return next(new SelError('UNAUTHENTICATED'));
    }

    req.student = student;
    req.studentClass = cls;
    req.studentTokenHash = tokenHash;
    return next();
  }

  function requireTeacherAuth(options = {}) {
    return function requireTeacherAuthMiddleware(req, res, next) {
      const clientIp = extractClientIp(req);
      if (config.teacherIps.length > 0 && !config.teacherIps.includes(clientIp)) {
        return next(new SelError('FORBIDDEN_ROLE'));
      }

      const authHeader = req.headers.authorization;
      const teacherCookie = req.cookies?.[TEACHER_COOKIE_NAME];
      const studentCookie = req.cookies?.[STUDENT_COOKIE_NAME];

      let teacher = null;
      let teacherSessionTokenHash = null;

      if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
        const limitCheck = rateLimiter.checkTeacherIp(clientIp);
        if (limitCheck.blocked) {
          logger?.warn({
            source: 'auth',
            errorCode: 'RATE_LIMITED',
            httpStatus: 429,
            routePattern: req.baseUrl || '/api/teacher',
          });
          return next(
            new SelError('RATE_LIMITED', undefined, { retryAfterSec: limitCheck.retryAfterSec })
          );
        }

        const bearerToken = authHeader.slice('Bearer '.length).trim();
        if (bearerToken) {
          const hashed = hashToken(bearerToken, config.authPepper);
          const directTeacher = db.getTeacherByTokenHash(hashed);
          if (directTeacher && directTeacher.active) {
            teacher = directTeacher;
          } else {
            const sess = db.getTeacherAuthSession(hashed);
            if (sess && !sess.revokedAt && Date.parse(sess.expiresAt) > config.now()) {
              const t = db.getTeacherById(sess.teacherId);
              if (t && t.active) {
                teacher = t;
                teacherSessionTokenHash = hashed;
              }
            }
          }
        }

        if (!teacher) {
          const fail = rateLimiter.recordTeacherIpFailure(clientIp);
          logger?.warn({
            source: 'auth',
            errorCode: fail.blocked ? 'RATE_LIMITED' : 'UNAUTHENTICATED',
            httpStatus: fail.blocked ? 429 : 401,
            routePattern: req.baseUrl || '/api/teacher',
          });
          if (fail.blocked) {
            return next(
              new SelError('RATE_LIMITED', undefined, { retryAfterSec: fail.retryAfterSec })
            );
          }
          return next(new SelError('UNAUTHENTICATED'));
        }
      } else if (typeof teacherCookie === 'string' && teacherCookie.trim()) {
        const hashed = hashToken(teacherCookie, config.authPepper);
        const sess = db.getTeacherAuthSession(hashed);
        if (sess && !sess.revokedAt && Date.parse(sess.expiresAt) > config.now()) {
          const t = db.getTeacherById(sess.teacherId);
          if (t && t.active) {
            teacher = t;
            teacherSessionTokenHash = hashed;
          }
        }
      }

      if (!teacher) {
        // 攜帶合法學生 cookie 嘗試存取教師端點 → 回 403 FORBIDDEN_ROLE（AC-AUTH-03）
        if (typeof studentCookie === 'string' && studentCookie.trim()) {
          const stuHash = hashToken(studentCookie, config.authPepper);
          const stuSess = db.getStudentAuthSession(stuHash);
          if (stuSess && !stuSess.revokedAt && Date.parse(stuSess.expiresAt) > config.now()) {
            return next(new SelError('FORBIDDEN_ROLE'));
          }
        }
        return next(new SelError('UNAUTHENTICATED'));
      }

      if (options.role && teacher.role !== options.role) {
        return next(new SelError('FORBIDDEN_ROLE'));
      }

      req.teacher = {
        teacherId: teacher.teacherId,
        role: teacher.role,
        allowedClassIds: teacher.allowedClassIds,
      };
      req.teacherSessionTokenHash = teacherSessionTokenHash;
      return next();
    };
  }

  function assertTeacherClassScope(teacher, classId) {
    if (!teacher) throw new SelError('UNAUTHENTICATED');
    if (
      teacher.role === 'research_admin' &&
      Array.isArray(teacher.allowedClassIds) &&
      teacher.allowedClassIds.includes('*')
    ) {
      return true;
    }
    if (Array.isArray(teacher.allowedClassIds) && teacher.allowedClassIds.includes(classId)) {
      return true;
    }
    throw new SelError('FORBIDDEN_CLASS_SCOPE');
  }

  function getTeacherAllowedClassIdsForQuery(teacher) {
    if (!teacher) return [];
    if (
      teacher.role === 'research_admin' &&
      Array.isArray(teacher.allowedClassIds) &&
      teacher.allowedClassIds.includes('*')
    ) {
      return null; // 表示全部班級
    }
    return Array.isArray(teacher.allowedClassIds) ? teacher.allowedClassIds : [];
  }

  return Object.freeze({
    loginStudent,
    loginTeacher,
    requireStudentAuth,
    requireTeacherAuth,
    assertTeacherClassScope,
    getTeacherAllowedClassIdsForQuery,
    isClassroomOpenNow,
  });
}
