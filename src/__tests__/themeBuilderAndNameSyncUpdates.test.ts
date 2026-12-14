import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi } from 'vitest';
import {
  validatePublicThemePatch,
  validateThemeBuilderSections,
} from '@/domain/platformConfig';
import {
  buildResponsiveBoxStyle,
  buildThemeCssVariables,
  clearItemDeviceOverride,
  getDeviceHideAttrs,
  isHiddenOnDevice,
  patchItemForDevice,
  resolveHeroThemeForDevice,
  resolveResponsivePosition,
} from '@/domain/publicI18n';
import { syncParticipantNameAcrossFestival } from '@/services/participantService';

describe('Theme Builder & Mobile Gallery Icon Updates', () => {
  it('validates and clamps ribbon X/Y position offsets globally and per strip', () => {
    const patch = validatePublicThemePatch({
      heroRibbonOffsetX: 350,
      heroRibbonOffsetY: -400,
      heroRibbonTracks: [
        { offsetX: 45, offsetY: -30, rotationDeg: 2.5 },
        { offsetX: -300, offsetY: 250 },
        { enabled: true },
      ],
    });

    expect(patch.heroRibbonOffsetX).toBe(200);
    expect(patch.heroRibbonOffsetY).toBe(-200);
    expect(patch.heroRibbonTracks?.[0]).toEqual({
      offsetX: 45,
      offsetY: -30,
      rotationDeg: 2.5,
    });
    expect(patch.heroRibbonTracks?.[1]).toEqual({
      offsetX: -200,
      offsetY: 200,
    });
  });

  it('validates primary hero artwork layer, hideHeroPrimaryArtwork, free placement, opacity, zIndex, heroText offsets, and multi-image heroArtworks', () => {
    const patch = validatePublicThemePatch({
      heroArtworkUrl: '',
      hideHeroPrimaryArtwork: true,
      heroArtworkLayer: 'behind-text',
      heroArtworkPosX: 150,
      heroArtworkPosY: -40,
      heroArtworkScalePercent: 200,
      heroArtworkOffsetX: -1500,
      heroArtworkOffsetY: 540,
      heroArtworkOpacity: 5,
      heroArtworkZIndex: -30,
      heroTextOffsetX: 320,
      heroTextOffsetY: -180,
      heroTextZIndex: 30,
      heroArtworks: [
        {
          id: 'layer-1',
          url: '/images/lamp.png',
          layer: 'behind-text',
          posX: 25,
          posY: 60,
          widthPct: 70,
          maxHeightPx: 300,
          offsetX: -60,
          offsetY: 35,
          zIndex: 4,
          opacity: 85,
          animation: { preset: 'float-slow', durationMs: 3600, delayMs: 0, iteration: 'infinite' },
        },
        {
          id: 'layer-2',
          url: 'https://example.com/art.png',
          layer: 'in-front',
          posX: 80,
          posY: 20,
          widthPct: 50,
          maxHeightPx: 220,
          offsetX: 90,
          offsetY: -40,
          zIndex: 25,
          opacity: 90,
          animation: { preset: 'spin-360', durationMs: 6000, delayMs: 0, iteration: 'infinite' },
        },
      ],
    });

    expect(patch.heroArtworkLayer).toBe('behind-text');
    expect(patch.hideHeroPrimaryArtwork).toBe(true);
    expect(patch.heroArtworkPosX).toBe(120);
    expect(patch.heroArtworkPosY).toBe(-20);
    expect(patch.heroArtworkScalePercent).toBe(160);
    expect(patch.heroArtworkOffsetX).toBe(-1200);
    expect(patch.heroArtworkOffsetY).toBe(540);
    expect(patch.heroArtworkOpacity).toBe(10);
    expect(patch.heroArtworkZIndex).toBe(-20);
    expect(patch.heroTextOffsetX).toBe(320);
    expect(patch.heroTextOffsetY).toBe(-180);
    expect(patch.heroTextZIndex).toBe(30);
    expect(patch.heroArtworks).toHaveLength(2);
    expect(patch.heroArtworks?.[0].layer).toBe('behind-text');
    expect(patch.heroArtworks?.[0].offsetX).toBe(-60);
    expect(patch.heroArtworks?.[1].layer).toBe('in-front');
    expect(patch.heroArtworks?.[1].zIndex).toBe(25);
    expect(patch.heroArtworks?.[1].animation?.preset).toBe('spin-360');

    expect(() =>
      validatePublicThemePatch({
        heroArtworks: [{ id: 'bad', url: 'javascript:alert(1)' }],
      })
    ).toThrow(/invalid or unsafe/i);
  });

  it('validates widget free positioning, zIndex, opacity, and widened offsetX/offsetY in builderSections', () => {
    const sections = validateThemeBuilderSections([
      {
        id: 'sec-1',
        title: 'Hero Art',
        placement: 'hero-right',
        columns: 1,
        visible: true,
        widgets: [
          {
            id: 'img-1',
            type: 'image',
            visible: true,
            align: 'center',
            imageUrl: '/images/lamp.png',
            positionMode: 'free',
            posX: 35,
            posY: 65,
            offsetX: 1500,
            offsetY: -45,
            zIndex: 0,
            opacity: 80,
          },
          {
            id: 'txt-1',
            type: 'heading',
            visible: true,
            align: 'left',
            text: 'Hero Title',
            positionMode: 'free',
            posX: 15,
            posY: 20,
            zIndex: 25,
            borderColor: '#F59E0B',
          },
        ],
      },
    ]);

    expect(sections[0].widgets[0].positionMode).toBe('free');
    expect(sections[0].widgets[0].posX).toBe(35);
    expect(sections[0].widgets[0].posY).toBe(65);
    expect(sections[0].widgets[0].offsetX).toBe(1200);
    expect(sections[0].widgets[0].offsetY).toBe(-45);
    expect(sections[0].widgets[0].zIndex).toBe(0);
    expect(sections[0].widgets[0].opacity).toBe(80);
    expect(sections[0].widgets[1].positionMode).toBe('free');
    expect(sections[0].widgets[1].zIndex).toBe(25);
    expect(sections[0].widgets[1].borderColor).toBe('#F59E0B');
  });

  it('validates Section 2 themeExposition block offsetX/offsetY/zIndex', () => {
    const patch = validatePublicThemePatch({
      themeExposition: {
        heading: 'Theme Idea',
        blocks: [
          {
            id: 'blk-1',
            heading: 'Card 1',
            body: 'Body text',
            offsetX: 280,
            offsetY: -90,
            zIndex: 15,
          },
        ],
      },
    });
    expect(patch.themeExposition?.blocks?.[0]).toMatchObject({
      id: 'blk-1',
      offsetX: 280,
      offsetY: -90,
      zIndex: 15,
    });
  });

  it('maps Hero text border colors and Participant Login CTA colors to CSS variables', () => {
    const patch = validatePublicThemePatch({
      heroBadgeBorderColor: '#10B981',
      heroChipBgColor: '#1E293B',
      heroChipBorderColor: '#38BDF8',
      heroSecondaryCtaBorderColor: '#F43F5E',
      navCtaBgColor: '#1D4ED8',
      navCtaTextColor: '#FFFFFF',
      navCtaBorderColor: '#93C5FD',
    });

    const vars = buildThemeCssVariables({
      festivalName: 'Fest',
      institutionName: 'Inst',
      tagline: 'Tag',
      year: '2026',
      primaryColor: '#86152C',
      secondaryColor: '#BA1912',
      accentColor: '#FDBF0F',
      headingFont: 'Sora',
      bodyFont: 'Sora',
      fontFamily: 'Sora',
      backgroundStyle: 'clean-white',
      cardStyle: 'elevated',
      heroBannerText: 'Banner',
      ...patch,
    });

    expect(vars['--fest-hero-badge-border']).toBe('#10B981');
    expect(vars['--fest-hero-chip-bg']).toBe('#1E293B');
    expect(vars['--fest-hero-chip-border']).toBe('#38BDF8');
    expect(vars['--fest-hero-secondary-cta-border']).toBe('#F43F5E');
    expect(vars['--fest-nav-cta-bg']).toBe('#1D4ED8');
    expect(vars['--fest-nav-cta-text']).toBe('#FFFFFF');
    expect(vars['--fest-nav-cta-border']).toBe('#93C5FD');
  });

  it('maps photo_library in PublicIcon.tsx and supports widget borderColor in ElementorSectionRenderer', () => {
    const root = process.cwd();
    const publicIconSrc = fs.readFileSync(path.join(root, 'src/components/layout/PublicIcon.tsx'), 'utf8');
    expect(publicIconSrc).toContain('photo_library: ImageIcon');

    const rendererSrc = fs.readFileSync(
      path.join(root, 'src/components/domain/ElementorSectionRenderer.tsx'),
      'utf8'
    );
    expect(rendererSrc).toContain('hasTextBoxBorder');
    expect(rendererSrc).toContain('borderColor: hasTextBoxBorder ? widget.borderColor : undefined');
    expect(rendererSrc).toContain('data-builder-anim="true"');

    const builderSrc = fs.readFileSync(
      path.join(root, 'src/components/domain/ElementorThemeBuilder.tsx'),
      'utf8'
    );
    expect(builderSrc).toContain('navCtaBgColor');
    expect(builderSrc).toContain('navCtaTextColor');
    expect(builderSrc).toContain('navCtaBorderColor');
    expect(builderSrc).toContain('Hero Multi-Image Layers');
    expect(builderSrc).toContain('To Back');
    expect(builderSrc).toContain('Back -1');
    expect(builderSrc).toContain('Fwd +1');
    expect(builderSrc).toContain('To Front');
    expect(builderSrc).toContain('<div className="relative z-[1]">');

    const publicPageSrc = fs.readFileSync(path.join(root, 'src/app/public/page.tsx'), 'utf8');
    expect(publicPageSrc).toContain('<div className="relative z-[1] w-full">');
  });

  it('isolates mobile/tablet position overrides from desktop and enforces per-device visibility flags', () => {
    const sections = validateThemeBuilderSections([
      {
        id: 'sec-resp',
        title: 'Mobile Banner',
        placement: 'hero-right',
        columns: 1,
        visible: true,
        hideOnDesktop: true,
        widgets: [
          {
            id: 'w-img',
            type: 'image',
            visible: true,
            imageUrl: '/images/lamp.png',
            positionMode: 'free',
            posX: 50,
            posY: 40,
            offsetX: 0,
            offsetY: 0,
            zIndex: 10,
            hideOnDesktop: true,
            responsiveOverrides: {
              mobile: { posX: 75, posY: 85, offsetX: -40, offsetY: 120, zIndex: 0 },
            },
          },
        ],
      },
    ]);

    const sec = sections[0];
    const widget = sec.widgets[0];

    expect(isHiddenOnDevice(sec, 'desktop')).toBe(true);
    expect(isHiddenOnDevice(sec, 'mobile')).toBe(false);
    expect(getDeviceHideAttrs(widget)).toEqual({ 'data-desk-hide': 'true' });

    const desktopResolved = resolveResponsivePosition(widget, 'desktop');
    const mobileResolved = resolveResponsivePosition(widget, 'mobile');
    expect(desktopResolved.posX).toBe(50);
    expect(desktopResolved.offsetY).toBe(0);
    expect(mobileResolved.posX).toBe(75);
    expect(mobileResolved.offsetY).toBe(120);
    expect(mobileResolved.zIndex).toBe(0);

    // Editing on mobile does NOT alter desktop coordinates
    const editedOnMobile = patchItemForDevice(widget, 'mobile', { offsetX: -95, posY: 90 });
    expect(editedOnMobile.offsetX).toBe(0);
    expect(editedOnMobile.posY).toBe(40);
    expect(editedOnMobile.responsiveOverrides?.mobile?.offsetX).toBe(-95);
    expect(editedOnMobile.responsiveOverrides?.mobile?.posY).toBe(90);

    const clearedMobile = clearItemDeviceOverride(editedOnMobile, 'mobile');
    expect(clearedMobile.responsiveOverrides).toBeUndefined();

    // Responsive CSS variables map desktop base and mobile overrides
    const cssVars = buildResponsiveBoxStyle(editedOnMobile, editedOnMobile.responsiveOverrides) as Record<
      string,
      string | number
    >;
    expect(cssVars['--rp-ox']).toBe('0px');
    expect(cssVars['--rp-mob-ox']).toBe('-95px');
    expect(cssVars['--rp-mob-top']).toBe('90%');

    // Hero primary image & hero text device isolation
    const themePatch = validatePublicThemePatch({
      heroArtworkOffsetX: 20,
      heroArtworkOffsetY: -15,
      heroTextZIndex: 12,
      responsive: {
        mobile: {
          heroArtworkOffsetX: -120,
          heroArtworkOffsetY: 180,
          hideHeroChips: true,
          hideHeroArtwork: true,
        },
      },
    });
    expect(themePatch.responsive?.mobile?.hideHeroChips).toBe(true);
    expect(themePatch.responsive?.mobile?.hideHeroArtwork).toBe(true);
    const fullTheme = {
      festivalName: 'Fest',
      institutionName: 'Inst',
      tagline: 'Tag',
      year: '2026',
      primaryColor: '#86152C',
      secondaryColor: '#BA1912',
      accentColor: '#FDBF0F',
      headingFont: 'Sora',
      bodyFont: 'Sora',
      fontFamily: 'Sora',
      backgroundStyle: 'clean-white' as const,
      cardStyle: 'elevated' as const,
      heroBannerText: 'Banner',
      ...themePatch,
    };
    const deskHero = resolveHeroThemeForDevice(fullTheme, 'desktop');
    const mobHero = resolveHeroThemeForDevice(fullTheme, 'mobile');
    expect(deskHero.artworkOffsetX).toBe(20);
    expect(deskHero.artworkOffsetY).toBe(-15);
    expect(mobHero.artworkOffsetX).toBe(-120);
    expect(mobHero.artworkOffsetY).toBe(180);
  });

  it('validates per-device & per-side Hero and Section padding overrides and emits scoped CSS variables', () => {
    const patch = validatePublicThemePatch({
      responsive: {
        desktop: {
          heroPadTopPx: 88,
          heroPadBottomPx: 96,
          heroPadLeftPx: 32,
          heroPadRightPx: 400, // clamped to 240
        },
        tablet: {
          heroPadTopPx: -400, // clamped to -240
          heroPadBottomPx: 36,
        },
        mobile: {
          heroPadTopPx: 16,
          heroPadBottomPx: -45,
          heroPadLeftPx: 12,
          heroPadRightPx: -16,
        },
      },
    });

    expect(patch.responsive?.desktop?.heroPadTopPx).toBe(88);
    expect(patch.responsive?.desktop?.heroPadBottomPx).toBe(96);
    expect(patch.responsive?.desktop?.heroPadLeftPx).toBe(32);
    expect(patch.responsive?.desktop?.heroPadRightPx).toBe(240);
    expect(patch.responsive?.tablet?.heroPadTopPx).toBe(-240);
    expect(patch.responsive?.tablet?.heroPadBottomPx).toBe(36);
    expect(patch.responsive?.mobile?.heroPadTopPx).toBe(16);
    expect(patch.responsive?.mobile?.heroPadBottomPx).toBe(-45);
    expect(patch.responsive?.mobile?.heroPadLeftPx).toBe(12);
    expect(patch.responsive?.mobile?.heroPadRightPx).toBe(-16);

    const vars = buildThemeCssVariables({
      festivalName: 'Fest',
      institutionName: 'Inst',
      tagline: 'Tag',
      year: '2026',
      primaryColor: '#86152C',
      secondaryColor: '#BA1912',
      accentColor: '#FDBF0F',
      headingFont: 'Sora',
      bodyFont: 'Sora',
      fontFamily: 'Sora',
      backgroundStyle: 'clean-white',
      cardStyle: 'elevated',
      heroBannerText: 'Banner',
      ...patch,
    });

    expect(vars['--fest-desk-hero-pt']).toBe('88px');
    expect(vars['--fest-desk-hero-pb']).toBe('96px');
    expect(vars['--fest-desk-hero-pl']).toBe('32px');
    expect(vars['--fest-desk-hero-pr']).toBe('240px');
    expect(vars['--fest-tab-hero-pt']).toBe('0px');
    expect(vars['--fest-tab-hero-mt']).toBe('-240px');
    expect(vars['--fest-tab-hero-pb']).toBe('36px');
    expect(vars['--fest-mob-hero-pt']).toBe('16px');
    expect(vars['--fest-mob-hero-pb']).toBe('0px');
    expect(vars['--fest-mob-hero-mb']).toBe('-45px');
    expect(vars['--fest-mob-hero-pl']).toBe('12px');
    expect(vars['--fest-mob-hero-pr']).toBe('0px');
    expect(vars['--fest-mob-hero-mr']).toBe('-16px');

    const sections = validateThemeBuilderSections([
      {
        id: 'sec-hero-pad',
        slot: 'hero-right',
        padTopPx: 40,
        padBottomPx: -300, // clamped to -240
        padLeftPx: 18,
        padRightPx: 500, // clamped to 240
        responsiveOverrides: {
          mobile: {
            padTopPx: -24,
            padBottomPx: -40,
            padLeftPx: 0,
            padRightPx: 0,
          },
        },
        widgets: [
          {
            id: 'w1',
            type: 'image',
            imageUrl: 'https://example.com/a.png',
          },
        ],
      },
    ]);

    expect(sections).toHaveLength(1);
    expect(sections?.[0].padTopPx).toBe(40);
    expect(sections?.[0].padBottomPx).toBe(-240);
    expect(sections?.[0].padLeftPx).toBe(18);
    expect(sections?.[0].padRightPx).toBe(240);
    expect(sections?.[0].responsiveOverrides?.mobile).toMatchObject({
      padTopPx: -24,
      padBottomPx: -40,
      padLeftPx: 0,
      padRightPx: 0,
    });
  });
});

