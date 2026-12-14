/**
 * Server-Side Dynamic Team Management & Secure Manual WhatsApp Onboarding Service
 * Powered by Supabase Auth + Postgres (`teams`, `team_private`, `users`, `audit_logs`).
 */

import { randomUUID } from 'crypto';
import * as crypto from 'crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { findAuthUserByEmail } from '@/lib/supabase/authHelpers';
import { writeAuditLog } from '@/lib/supabase/audit';
import {
  FirestoreTeam,
  FirestoreTeamPrivate,
  CombinedTeam,
  InvitationStatus,
  ProvisioningStatus,
} from '@/types/firestore';
import { AuthService } from './authService';
import { InvitationService } from './invitationService';
import type { Database } from '@/types/supabase';

type TeamRow = Database['public']['Tables']['teams']['Row'];
type TeamPrivateRow = Database['public']['Tables']['team_private']['Row'];

export interface CreateTeamParams {
  name: string;
  code?: string;
  color?: string;
  zone?: string;
  managerEmail?: string;
  managerName?: string;
  managerPhone?: string;
  appUrl?: string;
  scope?: unknown;
}

export interface ReplaceManagerParams {
  newManagerEmail: string;
  newManagerName?: string;
  newManagerPhone?: string;
  appUrl?: string;
  scope?: unknown;
}

export interface CreateTeamResult {
  team: CombinedTeam;
  managerUid?: string;
  invitation?: {
    code: string;
    message: string;
    whatsappUrl: string;
    expiresAt: string;
  };
}

export interface GenerateInvitationResponse {
  success: boolean;
  invitationCode: string;
  message: string;
  whatsappUrl: string;
  expiresAt: string;
  teamName: string;
  managerEmail: string;
  managerPhone: string;
}

