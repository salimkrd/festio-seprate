/**
 * Single-Festival Management & Super Admin Console Service (Supabase Postgres + Auth).
 *
 * Replaces multi-tenant festival registry / cloning with a unified single-organization
 * festival (`festival_config.id = 'primary'`) backed by Supabase Postgres & Auth.
 */

import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { writeAuditLog } from '@/lib/supabase/audit';
import { PRIMARY_FESTIVAL_ID } from '@/lib/festival/scope';
import {
  DEFAULT_FESTIVAL_TIMEZONE,
  DEFAULT_PUBLIC_SECTIONS,
  PLATFORM_CONFIG_SCHEMA_VERSION,
  isValidFestivalLocale,
  isValidTimezone,
  type FestivalProfileSettings,
} from '@/domain/platformConfig';
import { SAHITHYOLSAV_LEGACY_SCORING_PROFILE } from '@/domain/scoring';
import { AuthService } from '@/services/authService';
import { ThemeService } from '@/services/themeService';
import type {
  AuditLogEntry,
  FestivalAdminSummary,
  FestivalConsoleRecord,
  FestivalLocale,
  FestivalOperationalStats,
  FestivalProfileSummary,
  FestivalRecord,
  FestivalStaffMemberSummary,
  PublicThemeSettings,
} from '@/types/fest';
import type { Database, Json } from '@/types/supabase';

type UserRow = Database['public']['Tables']['users']['Row'];

function mapUserRowToStaffSummary(row: UserRow): FestivalStaffMemberSummary {
  return {
    uid: row.id,
    email: row.email,
    displayName: row.display_name || undefined,
    role: row.role as FestivalStaffMemberSummary['role'],
    status: row.status as FestivalStaffMemberSummary['status'],
    disabled: Boolean(row.disabled),
    createdAt: row.created_at,
  };
}

export class FestivalService {
  static async getPrimaryRootFestival(): Promise<FestivalRecord> {
    const admin = getSupabaseAdmin();
    let name = 'Sahithyolsav 2026';
    let year = String(new Date().getFullYear());
    let status: FestivalRecord['status'] = 'ACTIVE';
    let updatedAt = new Date().toISOString();
    let createdAt = updatedAt;
    let adminUid: string | undefined;
    let adminEmail: string | undefined;
    let themeBuilderEnabled = true;

    if (admin) {
      const [configRes, settingsRes, adminsRes] = await Promise.all([
        admin.from('festival_config').select('*').eq('id', PRIMARY_FESTIVAL_ID).maybeSingle(),
        admin.from('settings').select('key, value').in('key', ['publicTheme', 'superAdminControls']),
        admin.from('users').select('*').eq('role', 'ADMIN').order('created_at', { ascending: false }),
      ]);

      const cfg = configRes.data;
      if (cfg) {
        if (cfg.name?.trim()) name = cfg.name.trim();
        if (cfg.year?.trim()) year = cfg.year.trim();
        if (cfg.status === 'DRAFT' || cfg.status === 'ACTIVE' || cfg.status === 'ARCHIVED') {
          status = cfg.status;
        }
        themeBuilderEnabled = Boolean(cfg.theme_builder_enabled);
        createdAt = cfg.created_at || createdAt;
        updatedAt = cfg.updated_at || updatedAt;
      }

      const settingsMap = new Map<string, Record<string, unknown>>();
      for (const row of settingsRes.data || []) {
        if (row.value && typeof row.value === 'object') {
          settingsMap.set(row.key, row.value as Record<string, unknown>);
        }
      }

      const theme = settingsMap.get('publicTheme') as Partial<PublicThemeSettings> | undefined;
      if (theme?.festivalName?.trim() && !cfg?.name) name = theme.festivalName.trim();
      if (theme?.year?.trim() && !cfg?.year) year = theme.year.trim();

      const controls = settingsMap.get('superAdminControls');
      if (controls && typeof controls.themeBuilderEnabled === 'boolean') {
        themeBuilderEnabled = controls.themeBuilderEnabled;
      }

      const admins = adminsRes.data || [];
      const activeAdmin = admins.find((u) => !u.disabled && u.status !== 'DISABLED') || admins[0];
      if (activeAdmin) {
        adminUid = activeAdmin.id;
        adminEmail = activeAdmin.email;
      }
    }

    return {
      id: PRIMARY_FESTIVAL_ID,
      slug: PRIMARY_FESTIVAL_ID,
      name,
      year,
      status,
      isDefault: true,
      isLegacyRoot: true,
      themeBuilderEnabled,
      ...(adminUid ? { adminUid } : {}),
      ...(adminEmail ? { adminEmail } : {}),
      createdAt,
      updatedAt,
    };
  }

