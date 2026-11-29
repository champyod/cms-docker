import { prisma } from '@/lib/prisma';
import { verifyApiPermission, apiError, apiSuccess } from '@/lib/api-utils';
import { getPermissions } from '@/lib/permissions';
import { readListSort } from '@/lib/list-sorting';
import { userSortOrderBy } from '@/lib/user-sorting';
import { filterReadableFieldsWith, getFieldAccess } from '@/lib/field-permissions';
import { buildUserSearchWhere, safeUserSelect, usersPageSelect, type UsersPageRow } from '@/lib/prisma-selects';
import { formatStoredPassword, isPasswordKind, DEFAULT_PASSWORD_KIND } from '@/lib/password-format';
import { NextRequest } from 'next/server';
import { revalidatePath } from 'next/cache';
import { recordAudit, recordRefusal } from '@/lib/audit';
import { normalizeLanguageCode } from '@/lib/constants/languages';

const DEFAULT_USERS_PER_PAGE = 20;
const MAX_USERS_PER_PAGE = 100;

export async function GET(req: NextRequest) {
  const { authorized, response } = await verifyApiPermission('user:list');
  if (!authorized) return response;

  try {
    const searchParams = req.nextUrl.searchParams;
    const page = Math.max(Number(searchParams.get('page')) || 1, 1);
    const perPage = Math.min(Math.max(Number(searchParams.get('perPage')) || DEFAULT_USERS_PER_PAGE, 1), MAX_USERS_PER_PAGE);
    const search = (searchParams.get('search') || '').trim();
    const sort = readListSort({
      sort: searchParams.get('sort') || undefined,
      dir: searchParams.get('dir') || undefined,
    });
    const skip = (page - 1) * perPage;

    const where = buildUserSearchWhere(search);

    const [users, total] = await Promise.all([
      prisma.users.findMany({
        where,
        skip,
        take: perPage,
        orderBy: userSortOrderBy(sort),
        select: usersPageSelect,
      }),
      prisma.users.count({ where }),
    ]);

    const permissions = await getPermissions();
    const usersFieldAccess = getFieldAccess('users', permissions);
    const visibleUsers = users.map((user) =>
      filterReadableFieldsWith(usersFieldAccess, user as unknown as Record<string, unknown>) as unknown as UsersPageRow,
    );

    return apiSuccess({
      users: visibleUsers,
      total,
      totalPages: Math.max(Math.ceil(total / perPage), 1),
      currentPage: page,
      perPage,
      search,
      sort,
    });
  } catch (error) {
    return apiError(error);
  }
}

/**
 * Every refusal on this route is filed as a failure row before it answers.
 *
 * WHY here and not only on the success path: the trail is the record that an administrative action
 * was attempted. A create refused for its payload used to leave no row at all, which is what made
 * the audit page look stale on a day an operator had acted (F-802).
 */
async function refuseCreate(reason: string, attempted: Record<string, unknown>): Promise<Response> {
  await recordRefusal({ verb: 'user:create', entity: 'user', reason, afterValues: attempted });
  return apiError({ message: reason, status: 400 });
}

export async function POST(req: NextRequest) {
  const { authorized, response } = await verifyApiPermission('user:create');
  if (!authorized) return response;

  try {
    const data = await req.json();
    const { first_name, last_name, username, email, password, timezone } = data;

    const usernameTrimmed = typeof username === 'string' ? username.trim() : '';
    const firstNameTrimmed = typeof first_name === 'string' ? first_name.trim() : '';
    const lastNameTrimmed = typeof last_name === 'string' ? last_name.trim() : '';
    const attempted = { username: usernameTrimmed || undefined, first_name: firstNameTrimmed || undefined, last_name: lastNameTrimmed || undefined };
    if (!usernameTrimmed) return refuseCreate('Username is required', attempted);
    if (!/^[A-Za-z0-9_.-]+$/.test(usernameTrimmed)) return refuseCreate('Username must contain only letters, numbers, dot, hyphen and underscore', attempted);
    if (!firstNameTrimmed) return refuseCreate('First name is required', attempted);
    if (!lastNameTrimmed) return refuseCreate('Last name is required', attempted);
    if (email && typeof email === 'string' && email.trim().length > 0) {
      const emailTrimmed = email.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) return refuseCreate('Invalid email format', attempted);
    }
    if (!password) return refuseCreate('Password is required', attempted);
    if (typeof password !== 'string' || password.length < 4) return refuseCreate('Password must be at least 4 characters', attempted);

    const passwordKind = isPasswordKind(data.passwordKind) ? data.passwordKind : DEFAULT_PASSWORD_KIND;
    const storedPassword = await formatStoredPassword(passwordKind, password);
    // Why: accept caller-supplied preferred_languages but normalize to prevent silent mismatch with statement.language
    const preferredLanguagesRaw = Array.isArray(data.preferred_languages) ? data.preferred_languages : [];
    const seenPreferred = new Set<string>();
    const preferredLanguages: string[] = [];
    for (const raw of preferredLanguagesRaw) {
      if (typeof raw !== 'string') continue;
      const normalized = normalizeLanguageCode(raw);
      if (!normalized || seenPreferred.has(normalized)) continue;
      seenPreferred.add(normalized);
      preferredLanguages.push(normalized);
    }

    const created = await prisma.users.create({
      data: {
        first_name: firstNameTrimmed,
        last_name: lastNameTrimmed,
        username: usernameTrimmed,
        email: typeof email === 'string' && email.trim().length > 0 ? email.trim() : null,
        password: storedPassword,
        timezone: typeof timezone === 'string' && timezone.trim().length > 0 ? timezone.trim() : null,
        preferred_languages: preferredLanguages,
      },
    });

    const user = await prisma.users.findUnique({ where: { id: created.id }, select: safeUserSelect });

    await recordAudit({
      verb: 'user:create',
      entity: 'user',
      entityId: String(created.id),
      afterValues: { username: usernameTrimmed, first_name: firstNameTrimmed, last_name: lastNameTrimmed },
      result: 'success',
    });
    revalidatePath('/[locale]/people/users', 'page');
    return apiSuccess({ user });
  } catch (error) {
    const e = error as { code?: string };
    if (e.code === 'P2002') return apiError({ message: 'Username already exists', status: 400 });
    return apiError(error);
  }
}
