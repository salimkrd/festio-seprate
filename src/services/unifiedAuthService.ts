/**
 * Server-Side Unified Staff Authentication & Verification Service (Supabase Auth + Postgres)
 *
 * Single-Organization / Single-Festival Edition:
 * - Verifies Supabase access token via `supabaseAdmin.auth.getUser(token)`.
 * - Enforces exact role & `teamId` agreement between `app_metadata` and `public.users`.
 * - Synchronizes `app_metadata` when mismatch is detected and returns `NEEDS_REFRESH`.
 * - Routes strictly by role:
 *   - SUPER_ADMIN -> /super-admin
 *   - ADMIN -> /admin
 *   - GREEN_ROOM_STAFF -> /admin/green-room
 *   - TEAM_MANAGER -> /team (verified against `teams` + `team_private`)
 *   - JUDGE / PUBLIC -> rejected
 */

import { getSupabaseAdmin } from '@/lib/supabase/admin';
import type { Team } from '@/types/fest';
import type { InvitationStatus, ProvisioningStatus } from '@/types/firestore';

export type StaffRole = 'SUPER_ADMIN' | 'ADMIN' | 'TEAM_MANAGER' | 'GREEN_ROOM_STAFF';

export type UnifiedStaffAuthResult =
  | {
      status: 'SUCCESS';
      role: StaffRole;
      redirectUrl: string;
      festivalId?: string;
      festivalSlug?: string;
      team?: Team;
      uid: string;
      email: string;
    }
  | {
      status: 'NEEDS_REFRESH';
      message: string;
    };

export class UnifiedAuthError extends Error {
  constructor(message: string, public statusCode: number = 403) {
    super(message);
    this.name = 'UnifiedAuthError';
  }
}