  static async getFestivalById(festivalId?: string): Promise<FestivalRecord | null> {
    if (
      festivalId &&
      festivalId !== PRIMARY_FESTIVAL_ID &&
      festivalId !== 'legacy-root'
    ) {
      return null;
    }
    return this.getPrimaryRootFestival();
  }

  static async listFestivals(): Promise<FestivalRecord[]> {
    const primary = await this.getPrimaryRootFestival();
    return [primary];
  }

  static async isThemeBuilderEnabledForScope(_scope?: unknown): Promise<boolean> {
    const admin = getSupabaseAdmin();
    if (!admin) return false;

    const [controlsRes, cfgRes] = await Promise.all([
      admin.from('settings').select('value').eq('key', 'superAdminControls').maybeSingle(),
      admin.from('festival_config').select('theme_builder_enabled').eq('id', PRIMARY_FESTIVAL_ID).maybeSingle(),
    ]);

    const val = controlsRes.data?.value as Record<string, unknown> | undefined;
    if (val && typeof val.themeBuilderEnabled === 'boolean') {
      return val.themeBuilderEnabled;
    }
    return Boolean(cfgRes.data?.theme_builder_enabled);
  }

  private static async safeTableCount(
    table:
      | 'categories'
      | 'teams'
      | 'participants'
      | 'competitions'
      | 'registrations'
      | 'judges'
      | 'results'
  ): Promise<number> {
    const admin = getSupabaseAdmin();
    if (!admin) return 0;
    const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true });
    if (error) return 0;
    return Number(count || 0);
  }

  private static async buildPrimaryConsoleSummary(
    primary: FestivalRecord
  ): Promise<{
    stats: FestivalOperationalStats;
    adminInfo: FestivalAdminSummary;
    profile: FestivalProfileSummary;
    users: FestivalStaffMemberSummary[];
  }> {
    const admin = getSupabaseAdmin();
    if (!admin) {
      return {
        stats: {
          categories: 0,
          teams: 0,
          participants: 0,
          competitions: 0,
          registrations: 0,
          judges: 0,
          results: 0,
          publishedResults: 0,
        },
        adminInfo: {
          uid: primary.adminUid,
          email: primary.adminEmail,
          disabled: false,
          staffCount: 0,
          teamManagerCount: 0,
        },
        profile: {
          institutionName: primary.name,
          timezone: DEFAULT_FESTIVAL_TIMEZONE,
          defaultLocale: 'en',
          enabledLocales: ['en', 'ml', 'ar'],
          scoringProfileId: SAHITHYOLSAV_LEGACY_SCORING_PROFILE.id,
          scoringProfileName: SAHITHYOLSAV_LEGACY_SCORING_PROFILE.name,
        },
        users: [],
      };
    }

    const [
      categories,
      teams,
      participants,
      competitions,
      registrations,
      judges,
      results,
      publishedRes,
      cfgRes,
      settingsRes,
      usersRes,
    ] = await Promise.all([
      this.safeTableCount('categories'),
      this.safeTableCount('teams'),
      this.safeTableCount('participants'),
      this.safeTableCount('competitions'),
      this.safeTableCount('registrations'),
      this.safeTableCount('judges'),
      this.safeTableCount('results'),
      admin
        .from('results')
        .select('*', { count: 'exact', head: true })
        .eq('result_status', 'PUBLISHED'),
      admin.from('festival_config').select('*').eq('id', PRIMARY_FESTIVAL_ID).maybeSingle(),
      admin
        .from('settings')
        .select('key, value')
        .in('key', ['festivalProfile', 'publicTheme', 'scoringProfile']),
      admin.from('users').select('*').order('created_at', { ascending: false }),
    ]);

    const publishedResults = Number(publishedRes.count || 0);
    const settingsMap = new Map<string, Record<string, unknown>>();
    for (const row of settingsRes.data || []) {
      if (row.value && typeof row.value === 'object') {
        settingsMap.set(row.key, row.value as Record<string, unknown>);
      }
    }

    const cfg = cfgRes.data;
    const profileData = settingsMap.get('festivalProfile') as Partial<FestivalProfileSettings> | undefined;
    const themeData = settingsMap.get('publicTheme') as Partial<PublicThemeSettings> | undefined;
    const scoringData = settingsMap.get('scoringProfile') as { id?: string; name?: string } | undefined;

    const users = (usersRes.data || []).map(mapUserRowToStaffSummary);
    const adminCandidates = users.filter((u) => u.role === 'ADMIN');
    const matchedAdmin =
      (primary.adminUid ? adminCandidates.find((u) => u.uid === primary.adminUid) : undefined) ||
      adminCandidates.find((u) => !u.disabled && u.status !== 'DISABLED') ||
      adminCandidates[0];

    const teamManagerCount = users.filter((u) => u.role === 'TEAM_MANAGER').length;
    const staffCount = users.filter(
      (u) => u.role === 'ADMIN' || u.role === 'TEAM_MANAGER' || u.role === 'GREEN_ROOM_STAFF'
    ).length;

    const enabledLocalesRaw =
      (Array.isArray(cfg?.enabled_locales) ? cfg.enabled_locales : null) ||
      profileData?.enabledLocales ||
      themeData?.enabledLocales ||
      ['en', 'ml', 'ar'];

    return {
      stats: {
        categories,
        teams,
        participants,
        competitions,
        registrations,
        judges,
        results,
        publishedResults,
      },
      adminInfo: {
        uid: matchedAdmin?.uid || primary.adminUid,
        email: matchedAdmin?.email || primary.adminEmail,
        displayName: matchedAdmin?.displayName,
        status: matchedAdmin?.status,
        disabled: Boolean(matchedAdmin?.disabled || matchedAdmin?.status === 'DISABLED'),
        staffCount,
        teamManagerCount,
      },
      profile: {
        institutionName:
          cfg?.institution_name || profileData?.institutionName || themeData?.institutionName || primary.name,
        timezone:
          cfg?.timezone || profileData?.timezone || themeData?.timezone || DEFAULT_FESTIVAL_TIMEZONE,
        defaultLocale:
          (cfg?.default_locale as FestivalLocale) ||
          profileData?.defaultLocale ||
          themeData?.defaultLocale ||
          'en',
        enabledLocales: enabledLocalesRaw as FestivalLocale[],
        scoringProfileId:
          cfg?.scoring_profile_id || scoringData?.id || SAHITHYOLSAV_LEGACY_SCORING_PROFILE.id,
        scoringProfileName: scoringData?.name || SAHITHYOLSAV_LEGACY_SCORING_PROFILE.name,
      },
      users,
    };
  }

  static async listFestivalsWithSummary(requesterAccessToken: string): Promise<{
    festivals: FestivalConsoleRecord[];
    primaryFestival: FestivalConsoleRecord | null;
  }> {
    await AuthService.assertSuperAdmin(requesterAccessToken);
    const primary = await this.getPrimaryRootFestival();
    const { stats, adminInfo, profile } = await this.buildPrimaryConsoleSummary(primary);
    const enrichedPrimary: FestivalConsoleRecord = {
      ...primary,
      stats,
      adminInfo,
      profile,
    };
    return {
      festivals: [],
      primaryFestival: enrichedPrimary,
    };
  }

  static async getFestivalDetailForConsole(
    requesterAccessToken: string,
    festivalId: string = PRIMARY_FESTIVAL_ID
  ): Promise<{
    festival: FestivalConsoleRecord;
    users: FestivalStaffMemberSummary[];
  }> {
    await AuthService.assertSuperAdmin(requesterAccessToken);
    const base = await this.getFestivalById(festivalId);
    if (!base) {
      throw new Error(`Festival "${festivalId}" not found.`);
    }
    const { stats, adminInfo, profile, users } = await this.buildPrimaryConsoleSummary(base);
    return {
      festival: {
        ...base,
        stats,
        adminInfo,
        profile,
      },
      users,
    };
  }

  static async updateFestivalProfile(
    superAdminAccessToken: string,
    festivalId: string,
    updates: {
      status?: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
      name?: string;
      year?: string;
      institutionName?: string;
      timezone?: string;
      defaultLocale?: FestivalLocale;
      enabledLocales?: FestivalLocale[];
      themeBuilderEnabled?: boolean;
    }
  ): Promise<FestivalRecord> {
    const superAdmin = await AuthService.assertSuperAdmin(superAdminAccessToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Database service unavailable.');

    const base = await this.getFestivalById(festivalId);
    if (!base) throw new Error('Festival not found.');

    const now = new Date().toISOString();
    const nextName = updates.name !== undefined ? updates.name.trim() : base.name;
    const nextYear = updates.year !== undefined ? updates.year.trim() : base.year;
    if (!nextName || nextName.length < 2) {
      throw new Error('Festival name must be at least 2 characters.');
    }
    if (!/^\d{4}$/.test(nextYear)) {
      throw new Error('Festival year must be a 4-digit year.');
    }

    const nextTimezone = updates.timezone?.trim();
    if (nextTimezone && !isValidTimezone(nextTimezone)) {
      throw new Error('Invalid IANA timezone identifier.');
    }

    const nextDefaultLocale = updates.defaultLocale;
    if (nextDefaultLocale && !isValidFestivalLocale(nextDefaultLocale)) {
      throw new Error('Unsupported default festival language.');
    }

    const nextEnabledLocales = updates.enabledLocales
      ? updates.enabledLocales.filter((loc): loc is FestivalLocale => isValidFestivalLocale(loc))
      : undefined;
    if (nextEnabledLocales && nextDefaultLocale && !nextEnabledLocales.includes(nextDefaultLocale)) {
      nextEnabledLocales.unshift(nextDefaultLocale);
    }

    const nextThemeBuilderEnabled =
      updates.themeBuilderEnabled !== undefined
        ? Boolean(updates.themeBuilderEnabled)
        : Boolean(base.themeBuilderEnabled);

    const { data: existingSettings } = await admin
      .from('settings')
      .select('key, value')
      .in('key', ['festivalProfile', 'publicTheme', 'superAdminControls']);

    const settingsMap = new Map<string, Record<string, unknown>>();
    for (const row of existingSettings || []) {
      if (row.value && typeof row.value === 'object') {
        settingsMap.set(row.key, row.value as Record<string, unknown>);
      }
    }

    const existingTheme = settingsMap.get('publicTheme') || {};
    const existingProfile = settingsMap.get('festivalProfile') || {};
    const existingControls = settingsMap.get('superAdminControls') || {};

    const configPatch: Database['public']['Tables']['festival_config']['Update'] = {
      name: nextName,
      year: nextYear,
      updated_at: now,
      ...(updates.status ? { status: updates.status } : {}),
      ...(updates.institutionName !== undefined
        ? { institution_name: updates.institutionName.trim().slice(0, 150) || nextName }
        : {}),
      ...(nextTimezone ? { timezone: nextTimezone } : {}),
      ...(nextDefaultLocale ? { default_locale: nextDefaultLocale } : {}),
      ...(nextEnabledLocales && nextEnabledLocales.length > 0
        ? { enabled_locales: nextEnabledLocales as NonNullable<Json> }
        : {}),
      ...(updates.themeBuilderEnabled !== undefined
        ? { theme_builder_enabled: nextThemeBuilderEnabled }
        : {}),
    };

    const { error: cfgErr } = await admin
      .from('festival_config')
      .upsert(
        {
          id: PRIMARY_FESTIVAL_ID,
          ...configPatch,
        },
        { onConflict: 'id' }
      );
    if (cfgErr) {
      throw new Error(`Database Error: ${cfgErr.message}`);
    }

    const institutionName =
      updates.institutionName !== undefined
        ? updates.institutionName.trim().slice(0, 150) || nextName
        : String(existingProfile.institutionName || existingTheme.institutionName || nextName);

    const settingsToUpsert: Array<{
      key: string;
      value: NonNullable<Json>;
      is_public: boolean;
      updated_at: string;
      updated_by: string;
    }> = [
      {
        key: 'festivalProfile',
        value: {
          schemaVersion: PLATFORM_CONFIG_SCHEMA_VERSION,
          festivalId: PRIMARY_FESTIVAL_ID,
          slug: PRIMARY_FESTIVAL_ID,
          ...existingProfile,
          festivalName: nextName,
          institutionName,
          year: nextYear,
          ...(nextTimezone ? { timezone: nextTimezone } : {}),
          ...(nextDefaultLocale ? { defaultLocale: nextDefaultLocale } : {}),
          ...(nextEnabledLocales && nextEnabledLocales.length > 0
            ? { enabledLocales: nextEnabledLocales }
            : {}),
          updatedAt: now,
          updatedBy: superAdmin.uid,
        } as NonNullable<Json>,
        is_public: false,
        updated_at: now,
        updated_by: superAdmin.uid,
      },
      {
        key: 'publicTheme',
        value: {
          publicSections: DEFAULT_PUBLIC_SECTIONS,
          ...existingTheme,
          festivalName: nextName,
          institutionName,
          year: nextYear,
          ...(nextTimezone ? { timezone: nextTimezone } : {}),
          ...(nextDefaultLocale ? { defaultLocale: nextDefaultLocale } : {}),
          ...(nextEnabledLocales && nextEnabledLocales.length > 0
            ? { enabledLocales: nextEnabledLocales }
            : {}),
          updatedAt: now,
        } as NonNullable<Json>,
        is_public: true,
        updated_at: now,
        updated_by: superAdmin.uid,
      },
    ];

    if (updates.themeBuilderEnabled !== undefined) {
      settingsToUpsert.push({
        key: 'superAdminControls',
        value: {
          ...existingControls,
          themeBuilderEnabled: nextThemeBuilderEnabled,
          updatedAt: now,
          updatedBy: superAdmin.uid,
        } as NonNullable<Json>,
        is_public: false,
        updated_at: now,
        updated_by: superAdmin.uid,
      });
    }

    const { error: settingsErr } = await admin.from('settings').upsert(settingsToUpsert, { onConflict: 'key' });
    if (settingsErr) {
      throw new Error(`Database Error: ${settingsErr.message}`);
    }

    await writeAuditLog(admin, {
      action: 'UPDATE_FESTIVAL_PROFILE',
      actorId: superAdmin.uid,
      actorEmail: superAdmin.email,
      actorRole: superAdmin.role,
      targetCollection: 'festival_config',
      targetDocId: PRIMARY_FESTIVAL_ID,
      details: updates as Record<string, unknown>,
      timestamp: now,
    });

    ThemeService.invalidatePublishedThemeCache();
    return this.getPrimaryRootFestival();
  }

  static async manageFestivalAdmin(
    superAdminAccessToken: string,
    festivalId: string,
    payload:
      | { action: 'CREATE_OR_REPLACE'; email: string; password: string; displayName?: string }
      | { action: 'TOGGLE_STATUS'; disabled: boolean }
      | { action: 'RESET_PASSWORD'; password: string }
  ): Promise<{ success: boolean; adminUid?: string; adminEmail?: string; disabled?: boolean }> {
    const superAdmin = await AuthService.assertSuperAdmin(superAdminAccessToken);
    const admin = getSupabaseAdmin();
    if (!admin) throw new Error('Service Unavailable: Supabase admin client is not initialized.');

    const base = await this.getFestivalById(festivalId);
    if (!base) throw new Error('Festival not found.');

    const now = new Date().toISOString();

    if (payload.action === 'CREATE_OR_REPLACE') {
      const email = payload.email.trim().toLowerCase();
      const password = payload.password;
      const displayName = (payload.displayName || `${base.name} Admin`).trim().slice(0, 80);

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('Valid Festival Admin email address is required.');
      }
      if (!password || password.length < 8) {
        throw new Error('Festival Admin password must be at least 8 characters.');
      }

      const { data: existingProfile } = await admin
        .from('users')
        .select('id, email')
        .ilike('email', email)
        .limit(1)
        .maybeSingle();
      if (existingProfile) {
        throw new Error(`Conflict Error: A user profile with email "${email}" already exists.`);
      }

      const { data: createdData, error: createErr } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { displayName },
        app_metadata: {
          role: 'ADMIN',
          festivalId: PRIMARY_FESTIVAL_ID,
          festivalSlug: PRIMARY_FESTIVAL_ID,
        },
      });
      if (createErr || !createdData.user) {
        const msg = createErr?.message || 'Could not create Festival Admin auth user.';
        if (msg.toLowerCase().includes('already')) {
          throw new Error(`Conflict Error: An account with email "${email}" already exists.`);
        }
        throw new Error(msg);
      }

      const newUid = createdData.user.id;
      try {
        const { error: insertErr } = await admin.from('users').insert({
          id: newUid,
          email,
          display_name: displayName,
          role: 'ADMIN',
          is_chief_admin: false,
          status: 'ACTIVE',
          disabled: false,
          created_at: now,
          updated_at: now,
        });
        if (insertErr) {
          throw new Error(insertErr.message);
        }

        const { data: previousAdmins } = await admin
          .from('users')
          .select('id')
          .eq('role', 'ADMIN')
          .neq('id', newUid);

        const replacedUids: string[] = [];
        for (const prev of previousAdmins || []) {
          replacedUids.push(prev.id);
          await admin.auth.admin
            .updateUserById(prev.id, { ban_duration: '876000h' })
            .catch(() => {});
          await admin
            .from('users')
            .update({ disabled: true, status: 'DISABLED', updated_at: now })
            .eq('id', prev.id);
        }

        await writeAuditLog(admin, {
          action: 'PROVISION_OR_REPLACE_FEST_ADMIN',
          actorId: superAdmin.uid,
          actorEmail: superAdmin.email,
          actorRole: superAdmin.role,
          targetCollection: 'users',
          targetDocId: newUid,
          details: { newAdminEmail: email, replacedUids },
          timestamp: now,
        });

        return { success: true, adminUid: newUid, adminEmail: email, disabled: false };
      } catch (err) {
        await admin.auth.admin.deleteUser(newUid).catch(() => {});
        throw err;
      }
    }

    const { data: adminRows } = await admin
      .from('users')
      .select('*')
      .eq('role', 'ADMIN')
      .order('created_at', { ascending: false });

    const targetAdmin =
      (adminRows || []).find((u) => !u.disabled && u.status !== 'DISABLED') || (adminRows || [])[0];
    if (!targetAdmin) {
      throw new Error('No Festival Admin account is assigned to this festival yet.');
    }

    if (payload.action === 'TOGGLE_STATUS') {
      const disabled = Boolean(payload.disabled);
      const { error: authUpdateErr } = await admin.auth.admin.updateUserById(targetAdmin.id, {
        ban_duration: disabled ? '876000h' : 'none',
      });
      if (authUpdateErr) {
        throw new Error(`Auth Error: ${authUpdateErr.message}`);
      }

      const { error: dbErr } = await admin
        .from('users')
        .update({
          disabled,
          status: disabled ? 'DISABLED' : 'ACTIVE',
          updated_at: now,
        })
        .eq('id', targetAdmin.id);
      if (dbErr) {
        throw new Error(`Database Error: ${dbErr.message}`);
      }

      await writeAuditLog(admin, {
        action: disabled ? 'SUSPEND_FEST_ADMIN' : 'ENABLE_FEST_ADMIN',
        actorId: superAdmin.uid,
        actorEmail: superAdmin.email,
        actorRole: superAdmin.role,
        targetCollection: 'users',
        targetDocId: targetAdmin.id,
        details: { adminUid: targetAdmin.id, adminEmail: targetAdmin.email, disabled },
        timestamp: now,
      });

      return {
        success: true,
        adminUid: targetAdmin.id,
        adminEmail: targetAdmin.email,
        disabled,
      };
    }

    if (payload.action === 'RESET_PASSWORD') {
      if (!payload.password || payload.password.length < 8) {
        throw new Error('New password must be at least 8 characters.');
      }

      const { error: pwErr } = await admin.auth.admin.updateUserById(targetAdmin.id, {
        password: payload.password,
      });
      if (pwErr) {
        throw new Error(`Auth Error: ${pwErr.message}`);
      }

      await writeAuditLog(admin, {
        action: 'RESET_FEST_ADMIN_PASSWORD',
        actorId: superAdmin.uid,
        actorEmail: superAdmin.email,
        actorRole: superAdmin.role,
        targetCollection: 'users',
        targetDocId: targetAdmin.id,
        details: { adminUid: targetAdmin.id, adminEmail: targetAdmin.email },
        timestamp: now,
      });

      return {
        success: true,
        adminUid: targetAdmin.id,
        adminEmail: targetAdmin.email,
      };
    }

    throw new Error('Unsupported admin management action.');
  }

  static async listAuditLogs(
    superAdminAccessToken: string,
    limitCount: number = 50
  ): Promise<AuditLogEntry[]> {
    await AuthService.assertSuperAdmin(superAdminAccessToken);
    const admin = getSupabaseAdmin();
    if (!admin) return [];

    const safeLimit = Math.max(1, Math.min(200, Math.floor(limitCount)));
    const { data, error } = await admin
      .from('audit_logs')
      .select('*')
      .order('timestamp', { ascending: false })
      .limit(safeLimit);

    if (error || !data) return [];

    return data.map((row) => ({
      id: row.id,
      action: row.action,
      actorId: row.actor_id,
      actorEmail: row.actor_email || undefined,
      actorRole: (row.actor_role || 'SYSTEM') as AuditLogEntry['actorRole'],
      targetCollection: row.target_collection || undefined,
      targetDocId: row.target_doc_id || undefined,
      details: (row.details && typeof row.details === 'object' ? row.details : {}) as Record<string, unknown>,
      timestamp: row.timestamp,
    }));
  }
}
