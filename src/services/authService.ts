/**
 * Server-Side Authentication & Authorization Service (Supabase Auth + Postgres)
 *
 * Enforces:
 * 1. Cryptographic JWT verification via Supabase Auth (`getUser(jwt)`).
 * 2. Multi-layer RBAC (`app_metadata` claims + authoritative `public.users` verification).
 * 3. Prevention of privilege escalation (only verified Admins/Super Admins can provision roles).
 * 4. Prevention of cross-team access (Team Managers restricted strictly to assigned `teamId`).
 * 5. Scope-restricted judging authorization (Judges restricted to assigned `competitionId`).
 * 6. Secure single-use Admin & Super Admin bootstrap procedures.
 */

import * as fs from 'fs';
import { randomUUID } from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { findAuthUserByEmail } from '@/lib/supabase/authHelpers';
import { UserRole, FirestoreJudgeAssignment } from '@/types/firestore';
import { verifyJudgeAssignment } from '@/domain/judgeAuth';
import type { Json } from '@/types/supabase';

export interface VerifiedUserContext {
  uid: string;
  email: string;
  role: UserRole;
  isChiefAdmin?: boolean;
  festivalId?: string;
  festivalSlug?: string;
  teamId?: string;
  assignmentId?: string;
}

export class AuthService {
  /**
   * Cryptographically verifies a client Supabase access token and cross-checks
   * `app_metadata` claims against the authoritative `public.users` row.
   */
  static async verifySession(accessToken: string): Promise<VerifiedUserContext> {
    if (!accessToken || typeof accessToken !== 'string') {
      throw new Error('Unauthorized: Missing or invalid authentication token.');
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Authentication Service Unavailable: Supabase Admin client is not initialized.');
    }

    let authData: Awaited<ReturnType<typeof admin.auth.getUser>>['data'] | null = null;
    let authError: Awaited<ReturnType<typeof admin.auth.getUser>>['error'] = null;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const result = await admin.auth.getUser(accessToken);
      authData = result.data;
      authError = result.error;
      if (!authError && authData?.user) break;
      const errMsg = (authError?.message || '').toLowerCase();
      const isNetworkIssue =
        errMsg.includes('fetch failed') ||
        errMsg.includes('timeout') ||
        errMsg.includes('network') ||
        errMsg.includes('econnreset');
      if (!isNetworkIssue || attempt === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }

    if (authError || !authData?.user) {
      const errMsg = authError?.message || 'session not found';
      if (/fetch failed|timeout|network|econnreset/i.test(errMsg)) {
        throw new Error(
          `Authentication Service Unavailable: Could not reach Supabase Auth (${errMsg}). Please try again.`
        );
      }
      throw new Error(
        `Unauthorized: Invalid or malformed authentication token (${errMsg}).`
      );
    }

    const authUser = authData.user;
    const appMeta = (authUser.app_metadata || {}) as Record<string, unknown>;
    const tokenRole = (typeof appMeta.role === 'string' ? appMeta.role : 'PUBLIC') as UserRole;
    const tokenTeamId = typeof appMeta.teamId === 'string' ? appMeta.teamId : undefined;
    const tokenAssignmentId = typeof appMeta.assignmentId === 'string' ? appMeta.assignmentId : undefined;

    const { data: userData, error: userErr } = await admin
      .from('users')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    if (userErr) {
      throw new Error(`Database Unavailable: Unable to verify user profile (${userErr.message}).`);
    }
    if (!userData) {
      throw new Error(`Unauthorized: User "${authUser.id}" does not have an authoritative record in database.`);
    }

    if (userData.disabled === true || userData.status === 'DISABLED') {
      throw new Error(`Unauthorized: User account "${authUser.id}" has been disabled by fest administration.`);
    }
    if (userData.status === 'PENDING') {
      throw new Error(`Unauthorized: User account "${authUser.id}" is pending activation.`);
    }

    if (userData.role !== tokenRole) {
      throw new Error(
        `Security Violation: Token role "${tokenRole}" does not match authoritative record "${userData.role}". Exact agreement required.`
      );
    }

    if (tokenRole === 'SUPER_ADMIN' || userData.role === 'SUPER_ADMIN') {
      if (tokenRole !== 'SUPER_ADMIN' || userData.role !== 'SUPER_ADMIN') {
        throw new Error(
          `Security Violation: Role mismatch for Super Admin authorization (token: "${tokenRole}", db: "${userData.role}").`
        );
      }
      if (userData.status !== 'ACTIVE' || userData.disabled) {
        throw new Error(`Unauthorized: Super Administrator account "${authUser.id}" is not active or disabled.`);
      }
    }

    if (tokenRole === 'ADMIN' || userData.role === 'ADMIN') {
      if (tokenRole !== 'ADMIN' || userData.role !== 'ADMIN') {
        throw new Error(
          `Security Violation: Role mismatch for Admin authorization (token: "${tokenRole}", db: "${userData.role}"). Exact agreement required.`
        );
      }
      if (userData.status !== 'ACTIVE' || userData.disabled) {
        throw new Error(`Unauthorized: Administrator account "${authUser.id}" is not active or disabled.`);
      }
    }

    if (tokenRole === 'TEAM_MANAGER' || userData.role === 'TEAM_MANAGER') {
      if (tokenRole !== 'TEAM_MANAGER' || userData.role !== 'TEAM_MANAGER') {
        throw new Error(
          `Security Violation: Role mismatch for Team Manager authorization (token: "${tokenRole}", db: "${userData.role}"). Exact agreement required.`
        );
      }
      if (userData.status !== 'ACTIVE' || userData.disabled) {
        throw new Error(`Unauthorized: Team Manager account "${authUser.id}" is not active or disabled.`);
      }
      if (!userData.team_id) {
        throw new Error(
          `Security Violation: Team Manager account "${authUser.id}" is missing mandatory team assignment.`
        );
      }
      if (!tokenTeamId || tokenTeamId !== userData.team_id) {
        throw new Error(
          `Security Violation: Team Manager account "${authUser.id}" requires identical team assignment in token ("${tokenTeamId || 'NONE'}") and authoritative record ("${userData.team_id || 'NONE'}").`
        );
      }
    }

    if (tokenRole === 'GREEN_ROOM_STAFF' || userData.role === 'GREEN_ROOM_STAFF') {
      if (tokenRole !== 'GREEN_ROOM_STAFF' || userData.role !== 'GREEN_ROOM_STAFF') {
        throw new Error(
          `Security Violation: Role mismatch for Green Room Staff authorization (token: "${tokenRole}", db: "${userData.role}"). Exact agreement required.`
        );
      }
      if (userData.status !== 'ACTIVE' || userData.disabled) {
        throw new Error(`Unauthorized: Green Room Staff account "${authUser.id}" is not active or disabled.`);
      }
    }

    return {
      uid: authUser.id,
      email: authUser.email || userData.email || '',
      role: userData.role as UserRole,
      isChiefAdmin: userData.is_chief_admin === true || userData.role === 'SUPER_ADMIN',
      teamId: userData.team_id || undefined,
      assignmentId: userData.assignment_id || tokenAssignmentId,
    };
  }