describe('Participant Name Propagation Across Fest', () => {
  it('propagates updated participant name across registrations, green_room_assignments, results, and points_ledger', async () => {
    const { getSupabaseAdmin } = await import('@/lib/supabase/admin');
    type TableStore = Record<string, Array<Record<string, unknown>>>;
    const store: TableStore = {
      registrations: [
        {
          id: 'reg-solo',
          participant_id: 'part-1',
          group_leader_id: null,
          participant_name: 'Old Name',
          competition_id: 'comp-solo',
          type: 'SOLO',
          group_member_ids: [],
          group_member_snapshots: [],
        },
        {
          id: 'reg-group-leader',
          participant_id: null,
          group_leader_id: 'part-1',
          participant_name: 'Old Name & Team',
          competition_id: 'comp-group',
          type: 'GROUP',
          group_member_ids: ['part-2'],
          group_member_snapshots: [{ id: 'part-2', name: 'Teammate', bib: '#102' }],
        },
        {
          id: 'reg-group-member',
          participant_id: null,
          group_leader_id: 'part-2',
          participant_name: 'Teammate & Team',
          competition_id: 'comp-group-2',
          type: 'GROUP',
          group_member_ids: ['part-1'],
          group_member_snapshots: [{ id: 'part-1', name: 'Old Name', bib: '#101' }],
        },
      ],
      green_room_assignments: [
        {
          id: 'comp-solo_reg-solo',
          competition_id: 'comp-solo',
          registration_id: 'reg-solo',
          participant_id: 'part-1',
          group_leader_id: null,
          participant_name: 'Old Name',
          participant_name_snapshot: 'Old Name',
          type: 'SOLO',
          group_member_ids: [],
          group_members: [],
          group_member_snapshots: [],
        },
        {
          id: 'comp-group_reg-group-leader',
          competition_id: 'comp-group',
          registration_id: 'reg-group-leader',
          participant_id: null,
          group_leader_id: 'part-1',
          participant_name: 'Old Name & Team',
          participant_name_snapshot: 'Old Name & Team',
          type: 'GROUP',
          group_member_ids: [],
          group_members: [],
          group_member_snapshots: [],
        },
        {
          id: 'comp-group-2_reg-group-member',
          competition_id: 'comp-group-2',
          registration_id: 'reg-group-member',
          participant_id: null,
          group_leader_id: 'part-2',
          participant_name: 'Teammate & Team',
          participant_name_snapshot: 'Teammate & Team',
          type: 'GROUP',
          group_member_ids: ['part-1'],
          group_members: [],
          group_member_snapshots: [{ id: 'part-1', name: 'Old Name', bib: '#101' }],
        },
      ],
      results: [
        {
          id: 'res-comp-solo',
          competition_id: 'comp-solo',
          type: 'SOLO',
          ranks: [
            { registrationId: 'reg-solo', candidateName: 'Old Name', rank: 1 },
            { registrationId: 'reg-other', candidateName: 'Other Person', rank: 2 },
          ],
        },
        {
          id: 'res-comp-group',
          competition_id: 'comp-group',
          type: 'GROUP',
          ranks: [
            { registrationId: 'reg-group-leader', candidateName: 'Old Name & Team', rank: 1 },
          ],
        },
      ],
      points_ledger: [
        {
          id: 'res-comp-solo_reg-solo',
          registration_id: 'reg-solo',
          competition_type: 'SOLO',
          candidate_name: 'Old Name',
        },
        {
          id: 'res-comp-group_reg-group-leader',
          registration_id: 'reg-group-leader',
          competition_type: 'GROUP',
          candidate_name: 'Old Name & Team',
        },
      ],
    };

    const makeBuilder = (tableName: string) => {
      let pendingUpdate: Record<string, unknown> | null = null;
      let filtered = [...(store[tableName] || [])];
      const builder = {
        select: () => builder,
        in: (col: string, vals: unknown[]) => {
          filtered = filtered.filter((r) => vals.includes(r[col]));
          return builder;
        },
        update: (patch: Record<string, unknown>) => {
          pendingUpdate = patch;
          return builder;
        },
        eq: (col: string, val: unknown) => {
          if (pendingUpdate) {
            for (const row of store[tableName] || []) {
              if (row[col] === val) Object.assign(row, pendingUpdate);
            }
            return Promise.resolve({ error: null });
          }
          filtered = filtered.filter((r) => r[col] === val);
          return builder;
        },
        then: (resolve: (val: { data: Array<Record<string, unknown>>; error: null }) => void) =>
          Promise.resolve({ data: filtered, error: null }).then(resolve),
      };
      return builder;
    };

    const spy = vi.spyOn({ getSupabaseAdmin }, 'getSupabaseAdmin');
    void spy;

    const adminMod = await import('@/lib/supabase/admin');
    vi.spyOn(adminMod, 'getSupabaseAdmin').mockReturnValue({
      from: (table: string) => makeBuilder(table),
    } as unknown as ReturnType<typeof getSupabaseAdmin>);

    await syncParticipantNameAcrossFestival('part-1', 'Updated New Name');

    const regSolo = store.registrations.find((r) => r.id === 'reg-solo')!;
    const regGroupLeader = store.registrations.find((r) => r.id === 'reg-group-leader')!;
    const regGroupMember = store.registrations.find((r) => r.id === 'reg-group-member')!;
    expect(regSolo.participant_name).toBe('Updated New Name');
    expect(regGroupLeader.participant_name).toBe('Updated New Name & Team');
    expect((regGroupMember.group_member_snapshots as Array<{ id: string; name: string }>)[0].name).toBe('Updated New Name');

    const grSolo = store.green_room_assignments.find((r) => r.id === 'comp-solo_reg-solo')!;
    const grLeader = store.green_room_assignments.find((r) => r.id === 'comp-group_reg-group-leader')!;
    const grMember = store.green_room_assignments.find((r) => r.id === 'comp-group-2_reg-group-member')!;
    expect(grSolo.participant_name).toBe('Updated New Name');
    expect(grSolo.participant_name_snapshot).toBe('Updated New Name');
    expect(grLeader.participant_name).toBe('Updated New Name & Team');
    expect(grLeader.participant_name_snapshot).toBe('Updated New Name & Team');
    expect((grMember.group_member_snapshots as Array<{ id: string; name: string }>)[0].name).toBe('Updated New Name');

    const resSolo = store.results.find((r) => r.id === 'res-comp-solo')!;
    const resGroup = store.results.find((r) => r.id === 'res-comp-group')!;
    expect((resSolo.ranks as Array<{ candidateName: string }>)[0].candidateName).toBe('Updated New Name');
    expect((resSolo.ranks as Array<{ candidateName: string }>)[1].candidateName).toBe('Other Person');
    expect((resGroup.ranks as Array<{ candidateName: string }>)[0].candidateName).toBe('Updated New Name & Team');

    const ledgerSolo = store.points_ledger.find((r) => r.id === 'res-comp-solo_reg-solo')!;
    const ledgerGroup = store.points_ledger.find((r) => r.id === 'res-comp-group_reg-group-leader')!;
    expect(ledgerSolo.candidate_name).toBe('Updated New Name');
    expect(ledgerGroup.candidate_name).toBe('Updated New Name & Team');
  });
});
