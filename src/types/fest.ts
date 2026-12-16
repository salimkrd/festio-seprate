export type CategoryTier = 'SUB_JUNIOR' | 'JUNIOR' | 'SENIOR' | 'GENERAL';

export type CategoryParticipantEligibility = 'CATEGORY_ONLY' | 'OPEN_TO_ALL' | 'OPEN_TO_SELECTED';

export interface Category {
  id: string;
  name: string;
  code: string;
  eligibility: string;
  ageRange: string;
  classRange: string;
  enrolledCount: number;
  competitionsCount: number;
  status: 'ACTIVE' | 'INACTIVE';
  participantEligibility?: CategoryParticipantEligibility;
  /** Target CATEGORY_ONLY category IDs when participantEligibility is OPEN_TO_SELECTED. */
  eligibleCategoryIds?: string[];
  /** Starting chest number for participants in this category (e.g. 1001, 2001, 3001). */
  chestNumberStart?: number;
  chestNumberMode?: 'AUTO' | 'MANUAL';
}

export interface Team {
  id: string;
  name: string;
  code: string; // e.g. ABH, BSH, KAH, FSH
  color: string; // Hex color
  managerName: string;
  managerEmail: string;
  managerPhone: string;
  managerUid?: string;
  zone: string;
  contestantsCount: number;
  eventsCount: number;
  totalPoints: number;
  soloPoints: number;
  groupPoints: number;
  rank: number;
  firstCount: number;
  secondCount: number;
  thirdCount: number;
  portalAccess: boolean;
  status?: 'ACTIVE' | 'DISABLED';
  provisioningStatus?: 'PENDING' | 'PROVISIONED' | 'FAILED' | 'AWAITING_MANAGER';
  invitationStatus?:
    | 'PENDING'
    | 'READY_TO_SEND'
    | 'MANUALLY_SENT'
    | 'ACTIVATED'
    | 'EXPIRED'
    | 'REVOKED'
    | 'SENT'
    | 'FAILED'
    | 'DELIVERED';
  invitationExpiresAt?: string;
  invitationProvider?: string;
  invitationSentAt?: string;
  lastDeliveryError?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type CompetitionType = 'SOLO' | 'GROUP';
export type CompetitionPerformanceMode = 'STAGE' | 'OFF_STAGE';
export type CompetitionStatus = 'SCHEDULED' | 'IN_PROGRESS' | 'MARKS_ENTERED' | 'PUBLISHED';
export type CompetitionScheduleStatus = 'SCHEDULED' | 'LIVE' | 'COMPLETED';

export interface JudgingCriterion {
  id: string;
  name: string;
  maxMarks: number;
}

export interface Competition {
  id: string;
  code: string; // e.g. CMP-01
  name: string;
  categoryId: string;
  categoryName: string;
  type: CompetitionType;
  performanceMode?: CompetitionPerformanceMode; // Explicit classification independent of venue
  groupSize?: number; // Members per group; leader-only registration
  entriesCount: number;
  stageId: string;
  stageName: string;
  assignedJudges: string[];
  status: CompetitionStatus;
  /** Operational timetable state, separate from the judging/result workflow. */
  scheduleStatus?: CompetitionScheduleStatus;
  date: string;
  timeSlot: string;
  durationMinutes: number;
  /** Optional admin-entered total event duration (minutes). Null/undefined indicates duration has not been set yet. */
  configuredDurationMinutes?: number | null;
  maxEntriesPerTeam: number;
  criteria: JudgingCriterion[];
}

export interface Participant {
  id: string;
  bib: string; // e.g. #1042
  name: string;
  /** Participant's place / locality shown below the name on the ID card. */
  place?: string;
  email: string;
  phone: string;
  teamId: string;
  teamCode: string;
  teamName: string;
  categoryId: string;
  categoryName: string;
  classGrade: string;
  division?: string; // Legacy field retained for backwards-compatible reads only
  dob: string;
  photoUrl: string;
  registeredEventIds: string[];
  idStatus: 'GENERATED' | 'PENDING';
  remarks?: string;
  participantRemarks?: string;
}

export interface Registration {
  id: string;
  code: string; // e.g. REG-8821
  participantId?: string;
  participantName: string;
  teamId: string;
  teamCode: string;
  teamName: string;
  categoryId: string;
  categoryName: string;
  competitionId: string;
  competitionName: string;
  type: CompetitionType;
  chestNumber: string;
  status: 'APPROVED' | 'PENDING' | 'REJECTED' | 'CANCELLED';
  groupMembers?: string[]; // Legacy full-roster groups remain readable
  groupMemberIds?: string[]; // Additional participants in new groups; no individual score credit
  groupMemberSnapshots?: Array<{ id: string; name: string; bib: string }>;
  groupLeaderId?: string; // Member representing a group, no individual credit
  groupSize?: number; // Declared member count at registration time
  registeredAt: string;
}

export type StageMode = 'STAGE' | 'OFF_STAGE' | 'BOTH';

export interface Stage {
  id: string;
  code: string; // e.g. STG-01
  name: string;
  venue: string;
  stageMode?: StageMode;
  capacity: number;
  managerName: string;
  managerPhone: string;
  audioVisualStatus: 'OPERATIONAL' | 'STANDBY' | 'MAINTENANCE';
  currentEvent?: string;
  nextEvent?: string;
}

export interface ScheduleSlot {
  id: string;
  competitionId: string;
  competitionName: string;
  categoryName: string;
  type: CompetitionType;
  stageId: string;
  stageName: string;
  date: string;
  startTime: string;
  endTime: string;
  status: 'SCHEDULED' | 'LIVE' | 'COMPLETED' | 'DELAYED';
}

export interface ParticipantScore {
  registrationId: string;
  participantName: string;
  bib: string;
  teamCode: string;
  teamName: string;
  criteriaMarks: Record<string, number>; // criterionId -> marks
  totalMarks: number;
  remarks?: string;
  disqualified?: boolean;
}

import { Grade } from '@/domain/scoring';
import { ResultStatus, PointsLedgerEntry } from '@/domain/ledger';

export type { Grade, ResultStatus, PointsLedgerEntry };

export interface MarkEntry {
  id: string;
  competitionId: string;
  competitionName: string;
  competitionCode: string;
  categoryName: string;
  type: CompetitionType;
  judgeName: string;
  judgePhone: string;
  accessCode: string; // e.g. JRY-8291
  secretHash: string; // SHA-256 hash (never plaintext)
  salt: string;
  expiresAt?: string;
  issuedAt?: string;
  revoked?: boolean;
  status: 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED' | 'EXPIRED' | 'REVOKED';
  submittedAt?: string;
  verificationHash?: string;
  scores: ParticipantScore[];
}

export interface ResultRank {
  rank: 1 | 2 | 3 | null;
  registrationId: string;
  codeLetter?: string;
  bib: string;
  candidateName: string;
  teamId: string;
  teamCode: string;
  teamName: string;
  teamColor: string;
  score: number;
  grade: Grade; // 'A+' | 'A' | 'B' | 'C' | 'NO_GRADE'
  officialPoints: number; // Exact matrix lookup points
  totalEarnedPoints: number; // Backward compatibility alias
}

export interface CompetitionResult {
  id: string;
  competitionId: string;
  competitionCode: string;
  competitionName: string;
  categoryName: string;
  type: CompetitionType;
  stageName: string;
  marksStatus: 'COMPLETE' | 'PARTIAL';
  resultStatus: ResultStatus; // 'DRAFT' | 'AWAITING_MARKS' | 'READY_FOR_REVIEW' | 'READY_TO_PUBLISH' | 'PUBLISHED' | 'REVISION_REQUIRED'
  publishedDate?: string;
  announced?: boolean;
  announcedAt?: string;
  announcedBy?: string;
  ranks: ResultRank[];
  posterReleased: boolean;
  posterConfig?: PosterConfig;
  posterDraftConfig?: PosterConfig;
  posterPublishedConfig?: PosterConfig;
  scoringProfileId?: string;
  scoringProfileVersion?: number;
}

export interface PosterConfig {
  aspectRatio: '1:1' | '4:5' | '9:16';
  fontFamily: string;
  fontSize: 'standard' | 'large' | 'compact';
  fontWeight: string;
  colorPreset: 'royal' | 'crimson' | 'emerald' | 'monochrome';
  customTitle?: string;
  version?: 2;
  backgroundColor?: string;
  accentColor?: string;
  textColor?: string;
  backgroundImage?: string;
  backgroundOpacity?: number;
  decoration?: 'arches' | 'confetti' | 'minimal';
  elements?: PosterElement[];
  /** Reusable row template repeated for every published winner. */
  winnerContainer?: PosterWinnerContainer;
  /** Display style for the reusable winner position label. */
  winnerPositionFormat?: 'padded-place' | 'padded' | 'number' | 'word' | 'place-word' | 'prize-word' | 'ordinal' | 'roman' | 'dots';
}

export type PosterWinnerField = 'position' | 'name' | 'team';

export interface PosterWinnerLayer {
  id: string;
  field: PosterWinnerField;
  label: string;
  type: 'text';
  text: string;
  /** Position and size are percentages within a single repeated winner row. */
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: string;
  fontWeight: '400' | '600' | '800';
  color: string;
  align: 'left' | 'center' | 'right';
}

export interface PosterWinnerContainer {
  /** Overall region, expressed as percentages of the poster canvas. */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Gap between repeated rows, expressed as percentage points of canvas height. */
  rowGap: number;
  layers: PosterWinnerLayer[];
}

export type PosterField = 'text' | 'festivalName' | 'institutionName' | 'competitionName' | 'categoryName' | 'competitionCode' | 'rank1.name' | 'rank1.team' | 'rank1.grade' | 'rank1.score' | 'rank2.name' | 'rank2.team' | 'rank2.grade' | 'rank2.score' | 'rank3.name' | 'rank3.team' | 'rank3.grade' | 'rank3.score';

export interface PosterElement {
  id: string;
  type: 'text' | 'image';
  label: string;
  field: PosterField;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize: number;
  fontFamily: string; // Google font name, or legacy sans/serif/mono value
  fontWeight: '400' | '600' | '800';
  color: string;
  align: 'left' | 'center' | 'right';
  image?: string;
}

export interface PosterTemplate {
  id: string;
  name: string;
  /** Current editable draft. */
  config: PosterConfig;
  /** Immutable snapshot currently served by the public poster gallery. */
  releasedConfig?: PosterConfig;
  /** Public templates are reusable for every officially published competition. */
  released?: boolean;
  releasedAt?: string;
  updatedAt?: string;
}

export type FestivalLocale = 'en' | 'ml' | 'ar';

export type PublicSectionKey =
  | 'hero'
  | 'championship'
  | 'results'
  | 'schedule'
  | 'topScorers'
  | 'posters'
  | 'gallery'
  | 'stages'
  | 'directory';

export type PublicPageKey =
  | 'results'
  | 'championship'
  | 'schedule'
  | 'gallery'
  | 'participantLogin';

export interface ThemeNavCustomLink {
  id: string;
  label: string;
  href: string;
  openInNewTab?: boolean;
}

export type WidgetAnimationPreset =
  | 'none'
  | 'fade-in'
  | 'slide-up'
  | 'slide-down'
  | 'slide-left'
  | 'slide-right'
  | 'zoom-in'
  | 'float-slow'
  | 'swing-pendulum'
  | 'pulse-glow'
  | 'shimmer-text'
  | 'spin-360'
  | 'spin-reverse'
  | 'spin-tilt'
  | 'flip-3d'
  | 'coin-spin-y'
  | 'levitate-tilt'
  | 'orbit-drift'
  | 'ken-burns'
  | 'breathe-zoom'
  | 'bounce-float'
  | 'wobble-playful'
  | 'heartbeat-pulse'
  | 'rubber-snap'
  | 'flip-in-y'
  | 'blur-focus-in'
  | 'rotate-pop-in';

export interface WidgetAnimationConfig {
  preset: WidgetAnimationPreset;
  durationMs?: number;
  delayMs?: number;
  iteration?: 'once' | 'infinite';
}

export type ThemeBuilderWidgetType =
  | 'heading'
  | 'text'
  | 'image'
  | 'button'
  | 'spacer'
  | 'video'
  | 'feature-card'
  | 'countdown'
  | 'badge'
  | 'divider';

export type BuilderDeviceMode = 'desktop' | 'tablet' | 'mobile';

export interface ResponsiveVisibilityFlags {
  hideOnDesktop?: boolean;
  hideOnTablet?: boolean;
  hideOnMobile?: boolean;
}

export interface ResponsivePositionOverride {
  positionMode?: 'flow' | 'free';
  posX?: number;
  posY?: number;
  offsetX?: number;
  offsetY?: number;
  zIndex?: number;
  opacity?: number;
  scalePercent?: number;
  widthPct?: number;
  maxHeightPx?: number;
  layer?: 'stage' | 'behind-text' | 'in-front';
  align?: 'left' | 'center' | 'right';
  padTopPx?: number;
  padBottomPx?: number;
  padLeftPx?: number;
  padRightPx?: number;
}

export type DeviceOverrideMap = Partial<Record<'tablet' | 'mobile', ResponsivePositionOverride>>;

export interface ThemeBuilderWidget extends ResponsiveVisibilityFlags {
  id: string;
  type: ThemeBuilderWidgetType;
  visible?: boolean;
  align?: 'left' | 'center' | 'right';
  // Text / Heading / Button / Card content + localized variants
  text?: string;
  localizedText?: Partial<Record<FestivalLocale, string>>;
  headingTag?: 'h1' | 'h2' | 'h3';
  fontFamily?: string;
  fontSize?: 'xs' | 'sm' | 'base' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl';
  fontWeight?: '400' | '600' | '700' | '800';
  textColor?: string;
  backgroundColor?: string;
  borderColor?: string;
  textGradient?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  // Image properties
  imageUrl?: string;
  imageAlt?: string;
  imageWidthPct?: number; // 15 - 100
  imageMaxHeightPx?: number; // 40 - 900
  objectFit?: 'contain' | 'cover';
  borderRadius?: 'none' | 'md' | 'xl' | 'full';
  dropShadow?: boolean;
  /** Position mode: 'flow' keeps grid flow + X/Y offset; 'free' places anywhere inside container by X%/Y%. */
  positionMode?: 'flow' | 'free';
  /** Percentage coordinates (-20 to 120) when positionMode is 'free'. */
  posX?: number;
  /** Vertical percentage position (-20 to 120) when positionMode is 'free'. */
  posY?: number;
  /** Position offsets in px (-1200 to +1200) for adjusting placement anywhere (works with or without animations). */
  offsetX?: number;
  offsetY?: number;
  /** Stacking layer order (-20 to 100). Lower values sit behind higher-layer text/elements. */
  zIndex?: number;
  /** Opacity percentage (10 to 100, default 100). */
  opacity?: number;
  /** Per-device tablet/mobile overrides for position, size, and stacking order. */
  responsiveOverrides?: DeviceOverrideMap;
  // Button / Card link properties
  href?: string;
  buttonVariant?: 'solid' | 'outline' | 'glow';
  // Video / Replay card properties
  videoUrl?: string;
  videoTitle?: string;
  videoBadge?: string;
  isLiveBadge?: boolean;
  // Feature / Stage / Bulletin card properties
  eyebrow?: string;
  subtitle?: string;
  ctaLabel?: string;
  cardLayout?: 'vertical' | 'horizontal';
  // Countdown widget properties
  targetDate?: string;
  countdownLabel?: string;
  // Spacer height
  spacerHeightPx?: number;
  // Animation config
  animation?: WidgetAnimationConfig;
}

export type ThemeBuilderSectionPlacement =
  | 'above-hero'
  | 'hero-right'
  | 'after-hero'
  | 'after-results'
  | 'before-footer';

export interface ThemeBuilderSection extends ResponsiveVisibilityFlags {
  id: string;
  title: string;
  placement: ThemeBuilderSectionPlacement;
  columns: 1 | 2 | 3;
  visible?: boolean;
  backgroundColor?: string;
  gradientEndColor?: string;
  textColor?: string;
  borderColor?: string;
  backgroundImageUrl?: string;
  maxWidth?: 'narrow' | 'medium' | 'wide' | 'full';
  borderRadius?: 'none' | 'md' | 'xl' | '2xl';
  padding?: 'sm' | 'md' | 'lg';
  padTopPx?: number;
  padBottomPx?: number;
  padLeftPx?: number;
  padRightPx?: number;
  responsiveOverrides?: DeviceOverrideMap;
  gap?: 'sm' | 'md' | 'lg';
  animateOnScroll?: boolean;
  widgets: ThemeBuilderWidget[];
}

export interface BuiltInSectionStyleConfig {
  backgroundColor?: string;
  gradientEndColor?: string;
  textColor?: string;
  mutedTextColor?: string;
  cardBgColor?: string;
  cardTextColor?: string;
  cardBorderColor?: string;
  accentColor?: string;
  eyebrow?: string;
  heading?: string;
  subtitle?: string;
}

export interface StageEditorialDetail {
  subtitle?: string;
  description?: string;
}

export interface LocalizedThemeContent {
  festivalName?: string;
  institutionName?: string;
  location?: string;
  tagline?: string;
  heroBannerText?: string;
}

export interface ThemeExpositionBlock extends ResponsiveVisibilityFlags {
  id: string;
  heading?: string;
  body?: string;
  backgroundColor?: string;
  textColor?: string;
  align?: 'left' | 'center' | 'right';
  offsetX?: number;
  offsetY?: number;
  zIndex?: number;
  responsiveOverrides?: DeviceOverrideMap;
}

export interface ThemeExpositionConfig {
  enabled?: boolean;
  eyebrow?: string;
  heading?: string;
  body?: string;
  headingFont?: string;
  bodyFont?: string;
  backgroundColor?: string;
  textColor?: string;
  containerWidth?: 'narrow' | 'medium' | 'wide';
  textAlign?: 'left' | 'center' | 'right';
  blocks?: ThemeExpositionBlock[];
}

export interface DeviceResponsiveConfig {
  heroTitleSizePx?: number;
  heroBodySizePx?: number;
  section2HeadingSizePx?: number;
  section2BodySizePx?: number;
  heroTextAlign?: 'left' | 'center';
  section2TextAlign?: 'left' | 'center' | 'right';
  heroPadding?: 'compact' | 'normal' | 'spacious';
  heroPadTopPx?: number;
  heroPadBottomPx?: number;
  heroPadLeftPx?: number;
  heroPadRightPx?: number;
  hideHeroArtwork?: boolean;
  hideHeroRibbon?: boolean;
  hideHeroText?: boolean;
  hideHeroBadge?: boolean;
  hideHeroTagline?: boolean;
  hideHeroBannerText?: boolean;
  hideHeroChips?: boolean;
  hideHeroCtas?: boolean;
  heroArtworkLayer?: 'stage' | 'behind-text' | 'in-front';
  heroArtworkPosX?: number;
  heroArtworkPosY?: number;
  heroArtworkScalePercent?: number;
  heroArtworkOffsetX?: number;
  heroArtworkOffsetY?: number;
  heroArtworkOpacity?: number;
  heroArtworkZIndex?: number;
  heroTextOffsetX?: number;
  heroTextOffsetY?: number;
  heroTextZIndex?: number;
}

export interface ThemeResponsiveSettings {
  desktop?: DeviceResponsiveConfig;
  tablet?: DeviceResponsiveConfig;
  mobile?: DeviceResponsiveConfig;
}

export type SocialPlatformKey = 'instagram' | 'youtube' | 'facebook' | 'x';

export interface SocialMediaLinkSetting {
  enabled?: boolean;
  url?: string;
}

export type ThemeSocialLinksConfig = Partial<Record<SocialPlatformKey, SocialMediaLinkSetting>>;

export interface HeroRibbonTrackSetting {
  enabled?: boolean;
  backgroundColor?: string;
  textColor?: string;
  imageUrl?: string;
  /** Individual ribbon zoom percentage (50-220, default 100). */
  scalePercent?: number;
  /** Individual ribbon tilt angle in degrees (-15 to +15). */
  rotationDeg?: number;
  /** Horizontal shift in px (-200 to +200). */
  offsetX?: number;
  /** Vertical shift in px (-200 to +200). */
  offsetY?: number;
}

export interface HeroArtworkItem extends ResponsiveVisibilityFlags {
  id: string;
  url: string;
  alt?: string;
  /** Layer placement inside Hero: 'stage' (right column), 'behind-text' (behind Hero text), or 'in-front' (over Hero). */
  layer?: 'stage' | 'behind-text' | 'in-front';
  /** Free-canvas percentage position (-20 to 120) used when layer is 'behind-text' or 'in-front'. */
  posX?: number;
  posY?: number;
  /** Width percentage within the hero stage/container (10-140, default 85). */
  widthPct?: number;
  /** Max height in px (40-900, default 320). */
  maxHeightPx?: number;
  /** Horizontal position adjustment in px (-1200 to +1200). */
  offsetX?: number;
  /** Vertical position adjustment in px (-1200 to +1200). */
  offsetY?: number;
  /** Layer z-index (-20 to 100). */
  zIndex?: number;
  /** Opacity percentage (10 to 100, default 100). */
  opacity?: number;
  dropShadow?: boolean;
  animation?: WidgetAnimationConfig;
  /** Per-device tablet/mobile overrides for position, size, layer, and stacking order. */
  responsiveOverrides?: DeviceOverrideMap;
}

export interface FestivalRecord {
  id: string;
  slug: string;
  name: string;
  year: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  isDefault: boolean;
  isLegacyRoot: boolean;
  /** When true, the Festival Admin may access the Elementor Theme Builder for this festival. */
  themeBuilderEnabled?: boolean;
  adminUid?: string;
  adminEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FestivalOperationalStats {
  categories: number;
  teams: number;
  participants: number;
  competitions: number;
  registrations: number;
  judges: number;
  results: number;
  publishedResults: number;
}

export interface FestivalAdminSummary {
  uid?: string;
  email?: string;
  displayName?: string;
  status?: 'ACTIVE' | 'DISABLED' | 'PENDING';
  disabled?: boolean;
  staffCount: number;
  teamManagerCount: number;
}

export interface FestivalProfileSummary {
  institutionName?: string;
  timezone?: string;
  defaultLocale?: FestivalLocale;
  enabledLocales?: FestivalLocale[];
  scoringProfileId?: string;
  scoringProfileName?: string;
}

export interface FestivalConsoleRecord extends FestivalRecord {
  stats?: FestivalOperationalStats;
  adminInfo?: FestivalAdminSummary;
  profile?: FestivalProfileSummary;
}

export interface FestivalStaffMemberSummary {
  uid: string;
  email: string;
  displayName?: string;
  role: 'ADMIN' | 'TEAM_MANAGER' | 'GREEN_ROOM_STAFF';
  teamId?: string;
  teamName?: string;
  status: 'ACTIVE' | 'DISABLED' | 'PENDING';
  disabled: boolean;
  createdAt?: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  actorId?: string;
  actorEmail?: string;
  actorRole?: string;
  targetCollection?: string;
  targetDocId?: string;
  details?: Record<string, unknown>;
  timestamp: string;
}

export interface PublicThemeSettings {
  /** Public visibility for house-wise championship standings; missing legacy values default to visible. */
  showHouseChampionshipLeaderboard?: boolean;
  /** When true, competition registrations (create, modify, cancel) are locked for both Team Managers and Admins. */
  registrationLocked?: boolean;
  /** Default per-team registration cap applied to newly created competitions when configured in bulk. */
  defaultMaxEntriesPerTeam?: number;
  festivalName: string;
  /** Only the official festival name text uses this font. */
  festivalNameFont?: string;
  institutionName: string;
  /** Physical campus / venue location displayed in the hero Location card. */
  location?: string;
  /** Inclusive local calendar dates in configured festival timezone (YYYY-MM-DD). */
  festivalStartDate?: string;
  festivalEndDate?: string;
  /** IANA timezone for festival status/dates; defaults to Asia/Kolkata when omitted. */
  timezone?: string;
  tagline: string;
  year: string;
  primaryColor: string; // e.g. #2563EB or custom
  secondaryColor: string; // e.g. #111111 or dark slate
  accentColor: string; // e.g. #D97706 or gold
  headingFont: string; // 'Montserrat' | 'Outfit' | 'Inter' | 'Playfair Display'
  bodyFont: string; // 'Montserrat' | 'Inter'
  fontFamily: string; // fallback alias
  backgroundStyle: 'clean-white' | 'subtle-pattern' | 'festive-aurora' | 'gradient-mesh';
  cardStyle: 'elevated' | 'glassmorphism' | 'bordered' | 'minimal';
  containerMode?: 'full-bleed' | 'boxed' | 'floating';
  heroLayout?: 'split' | 'centered' | 'compact';
  containerRadius?: 'sharp' | 'rounded' | 'pill';
  containerBorderStyle?: 'subtle' | 'accent' | 'none';
  surfaceColor?: string;
  showHeroBadge?: boolean;
  showHeroStats?: boolean;
  /** Comprehensive Text & Surface Color Overrides (all optional hex colors). */
  textColor?: string;
  mutedTextColor?: string;
  navStyle?: 'solid' | 'transparent-overlay' | 'glass';
  navBgColor?: string;
  navTextColor?: string;
  navActiveColor?: string;
  navCtaBgColor?: string;
  navCtaTextColor?: string;
  navCtaBorderColor?: string;
  navCtaStyle?: 'solid' | 'outline' | 'glass' | 'soft';
  navCtaShape?: 'default' | 'pill' | 'rounded' | 'square';
  navCtaDisplay?: 'icon-and-label' | 'icon-only';
  /** Official Participant ID Card custom palette & preset. */
  idCardPreset?: 'crimson' | 'match-theme' | 'emerald' | 'sapphire' | 'plum' | 'obsidian' | 'custom';
  idCardHeaderColor?: string;
  idCardAccentColor?: string;
  idCardFooterColor?: string;
  idCardBgColor?: string;
  heroTitleColor?: string;
  heroTaglineColor?: string;
  heroBodyColor?: string;
  heroAccentLine?: string;
  heroAccentGradientFrom?: string;
  heroAccentGradientTo?: string;
  heroOverlayColor?: string;
  heroOverlayOpacity?: number;
  heroHeightMode?: 'standard' | 'compact' | 'fullscreen';
  heroNoiseTexture?: boolean;
  heroBadgeBgColor?: string;
  heroBadgeTextColor?: string;
  heroBadgeBorderColor?: string;
  heroChipBgColor?: string;
  heroChipBorderColor?: string;
  heroPrimaryCtaBgColor?: string;
  heroPrimaryCtaTextColor?: string;
  heroPrimaryCtaHref?: string;
  heroSecondaryCtaTextColor?: string;
  heroSecondaryCtaBorderColor?: string;
  heroSecondaryCtaHref?: string;
  heroSecondaryCtaVariant?: 'outline' | 'hand-drawn';
  sectionHeadingColor?: string;
  sectionBodyColor?: string;
  cardBgColor?: string;
  cardTextColor?: string;
  cardBorderColor?: string;
  footerBgColor?: string;
  footerTextColor?: string;
  footerAccentColor?: string;
  footerOrganizerNote?: string;
  /** Custom bottom copyright text in Footer (falls back to © Year Festival Name when blank). */
  footerCopyrightText?: string;
  /** Optional custom navigation links displayed in Desktop Header & Mobile More Drawer. */
  headerCustomLinks?: ThemeNavCustomLink[];
  /** Optional custom links displayed in Public Footer. */
  footerCustomLinks?: ThemeNavCustomLink[];
  galleryLayout?: 'grid' | 'masonry';
  sectionOrder?: PublicSectionKey[];
  sectionStyles?: Partial<Record<PublicSectionKey, BuiltInSectionStyleConfig>>;
  stageDescriptions?: Record<string, StageEditorialDetail>;
  /** Visual /public-grade Hero backdrop, title artwork, halo, marquee ribbon, and exposition band. */
  heroBackdropStyle?: 'gradient' | 'halftone' | 'custom-image';
  heroBackgroundImageUrl?: string;
  heroTitleImageUrl?: string;
  heroArtworkUrl?: string;
  /** Explicitly hide/remove the primary/default hero artwork even on legacy fests. */
  hideHeroPrimaryArtwork?: boolean;
  heroArtworkAnimation?: WidgetAnimationConfig;
  heroArtworkLayer?: 'stage' | 'behind-text' | 'in-front';
  heroArtworkPosX?: number;
  heroArtworkPosY?: number;
  heroArtworkScalePercent?: number;
  heroArtworkOffsetX?: number;
  heroArtworkOffsetY?: number;
  heroArtworkOpacity?: number;
  heroArtworkZIndex?: number;
  heroTextOffsetX?: number;
  heroTextOffsetY?: number;
  heroTextZIndex?: number;
  heroArtworks?: HeroArtworkItem[];
  heroPrimaryCtaLabel?: string;
  heroSecondaryCtaLabel?: string;
  heroShowHalo?: boolean;
  heroRibbonEnabled?: boolean;
  heroRibbonText?: string;
  /** Overall zoom percentage across all hero ribbons (50-220, default 100). */
  heroRibbonScalePercent?: number;
  /** Overall horizontal offset across all hero ribbons (-200 to +200 px). */
  heroRibbonOffsetX?: number;
  /** Overall vertical offset across all hero ribbons (-200 to +200 px). */
  heroRibbonOffsetY?: number;
  heroRibbonTracks?: HeroRibbonTrackSetting[];
  themeExposition?: ThemeExpositionConfig;
  responsive?: ThemeResponsiveSettings;
  logoUrl?: string;
  /** Optional custom title shown in browser tabs and website link previews (defaults to Festival Name | Institution). */
  siteTitle?: string;
  /** Optional description shown below the website link in search & social previews (defaults to tagline/hero text). */
  siteDescription?: string;
  /** Optional custom website link / browser tab icon URL (falls back to logoUrl when omitted). */
  faviconUrl?: string;
  /** Festival Name PNG / Wordmark artwork displayed in Public Header & Footer instead of text title when set. */
  brandWordmarkUrl?: string;
  /** Optional separate Footer Festival Name PNG override (falls back to brandWordmarkUrl when blank). */
  footerBrandWordmarkUrl?: string;
  /** Display height in px for Header/Footer Festival Name PNG (clamped 24-64, default 36). */
  brandWordmarkHeightPx?: number;
  /** Configurable Footer Social Media links & visibility (Instagram, YouTube, Facebook, X). */
  socialLinks?: ThemeSocialLinksConfig;
  heroBannerText: string;
  /** Supported public locales and localized text overrides (English, Malayalam, Arabic). */
  defaultLocale?: FestivalLocale;
  enabledLocales?: FestivalLocale[];
  localizedContent?: Partial<Record<FestivalLocale, LocalizedThemeContent>>;
  /** Per-section Home page visibility toggles; omitted flags default to visible. */
  publicSections?: Partial<Record<PublicSectionKey, boolean>>;
  /** Dedicated per-subpage & navigation visibility toggles (independent of Home sections). */
  publicPages?: Partial<Record<PublicPageKey, boolean>>;
  /** Super Admin Elementor-style sections, containers, animated images, and extra text blocks. */
  builderSections?: ThemeBuilderSection[];
  updatedAt?: string;
  updatedBy?: string;
}

export type GreenRoomContestantStatus = 'CHECKED_IN' | 'ON_STAGE' | 'COMPLETED' | 'ABSENT';
export type GreenRoomReportingStatus = 'OPEN' | 'REPORTING_CLOSED' | 'CODES_ALLOCATED';
export type GreenRoomReportStatus = 'REPORTED' | 'ABSENT';

export interface GreenRoomAssignment {
  id: string; // `${competitionId}_${registrationId}`
  competitionId: string;
  competitionCode: string;
  competitionName: string;
  categoryId: string;
  categoryName: string;
  stageId: string;
  stageName: string;
  registrationId: string;
  registrationCode: string;
  participantId?: string;
  participantName: string;
  teamId: string;
  teamCode: string;
  teamName: string;
  chestNumber: string;
  type: CompetitionType;
  groupMembers?: string[];
  codeLetter: string; // A..Z, AA..ZZ
  codeIndex: number; // 0..701
  status: GreenRoomContestantStatus;
  checkedInAt: string;
  checkedInBy: string; // UID
  checkedInByRole: 'ADMIN' | 'GREEN_ROOM_STAFF';
  notes?: string;
  reassignedFrom?: string;
  reassignedAt?: string;
  reassignmentReason?: string;
  createdAt: string;
  updatedAt: string;
}