  static async assertSuperAdmin(accessToken: string): Promise<VerifiedUserContext> {
    const user = await this.verifySession(accessToken);
    if (user.role !== 'SUPER_ADMIN') {
      throw new Error(`Unauthorized: Operation requires SUPER_ADMIN privileges. Current role: ${user.role}`);
    }
    return user;
  }

  static async assertFestivalAdmin(accessToken: string, _targetFestivalId?: string): Promise<VerifiedUserContext> {
    return this.assertAdmin(accessToken);
  }

  static async assertAdmin(accessToken: string): Promise<VerifiedUserContext> {
    const user = await this.verifySession(accessToken);
    if (user.role !== 'ADMIN' && user.role !== 'SUPER_ADMIN') {
      throw new Error(`Unauthorized: Operation requires ADMIN role. Current role: ${user.role}`);
    }
    return user;
  }

  static async assertAdminOrGreenRoom(accessToken: string): Promise<VerifiedUserContext> {
    const user = await this.verifySession(accessToken);
    if (user.role !== 'ADMIN' && user.role !== 'GREEN_ROOM_STAFF' && user.role !== 'SUPER_ADMIN') {
      throw new Error(
        `Unauthorized: Operation requires ADMIN, SUPER_ADMIN, or GREEN_ROOM_STAFF role. Current role: ${user.role}`
      );
    }
    return user;
  }