export class UnifiedAuthService {
  static async verifyStaffLogin(
    accessToken: string,
    _options?: { expectedFestivalSlug?: string }
  ): Promise<UnifiedStaffAuthResult> {
    if (!accessToken || typeof accessToken !== 'string') {
      throw new UnifiedAuthError('Missing or invalid authentication token.', 401);
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new UnifiedAuthError(
        'Authentication service is currently unavailable. Please verify Supabase configuration.',
        503
      );
    }

    const { data: authData, error: authErr } = await admin.auth.getUser(accessToken);
    if (authErr || !authData.user) {
      throw new UnifiedAuthError('Invalid or expired authentication session. Please sign in again.', 401);
    }

    const authUser = authData.user;
    const uid = authUser.id;

    const { data: userData, error: userErr } = await admin
      .from('users')
      .select('*')
      .eq('id', uid)
      .maybeSingle();

    if (userErr) {
      console.error('[UnifiedAuthService] Postgres user lookup failed:', userErr);
      throw new UnifiedAuthError('Database lookup failed. Unable to verify authoritative profile.', 503);
    }
    if (!userData) {
      throw new UnifiedAuthError('Access denied: Authoritative user profile not found.', 403);
    }

    if (userData.disabled === true || userData.status === 'DISABLED') {
      throw new UnifiedAuthError('Access denied: Account has been disabled by fest administration.', 403);
    }
    if (userData.status !== 'ACTIVE') {
      throw new UnifiedAuthError('Access denied: Account is pending activation or inactive.', 403);
    }

    if (userData.role === 'JUDGE') {
      throw new UnifiedAuthError(
        'Access denied: Judges must sign in using their Juror Access Code at the Judge Portal.',
        403
      );
    }

    if (
      userData.role !== 'SUPER_ADMIN' &&
      userData.role !== 'ADMIN' &&
      userData.role !== 'TEAM_MANAGER' &&
      userData.role !== 'GREEN_ROOM_STAFF'
    ) {
      throw new UnifiedAuthError(
        'Access denied: Account does not possess staff or administrative privileges.',
        403
      );
    }

    const authoritativeRole = userData.role as StaffRole;

    if (authoritativeRole !== 'SUPER_ADMIN') {
      const { data: festCfg } = await admin
        .from('festival_config')
        .select('status')
        .eq('id', 'primary')
        .maybeSingle();

      if (festCfg?.status === 'ARCHIVED') {
        throw new UnifiedAuthError(
          'Access denied: This festival has been archived by platform administration. Staff portals are read-only.',
          403
        );
      }
    }

    const appMeta = (authUser.app_metadata || {}) as Record<string, unknown>;
    const tokenRole = typeof appMeta.role === 'string' ? appMeta.role : undefined;
    const tokenTeamId = typeof appMeta.teamId === 'string' ? appMeta.teamId : undefined;

    const claimsMatch =
      tokenRole === authoritativeRole &&
      (authoritativeRole !== 'TEAM_MANAGER' || tokenTeamId === userData.team_id);

    if (!claimsMatch) {
      const newMeta: Record<string, unknown> = {
        role: authoritativeRole,
        isChiefAdmin: userData.is_chief_admin === true || authoritativeRole === 'SUPER_ADMIN',
      };
      if (authoritativeRole === 'TEAM_MANAGER' && userData.team_id) {
        newMeta.teamId = userData.team_id;
      } else {
        newMeta.teamId = null;
      }

      const { error: updateErr } = await admin.auth.admin.updateUserById(uid, {
        app_metadata: newMeta,
      });
      if (updateErr) {
        throw new UnifiedAuthError(`Failed to synchronize security credentials: ${updateErr.message}`, 500);
      }

      return {
        status: 'NEEDS_REFRESH',
        message: 'Security credentials synchronized. Refreshing authentication session...',
      };
    }

    if (authoritativeRole === 'SUPER_ADMIN') {
      return {
        status: 'SUCCESS',
        role: 'SUPER_ADMIN',
        redirectUrl: '/super-admin',
        uid,
        email: authUser.email || userData.email || '',
      };
    }

    if (authoritativeRole === 'ADMIN') {
      return {
        status: 'SUCCESS',
        role: 'ADMIN',
        redirectUrl: '/admin',
        uid,
        email: authUser.email || userData.email || '',
      };
    }

    if (authoritativeRole === 'GREEN_ROOM_STAFF') {
      return {
        status: 'SUCCESS',
        role: 'GREEN_ROOM_STAFF',
        redirectUrl: '/admin/green-room',
        uid,
        email: authUser.email || userData.email || '',
      };
    }

    if (authoritativeRole === 'TEAM_MANAGER') {
      const assignedTeamId = userData.team_id;
      if (!assignedTeamId) {
        throw new UnifiedAuthError(
          'Security violation: Team Manager account is missing mandatory team assignment.',
          403
        );
      }
      if (tokenTeamId !== assignedTeamId) {
        throw new UnifiedAuthError(
          'Security violation: Token team assignment does not match authoritative profile.',
          403
        );
      }

      const [{ data: publicTeam, error: teamErr }, { data: privateMgr, error: privErr }] =
        await Promise.all([
          admin.from('teams').select('*').eq('id', assignedTeamId).maybeSingle(),
          admin.from('team_private').select('*').eq('team_id', assignedTeamId).maybeSingle(),
        ]);

      if (teamErr) {
        throw new UnifiedAuthError('Database lookup failed. Unable to verify team status.', 503);
      }
      if (!publicTeam) {
        throw new UnifiedAuthError(
          `Access denied: Assigned team contingent record not found (${assignedTeamId}).`,
          403
        );
      }
      if (publicTeam.status !== 'ACTIVE') {
        throw new UnifiedAuthError('Access denied: Team contingent is not currently active.', 403);
      }

      if (privErr) {
        throw new UnifiedAuthError(
          'Database lookup failed. Unable to verify private manager authorization.',
          503
        );
      }
      if (!privateMgr) {
        throw new UnifiedAuthError(
          'Access denied: Authoritative team manager onboarding record not found.',
          403
        );
      }
      if (privateMgr.team_id !== assignedTeamId) {
        throw new UnifiedAuthError(
          'Security violation: Private manager record team assignment mismatch.',
          403
        );
      }
      if (!privateMgr.manager_uid || privateMgr.manager_uid !== uid) {
        throw new UnifiedAuthError(
          'Security violation: You are not the officially assigned manager in the authoritative team record.',
          403
        );
      }
      if (privateMgr.portal_access !== true) {
        throw new UnifiedAuthError('Access denied: Team contingent portal access has been disabled.', 403);
      }

      const verifiedTeam: Team = {
        id: publicTeam.id,
        name: publicTeam.name || 'Delegation Team',
        code: publicTeam.code || 'TM',
        color: publicTeam.color || '#2563EB',
        managerName: privateMgr.manager_name || '',
        managerEmail: privateMgr.manager_email || userData.email || authUser.email || '',
        managerPhone: privateMgr.manager_phone || '',
        managerUid: privateMgr.manager_uid,
        zone: publicTeam.zone || '',
        contestantsCount: 0,
        eventsCount: 0,
        totalPoints: 0,
        soloPoints: 0,
        groupPoints: 0,
        rank: 1,
        firstCount: 0,
        secondCount: 0,
        thirdCount: 0,
        portalAccess: privateMgr.portal_access,
        status: publicTeam.status as Team['status'],
        provisioningStatus: privateMgr.provisioning_status as ProvisioningStatus,
        invitationStatus: privateMgr.invitation_status as InvitationStatus,
        invitationExpiresAt: privateMgr.invitation_expires_at || undefined,
      };

      return {
        status: 'SUCCESS',
        role: 'TEAM_MANAGER',
        redirectUrl: '/team',
        team: verifiedTeam,
        uid,
        email: authUser.email || userData.email || '',
      };
    }

    throw new UnifiedAuthError('Access denied: Unauthorized role.', 403);
  }
}