function mapTeamRow(row: TeamRow): FirestoreTeam {
  return {
    id: row.id,
    name: row.name,
    code: row.code,
    color: row.color,
    zone: row.zone,
    status: row.status as FirestoreTeam['status'],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPrivateRow(row: TeamPrivateRow): FirestoreTeamPrivate {
  return {
    teamId: row.team_id,
    managerUid: row.manager_uid || undefined,
    managerName: row.manager_name || undefined,
    managerEmail: row.manager_email || undefined,
    managerPhone: row.manager_phone || undefined,
    portalAccess: row.portal_access,
    provisioningStatus: row.provisioning_status as ProvisioningStatus,
    invitationStatus: row.invitation_status as InvitationStatus,
    invitationTokenHash: row.invitation_token_hash || undefined,
    invitationExpiresAt: row.invitation_expires_at || undefined,
    invitationCreatedAt: row.invitation_created_at || undefined,
    invitationSentAt: row.invitation_sent_at || undefined,
    invitationRedeemedAt: row.invitation_redeemed_at || undefined,
    invitationRevokedAt: row.invitation_revoked_at || undefined,
    invitationRedeemed: row.invitation_redeemed,
    activationInProgress: row.activation_in_progress,
    activationAttemptAt: row.activation_attempt_at || undefined,
    failedActivationAttempts: row.failed_activation_attempts,
    lockedUntil: row.locked_until,
    lastActivationError: row.last_activation_error || undefined,
    invitationProvider: row.invitation_provider || undefined,
    invitationMessageId: row.invitation_message_id || undefined,
    lastDeliveryError: row.last_delivery_error || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class TeamService {
  static generateTeamCode(name: string): string {
    const words = name.trim().split(/\s+/).filter(Boolean);
    if (words.length >= 3) {
      return (words[0][0] + words[1][0] + words[2][0]).toUpperCase();
    }
    const clean = name.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    if (clean.length >= 3) {
      return clean.slice(0, 3);
    }
    return (clean + 'TM').slice(0, 3);
  }

  static generateTeamId(name: string): string {
    let slug = name
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (slug.startsWith('team-')) {
      slug = slug.substring(5);
    } else if (slug === 'team') {
      slug = '';
    }
    const shortId = randomUUID().split('-')[0];
    return `team-${slug || 'contingent'}-${shortId}`;
  }

  static async createTeamWithManager(
    adminIdToken: string,
    params: CreateTeamParams
  ): Promise<CreateTeamResult> {
    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) {
      throw new Error('Service Unavailable: Supabase Admin client not initialized.');
    }

    if (!params.name || params.name.trim() === '') {
      throw new Error('Validation Error: Team Name is required.');
    }

    const teamName = params.name.trim();
    const teamCode = (params.code?.trim() || this.generateTeamCode(teamName)).toUpperCase();
    const teamId = this.generateTeamId(teamName);
    const now = new Date().toISOString();

    const { data: dupName } = await admin
      .from('teams')
      .select('id')
      .eq('name', teamName)
      .limit(1);
    if (dupName && dupName.length > 0) {
      throw new Error(`Validation Error: A team named "${teamName}" already exists.`);
    }

    const rawEmail = params.managerEmail?.trim()?.toLowerCase();
    const rawPhone = params.managerPhone?.trim() || '';

    if (!rawEmail) {
      const publicTeam: FirestoreTeam = {
        id: teamId,
        name: teamName,
        code: teamCode,
        color: params.color || '#2563EB',
        zone: params.zone?.trim() || 'Campus Center',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      };
      const privateManager: FirestoreTeamPrivate = {
        teamId,
        managerName: params.managerName?.trim() || '',
        managerEmail: '',
        managerPhone: rawPhone,
        portalAccess: false,
        provisioningStatus: 'AWAITING_MANAGER',
        invitationStatus: 'PENDING',
        createdAt: now,
        updatedAt: now,
      };

      const { error: teamErr } = await admin.from('teams').insert({
        id: publicTeam.id,
        name: publicTeam.name,
        code: publicTeam.code,
        color: publicTeam.color,
        zone: publicTeam.zone,
        status: publicTeam.status,
        created_at: now,
        updated_at: now,
      });
      if (teamErr) {
        throw new Error(`Database Error: Unable to create team (${teamErr.message}).`);
      }

      await admin.from('team_private').insert({
        team_id: teamId,
        manager_name: privateManager.managerName || '',
        manager_email: '',
        manager_phone: rawPhone,
        portal_access: false,
        provisioning_status: 'AWAITING_MANAGER',
        invitation_status: 'PENDING',
        created_at: now,
        updated_at: now,
      });

      await writeAuditLog(admin, {
        action: 'TEAM_CREATED_WITHOUT_MANAGER',
        actorId: adminUser.uid,
        actorEmail: adminUser.email,
        actorRole: adminUser.role,
        targetCollection: 'teams',
        targetDocId: teamId,
        details: { teamId, teamName },
        timestamp: now,
      });

      return { team: { ...publicTeam, ...privateManager } };
    }

    // Validate manager email uniqueness
    const { data: dupUsers } = await admin
      .from('users')
      .select('id, role, team_id')
      .ilike('email', rawEmail)
      .limit(1);

    if (dupUsers && dupUsers.length > 0) {
      const existingUser = dupUsers[0];
      if (existingUser.role === 'ADMIN' || existingUser.role === 'SUPER_ADMIN') {
        throw new Error(
          `Security Violation: User "${rawEmail}" is an Administrator and cannot be assigned as a Team Manager.`
        );
      }
      if (existingUser.role === 'TEAM_MANAGER' && existingUser.team_id && existingUser.team_id !== teamId) {
        throw new Error(
          `Validation Error: Manager email "${rawEmail}" is already assigned to team "${existingUser.team_id}". A manager can only be assigned to one team.`
        );
      }
    }

    const { data: dupPriv } = await admin
      .from('team_private')
      .select('team_id')
      .ilike('manager_email', rawEmail)
      .limit(1);

    if (dupPriv && dupPriv.length > 0 && dupPriv[0].team_id !== teamId) {
      throw new Error(
        `Validation Error: Manager email "${rawEmail}" is already assigned to team "${dupPriv[0].team_id}". A manager can only be assigned to one team.`
      );
    }

    let managerUid = '';
    let isNewlyCreatedAuth = false;

    try {
      const existingAuth = await findAuthUserByEmail(admin, rawEmail);
      if (existingAuth) {
        managerUid = existingAuth.id;
        const appRole = (existingAuth.app_metadata as Record<string, unknown> | undefined)?.role;
        if (appRole === 'ADMIN' || appRole === 'SUPER_ADMIN') {
          throw new Error(
            `Security Violation: User "${rawEmail}" is an Administrator and cannot be assigned as a Team Manager.`
          );
        }
        const { data: existingUserRow } = await admin
          .from('users')
          .select('role, team_id')
          .eq('id', managerUid)
          .maybeSingle();
        if (
          existingUserRow?.role === 'TEAM_MANAGER' &&
          existingUserRow.team_id &&
          existingUserRow.team_id !== teamId
        ) {
          throw new Error(
            `Validation Error: User "${rawEmail}" is already assigned to another team.`
          );
        }
        await admin.auth.admin.updateUserById(managerUid, {
          app_metadata: { role: 'TEAM_MANAGER', teamId },
        });
      } else {
        const randomSecret = crypto.randomBytes(24).toString('base64url');
        const { data: created, error: createErr } = await admin.auth.admin.createUser({
          email: rawEmail,
          password: randomSecret,
          email_confirm: true,
          user_metadata: { display_name: params.managerName?.trim() || `${teamName} Manager` },
          app_metadata: { role: 'TEAM_MANAGER', teamId },
        });
        if (createErr || !created.user) {
          throw new Error(createErr?.message || 'Unable to provision manager auth identity.');
        }
        managerUid = created.user.id;
        isNewlyCreatedAuth = true;
      }

      await admin.from('users').upsert({
        id: managerUid,
        email: rawEmail,
        display_name: params.managerName?.trim() || `${teamName} Manager`,
        role: 'TEAM_MANAGER',
        team_id: teamId,
        status: 'PENDING',
        disabled: false,
        created_at: now,
        updated_at: now,
      });

      const invitationPackage = InvitationService.createInvitationPackage({
        teamName,
        managerEmail: rawEmail,
        managerPhone: rawPhone,
        appUrl: params.appUrl,
        teamId,
      });

      const publicTeam: FirestoreTeam = {
        id: teamId,
        name: teamName,
        code: teamCode,
        color: params.color || '#2563EB',
        zone: params.zone?.trim() || 'Campus Center',
        status: 'ACTIVE',
        createdAt: now,
        updatedAt: now,
      };

      const { error: teamInsErr } = await admin.from('teams').insert({
        id: publicTeam.id,
        name: publicTeam.name,
        code: publicTeam.code,
        color: publicTeam.color,
        zone: publicTeam.zone,
        status: publicTeam.status,
        created_at: now,
        updated_at: now,
      });
      if (teamInsErr) {
        throw new Error(`Unable to insert team: ${teamInsErr.message}`);
      }

      const privateManager: FirestoreTeamPrivate = {
        teamId,
        managerUid,
        managerName: params.managerName?.trim() || `${teamName} Manager`,
        managerEmail: rawEmail,
        managerPhone: rawPhone,
        portalAccess: false,
        provisioningStatus: 'PROVISIONED',
        invitationStatus: 'READY_TO_SEND',
        invitationTokenHash: invitationPackage.tokenHash,
        invitationExpiresAt: invitationPackage.expiresAt,
        invitationCreatedAt: now,
        invitationRedeemed: false,
        createdAt: now,
        updatedAt: now,
      };

      await admin.from('team_private').insert({
        team_id: teamId,
        manager_uid: managerUid,
        manager_name: privateManager.managerName,
        manager_email: rawEmail,
        manager_phone: rawPhone,
        portal_access: false,
        provisioning_status: 'PROVISIONED',
        invitation_status: 'READY_TO_SEND',
        invitation_token_hash: invitationPackage.tokenHash,
        invitation_expires_at: invitationPackage.expiresAt,
        invitation_created_at: now,
        invitation_redeemed: false,
        created_at: now,
        updated_at: now,
      });

      await writeAuditLog(admin, {
        action: 'TEAM_MANAGER_PROVISIONED',
        actorId: adminUser.uid,
        actorEmail: adminUser.email,
        actorRole: adminUser.role,
        targetCollection: 'teams',
        targetDocId: teamId,
        details: {
          teamId,
          teamName,
          managerUid,
          managerEmail: rawEmail,
          invitationStatus: 'READY_TO_SEND',
        },
        timestamp: now,
      });

      return {
        team: { ...publicTeam, ...privateManager },
        managerUid,
        invitation: {
          code: invitationPackage.code,
          message: invitationPackage.message,
          whatsappUrl: invitationPackage.whatsappUrl,
          expiresAt: invitationPackage.expiresAt,
        },
      };
    } catch (err) {
      if (isNewlyCreatedAuth && managerUid) {
        await admin.auth.admin.deleteUser(managerUid).catch(() => {});
        await admin.from('users').delete().eq('id', managerUid).then(() => undefined, () => undefined);
      }
      throw err;
    }
  }

  static async generateInvitation(
    adminIdToken: string,
    teamId: string,
    appUrl?: string,
    _scopeOverride?: unknown
  ): Promise<GenerateInvitationResponse> {
    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service Unavailable: Supabase Admin client not initialized.');

    const [{ data: teamRow }, { data: privRow }] = await Promise.all([
      admin.from('teams').select('*').eq('id', teamId).maybeSingle(),
      admin.from('team_private').select('*').eq('team_id', teamId).maybeSingle(),
    ]);

    if (!teamRow) throw new Error(`Validation Error: Team "${teamId}" does not exist.`);
    if (!privRow) throw new Error(`Validation Error: Team "${teamRow.name}" has no manager record configured.`);
    if (!privRow.manager_email) {
      throw new Error(`Validation Error: Team "${teamRow.name}" has no manager email configured.`);
    }

    const now = new Date().toISOString();
    const invitationPackage = InvitationService.createInvitationPackage({
      teamName: teamRow.name,
      managerEmail: privRow.manager_email,
      managerPhone: privRow.manager_phone || '',
      appUrl,
      teamId,
    });

    await admin
      .from('team_private')
      .update({
        invitation_status: 'READY_TO_SEND',
        invitation_token_hash: invitationPackage.tokenHash,
        invitation_expires_at: invitationPackage.expiresAt,
        invitation_created_at: now,
        invitation_redeemed: false,
        updated_at: now,
      })
      .eq('team_id', teamId);

    await writeAuditLog(admin, {
      action: 'TEAM_MANAGER_INVITATION_GENERATED',
      actorId: adminUser.uid,
      actorEmail: adminUser.email,
      actorRole: adminUser.role,
      targetCollection: 'teams',
      targetDocId: teamId,
      details: {
        teamId,
        teamName: teamRow.name,
        managerEmail: privRow.manager_email,
        invitationStatus: 'READY_TO_SEND',
      },
      timestamp: now,
    });

    return {
      success: true,
      invitationCode: invitationPackage.code,
      message: invitationPackage.message,
      whatsappUrl: invitationPackage.whatsappUrl,
      expiresAt: invitationPackage.expiresAt,
      teamName: teamRow.name,
      managerEmail: privRow.manager_email,
      managerPhone: privRow.manager_phone || '',
    };
  }

  static async markInvitationSent(
    adminIdToken: string,
    teamId: string,
    _scopeOverride?: unknown
  ): Promise<{ success: boolean; invitationStatus: InvitationStatus }> {
    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service Unavailable: Supabase Admin client not initialized.');

    const [{ data: teamRow }, { data: privRow }] = await Promise.all([
      admin.from('teams').select('id, name').eq('id', teamId).maybeSingle(),
      admin.from('team_private').select('team_id').eq('team_id', teamId).maybeSingle(),
    ]);

    if (!teamRow) throw new Error(`Validation Error: Team "${teamId}" does not exist.`);
    if (!privRow) throw new Error(`Validation Error: Team "${teamRow.name}" has no manager record configured.`);

    const now = new Date().toISOString();
    await admin
      .from('team_private')
      .update({
        invitation_status: 'MANUALLY_SENT',
        invitation_sent_at: now,
        updated_at: now,
      })
      .eq('team_id', teamId);

    await writeAuditLog(admin, {
      action: 'TEAM_MANAGER_INVITATION_MARKED_SENT',
      actorId: adminUser.uid,
      actorEmail: adminUser.email,
      actorRole: adminUser.role,
      targetCollection: 'teams',
      targetDocId: teamId,
      details: { teamId, teamName: teamRow.name },
      timestamp: now,
    });

    return { success: true, invitationStatus: 'MANUALLY_SENT' };
  }

  static async revokeInvitation(
    adminIdToken: string,
    teamId: string,
    _scopeOverride?: unknown
  ): Promise<{ success: boolean; invitationStatus: InvitationStatus }> {
    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service Unavailable: Supabase Admin client not initialized.');

    const [{ data: teamRow }, { data: privRow }] = await Promise.all([
      admin.from('teams').select('id, name').eq('id', teamId).maybeSingle(),
      admin.from('team_private').select('team_id').eq('team_id', teamId).maybeSingle(),
    ]);

    if (!teamRow) throw new Error(`Validation Error: Team "${teamId}" does not exist.`);
    if (!privRow) throw new Error(`Validation Error: Team "${teamRow.name}" has no manager record configured.`);

    const now = new Date().toISOString();
    await admin
      .from('team_private')
      .update({
        invitation_status: 'REVOKED',
        invitation_revoked_at: now,
        updated_at: now,
      })
      .eq('team_id', teamId);

    await writeAuditLog(admin, {
      action: 'TEAM_MANAGER_INVITATION_REVOKED',
      actorId: adminUser.uid,
      actorEmail: adminUser.email,
      actorRole: adminUser.role,
      targetCollection: 'teams',
      targetDocId: teamId,
      details: { teamId, teamName: teamRow.name },
      timestamp: now,
    });

    return { success: true, invitationStatus: 'REVOKED' };
  }

  static async resendInvitation(
    adminIdToken: string,
    teamId: string,
    appUrl?: string,
    scope?: unknown
  ): Promise<GenerateInvitationResponse> {
    return this.generateInvitation(adminIdToken, teamId, appUrl, scope);
  }

  static async verifyInvitationCode(
    code: string,
    email?: string,
    teamId?: string,
    _scope?: unknown
  ): Promise<{
    valid: boolean;
    teamName: string;
    managerEmail: string;
    teamId: string;
    expiresAt: string;
  }> {
    if (!code || code.trim() === '') {
      throw new Error('Validation Error: Invitation code is required.');
    }

    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service Unavailable: Supabase Admin client not initialized.');

    const normalizedCode = InvitationService.normalizeInvitationCode(code);
    const tokenHash = InvitationService.hashInvitationCode(normalizedCode);

    let privQuery = admin
      .from('team_private')
      .select('*')
      .eq('invitation_token_hash', tokenHash);
    if (teamId) {
      privQuery = privQuery.eq('team_id', teamId);
    }

    const { data: privateData } = await privQuery.maybeSingle();
    if (!privateData) {
      throw new Error('Validation Error: Invalid or unrecognized invitation code.');
    }

    if (privateData.locked_until && new Date() < new Date(privateData.locked_until)) {
      throw new Error(
        'Security Violation: Account activation is temporarily locked due to repeated failed attempts. Please try again later.'
      );
    }

    if (email && email.trim() !== '') {
      if ((privateData.manager_email || '').toLowerCase() !== email.trim().toLowerCase()) {
        throw new Error(
          'Validation Error: The provided email does not match the registered team manager for this invitation.'
        );
      }
    }

    if (privateData.invitation_status === 'REVOKED') {
      throw new Error('Validation Error: This invitation code has been revoked by an administrator.');
    }
    if (privateData.invitation_redeemed || privateData.invitation_status === 'ACTIVATED') {
      throw new Error('Validation Error: This invitation code has already been redeemed.');
    }
    if (privateData.invitation_expires_at && new Date() > new Date(privateData.invitation_expires_at)) {
      throw new Error(
        'Validation Error: This invitation code has expired. Please contact your Chief Administrator.'
      );
    }

    const { data: publicTeam } = await admin
      .from('teams')
      .select('*')
      .eq('id', privateData.team_id)
      .maybeSingle();

    if (!publicTeam || publicTeam.status === 'DISABLED') {
      throw new Error('Security Violation: The delegation contingent for this invitation is currently disabled.');
    }

    return {
      valid: true,
      teamName: publicTeam.name || 'Delegation Team',
      managerEmail: privateData.manager_email || '',
      teamId: privateData.team_id,
      expiresAt: privateData.invitation_expires_at || '',
    };
  }

  static async activateManager(params: {
    code: string;
    email?: string;
    newPassword: string;
    teamId?: string;
    scope?: unknown;
  }): Promise<{
    success: boolean;
    message: string;
    teamId: string;
    managerEmail: string;
  }> {
    if (!params.code || params.code.trim() === '') {
      throw new Error('Validation Error: Invitation code is required.');
    }
    if (!params.newPassword || params.newPassword.length < 6) {
      throw new Error('Validation Error: Password must be at least 6 characters in length.');
    }

    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service Unavailable: Supabase Admin client not initialized.');

    const normalizedCode = InvitationService.normalizeInvitationCode(params.code);
    const tokenHash = InvitationService.hashInvitationCode(normalizedCode);

    let privQuery = admin
      .from('team_private')
      .select('*')
      .eq('invitation_token_hash', tokenHash);
    if (params.teamId) {
      privQuery = privQuery.eq('team_id', params.teamId);
    }

    const { data: privateData } = await privQuery.maybeSingle();
    if (!privateData) {
      throw new Error('Validation Error: Invalid or unrecognized invitation code.');
    }

    const now = new Date().toISOString();

    if (privateData.locked_until && new Date() < new Date(privateData.locked_until)) {
      throw new Error(
        'Security Violation: Account activation is temporarily locked due to repeated failed attempts. Please try again later.'
      );
    }
    if (privateData.invitation_status === 'REVOKED') {
      throw new Error('Validation Error: This invitation code has been revoked by an administrator.');
    }
    if (privateData.invitation_redeemed || privateData.invitation_status === 'ACTIVATED') {
      throw new Error(
        'Validation Error: This invitation code has already been redeemed and cannot be reused.'
      );
    }
    if (privateData.activation_in_progress && privateData.activation_attempt_at) {
      const lastAttempt = new Date(privateData.activation_attempt_at).getTime();
      if (Date.now() - lastAttempt < 30000) {
        throw new Error(
          'Validation Error: This invitation code is currently being processed. Please wait a moment.'
        );
      }
    }
    if (privateData.invitation_expires_at && new Date() > new Date(privateData.invitation_expires_at)) {
      await admin
        .from('team_private')
        .update({ invitation_status: 'EXPIRED', updated_at: now })
        .eq('team_id', privateData.team_id);
      throw new Error(
        'Validation Error: This invitation code has expired. Please contact your Chief Administrator for a new invitation.'
      );
    }

    if (params.email && params.email.trim() !== '') {
      if ((privateData.manager_email || '').toLowerCase() !== params.email.trim().toLowerCase()) {
        const attempts = (privateData.failed_activation_attempts || 0) + 1;
        await admin
          .from('team_private')
          .update({
            failed_activation_attempts: attempts,
            ...(attempts >= 5
              ? { locked_until: new Date(Date.now() + 15 * 60 * 1000).toISOString() }
              : {}),
            updated_at: now,
          })
          .eq('team_id', privateData.team_id);
        throw new Error(
          'Validation Error: The provided email does not match the registered team manager for this invitation.'
        );
      }
    }

    if (!privateData.manager_uid) {
      throw new Error('Internal Server Error: No manager identity is associated with this team.');
    }

    const { data: publicTeam } = await admin
      .from('teams')
      .select('*')
      .eq('id', privateData.team_id)
      .maybeSingle();

    if (!publicTeam) {
      throw new Error('Validation Error: The delegation team no longer exists.');
    }
    if (publicTeam.status === 'DISABLED') {
      throw new Error('Security Violation: The delegation contingent for this invitation is currently disabled.');
    }

    await admin
      .from('team_private')
      .update({
        activation_in_progress: true,
        activation_attempt_at: now,
        updated_at: now,
      })
      .eq('team_id', privateData.team_id);

    const { error: pwErr } = await admin.auth.admin.updateUserById(privateData.manager_uid, {
      password: params.newPassword,
      ban_duration: 'none',
      app_metadata: { role: 'TEAM_MANAGER', teamId: privateData.team_id },
    });

    if (pwErr) {
      await admin
        .from('team_private')
        .update({
          activation_in_progress: false,
          last_activation_error: pwErr.message || 'Auth update failed',
          updated_at: new Date().toISOString(),
        })
        .eq('team_id', privateData.team_id);
      throw new Error(
        `Authentication Error: Failed to set password. ${pwErr.message || 'Please choose a stronger password and retry.'}`
      );
    }

    await Promise.all([
      admin
        .from('team_private')
        .update({
          invitation_status: 'ACTIVATED',
          invitation_redeemed: true,
          invitation_redeemed_at: now,
          activation_in_progress: false,
          failed_activation_attempts: 0,
          locked_until: null,
          portal_access: true,
          updated_at: now,
        })
        .eq('team_id', privateData.team_id),
      admin
        .from('users')
        .update({
          status: 'ACTIVE',
          disabled: false,
          updated_at: now,
        })
        .eq('id', privateData.manager_uid),
      writeAuditLog(admin, {
        action: 'TEAM_MANAGER_ACTIVATED_VIA_WHATSAPP_CODE',
        actorId: privateData.manager_uid,
        actorEmail: privateData.manager_email || '',
        actorRole: 'TEAM_MANAGER',
        targetCollection: 'teams',
        targetDocId: privateData.team_id,
        details: {
          teamId: privateData.team_id,
          teamName: publicTeam.name,
          managerUid: privateData.manager_uid,
          managerEmail: privateData.manager_email,
        },
        timestamp: now,
      }),
    ]);

    return {
      success: true,
      message: 'Account activated successfully! You may now sign in with your email and password.',
      teamId: privateData.team_id,
      managerEmail: privateData.manager_email || '',
    };
  }

  static async replaceTeamManager(
    adminIdToken: string,
    teamId: string,
    params: ReplaceManagerParams
  ): Promise<{
    team: CombinedTeam;
    newManagerUid: string;
    invitation: {
      code: string;
      message: string;
      whatsappUrl: string;
      expiresAt: string;
    };
  }> {
    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service Unavailable: Supabase Admin client not initialized.');

    if (!params.newManagerEmail || params.newManagerEmail.trim() === '') {
      throw new Error('Validation Error: newManagerEmail is required.');
    }

    const [{ data: teamRow }, { data: currentPrivate }] = await Promise.all([
      admin.from('teams').select('*').eq('id', teamId).maybeSingle(),
      admin.from('team_private').select('*').eq('team_id', teamId).maybeSingle(),
    ]);

    if (!teamRow) throw new Error(`Validation Error: Team "${teamId}" does not exist.`);

    const newEmail = params.newManagerEmail.trim().toLowerCase();
    const newPhone = params.newManagerPhone?.trim() || currentPrivate?.manager_phone || '';

    const { data: dupUsers } = await admin
      .from('users')
      .select('id, role, team_id')
      .ilike('email', newEmail)
      .limit(1);

    if (dupUsers && dupUsers.length > 0) {
      const existingUser = dupUsers[0];
      if (existingUser.role === 'ADMIN' || existingUser.role === 'SUPER_ADMIN') {
        throw new Error(`Security Violation: User "${newEmail}" is an Administrator.`);
      }
      if (existingUser.role === 'TEAM_MANAGER' && existingUser.team_id && existingUser.team_id !== teamId) {
        throw new Error(
          `Validation Error: User "${newEmail}" is already assigned to team "${existingUser.team_id}".`
        );
      }
    }

    const now = new Date().toISOString();

    if (currentPrivate?.manager_uid) {
      await admin.auth.admin
        .updateUserById(currentPrivate.manager_uid, {
          ban_duration: '876000h',
          app_metadata: { role: 'PUBLIC', teamId: null },
        })
        .catch(() => {});
      await admin
        .from('users')
        .update({
          role: 'PUBLIC',
          team_id: null,
          disabled: true,
          status: 'DISABLED',
          updated_at: now,
        })
        .eq('id', currentPrivate.manager_uid);
    }

    let newManagerUid = '';
    let isNewlyCreatedAuth = false;

    try {
      const existingAuth = await findAuthUserByEmail(admin, newEmail);
      if (existingAuth) {
        newManagerUid = existingAuth.id;
        const appRole = (existingAuth.app_metadata as Record<string, unknown> | undefined)?.role;
        if (appRole === 'ADMIN' || appRole === 'SUPER_ADMIN') {
          throw new Error(`Security Violation: User "${newEmail}" is an Administrator.`);
        }
        await admin.auth.admin.updateUserById(newManagerUid, {
          ban_duration: 'none',
          app_metadata: { role: 'TEAM_MANAGER', teamId },
        });
      } else {
        const randomSecret = crypto.randomBytes(24).toString('base64url');
        const { data: created, error: createErr } = await admin.auth.admin.createUser({
          email: newEmail,
          password: randomSecret,
          email_confirm: true,
          user_metadata: { display_name: params.newManagerName?.trim() || `${teamRow.name} Manager` },
          app_metadata: { role: 'TEAM_MANAGER', teamId },
        });
        if (createErr || !created.user) {
          throw new Error(createErr?.message || 'Unable to provision new Team Manager.');
        }
        newManagerUid = created.user.id;
        isNewlyCreatedAuth = true;
      }

      await admin.from('users').upsert({
        id: newManagerUid,
        email: newEmail,
        display_name: params.newManagerName?.trim() || `${teamRow.name} Manager`,
        role: 'TEAM_MANAGER',
        team_id: teamId,
        status: 'PENDING',
        disabled: false,
        created_at: now,
        updated_at: now,
      });

      const invitationPackage = InvitationService.createInvitationPackage({
        teamName: teamRow.name,
        managerEmail: newEmail,
        managerPhone: newPhone,
        appUrl: params.appUrl,
        teamId,
      });

      const updatedPrivateRow: Database['public']['Tables']['team_private']['Insert'] = {
        team_id: teamId,
        manager_uid: newManagerUid,
        manager_name: params.newManagerName?.trim() || `${teamRow.name} Manager`,
        manager_email: newEmail,
        manager_phone: newPhone,
        portal_access: false,
        provisioning_status: 'PROVISIONED',
        invitation_status: 'READY_TO_SEND',
        invitation_token_hash: invitationPackage.tokenHash,
        invitation_expires_at: invitationPackage.expiresAt,
        invitation_created_at: now,
        invitation_redeemed: false,
        created_at: currentPrivate?.created_at || now,
        updated_at: now,
      };

      await Promise.all([
        admin.from('team_private').upsert(updatedPrivateRow),
        admin.from('teams').update({ updated_at: now }).eq('id', teamId),
        writeAuditLog(admin, {
          action: 'TEAM_MANAGER_REPLACED',
          actorId: adminUser.uid,
          actorEmail: adminUser.email,
          actorRole: adminUser.role,
          targetCollection: 'teams',
          targetDocId: teamId,
          details: {
            teamId,
            teamName: teamRow.name,
            previousManagerUid: currentPrivate?.manager_uid || null,
            previousManagerEmail: currentPrivate?.manager_email || null,
            newManagerUid,
            newManagerEmail: newEmail,
            invitationStatus: 'READY_TO_SEND',
          },
          timestamp: now,
        }),
      ]);

      return {
        team: {
          ...mapTeamRow(teamRow),
          managerUid: newManagerUid,
          managerName: updatedPrivateRow.manager_name || '',
          managerEmail: newEmail,
          managerPhone: newPhone,
          portalAccess: false,
          provisioningStatus: 'PROVISIONED',
          invitationStatus: 'READY_TO_SEND',
          invitationExpiresAt: invitationPackage.expiresAt,
          updatedAt: now,
        },
        newManagerUid,
        invitation: {
          code: invitationPackage.code,
          message: invitationPackage.message,
          whatsappUrl: invitationPackage.whatsappUrl,
          expiresAt: invitationPackage.expiresAt,
        },
      };
    } catch (err) {
      if (isNewlyCreatedAuth && newManagerUid) {
        await admin.auth.admin.deleteUser(newManagerUid).catch(() => {});
      }
      throw err;
    }
  }

  static async setTeamStatus(
    adminIdToken: string,
    teamId: string,
    enabled: boolean,
    _scopeOverride?: unknown
  ): Promise<CombinedTeam> {
    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service Unavailable: Supabase Admin client not initialized.');

    const [{ data: teamRow }, { data: privateData }] = await Promise.all([
      admin.from('teams').select('*').eq('id', teamId).maybeSingle(),
      admin.from('team_private').select('*').eq('team_id', teamId).maybeSingle(),
    ]);

    if (!teamRow) throw new Error(`Validation Error: Team "${teamId}" does not exist.`);

    const now = new Date().toISOString();
    const newStatus = enabled ? 'ACTIVE' : 'DISABLED';

    await admin
      .from('teams')
      .update({ status: newStatus, updated_at: now })
      .eq('id', teamId);

    if (privateData) {
      await admin
        .from('team_private')
        .update({ portal_access: enabled, updated_at: now })
        .eq('team_id', teamId);

      if (privateData.manager_uid) {
        await admin.auth.admin
          .updateUserById(privateData.manager_uid, {
            ban_duration: enabled ? 'none' : '876000h',
          })
          .catch(() => {});

        const targetUserStatus = enabled
          ? privateData.invitation_status === 'ACTIVATED'
            ? 'ACTIVE'
            : 'PENDING'
          : 'DISABLED';

        await admin
          .from('users')
          .update({
            status: targetUserStatus,
            disabled: !enabled,
            updated_at: now,
          })
          .eq('id', privateData.manager_uid);
      }
    }

    await writeAuditLog(admin, {
      action: enabled ? 'TEAM_ENABLED' : 'TEAM_DISABLED',
      actorId: adminUser.uid,
      actorEmail: adminUser.email,
      actorRole: adminUser.role,
      targetCollection: 'teams',
      targetDocId: teamId,
      details: { teamId, teamName: teamRow.name },
      timestamp: now,
    });

    return {
      ...mapTeamRow(teamRow),
      status: newStatus,
      portalAccess: enabled,
      managerUid: privateData?.manager_uid || undefined,
      managerName: privateData?.manager_name || undefined,
      managerEmail: privateData?.manager_email || undefined,
      managerPhone: privateData?.manager_phone || undefined,
      invitationStatus: (privateData?.invitation_status as InvitationStatus) || undefined,
      updatedAt: now,
    };
  }

  static async updateTeamInfo(
    adminIdToken: string,
    teamId: string,
    updates: Partial<Pick<CombinedTeam, 'name' | 'code' | 'color' | 'zone' | 'managerName' | 'managerPhone'>>,
    _scopeOverride?: unknown
  ): Promise<CombinedTeam> {
    const adminUser = await AuthService.assertAdmin(adminIdToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service Unavailable: Supabase Admin client not initialized.');

    const [{ data: teamRow }, { data: privateRow }] = await Promise.all([
      admin.from('teams').select('*').eq('id', teamId).maybeSingle(),
      admin.from('team_private').select('*').eq('team_id', teamId).maybeSingle(),
    ]);

    if (!teamRow) throw new Error(`Validation Error: Team "${teamId}" does not exist.`);

    const now = new Date().toISOString();
    const { data: updatedTeam, error: updErr } = await admin
      .from('teams')
      .update({
        ...(updates.name ? { name: updates.name.trim() } : {}),
        ...(updates.code ? { code: updates.code.trim().toUpperCase() } : {}),
        ...(updates.color ? { color: updates.color } : {}),
        ...(updates.zone ? { zone: updates.zone.trim() } : {}),
        updated_at: now,
      })
      .eq('id', teamId)
      .select('*')
      .single();

    if (updErr || !updatedTeam) {
      throw new Error(`Unable to update team: ${updErr?.message || 'unknown error'}`);
    }

    let latestPrivate = privateRow ? mapPrivateRow(privateRow) : null;
    if (privateRow && (updates.managerName || updates.managerPhone)) {
      const { data: updatedPriv } = await admin
        .from('team_private')
        .update({
          ...(updates.managerName ? { manager_name: updates.managerName.trim() } : {}),
          ...(updates.managerPhone ? { manager_phone: updates.managerPhone.trim() } : {}),
          updated_at: now,
        })
        .eq('team_id', teamId)
        .select('*')
        .single();
      if (updatedPriv) latestPrivate = mapPrivateRow(updatedPriv);
    }

    await writeAuditLog(admin, {
      action: 'TEAM_UPDATED',
      actorId: adminUser.uid,
      actorEmail: adminUser.email,
      actorRole: adminUser.role,
      targetCollection: 'teams',
      targetDocId: teamId,
      details: { teamId, teamName: updatedTeam.name },
      timestamp: now,
    });

    return {
      ...mapTeamRow(updatedTeam),
      ...(latestPrivate || {}),
      updatedAt: now,
    };
  }

  static async listTeams(adminIdToken?: string, _scopeOverride?: unknown): Promise<CombinedTeam[]> {
    const admin = getSupabaseAdmin();
    if (!admin) return [];

    let isAdminCaller = false;
    if (adminIdToken) {
      try {
        await AuthService.assertAdmin(adminIdToken);
        isAdminCaller = true;
      } catch {
        isAdminCaller = false;
      }
    }

    const [{ data: teamRows }, privRes] = await Promise.all([
      admin.from('teams').select('*'),
      isAdminCaller ? admin.from('team_private').select('*') : Promise.resolve({ data: [] as TeamPrivateRow[] }),
    ]);

    const privByTeamId = new Map((privRes.data || []).map((p) => [p.team_id, mapPrivateRow(p)]));

    return (teamRows || []).map((row) => {
      const publicData = mapTeamRow(row);
      const priv = privByTeamId.get(row.id);
      return {
        ...publicData,
        managerName: priv?.managerName || '',
        managerEmail: priv?.managerEmail || '',
        managerPhone: priv?.managerPhone || '',
        managerUid: priv?.managerUid,
        portalAccess: priv ? priv.portalAccess !== false : true,
        provisioningStatus:
          priv?.provisioningStatus || (priv?.managerEmail ? 'PROVISIONED' : 'AWAITING_MANAGER'),
        invitationStatus: priv?.invitationStatus || 'PENDING',
        invitationExpiresAt: priv?.invitationExpiresAt,
        invitationSentAt: priv?.invitationSentAt,
      };
    });
  }

  static async getTeam(
    teamId: string,
    adminIdToken?: string,
    _scopeOverride?: unknown
  ): Promise<CombinedTeam | null> {
    const admin = getSupabaseAdmin();
    if (!admin) return null;

    let isAdminCaller = false;
    if (adminIdToken) {
      try {
        await AuthService.assertAdmin(adminIdToken);
        isAdminCaller = true;
      } catch {
        isAdminCaller = false;
      }
    }

    const [{ data: teamRow }, privRes] = await Promise.all([
      admin.from('teams').select('*').eq('id', teamId).maybeSingle(),
      isAdminCaller
        ? admin.from('team_private').select('*').eq('team_id', teamId).maybeSingle()
        : Promise.resolve({ data: null as TeamPrivateRow | null }),
    ]);

    if (!teamRow) return null;
    const publicData = mapTeamRow(teamRow);
    const priv = privRes.data ? mapPrivateRow(privRes.data) : undefined;

    return {
      ...publicData,
      managerName: priv?.managerName || '',
      managerEmail: priv?.managerEmail || '',
      managerPhone: priv?.managerPhone || '',
      managerUid: priv?.managerUid,
      portalAccess: priv ? priv.portalAccess !== false : true,
      provisioningStatus:
        priv?.provisioningStatus || (priv?.managerEmail ? 'PROVISIONED' : 'AWAITING_MANAGER'),
      invitationStatus: priv?.invitationStatus || 'PENDING',
      invitationExpiresAt: priv?.invitationExpiresAt,
      invitationSentAt: priv?.invitationSentAt,
    };
  }
}