  static async assertGreenRoomStaff(accessToken: string): Promise<VerifiedUserContext> {
    const user = await this.verifySession(accessToken);
    if (user.role !== 'GREEN_ROOM_STAFF') {
      throw new Error(`Unauthorized: Operation requires GREEN_ROOM_STAFF role. Current role: ${user.role}`);
    }
    return user;
  }

  static async assertTeamManager(
    accessToken: string,
    targetTeamId: string,
    _scope?: unknown
  ): Promise<VerifiedUserContext> {
    const user = await this.verifySession(accessToken);

    if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') {
      return user;
    }

    if (user.role === 'TEAM_MANAGER') {
      if (!user.teamId || user.teamId !== targetTeamId) {
        throw new Error(
          `Unauthorized: Cross-team access denied. You are assigned to team "${user.teamId || 'NONE'}", but requested access to team "${targetTeamId}".`
        );
      }
      const admin = getSupabaseAdmin();
      if (admin) {
        const { data: teamRow } = await admin
          .from('teams')
          .select('status')
          .eq('id', targetTeamId)
          .maybeSingle();
        if (teamRow?.status === 'DISABLED') {
          throw new Error('Unauthorized: Team contingent is currently disabled by fest administration.');
        }
      }
      return user;
    }

    throw new Error(`Unauthorized: Insufficient permissions for team management. Role: ${user.role}`);
  }

  /**
   * One-time guarded Super Admin bootstrap.
   */
  static async bootstrapSuperAdmin(params: {
    email: string;
    password: string;
    displayName: string;
    bootstrapSecret?: string;
  }): Promise<{ uid: string; email: string }> {
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Service Unavailable: Supabase Admin client not initialized.');
    }

    const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
    const configuredSecret = process.env.SUPER_ADMIN_BOOTSTRAP_SECRET?.trim();
    if (isProduction) {
      if (!configuredSecret || configuredSecret.length < 24) {
        throw new Error('Configuration Error: SUPER_ADMIN_BOOTSTRAP_SECRET (min 24 chars) is required in production.');
      }
      if (params.bootstrapSecret !== configuredSecret) {
        throw new Error('Unauthorized: Invalid Super Admin bootstrap secret.');
      }
    } else if (configuredSecret && params.bootstrapSecret !== configuredSecret) {
      throw new Error('Unauthorized: Invalid Super Admin bootstrap secret.');
    }

    const email = params.email.trim().toLowerCase();
    const displayName = params.displayName.trim() || 'Platform Super Admin';
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Validation Error: Enter a valid Super Admin email address.');
    }
    if (!params.password || params.password.length < 8) {
      throw new Error('Validation Error: Super Admin password must be at least 8 characters.');
    }

    const { data: existingSuperAdmins } = await admin
      .from('users')
      .select('id')
      .eq('role', 'SUPER_ADMIN')
      .limit(1);
    if (existingSuperAdmins && existingSuperAdmins.length > 0) {
      throw new Error('Security Lock: Super Administrator already provisioned. Setup is locked.');
    }

    const existingAuth = await findAuthUserByEmail(admin, email);
    if (existingAuth) {
      throw new Error(`Conflict Error: An account with email "${email}" already exists. Use a dedicated Super Admin email.`);
    }

    const lockToken = randomUUID();
    let lockAcquired = false;
    let uid = '';

    try {
      const { data: existingLock } = await admin
        .from('settings')
        .select('value')
        .eq('key', 'superAdminLock')
        .maybeSingle();

      const lockVal = (existingLock?.value || {}) as Record<string, unknown>;
      if (lockVal.isLocked && lockVal.status === 'COMMITTED') {
        throw new Error('Security Lock: Super Administrator already provisioned. Setup is locked.');
      }
      if (lockVal.status === 'PENDING') {
        const lockedAt = new Date(String(lockVal.lockedAt || 0)).getTime();
        if (Date.now() - lockedAt < 60000) {
          throw new Error('Security Lock: Another Super Admin setup is currently in progress.');
        }
      }

      const { error: lockErr } = await admin.from('settings').upsert({
        key: 'superAdminLock',
        is_public: false,
        value: {
          isLocked: true,
          lockToken,
          status: 'PENDING',
          lockedAt: new Date().toISOString(),
          initiatedBy: email,
        } as NonNullable<Json>,
        updated_at: new Date().toISOString(),
      });
      if (lockErr) {
        throw new Error(`Database Error: Unable to acquire bootstrap lock (${lockErr.message}).`);
      }
      lockAcquired = true;

      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password: params.password,
        email_confirm: true,
        user_metadata: { display_name: displayName },
        app_metadata: { role: 'SUPER_ADMIN', isChiefAdmin: true },
      });
      if (createErr || !created.user) {
        throw new Error(createErr?.message || 'Unable to create Super Admin auth user.');
      }
      uid = created.user.id;

      const now = new Date().toISOString();
      const { error: insertErr } = await admin.from('users').insert({
        id: uid,
        email,
        display_name: displayName,
        role: 'SUPER_ADMIN',
        is_chief_admin: true,
        status: 'ACTIVE',
        disabled: false,
        created_at: now,
        updated_at: now,
      });
      if (insertErr) {
        throw new Error(`Database Error: Unable to insert Super Admin user (${insertErr.message}).`);
      }

      await admin.from('settings').upsert({
        key: 'superAdminLock',
        is_public: false,
        value: {
          isLocked: true,
          lockToken,
          status: 'COMMITTED',
          superAdminUid: uid,
          committedAt: new Date().toISOString(),
          initiatedBy: email,
        } as NonNullable<Json>,
        updated_at: new Date().toISOString(),
      });

      return { uid, email };
    } catch (err) {
      if (lockAcquired) {
        if (uid) {
          await admin.auth.admin.deleteUser(uid).catch(() => {});
        }
        const { data: currentLock } = await admin
          .from('settings')
          .select('value')
          .eq('key', 'superAdminLock')
          .maybeSingle();
        const curVal = (currentLock?.value || {}) as Record<string, unknown>;
        if (curVal.lockToken === lockToken && curVal.status === 'PENDING') {
          await admin.from('settings').delete().eq('key', 'superAdminLock');
        }
      }
      throw err;
    }
  }

  static async assertJudgeAssignment(params: {
    assignmentId: string;
    targetCompetitionId: string;
    secret?: string;
    scope?: unknown;
  }): Promise<{ valid: boolean; assignmentId: string; competitionId: string }> {
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Database Unavailable: Cannot verify judge assignment.');
    }

    const { data: row, error } = await admin
      .from('judge_assignments')
      .select('*')
      .eq('id', params.assignmentId)
      .maybeSingle();

    if (error || !row) {
      throw new Error('Unauthorized: Judge assignment not found.');
    }

    const assignment: FirestoreJudgeAssignment = {
      id: row.id,
      judgeId: row.judge_id || '',
      judgeName: row.judge_name,
      judgePhone: row.judge_phone,
      competitionId: row.competition_id,
      competitionCode: row.competition_code,
      competitionName: row.competition_name,
      stageId: row.stage_id || '',
      stageName: row.stage_name,
      accessCode: row.access_code,
      secretHash: row.secret_hash,
      salt: row.salt,
      issuedAt: row.issued_at,
      expiresAt: row.expires_at,
      revoked: row.revoked,
      status: row.status as FirestoreJudgeAssignment['status'],
    };

    if (assignment.revoked || assignment.status === 'REVOKED') {
      throw new Error('Unauthorized: This judge assignment has been revoked by fest administration.');
    }

    if (assignment.expiresAt && new Date(assignment.expiresAt) < new Date()) {
      throw new Error('Unauthorized: This judge assignment link has expired.');
    }

    if (assignment.competitionId !== params.targetCompetitionId) {
      throw new Error(
        `Unauthorized: Scope violation. This jury credential is valid for competition "${assignment.competitionId}", not "${params.targetCompetitionId}".`
      );
    }

    if (params.secret) {
      const verifyResult = await verifyJudgeAssignment(assignment, params.secret);
      if (!verifyResult.valid) {
        throw new Error(`Unauthorized: Invalid judge authentication secret. Reason: ${verifyResult.reason}`);
      }
    }

    return {
      valid: true,
      assignmentId: assignment.id,
      competitionId: assignment.competitionId,
    };
  }

  static async bootstrapInitialAdmin(params: {
    email: string;
    password: string;
    displayName: string;
    bootstrapSecret: string;
  }): Promise<{ uid: string; email: string }> {
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Service Unavailable: Supabase Admin client not initialized.');
    }

    let expectedSecret = process.env.ADMIN_BOOTSTRAP_SECRET;
    if (!expectedSecret || expectedSecret.trim() === '') {
      const secureSecretPath = 'C:/Users/Admin/.credentials/admin_bootstrap_secret.key';
      if (fs.existsSync(secureSecretPath)) {
        expectedSecret = fs.readFileSync(secureSecretPath, 'utf8').trim();
      }
    }

    if (!expectedSecret || expectedSecret.trim() === '') {
      throw new Error(
        'Security Error: ADMIN_BOOTSTRAP_SECRET is not configured and secure key file was not found.'
      );
    }
    if (params.bootstrapSecret !== expectedSecret) {
      throw new Error('Unauthorized: Invalid bootstrap secret key.');
    }

    const { data: existingAdmins } = await admin
      .from('users')
      .select('id')
      .eq('role', 'ADMIN')
      .limit(1);
    if (existingAdmins && existingAdmins.length > 0) {
      throw new Error('Security Lock: Initial administrator already provisioned. Bootstrap is locked.');
    }

    const lockToken = randomUUID();
    let lockAcquired = false;
    let authUserCreated = false;
    let uid = '';

    try {
      const { data: existingLock } = await admin
        .from('settings')
        .select('value')
        .eq('key', 'bootstrapLock')
        .maybeSingle();
      const lockVal = (existingLock?.value || {}) as Record<string, unknown>;
      if (lockVal.isLocked && lockVal.status === 'COMMITTED') {
        throw new Error('Security Lock: Initial administrator already provisioned. Bootstrap is locked.');
      }
      if (lockVal.status === 'PENDING') {
        const lockedAt = new Date(String(lockVal.lockedAt || 0)).getTime();
        if (Date.now() - lockedAt < 60000) {
          throw new Error('Security Lock: Another administrative bootstrap process is currently in progress.');
        }
      }

      await admin.from('settings').upsert({
        key: 'bootstrapLock',
        is_public: false,
        value: {
          isLocked: true,
          lockToken,
          status: 'PENDING',
          lockedAt: new Date().toISOString(),
          initiatedBy: params.email,
        } as NonNullable<Json>,
        updated_at: new Date().toISOString(),
      });
      lockAcquired = true;

      const existing = await findAuthUserByEmail(admin, params.email);
      if (existing) {
        uid = existing.id;
        await admin.auth.admin.updateUserById(uid, {
          app_metadata: { role: 'ADMIN' },
        });
      } else {
        const { data: created, error: createErr } = await admin.auth.admin.createUser({
          email: params.email,
          password: params.password,
          email_confirm: true,
          user_metadata: { display_name: params.displayName },
          app_metadata: { role: 'ADMIN' },
        });
        if (createErr || !created.user) {
          throw new Error(createErr?.message || 'Unable to create initial Admin user.');
        }
        uid = created.user.id;
        authUserCreated = true;
      }

      const now = new Date().toISOString();
      await admin.from('users').upsert({
        id: uid,
        email: params.email,
        display_name: params.displayName,
        role: 'ADMIN',
        status: 'ACTIVE',
        disabled: false,
        created_at: now,
        updated_at: now,
      });

      await admin.from('settings').upsert({
        key: 'bootstrapLock',
        is_public: false,
        value: {
          isLocked: true,
          lockToken,
          status: 'COMMITTED',
          adminUid: uid,
          committedAt: new Date().toISOString(),
          initiatedBy: params.email,
        } as NonNullable<Json>,
        updated_at: new Date().toISOString(),
      });

      return { uid, email: params.email };
    } catch (err) {
      if (lockAcquired) {
        if (authUserCreated && uid) {
          await admin.auth.admin.deleteUser(uid).catch(() => {});
        }
        const { data: currentLock } = await admin
          .from('settings')
          .select('value')
          .eq('key', 'bootstrapLock')
          .maybeSingle();
        const curVal = (currentLock?.value || {}) as Record<string, unknown>;
        if (curVal.lockToken === lockToken && curVal.status === 'PENDING') {
          await admin.from('settings').delete().eq('key', 'bootstrapLock');
        }
      }
      throw err;
    }
  }

  static async provisionTeamManager(
    accessToken: string,
    params: {
      email: string;
      password: string;
      displayName: string;
      teamId: string;
      scope?: unknown;
    }
  ): Promise<{ uid: string; email: string; teamId: string }> {
    await this.assertAdmin(accessToken);

    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Service Unavailable: Supabase Admin client not initialized.');
    }

    if (!params.teamId) {
      throw new Error('Validation Error: teamId is mandatory for Team Manager accounts.');
    }

    const { data: teamRow } = await admin
      .from('teams')
      .select('id')
      .eq('id', params.teamId)
      .maybeSingle();
    if (!teamRow) {
      throw new Error(`Validation Error: Team "${params.teamId}" does not exist.`);
    }

    const email = params.email.trim().toLowerCase();
    const existing = await findAuthUserByEmail(admin, email);
    let uid = '';

    if (existing) {
      uid = existing.id;
      await admin.auth.admin.updateUserById(uid, {
        app_metadata: { role: 'TEAM_MANAGER', teamId: params.teamId },
      });
    } else {
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password: params.password,
        email_confirm: true,
        user_metadata: { display_name: params.displayName },
        app_metadata: { role: 'TEAM_MANAGER', teamId: params.teamId },
      });
      if (createErr || !created.user) {
        throw new Error(createErr?.message || 'Unable to provision Team Manager user.');
      }
      uid = created.user.id;
    }

    const now = new Date().toISOString();
    await admin.from('users').upsert({
      id: uid,
      email,
      display_name: params.displayName,
      role: 'TEAM_MANAGER',
      team_id: params.teamId,
      status: 'ACTIVE',
      disabled: false,
      created_at: now,
      updated_at: now,
    });

    return { uid, email, teamId: params.teamId };
  }

  static async updateUserRole(
    accessToken: string,
    params: {
      targetUid: string;
      newRole: UserRole;
      newTeamId?: string;
    }
  ): Promise<boolean> {
    const adminUser = await this.assertAdmin(accessToken);

    if (adminUser.uid === params.targetUid && params.newRole !== 'ADMIN' && params.newRole !== 'SUPER_ADMIN') {
      throw new Error('Security Violation: Administrators cannot demote their own account.');
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Service Unavailable: Supabase Admin client not initialized.');
    }

    const teamId = params.newRole === 'TEAM_MANAGER' ? params.newTeamId || null : null;
    await admin.auth.admin.updateUserById(params.targetUid, {
      app_metadata: {
        role: params.newRole,
        teamId,
      },
    });

    await admin
      .from('users')
      .update({
        role: params.newRole,
        team_id: teamId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', params.targetUid);

    return true;
  }

  static async provisionGreenRoomStaff(
    accessToken: string,
    params: {
      email: string;
      password: string;
      displayName: string;
      scope?: unknown;
    }
  ): Promise<{ uid: string; email: string }> {
    await this.assertAdmin(accessToken);

    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Service Unavailable: Supabase Admin client not initialized.');
    }

    const email = params.email.trim().toLowerCase();
    const existingAuthUser = await findAuthUserByEmail(admin, email);
    if (existingAuthUser) {
      throw new Error(
        `Conflict Error: An account with email "${email}" already exists. Overwriting existing user accounts or roles is strictly prohibited.`
      );
    }

    const { data: existingUserRow } = await admin
      .from('users')
      .select('id')
      .ilike('email', email)
      .limit(1);
    if (existingUserRow && existingUserRow.length > 0) {
      throw new Error(
        `Conflict Error: An account with email "${email}" already exists. Overwriting existing user accounts or roles is strictly prohibited.`
      );
    }

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password: params.password,
      email_confirm: true,
      user_metadata: { display_name: params.displayName },
      app_metadata: { role: 'GREEN_ROOM_STAFF' },
    });
    if (createErr || !created.user) {
      throw new Error(createErr?.message || 'Unable to provision Green Room Staff user.');
    }
    const uid = created.user.id;

    const now = new Date().toISOString();
    await admin.from('users').insert({
      id: uid,
      email,
      display_name: params.displayName,
      role: 'GREEN_ROOM_STAFF',
      status: 'ACTIVE',
      disabled: false,
      created_at: now,
      updated_at: now,
    });

    return { uid, email };
  }
}
