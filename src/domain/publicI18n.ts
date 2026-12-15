import type { CSSProperties } from 'react';
import {
  DEFAULT_FESTIVAL_NAME_FONT,
  festivalNameFontFamily,
  resolveGoogleFontFamily,
} from '@/domain/festivalFonts';
import {
  DEFAULT_PUBLIC_PAGES,
  DEFAULT_PUBLIC_SECTIONS,
  SUPPORTED_FESTIVAL_LOCALES,
  isValidFestivalLocale,
  isValidHexColor,
} from '@/domain/platformConfig';
import type {
  BuilderDeviceMode,
  DeviceOverrideMap,
  FestivalLocale,
  PublicPageKey,
  PublicSectionKey,
  PublicThemeSettings,
  ResponsivePositionOverride,
  ResponsiveVisibilityFlags,
  ThemeBuilderWidget,
  WidgetAnimationConfig,
  WidgetAnimationPreset,
} from '@/types/fest';

export interface LocaleMeta {
  code: FestivalLocale;
  label: string;
  nativeLabel: string;
  dir: 'ltr' | 'rtl';
}

export const FESTIVAL_LOCALE_META: Record<FestivalLocale, LocaleMeta> = {
  en: { code: 'en', label: 'English', nativeLabel: 'English', dir: 'ltr' },
  ml: { code: 'ml', label: 'Malayalam', nativeLabel: 'മലയാളം', dir: 'ltr' },
  ar: { code: 'ar', label: 'Arabic', nativeLabel: 'العربية', dir: 'rtl' },
};

export interface ColorThemePreset {
  id: string;
  name: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  surfaceColor: string;
}

export const CURATED_COLOR_PRESETS: readonly ColorThemePreset[] = [
  {
    id: 'editorial-charcoal',
    name: 'Editorial Charcoal & Gold',
    primaryColor: '#B93829',
    secondaryColor: '#C63D2F',
    accentColor: '#E6B450',
    surfaceColor: '#1E1B19',
  },
  {
    id: 'royal-ruby',
    name: 'Royal Ruby & Gold',
    primaryColor: '#86152C',
    secondaryColor: '#BA1912',
    accentColor: '#FDBF0F',
    surfaceColor: '#1B090B',
  },
  {
    id: 'sapphire-amber',
    name: 'Sapphire & Amber',
    primaryColor: '#1E3A8A',
    secondaryColor: '#2563EB',
    accentColor: '#F59E0B',
    surfaceColor: '#0A1633',
  },
  {
    id: 'emerald-gold',
    name: 'Emerald & Crescent Gold',
    primaryColor: '#064E3B',
    secondaryColor: '#059669',
    accentColor: '#FBBF24',
    surfaceColor: '#04261E',
  },
  {
    id: 'plum-rose',
    name: 'Royal Plum & Coral',
    primaryColor: '#4C1D95',
    secondaryColor: '#7C3AED',
    accentColor: '#FB7185',
    surfaceColor: '#16092B',
  },
  {
    id: 'slate-teal',
    name: 'Midnight Slate & Sky',
    primaryColor: '#0F172A',
    secondaryColor: '#0D9488',
    accentColor: '#38BDF8',
    surfaceColor: '#091322',
  },
];

export interface PublicSectionMeta {
  title: string;
  description: string;
  scopeKind: 'page-and-section' | 'home-section' | 'feature';
  scopeBadge: string;
  targetSummary: string;
  whenOffText: string;
}

export interface PublicPageMeta {
  title: string;
  routeHint: string;
  description: string;
  whenOffText: string;
}

export const PUBLIC_PAGE_LABELS: Record<PublicPageKey, PublicPageMeta> = {
  results: {
    title: 'Results & Scorecards Page',
    routeHint: '/directory & /competition/[id]',
    description: 'Published competition results directory and individual scorecards',
    whenOffText: 'Blocks /directory & /competition/[id] pages and removes Results from Header, Bottom Nav & Footer.',
  },
  championship: {
    title: 'Team Points Page',
    routeHint: '/championship',
    description: 'Dedicated team standings, podium and division leaderboard page',
    whenOffText: 'Blocks /championship page and removes Team Points from Header, Bottom Nav & Footer.',
  },
  schedule: {
    title: 'Schedule & Programme Page',
    routeHint: '/schedule',
    description: 'Dedicated 3-tab Stages, Programs and Competitions timetable page',
    whenOffText: 'Blocks /schedule page and removes Schedule from Header, Bottom Nav & Footer.',
  },
  gallery: {
    title: 'Photo Gallery Page',
    routeHint: '/gallery',
    description: 'Full photo albums and lightbox showcase page',
    whenOffText: 'Blocks /gallery page and removes Gallery from Header, More Drawer & Footer.',
  },
  participantLogin: {
    title: 'Participant Portal Login',
    routeHint: '/participant/login',
    description: 'Participant chest-number sign-in page and top-bar CTA button',
    whenOffText: 'Blocks /participant/login and removes Participant Login buttons from Header, More Drawer & Footer.',
  },
};

export const PUBLIC_SECTION_LABELS: Record<PublicSectionKey, PublicSectionMeta> = {
  hero: {
    title: 'Hero Banner',
    description: 'Festival title banner, dates badge, and primary action buttons',
    scopeKind: 'home-section',
    scopeBadge: 'Home Section Only',
    targetSummary: 'Home Page (Top Hero)',
    whenOffText: 'Hides top Hero banner on Home page only.',
  },
  championship: {
    title: 'Home Standings Section',
    description: "Who's leading leaderboard section on the Home page",
    scopeKind: 'home-section',
    scopeBadge: 'Home Section Only',
    targetSummary: 'Home Page (Leaderboard Band) — Team Points sub-page is controlled separately above.',
    whenOffText: 'Hides standings section on Home page only (Team Points page toggle controls /championship).',
  },
  results: {
    title: 'Home Results Console & Latest Results',
    description: 'Quick Competition Result Finder and Latest Results cards on Home',
    scopeKind: 'home-section',
    scopeBadge: 'Home Section Only',
    targetSummary: 'Home Page (Finder & Latest Results) — Results page is controlled separately above.',
    whenOffText: 'Hides Quick Finder & Latest Results on Home page only (Results page toggle controls /directory).',
  },
  schedule: {
    title: 'Home Schedule Preview Section',
    description: 'Schedule summary band on the Home page',
    scopeKind: 'home-section',
    scopeBadge: 'Home Section Only',
    targetSummary: 'Home Page (Schedule Band) — Schedule sub-page is controlled separately above.',
    whenOffText: 'Hides Schedule preview band on Home page only (Schedule page toggle controls /schedule).',
  },
  stages: {
    title: 'Themed Stages Showcase',
    description: 'Numbered editorial stage cards with theme descriptions and subtitles',
    scopeKind: 'home-section',
    scopeBadge: 'Home Section Only',
    targetSummary: 'Home Page (Themed Stages Band)',
    whenOffText: 'Hides Themed Stages showcase on Home page only.',
  },
  topScorers: {
    title: 'Individual Top Scorers',
    description: 'Top-performing participants ranked across ratified results',
    scopeKind: 'home-section',
    scopeBadge: 'Home Section Only',
    targetSummary: 'Home Page (Top Scorers Band)',
    whenOffText: 'Hides Top Scorers showcase on Home page only.',
  },
  posters: {
    title: 'Official Result Posters',
    description: 'Downloadable result poster buttons on published results & scorecards',
    scopeKind: 'feature',
    scopeBadge: 'Feature Action',
    targetSummary: 'Download Poster buttons on Home, Results (/directory) & Scorecards',
    whenOffText: 'Hides Poster Download buttons across Home, Results & Competition Scorecard.',
  },
  gallery: {
    title: 'Home Gallery Preview Section',
    description: 'Photo grid / masonry preview band on the Home page',
    scopeKind: 'home-section',
    scopeBadge: 'Home Section Only',
    targetSummary: 'Home Page (Gallery Preview Band) — Gallery page is controlled separately above.',
    whenOffText: 'Hides Gallery preview band on Home page only (Gallery page toggle controls /gallery).',
  },
  directory: {
    title: 'Results Directory Callout Banner',
    description: 'Full-archive callout banner at the bottom of the Home page',
    scopeKind: 'home-section',
    scopeBadge: 'Home Section Only',
    targetSummary: 'Home Page (Bottom Directory Callout Card)',
    whenOffText: 'Hides only the callout card at the bottom of Home page.',
  },
};

export interface PublicTranslations {
  navHome: string;
  navGallery: string;
  navDirectory: string;
  navChampionship: string;
  navSchedule: string;
  navMore: string;
  navPosters: string;
  participantLogin: string;
  customizeTheme: string;
  languageLabel: string;
  exploreResults: string;
  teamChampionship: string;
  venuePending: string;
  datesPending: string;
  ratifiedPortal: string;
  resultsAndStandings: string;
  officialLiveStanding: string;
  houseStandings: string;
  viewAllTeams: string;
  quickResultFinder: string;
  instantTabulation: string;
  finderHelp: string;
  categoryDivision: string;
  allCategories: string;
  competitionEvent: string;
  allRatifiedEvents: string;
  finderPlaceholder: string;
  lookupButton: string;
  matchedRecord: string;
  publishedBadge: string;
  noMatchingRecord: string;
  noMatchingHint: string;
  finderPrompt: string;
  latestResultsEyebrow: string;
  latestResultsTitle: string;
  latestResultsSubtitle: string;
  allEventsTab: string;
  noResultsTitle: string;
  viewAllResults: string;
  scheduleSectionTitle: string;
  scheduleSectionSubtitle: string;
  topScorersSectionTitle: string;
  topScorersSectionSubtitle: string;
  postersSectionTitle: string;
  postersSectionSubtitle: string;
  openPostersGallery: string;
  gallerySectionTitle: string;
  gallerySectionSubtitle: string;
  openPhotoGallery: string;
  directoryBannerEyebrow: string;
  directoryBannerTitle: string;
  directoryBannerDesc: string;
  openDirectory: string;
  rankLabel: string;
  pointsLabel: string;
  gradeLabel: string;
  fullResultLabel: string;
  publishedLabel: string;
  allRightsReserved: string;
  loadingText: string;
}

export const PUBLIC_I18N: Record<FestivalLocale, PublicTranslations> = {
  en: {
    navHome: 'HOME',
    navGallery: 'GALLERY',
    navDirectory: 'RESULTS',
    navChampionship: 'TEAM POINTS',
    navSchedule: 'SCHEDULE',
    navMore: 'MORE',
    navPosters: 'POSTERS',
    participantLogin: 'Participant Login',
    customizeTheme: 'Customize Theme',
    languageLabel: 'Language',
    exploreResults: 'Explore Results',
    teamChampionship: 'Team Championship',
    venuePending: 'Venue details to be announced',
    datesPending: 'Dates not configured',
    ratifiedPortal: 'Ratified Tabulation Portal',
    resultsAndStandings: 'Results & Standings Console',
    officialLiveStanding: 'Official Live Standing',
    houseStandings: 'House Championship Standings',
    viewAllTeams: 'View All Teams',
    quickResultFinder: 'Quick Competition Result Finder',
    instantTabulation: 'Instant Tabulation',
    finderHelp: 'Filter ratified scores by festival category, competition event, or candidate chest number:',
    categoryDivision: 'Category Division',
    allCategories: 'All Categories',
    competitionEvent: 'Competition Event',
    allRatifiedEvents: 'All Ratified Events',
    finderPlaceholder: 'Search Candidate Name, Chest # (e.g., 1001), or Team...',
    lookupButton: 'Lookup',
    matchedRecord: 'Matched Ratified Record',
    publishedBadge: 'Published',
    noMatchingRecord: 'No Matching Ratified Record Found',
    noMatchingHint: 'Check the chest number or candidate name, or ensure the event result is published.',
    finderPrompt: 'Enter candidate name or chest number above, or select a category and event to lookup results.',
    latestResultsEyebrow: 'Official Convocation Tabulation',
    latestResultsTitle: 'Latest Competition Results',
    latestResultsSubtitle: 'Authenticated scorecards ratified by the festival jury across active categories.',
    allEventsTab: 'All Events',
    noResultsTitle: 'No Ratified Results Published Yet',
    viewAllResults: 'View All Published Results',
    scheduleSectionTitle: 'Stage Schedule & Live Events',
    scheduleSectionSubtitle: 'Live and upcoming stage performances across festival venues.',
    topScorersSectionTitle: 'Top Individual Scorers',
    topScorersSectionSubtitle: 'Leading contestants ranked by points accumulated in published events.',
    postersSectionTitle: 'Official Result Posters',
    postersSectionSubtitle: 'Download shareable winner posters styled for your competition results.',
    openPostersGallery: 'Open Posters Studio',
    gallerySectionTitle: 'Festival Photo Gallery',
    gallerySectionSubtitle: 'Highlights, moments, and stage highlights curated by festival media.',
    openPhotoGallery: 'Open Full Gallery',
    directoryBannerEyebrow: 'Official Published Results',
    directoryBannerTitle: 'Explore the Results Directory',
    directoryBannerDesc: 'Browse officially published competition results, view awarded grades, and access released result posters.',
    openDirectory: 'Open Results Directory',
    rankLabel: 'Rank',
    pointsLabel: 'Points',
    gradeLabel: 'Grade',
    fullResultLabel: 'Full Result',
    publishedLabel: 'Published',
    allRightsReserved: 'All rights reserved.',
    loadingText: 'Loading…',
  },
  ml: {
    navHome: 'ഹോം',
    navGallery: 'ഗാലറി',
    navDirectory: 'ഫലങ്ങൾ',
    navChampionship: 'പോയിന്റ് നില',
    navSchedule: 'ഷെഡ്യൂൾ',
    navMore: 'കൂടുതൽ',
    navPosters: 'പോസ്റ്ററുകൾ',
    participantLogin: 'പാർട്ടിസിപ്പന്റ് ലോഗിൻ',
    customizeTheme: 'തീം ക്രമീകരിക്കുക',
    languageLabel: 'ഭാഷ',
    exploreResults: 'ഫലങ്ങൾ കാണുക',
    teamChampionship: 'ടീം ചാമ്പ്യൻഷിപ്പ്',
    venuePending: 'വേദി വിവരങ്ങൾ ഉടൻ അറിയിക്കും',
    datesPending: 'തീയതി നിശ്ചയിച്ചിട്ടില്ല',
    ratifiedPortal: 'ഔദ്യോഗിക ഫലപ്രഖ്യാപന പോർട്ടൽ',
    resultsAndStandings: 'ഫലങ്ങളും പോയിന്റ് നിലയും',
    officialLiveStanding: 'തത്സമയ പോയിന്റ് നില',
    houseStandings: 'ടീം ചാമ്പ്യൻഷിപ്പ് നില',
    viewAllTeams: 'എല്ലാ ടീമുകളും',
    quickResultFinder: 'വേഗത്തിൽ ഫലം തിരയുക',
    instantTabulation: 'തത്സമയ തിരച്ചിൽ',
    finderHelp: 'കാറ്റഗറി, മത്സര ഇനം, അല്ലെങ്കിൽ ചെസ്റ്റ് നമ്പർ ഉപയോഗിച്ച് പ്രസിദ്ധീകരിച്ച ഫലങ്ങൾ തിരയുക:',
    categoryDivision: 'വിഭാഗം (Category)',
    allCategories: 'എല്ലാ വിഭാഗങ്ങളും',
    competitionEvent: 'മത്സര ഇനം',
    allRatifiedEvents: 'എല്ലാ ഇനങ്ങളും',
    finderPlaceholder: 'പേര്, ചെസ്റ്റ് നമ്പർ (#1001), അല്ലെങ്കിൽ ടീം നൽകുക...',
    lookupButton: 'തിരയുക',
    matchedRecord: 'തിരഞ്ഞെടുത്ത ഫലം',
    publishedBadge: 'പ്രസിദ്ധീകരിച്ചു',
    noMatchingRecord: 'അനുയോജ്യമായ ഫലം കണ്ടെത്തിയില്ല',
    noMatchingHint: 'ചെസ്റ്റ് നമ്പറോ പേരോ പരിശോധിക്കുക, അല്ലെങ്കിൽ ഫലം പ്രസിദ്ധീകരിച്ചിട്ടുണ്ടെന്ന് ഉറപ്പാക്കുക.',
    finderPrompt: 'ഫലം കാണാൻ പേരോ ചെസ്റ്റ് നമ്പറോ നൽകുക അല്ലെങ്കിൽ മുകളിലുള്ള ലിസ്റ്റിൽ നിന്ന് തിരഞ്ഞെടുക്കുക.',
    latestResultsEyebrow: 'ഔദ്യോഗിക ജൂറി ഫലപ്രഖ്യാപനം',
    latestResultsTitle: 'ഏറ്റവും പുതിയ മത്സര ഫലങ്ങൾ',
    latestResultsSubtitle: 'എല്ലാ വിഭാഗങ്ങളിലെയും അംഗീകൃത ജൂറി പാനൽ പ്രസിദ്ധീകരിച്ച ഫലങ്ങൾ.',
    allEventsTab: 'എല്ലാ ഇനങ്ങളും',
    noResultsTitle: 'ഫലങ്ങൾ ഇതുവരെ പ്രസിദ്ധീകരിച്ചിട്ടില്ല',
    viewAllResults: 'എല്ലാ ഫലങ്ങളും കാണുക',
    scheduleSectionTitle: 'സ്റ്റേജ് ഷെഡ്യൂളും തത്സമയ ഇനങ്ങളും',
    scheduleSectionSubtitle: 'വേദികളിൽ നടക്കുന്നതും വരാനിരിക്കുന്നതുമായ മത്സര സമയം.',
    topScorersSectionTitle: 'മികച്ച വ്യക്തിഗത താരങ്ങൾ',
    topScorersSectionSubtitle: 'പ്രസിദ്ധീകരിച്ച ഫലങ്ങളുടെ അടിസ്ഥാനത്തിൽ മുന്നിൽ നിൽക്കുന്ന മത്സരാർത്ഥികൾ.',
    postersSectionTitle: 'ഔദ്യോഗിക വിജയി പോസ്റ്ററുകൾ',
    postersSectionSubtitle: 'പ്രസിദ്ധീകരിച്ച ഓരോ ഫലത്തിനും തയ്യാറാക്കിയ പോസ്റ്ററുകൾ ഡൗൺലോഡ് ചെയ്യാം.',
    openPostersGallery: 'പോസ്റ്റർ ഗാലറി തുറക്കുക',
    gallerySectionTitle: 'ഫെസ്റ്റ് ഫോട്ടോ ഗാലറി',
    gallerySectionSubtitle: 'വേദികളിലെ മനോഹര നിമിഷങ്ങളും ഫോട്ടോകളും.',
    openPhotoGallery: 'മുഴുവൻ ഗാലറി കാണുക',
    directoryBannerEyebrow: 'ഔദ്യോഗിക ഫല ഡയറക്ടറി',
    directoryBannerTitle: 'എല്ലാ മത്സര ഫലങ്ങളും പരിശോധിക്കുക',
    directoryBannerDesc: 'പ്രസിദ്ധീകരിച്ച എല്ലാ മത്സര ഫലങ്ങളും ഗ്രേഡുകളും പോസ്റ്ററുകളും ഒരിടത്ത് കാണാം.',
    openDirectory: 'ഫല ഡയറക്ടറി തുറക്കുക',
    rankLabel: 'റാങ്ക്',
    pointsLabel: 'പോയിന്റ്',
    gradeLabel: 'ഗ്രേഡ്',
    fullResultLabel: 'പൂർണ്ണ ഫലം',
    publishedLabel: 'പ്രസിദ്ധീകരിച്ചത്',
    allRightsReserved: 'എല്ലാ അവകാശങ്ങളും നിക്ഷിപ്തം.',
    loadingText: 'ലോഡ് ചെയ്യുന്നു…',
  },
  ar: {
    navHome: 'الرئيسية',
    navGallery: 'المعرض',
    navDirectory: 'النتائج',
    navChampionship: 'نقاط الفرق',
    navSchedule: 'الجدول',
    navMore: 'المزيد',
    navPosters: 'الملصقات',
    participantLogin: 'دخول المشاركين',
    customizeTheme: 'تخصيص المظهر',
    languageLabel: 'اللغة',
    exploreResults: 'استكشاف النتائج',
    teamChampionship: 'بطولة الفرق',
    venuePending: 'سيتم الإعلان عن المقر قريباً',
    datesPending: 'لم يتم تحديد التواريخ',
    ratifiedPortal: 'بوابة النتائج المعتمدة',
    resultsAndStandings: 'لوحة النتائج والترتيب العام',
    officialLiveStanding: 'الترتيب المباشر الرسمي',
    houseStandings: 'ترتيب بطولة الفرق',
    viewAllTeams: 'عرض جميع الفرق',
    quickResultFinder: 'البحث السريع عن النتائج',
    instantTabulation: 'فرز فوري',
    finderHelp: 'تصفية النتائج المعتمدة حسب الفئة أو المسابقة أو رقم المتسابق:',
    categoryDivision: 'الفئة',
    allCategories: 'جميع الفئات',
    competitionEvent: 'المسابقة',
    allRatifiedEvents: 'جميع المسابقات',
    finderPlaceholder: 'ابحث بالاسم أو الرقم التعريفي أو الفريق...',
    lookupButton: 'بحث',
    matchedRecord: 'السجل المعتمد المطابق',
    publishedBadge: 'منشور',
    noMatchingRecord: 'لم يتم العثور على نتيجة مطابقة',
    noMatchingHint: 'تأكد من الرقم أو الاسم، أو تأكد من نشر نتيجة المسابقة.',
    finderPrompt: 'أدخل اسم المتسابق أو رقمه أعلاه، أو اختر الفئة والمسابقة للعرض.',
    latestResultsEyebrow: 'الاعتماد الرسمي للجنة التحكيم',
    latestResultsTitle: 'أحدث نتائج المسابقات',
    latestResultsSubtitle: 'بطاقات الدرجات المعتمدة والمنشورة عبر جميع الفئات.',
    allEventsTab: 'جميع المسابقات',
    noResultsTitle: 'لم يتم نشر نتائج معتمدة بعد',
    viewAllResults: 'عرض جميع النتائج المنشورة',
    scheduleSectionTitle: 'جدول المسابقات والعروض',
    scheduleSectionSubtitle: 'الفعاليات الجارية والقادمة عبر منصات المهرجان.',
    topScorersSectionTitle: 'أعلى المتسابقين نقاطاً',
    topScorersSectionSubtitle: 'المشاركون الأوائل حسب النقاط المكتسبة في النتائج المنشورة.',
    postersSectionTitle: 'ملصقات النتائج الرسمية',
    postersSectionSubtitle: 'حمّل ملصقات الفائزين المصممة لكل مسابقة منشورة.',
    openPostersGallery: 'فتح استوديو الملصقات',
    gallerySectionTitle: 'معرض صور المهرجان',
    gallerySectionSubtitle: 'لقطات مميزة وتوثيق حي لفعاليات المهرجان.',
    openPhotoGallery: 'فتح المعرض الكامل',
    directoryBannerEyebrow: 'النتائج الرسمية المعتمدة',
    directoryBannerTitle: 'تصفح سجل النتائج الكامل',
    directoryBannerDesc: 'استعرض جميع النتائج المنشورة والدرجات الممنوحة وملصقات التهنئة.',
    openDirectory: 'فتح سجل النتائج',
    rankLabel: 'المركز',
    pointsLabel: 'النقاط',
    gradeLabel: 'التقدير',
    fullResultLabel: 'النتيجة الكاملة',
    publishedLabel: 'تاريخ النشر',
    allRightsReserved: 'جميع الحقوق محفوظة.',
    loadingText: 'جارٍ التحميل…',
  },
};

export function getLocaleDirection(locale: FestivalLocale): 'ltr' | 'rtl' {
  return FESTIVAL_LOCALE_META[locale]?.dir ?? 'ltr';
}

export function resolveEffectiveEnabledLocales(
  theme: Pick<PublicThemeSettings, 'defaultLocale' | 'enabledLocales'>
): FestivalLocale[] {
  const configured = Array.isArray(theme.enabledLocales)
    ? theme.enabledLocales.filter((loc): loc is FestivalLocale => isValidFestivalLocale(loc))
    : [];
  const base = configured.length > 0 ? [...configured] : [...SUPPORTED_FESTIVAL_LOCALES];
  if (theme.defaultLocale && isValidFestivalLocale(theme.defaultLocale) && !base.includes(theme.defaultLocale)) {
    base.unshift(theme.defaultLocale);
  }
  return Array.from(new Set(base));
}

export function resolveInitialFestivalLocale(
  theme: Pick<PublicThemeSettings, 'defaultLocale' | 'enabledLocales'>,
  storedLocale?: string | null
): FestivalLocale {
  const enabled = resolveEffectiveEnabledLocales(theme);
  if (storedLocale && isValidFestivalLocale(storedLocale) && enabled.includes(storedLocale)) {
    return storedLocale;
  }
  if (theme.defaultLocale && isValidFestivalLocale(theme.defaultLocale) && enabled.includes(theme.defaultLocale)) {
    return theme.defaultLocale;
  }
  return enabled[0] || 'en';
}

export function resolveLocalizedTheme(
  theme: PublicThemeSettings,
  locale: FestivalLocale
): PublicThemeSettings {
  const entry = theme.localizedContent?.[locale];
  if (!entry) return theme;

  return {
    ...theme,
    festivalName: entry.festivalName?.trim() || theme.festivalName,
    institutionName: entry.institutionName?.trim() || theme.institutionName,
    location: entry.location?.trim() || theme.location,
    tagline: entry.tagline?.trim() || theme.tagline,
    heroBannerText: entry.heroBannerText?.trim() || theme.heroBannerText,
  };
}

export function isPublicSectionVisible(
  theme: Pick<PublicThemeSettings, 'showHouseChampionshipLeaderboard' | 'publicSections'>,
  section: PublicSectionKey
): boolean {
  if (section === 'championship') {
    return (
      theme.showHouseChampionshipLeaderboard !== false &&
      theme.publicSections?.championship !== false
    );
  }
  const override = theme.publicSections?.[section];
  return typeof override === 'boolean' ? override : DEFAULT_PUBLIC_SECTIONS[section];
}

export function normalizePublicSections(
  theme: Pick<PublicThemeSettings, 'showHouseChampionshipLeaderboard' | 'publicSections'>
): Record<PublicSectionKey, boolean> {
  return {
    ...DEFAULT_PUBLIC_SECTIONS,
    ...(theme.publicSections || {}),
    championship: isPublicSectionVisible(theme, 'championship'),
  };
}

export function isPublicPageVisible(
  theme: Pick<PublicThemeSettings, 'showHouseChampionshipLeaderboard' | 'publicPages'>,
  page: PublicPageKey
): boolean {
  const explicit = theme.publicPages?.[page];
  if (typeof explicit === 'boolean') return explicit;
  if (page === 'championship' && theme.showHouseChampionshipLeaderboard === false) {
    return false;
  }
  return DEFAULT_PUBLIC_PAGES[page];
}

export function normalizePublicPages(
  theme: Pick<PublicThemeSettings, 'showHouseChampionshipLeaderboard' | 'publicPages'>
): Record<PublicPageKey, boolean> {
  return {
    results: isPublicPageVisible(theme, 'results'),
    championship: isPublicPageVisible(theme, 'championship'),
    schedule: isPublicPageVisible(theme, 'schedule'),
    gallery: isPublicPageVisible(theme, 'gallery'),
    participantLogin: isPublicPageVisible(theme, 'participantLogin'),
  };
}

function parseHexRgb(hex: string, fallback: [number, number, number]): [number, number, number] {
  if (!isValidHexColor(hex)) return fallback;
  let clean = hex.trim().slice(1);
  if (clean.length === 3) {
    clean = clean
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return fallback;
  return [r, g, b];
}

function hexToRgbChannels(hex: string, fallbackRgb: string): string {
  const [r, g, b] = parseHexRgb(hex, [-1, -1, -1]);
  if (r < 0) return fallbackRgb;
  return `${r}, ${g}, ${b}`;
}

export function mixHexColors(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = parseHexRgb(hexA, [27, 9, 11]);
  const [r2, g2, b2] = parseHexRgb(hexB, [134, 21, 44]);
  const w = Math.min(1, Math.max(0, weightB));
  const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0');
  const r = r1 * (1 - w) + r2 * w;
  const g = g1 * (1 - w) + g2 * w;
  const b = b1 * (1 - w) + b2 * w;
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function deriveSurfaceFromPrimary(primaryHex: string): string {
  return mixHexColors(primaryHex, '#07090F', 0.72);
}

function contrastTextColor(bgHex: string): string {
  const [r, g, b] = parseHexRgb(bgHex, [27, 9, 11]);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.58 ? '#1A080B' : '#FFF8EE';
}

export interface CanvaThemeTemplate {
  id: string;
  name: string;
  description: string;
  patch: Pick<
    PublicThemeSettings,
    | 'primaryColor'
    | 'secondaryColor'
    | 'accentColor'
    | 'surfaceColor'
    | 'backgroundStyle'
    | 'cardStyle'
    | 'containerMode'
    | 'heroLayout'
    | 'containerRadius'
    | 'containerBorderStyle'
  > &
    Partial<Omit<PublicThemeSettings, 'publicSections'>>;
}

export const EDITORIAL_2026_THEME_PATCH: CanvaThemeTemplate['patch'] = {
  primaryColor: '#B93829',
  secondaryColor: '#C63D2F',
  accentColor: '#E6B450',
  surfaceColor: '#1E1B19',
  textColor: '#F4EFE6',
  mutedTextColor: '#BDB4A6',
  cardBgColor: '#272320',
  cardTextColor: '#F4EFE6',
  cardBorderColor: '#3B3530',
  sectionHeadingColor: '#F4EFE6',
  sectionBodyColor: '#BDB4A6',
  navStyle: 'transparent-overlay',
  navTextColor: '#F4EFE6',
  navActiveColor: '#E6B450',
  navCtaBgColor: '#C63D2F',
  navCtaTextColor: '#FFFDF8',
  heroTitleColor: '#FFFDF8',
  heroTaglineColor: '#E6B450',
  heroBodyColor: '#E5DDD1',
  heroAccentGradientFrom: '#4D8F63',
  heroAccentGradientTo: '#E6B450',
  heroPrimaryCtaBgColor: '#C63D2F',
  heroPrimaryCtaTextColor: '#FFFDF8',
  heroSecondaryCtaTextColor: '#F4EFE6',
  heroSecondaryCtaBorderColor: '#4A433D',
  heroSecondaryCtaVariant: 'hand-drawn',
  heroHeightMode: 'fullscreen',
  heroNoiseTexture: true,
  heroBackdropStyle: 'gradient',
  heroOverlayColor: '#1C1917',
  heroOverlayOpacity: 65,
  backgroundStyle: 'festive-aurora',
  cardStyle: 'bordered',
  containerMode: 'full-bleed',
  heroLayout: 'split',
  containerRadius: 'rounded',
  containerBorderStyle: 'subtle',
  galleryLayout: 'masonry',
  footerBgColor: '#141210',
  footerTextColor: '#EDE6DB',
  footerAccentColor: '#E6B450',
  sectionStyles: {
    championship: {
      backgroundColor: '#19203A',
      gradientEndColor: '#101424',
      cardBgColor: '#161D34',
      cardBorderColor: '#2E3B63',
      accentColor: '#E6B450',
    },
    results: {
      backgroundColor: '#1E1B19',
      gradientEndColor: '#161412',
      cardBgColor: '#25211E',
      cardBorderColor: '#3A342F',
      textColor: '#F4EFE6',
      mutedTextColor: '#BDB4A6',
      accentColor: '#E6B450',
    },
    stages: {
      backgroundColor: '#381717',
      gradientEndColor: '#200D0E',
      cardBgColor: '#2B1112',
      cardBorderColor: '#69342B',
      accentColor: '#E6B450',
    },
    schedule: {
      backgroundColor: '#1B231E',
      gradientEndColor: '#141A16',
      cardBgColor: '#212B25',
      cardBorderColor: '#334239',
      accentColor: '#E6B450',
    },
    topScorers: {
      backgroundColor: '#1C2029',
      gradientEndColor: '#13161D',
      cardBgColor: '#232834',
      cardBorderColor: '#343C4E',
      accentColor: '#E6B450',
    },
    gallery: {
      backgroundColor: '#26201A',
      gradientEndColor: '#1A1714',
      cardBgColor: '#2B241E',
      cardBorderColor: '#42382E',
      accentColor: '#E6B450',
    },
    directory: {
      backgroundColor: '#1E1B19',
      gradientEndColor: '#141210',
      cardBgColor: '#26221F',
      cardBorderColor: '#4A3E33',
      accentColor: '#E6B450',
    },
  },
};

export const CANVA_THEME_TEMPLATES: readonly CanvaThemeTemplate[] = [
  {
    id: 'editorial-sahityotsav',
    name: 'Sahityotsav Editorial 2026',
    description: 'Warm charcoal editorial theme, torn-edge accents, midnight navy standings & crimson stages',
    patch: EDITORIAL_2026_THEME_PATCH,
  },
  {
    id: 'crisp-light-festival',
    name: 'Crisp Light Modern',
    description: 'Bright editorial paper backdrop with high-contrast dark ink typography',
    patch: {
      primaryColor: '#1D4ED8',
      secondaryColor: '#E11D48',
      accentColor: '#F59E0B',
      surfaceColor: '#F8FAFC',
      textColor: '#0F172A',
      mutedTextColor: '#475569',
      navStyle: 'solid',
      navBgColor: '#FFFFFF',
      navTextColor: '#1E293B',
      navActiveColor: '#1D4ED8',
      navCtaBgColor: '#1D4ED8',
      navCtaTextColor: '#FFFFFF',
      heroTitleColor: '#FFFFFF',
      heroTaglineColor: '#FDE68A',
      heroBodyColor: '#F1F5F9',
      heroBackdropStyle: 'gradient',
      heroOverlayColor: '#0F172A',
      heroOverlayOpacity: 50,
      heroHeightMode: 'standard',
      heroNoiseTexture: false,
      sectionHeadingColor: '#0F172A',
      sectionBodyColor: '#475569',
      cardBgColor: '#FFFFFF',
      cardTextColor: '#0F172A',
      cardBorderColor: '#CBD5E1',
      footerBgColor: '#0F172A',
      footerTextColor: '#F8FAFC',
      footerAccentColor: '#FBBF24',
      backgroundStyle: 'clean-white',
      cardStyle: 'elevated',
      containerMode: 'boxed',
      heroLayout: 'split',
      containerRadius: 'rounded',
      containerBorderStyle: 'subtle',
      galleryLayout: 'grid',
    },
  },
  {
    id: 'royal-stage',
    name: 'Royal Crimson Stage',
    description: 'Full-width editorial banner with warm gold accents',
    patch: {
      primaryColor: '#86152C',
      secondaryColor: '#BA1912',
      accentColor: '#FDBF0F',
      surfaceColor: '#1B090B',
      backgroundStyle: 'subtle-pattern',
      cardStyle: 'elevated',
      containerMode: 'full-bleed',
      heroLayout: 'split',
      containerRadius: 'rounded',
      containerBorderStyle: 'accent',
    },
  },
  {
    id: 'canvas-boxed-blue',
    name: 'Boxed Sapphire Canvas',
    description: 'Centered framed containers with frosted cards',
    patch: {
      primaryColor: '#1E3A8A',
      secondaryColor: '#2563EB',
      accentColor: '#F59E0B',
      surfaceColor: '#0F172A',
      backgroundStyle: 'gradient-mesh',
      cardStyle: 'glassmorphism',
      containerMode: 'boxed',
      heroLayout: 'centered',
      containerRadius: 'pill',
      containerBorderStyle: 'subtle',
    },
  },
  {
    id: 'emerald-floating',
    name: 'Floating Emerald Deck',
    description: 'Floating separated sections with crisp sharp borders',
    patch: {
      primaryColor: '#064E3B',
      secondaryColor: '#059669',
      accentColor: '#FBBF24',
      surfaceColor: '#041C15',
      backgroundStyle: 'festive-aurora',
      cardStyle: 'bordered',
      containerMode: 'floating',
      heroLayout: 'split',
      containerRadius: 'rounded',
      containerBorderStyle: 'accent',
    },
  },
  {
    id: 'plum-compact',
    name: 'Compact Editorial Plum',
    description: 'Streamlined header spotlight with minimal cards',
    patch: {
      primaryColor: '#4C1D95',
      secondaryColor: '#7C3AED',
      accentColor: '#FB7185',
      surfaceColor: '#130724',
      backgroundStyle: 'clean-white',
      cardStyle: 'minimal',
      containerMode: 'boxed',
      heroLayout: 'compact',
      containerRadius: 'sharp',
      containerBorderStyle: 'subtle',
    },
  },
];

export function resolveThemeSurfaceColor(theme: Partial<PublicThemeSettings>): string {
  const primary = isValidHexColor(theme.primaryColor) ? theme.primaryColor.trim() : '#86152C';
  return isValidHexColor(theme.surfaceColor)
    ? theme.surfaceColor.trim()
    : deriveSurfaceFromPrimary(primary);
}

export function isLightSurfaceTheme(theme: Partial<PublicThemeSettings>): boolean {
  return contrastTextColor(resolveThemeSurfaceColor(theme)) === '#1A080B';
}

export function buildThemeCssVariables(theme: Partial<PublicThemeSettings>): Record<string, string> {
  const primary = isValidHexColor(theme.primaryColor) ? theme.primaryColor.trim() : '#86152C';
  const secondary = isValidHexColor(theme.secondaryColor) ? theme.secondaryColor.trim() : '#BA1912';
  const accent = isValidHexColor(theme.accentColor) ? theme.accentColor.trim() : '#FDBF0F';
  const surface = resolveThemeSurfaceColor(theme);
  const primaryRgb = hexToRgbChannels(primary, '134, 21, 44');
  const secondaryRgb = hexToRgbChannels(secondary, '186, 25, 18');
  const accentRgb = hexToRgbChannels(accent, '253, 191, 15');
  const surfaceRgb = hexToRgbChannels(surface, '27, 9, 11');

  const isLightSurface = contrastTextColor(surface) === '#1A080B';
  const defaultCardBg = isLightSurface ? mixHexColors(surface, '#FFFFFF', 0.8) : mixHexColors(surface, primary, 0.22);
  const cardBg = isValidHexColor(theme.cardBgColor) ? theme.cardBgColor.trim() : defaultCardBg;
  const cardRgb = hexToRgbChannels(cardBg, surfaceRgb);
  const cardHoverBg = isLightSurface
    ? mixHexColors(cardBg, primary, 0.08)
    : mixHexColors(surface, primary, 0.34);
  const defaultFooterBg = isLightSurface ? '#0F172A' : mixHexColors(surface, '#000000', 0.36);
  const footerBg = isValidHexColor(theme.footerBgColor) ? theme.footerBgColor.trim() : defaultFooterBg;

  const onPrimary = contrastTextColor(primary);
  const onSecondary = contrastTextColor(secondary);
  const onAccent = contrastTextColor(accent);

  const globalText = isValidHexColor(theme.textColor)
    ? theme.textColor.trim()
    : isLightSurface
      ? '#0F172A'
      : '#FFF8EE';
  const globalMutedText = isValidHexColor(theme.mutedTextColor)
    ? theme.mutedTextColor.trim()
    : isLightSurface
      ? '#475569'
      : '#D6CEC2';
  const globalTextRgb = hexToRgbChannels(globalText, isLightSurface ? '15, 23, 42' : '255, 248, 238');

  const heroTitleColor = isValidHexColor(theme.heroTitleColor) ? theme.heroTitleColor.trim() : '#FFFFFF';
  const heroTaglineColor = isValidHexColor(theme.heroTaglineColor) ? theme.heroTaglineColor.trim() : accent;
  const heroBodyColor = isValidHexColor(theme.heroBodyColor) ? theme.heroBodyColor.trim() : '#EDE7DC';
  const heroBadgeBg = isValidHexColor(theme.heroBadgeBgColor) ? theme.heroBadgeBgColor.trim() : '';
  const heroBadgeText = isValidHexColor(theme.heroBadgeTextColor) ? theme.heroBadgeTextColor.trim() : '#FFF8EE';
  const heroBadgeBorder = isValidHexColor(theme.heroBadgeBorderColor) ? theme.heroBadgeBorderColor.trim() : '';
  const heroChipBg = isValidHexColor(theme.heroChipBgColor) ? theme.heroChipBgColor.trim() : '';
  const heroChipBorder = isValidHexColor(theme.heroChipBorderColor) ? theme.heroChipBorderColor.trim() : '';
  const heroPrimaryCtaBg = isValidHexColor(theme.heroPrimaryCtaBgColor) ? theme.heroPrimaryCtaBgColor.trim() : accent;
  const heroPrimaryCtaText = isValidHexColor(theme.heroPrimaryCtaTextColor)
    ? theme.heroPrimaryCtaTextColor.trim()
    : contrastTextColor(heroPrimaryCtaBg);
  const heroSecondaryCtaText = isValidHexColor(theme.heroSecondaryCtaTextColor)
    ? theme.heroSecondaryCtaTextColor.trim()
    : '#FFF8EE';
  const heroSecondaryCtaBorder = isValidHexColor(theme.heroSecondaryCtaBorderColor)
    ? theme.heroSecondaryCtaBorderColor.trim()
    : '';

  const navBg = isValidHexColor(theme.navBgColor) ? theme.navBgColor.trim() : surface;
  const navBgRgb = hexToRgbChannels(navBg, surfaceRgb);
  const navIsLight = contrastTextColor(navBg) === '#1A080B';
  const navText = isValidHexColor(theme.navTextColor)
    ? theme.navTextColor.trim()
    : theme.navStyle === 'transparent-overlay'
      ? '#F2F3E6'
      : navIsLight
        ? '#0F172A'
        : '#F2F3E6';
  const navActiveColor = isValidHexColor(theme.navActiveColor)
    ? theme.navActiveColor.trim()
    : theme.navStyle === 'transparent-overlay'
      ? accent
      : accent;
  const navCtaBg = isValidHexColor(theme.navCtaBgColor) ? theme.navCtaBgColor.trim() : secondary;
  const navCtaText = isValidHexColor(theme.navCtaTextColor)
    ? theme.navCtaTextColor.trim()
    : contrastTextColor(navCtaBg);
  const navCtaBorder = isValidHexColor(theme.navCtaBorderColor) ? theme.navCtaBorderColor.trim() : '';

  const sectionHeadingColor = isValidHexColor(theme.sectionHeadingColor)
    ? theme.sectionHeadingColor.trim()
    : globalText;
  const sectionBodyColor = isValidHexColor(theme.sectionBodyColor)
    ? theme.sectionBodyColor.trim()
    : globalMutedText;
  const cardTextColor = isValidHexColor(theme.cardTextColor)
    ? theme.cardTextColor.trim()
    : contrastTextColor(cardBg);

  const footerText = isValidHexColor(theme.footerTextColor) ? theme.footerTextColor.trim() : '#F2F3E6';
  const footerTextRgb = hexToRgbChannels(footerText, '242, 243, 230');
  const footerAccent = isValidHexColor(theme.footerAccentColor) ? theme.footerAccentColor.trim() : accent;

  const radius =
    theme.containerRadius === 'sharp'
      ? '0.25rem'
      : theme.containerRadius === 'pill'
        ? '1.5rem'
        : '0.875rem';

  const defaultBorder =
    isLightSurface ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255, 255, 255, 0.14)';
  const borderColor = isValidHexColor(theme.cardBorderColor)
    ? theme.cardBorderColor.trim()
    : theme.containerBorderStyle === 'none'
      ? 'transparent'
      : theme.containerBorderStyle === 'accent'
        ? `rgba(${accentRgb}, 0.5)`
        : defaultBorder;

  const headingFontCss = resolveGoogleFontFamily(
    theme.headingFont || theme.festivalNameFont,
    festivalNameFontFamily(theme.festivalNameFont || DEFAULT_FESTIVAL_NAME_FONT)
  );
  const bodyFontCss = resolveGoogleFontFamily(theme.bodyFont || theme.fontFamily, '"Sora", sans-serif');
  const nameFontCss = festivalNameFontFamily(theme.festivalNameFont || DEFAULT_FESTIVAL_NAME_FONT);

  const desk = theme.responsive?.desktop;
  const tab = theme.responsive?.tablet;
  const mob = theme.responsive?.mobile;

  const heroPadToRem = (pad?: 'compact' | 'normal' | 'spacious', fallback: string = '3.5rem') =>
    pad === 'compact' ? '2rem' : pad === 'spacious' ? '6rem' : fallback;

  return {
    '--fest-primary': primary,
    '--fest-secondary': secondary,
    '--fest-accent': accent,
    '--fest-surface': surface,
    '--fest-card': cardBg,
    '--fest-card-hover': cardHoverBg,
    '--fest-footer': footerBg,
    '--fest-on-primary': onPrimary,
    '--fest-on-secondary': onSecondary,
    '--fest-on-accent': onAccent,
    '--fest-text': globalText,
    '--fest-text-muted': globalMutedText,
    '--fest-text-rgb': globalTextRgb,
    '--fest-hero-title-color': heroTitleColor,
    '--fest-hero-tagline-color': heroTaglineColor,
    '--fest-hero-body-color': heroBodyColor,
    ...(heroBadgeBg ? { '--fest-hero-badge-bg': heroBadgeBg } : {}),
    '--fest-hero-badge-color': heroBadgeText,
    ...(heroBadgeBorder ? { '--fest-hero-badge-border': heroBadgeBorder } : {}),
    ...(heroChipBg ? { '--fest-hero-chip-bg': heroChipBg } : {}),
    ...(heroChipBorder ? { '--fest-hero-chip-border': heroChipBorder } : {}),
    '--fest-hero-cta-bg': heroPrimaryCtaBg,
    '--fest-hero-cta-text': heroPrimaryCtaText,
    '--fest-hero-secondary-cta-color': heroSecondaryCtaText,
    ...(heroSecondaryCtaBorder ? { '--fest-hero-secondary-cta-border': heroSecondaryCtaBorder } : {}),
    '--fest-nav-bg': navBg,
    '--fest-nav-bg-rgb': navBgRgb,
    '--fest-nav-text': navText,
    '--fest-nav-active': navActiveColor,
    '--fest-nav-cta-bg': navCtaBg,
    '--fest-nav-cta-text': navCtaText,
    ...(navCtaBorder ? { '--fest-nav-cta-border': navCtaBorder } : {}),
    '--fest-section-heading': sectionHeadingColor,
    '--fest-section-body': sectionBodyColor,
    '--fest-card-text': cardTextColor,
    '--fest-footer-text': footerText,
    '--fest-footer-text-rgb': footerTextRgb,
    '--fest-footer-accent': footerAccent,
    '--fest-primary-rgb': primaryRgb,
    '--fest-secondary-rgb': secondaryRgb,
    '--fest-accent-rgb': accentRgb,
    '--fest-surface-rgb': surfaceRgb,
    '--fest-card-rgb': cardRgb,
    '--fest-radius': radius,
    '--fest-container-border': borderColor,
    '--festival-name-font': nameFontCss,
    '--fest-heading-font': headingFontCss,
    '--fest-body-font': bodyFontCss,
    '--fest-desk-hero-title': `${desk?.heroTitleSizePx || 56}px`,
    '--fest-tab-hero-title': `${tab?.heroTitleSizePx || 42}px`,
    '--fest-mob-hero-title': `${mob?.heroTitleSizePx || 30}px`,
    '--fest-desk-hero-body': `${desk?.heroBodySizePx || 16}px`,
    '--fest-tab-hero-body': `${tab?.heroBodySizePx || 15}px`,
    '--fest-mob-hero-body': `${mob?.heroBodySizePx || 14}px`,
    '--fest-desk-sec2-head': `${desk?.section2HeadingSizePx || 34}px`,
    '--fest-tab-sec2-head': `${tab?.section2HeadingSizePx || 28}px`,
    '--fest-mob-sec2-head': `${mob?.section2HeadingSizePx || 22}px`,
    '--fest-desk-sec2-body': `${desk?.section2BodySizePx || 17}px`,
    '--fest-tab-sec2-body': `${tab?.section2BodySizePx || 16}px`,
    '--fest-mob-sec2-body': `${mob?.section2BodySizePx || 15}px`,
    '--fest-desk-hero-pad': heroPadToRem(desk?.heroPadding, theme.heroLayout === 'compact' ? '2.5rem' : '4.5rem'),
    '--fest-tab-hero-pad': heroPadToRem(tab?.heroPadding, '3.5rem'),
    '--fest-mob-hero-pad': heroPadToRem(mob?.heroPadding, '2.5rem'),
    ...(() => {
      const sideVars: Record<string, string> = {};
      const emitHeroSideVars = (prefix: 'desk' | 'tab' | 'mob', cfg?: typeof desk) => {
        const sides = [
          ['heroPadTopPx', 'pt', 'mt'],
          ['heroPadBottomPx', 'pb', 'mb'],
          ['heroPadLeftPx', 'pl', 'ml'],
          ['heroPadRightPx', 'pr', 'mr'],
        ] as const;
        for (const [key, pKey, mKey] of sides) {
          const val = cfg?.[key];
          if (typeof val === 'number' && Number.isFinite(val)) {
            if (val < 0) {
              sideVars[`--fest-${prefix}-hero-${pKey}`] = '0px';
              sideVars[`--fest-${prefix}-hero-${mKey}`] = `${val}px`;
            } else {
              sideVars[`--fest-${prefix}-hero-${pKey}`] = `${val}px`;
            }
          }
        }
      };
      emitHeroSideVars('desk', desk);
      emitHeroSideVars('tab', tab);
      emitHeroSideVars('mob', mob);
      return sideVars;
    })(),
  };
}

export const ANIMATION_PRESET_OPTIONS: ReadonlyArray<{
  id: WidgetAnimationPreset;
  label: string;
  keyframe?: string;
  defaultIteration: 'once' | 'infinite';
  timingFunction?: string;
}> = [
  { id: 'none', label: 'No Animation', defaultIteration: 'once' },
  { id: 'float-slow', label: 'Floating Stage Art', keyframe: 'fbFloatSlow', defaultIteration: 'infinite' },
  { id: 'levitate-tilt', label: 'Levitate & Subtle Tilt', keyframe: 'fbLevitateTilt', defaultIteration: 'infinite' },
  { id: 'swing-pendulum', label: 'Pendulum Swing (Lamp)', keyframe: 'fbSwingPendulum', defaultIteration: 'infinite' },
  { id: 'spin-360', label: 'Rotate 360° (Clockwise)', keyframe: 'fbSpin360', defaultIteration: 'infinite', timingFunction: 'linear' },
  { id: 'spin-reverse', label: 'Rotate 360° (Counter-Clockwise)', keyframe: 'fbSpinReverse', defaultIteration: 'infinite', timingFunction: 'linear' },
  { id: 'spin-tilt', label: 'Rotate & Rock (Tilting Sway)', keyframe: 'fbSpinTilt', defaultIteration: 'infinite' },
  { id: 'flip-3d', label: '3D Perspective Tilt & Swivel', keyframe: 'fbFlip3D', defaultIteration: 'infinite' },
  { id: 'coin-spin-y', label: '3D Coin Spin (Y-Axis)', keyframe: 'fbCoinSpinY', defaultIteration: 'infinite', timingFunction: 'linear' },
  { id: 'orbit-drift', label: 'Circular Orbit Drift', keyframe: 'fbOrbitDrift', defaultIteration: 'infinite', timingFunction: 'linear' },
  { id: 'ken-burns', label: 'Ken Burns Cinematic Zoom & Pan', keyframe: 'fbKenBurns', defaultIteration: 'infinite' },
  { id: 'breathe-zoom', label: 'Breathing Scale (Smooth Zoom)', keyframe: 'fbBreatheZoom', defaultIteration: 'infinite' },
  { id: 'bounce-float', label: 'Elastic Bounce Hover', keyframe: 'fbBounceFloat', defaultIteration: 'infinite' },
  { id: 'wobble-playful', label: 'Jelly Wobble Sway', keyframe: 'fbWobblePlayful', defaultIteration: 'infinite' },
  { id: 'heartbeat-pulse', label: 'Heartbeat Double Pulse', keyframe: 'fbHeartbeatPulse', defaultIteration: 'infinite' },
  { id: 'pulse-glow', label: 'Pulse Glow Halo', keyframe: 'fbPulseGlow', defaultIteration: 'infinite' },
  { id: 'shimmer-text', label: 'Headline Pulse Shine', keyframe: 'fbShimmerText', defaultIteration: 'infinite' },
  { id: 'fade-in', label: 'Fade In (Entrance)', keyframe: 'fbFadeIn', defaultIteration: 'once' },
  { id: 'slide-up', label: 'Slide Up (Entrance)', keyframe: 'fbSlideUp', defaultIteration: 'once' },
  { id: 'slide-down', label: 'Slide Down (Entrance)', keyframe: 'fbSlideDown', defaultIteration: 'once' },
  { id: 'slide-left', label: 'Slide In Left (Entrance)', keyframe: 'fbSlideLeft', defaultIteration: 'once' },
  { id: 'slide-right', label: 'Slide In Right (Entrance)', keyframe: 'fbSlideRight', defaultIteration: 'once' },
  { id: 'zoom-in', label: 'Zoom Pop In (Entrance)', keyframe: 'fbZoomIn', defaultIteration: 'once' },
  { id: 'rotate-pop-in', label: 'Rotate & Pop In (Entrance)', keyframe: 'fbRotatePopIn', defaultIteration: 'once', timingFunction: 'cubic-bezier(0.34, 1.56, 0.64, 1)' },
  { id: 'rubber-snap', label: 'Rubber Band Elastic (Entrance)', keyframe: 'fbRubberSnap', defaultIteration: 'once' },
  { id: 'flip-in-y', label: '3D Card Flip In (Entrance)', keyframe: 'fbFlipInY', defaultIteration: 'once' },
  { id: 'blur-focus-in', label: 'Blur-to-Sharp Reveal (Entrance)', keyframe: 'fbBlurFocusIn', defaultIteration: 'once' },
];

export function buildWidgetAnimationStyle(anim?: WidgetAnimationConfig): CSSProperties {
  if (!anim || anim.preset === 'none') return {};
  const meta = ANIMATION_PRESET_OPTIONS.find(o => o.id === anim.preset);
  if (!meta?.keyframe) return {};
  const durationMs = Math.min(8000, Math.max(200, anim.durationMs || 900));
  const delayMs = Math.min(5000, Math.max(0, anim.delayMs || 0));
  const iter = (anim.iteration || meta.defaultIteration) === 'infinite' ? 'infinite' : '1';
  const timing =
    meta.timingFunction ||
    (iter === 'infinite' ? 'ease-in-out' : 'cubic-bezier(0.22, 1, 0.36, 1)');
  const fill = 'both';

  return {
    animationName: meta.keyframe,
    animationDuration: `${durationMs}ms`,
    animationDelay: `${delayMs}ms`,
    animationIterationCount: iter,
    animationTimingFunction: timing,
    animationFillMode: fill,
  };
}

export function resolveWidgetLocalizedText(
  widget: Pick<ThemeBuilderWidget, 'text' | 'localizedText'>,
  locale: FestivalLocale
): string {
  const override = widget.localizedText?.[locale]?.trim();
  if (override) return override;
  return widget.text || '';
}

export function isHiddenOnDevice(
  item: ResponsiveVisibilityFlags | undefined,
  device: BuilderDeviceMode
): boolean {
  if (!item) return false;
  if (device === 'desktop') return Boolean(item.hideOnDesktop);
  if (device === 'tablet') return Boolean(item.hideOnTablet);
  return Boolean(item.hideOnMobile);
}

export function getDeviceHideAttrs(item?: ResponsiveVisibilityFlags): {
  'data-desk-hide'?: 'true';
  'data-tab-hide'?: 'true';
  'data-mob-hide'?: 'true';
} {
  return {
    ...(item?.hideOnDesktop ? { 'data-desk-hide': 'true' as const } : {}),
    ...(item?.hideOnTablet ? { 'data-tab-hide': 'true' as const } : {}),
    ...(item?.hideOnMobile ? { 'data-mob-hide': 'true' as const } : {}),
  };
}

export function resolveResponsivePosition<
  T extends ResponsivePositionOverride & { responsiveOverrides?: DeviceOverrideMap },
>(
  item: T,
  device?: BuilderDeviceMode
): ResponsivePositionOverride {
  if (!device || device === 'desktop') return item;
  const ovr = item.responsiveOverrides?.[device];
  if (!ovr) return item;
  return {
    ...item,
    ...ovr,
  };
}

export function patchItemForDevice<
  T extends ResponsivePositionOverride & { responsiveOverrides?: DeviceOverrideMap },
>(
  item: T,
  device: BuilderDeviceMode,
  patch: Partial<ResponsivePositionOverride>
): T {
  if (device === 'desktop') {
    return { ...item, ...patch };
  }
  const prevMap = item.responsiveOverrides || {};
  const prevDev = prevMap[device] || {};
  const nextDev = { ...prevDev, ...patch };
  return {
    ...item,
    responsiveOverrides: {
      ...prevMap,
      [device]: nextDev,
    },
  };
}

export function clearItemDeviceOverride<
  T extends { responsiveOverrides?: DeviceOverrideMap },
>(
  item: T,
  device: 'tablet' | 'mobile'
): T {
  if (!item.responsiveOverrides?.[device]) return item;
  const next = { ...item.responsiveOverrides };
  delete next[device];
  return {
    ...item,
    responsiveOverrides: Object.keys(next).length > 0 ? next : undefined,
  };
}

export function buildResponsiveBoxStyle(
  base: ResponsivePositionOverride,
  overrides?: DeviceOverrideMap,
  defaults?: { zIndex?: number; posX?: number; posY?: number }
): CSSProperties {
  const clampNum = (v: unknown, min: number, max: number, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
  };
  const defZ = defaults?.zIndex ?? 10;
  const defX = defaults?.posX ?? 50;
  const defY = defaults?.posY ?? 50;

  const baseIsFree = base.positionMode === 'free';
  const baseZ = clampNum(base.zIndex, -20, 100, defZ);
  const baseOp = clampNum(base.opacity, 10, 100, 100) / 100;
  const baseOx = clampNum(base.offsetX, -1200, 1200, 0);
  const baseOy = clampNum(base.offsetY, -1200, 1200, 0);
  const baseLeft = baseIsFree ? `${clampNum(base.posX, -20, 120, defX)}%` : 'auto';
  const baseTop = baseIsFree ? `${clampNum(base.posY, -20, 120, defY)}%` : 'auto';

  const vars: Record<string, string | number> = {
    '--rp-pos': baseIsFree ? 'absolute' : 'relative',
    '--rp-left': baseLeft,
    '--rp-top': baseTop,
    '--rp-tx-base': baseIsFree ? '-50%' : '0px',
    '--rp-ty-base': baseIsFree ? '-50%' : '0px',
    '--rp-ox': `${baseOx}px`,
    '--rp-oy': `${baseOy}px`,
    '--rp-z': baseZ,
    '--rp-op': baseOp,
  };

  for (const [devKey, prefix] of [['tablet', 'tab'], ['mobile', 'mob']] as const) {
    const ovr = overrides?.[devKey];
    if (!ovr) continue;
    const effMode = ovr.positionMode ?? base.positionMode;
    const isFree = effMode === 'free';
    if (ovr.positionMode !== undefined) {
      vars[`--rp-${prefix}-pos`] = isFree ? 'absolute' : 'relative';
      vars[`--rp-${prefix}-tx-base`] = isFree ? '-50%' : '0px';
      vars[`--rp-${prefix}-ty-base`] = isFree ? '-50%' : '0px';
      vars[`--rp-${prefix}-left`] = isFree ? `${clampNum(ovr.posX ?? base.posX, -20, 120, defX)}%` : 'auto';
      vars[`--rp-${prefix}-top`] = isFree ? `${clampNum(ovr.posY ?? base.posY, -20, 120, defY)}%` : 'auto';
    } else if (isFree) {
      if (ovr.posX !== undefined) vars[`--rp-${prefix}-left`] = `${clampNum(ovr.posX, -20, 120, defX)}%`;
      if (ovr.posY !== undefined) vars[`--rp-${prefix}-top`] = `${clampNum(ovr.posY, -20, 120, defY)}%`;
    }
    if (ovr.offsetX !== undefined) vars[`--rp-${prefix}-ox`] = `${clampNum(ovr.offsetX, -1200, 1200, 0)}px`;
    if (ovr.offsetY !== undefined) vars[`--rp-${prefix}-oy`] = `${clampNum(ovr.offsetY, -1200, 1200, 0)}px`;
    if (ovr.zIndex !== undefined) vars[`--rp-${prefix}-z`] = clampNum(ovr.zIndex, -20, 100, defZ);
    if (ovr.opacity !== undefined) vars[`--rp-${prefix}-op`] = clampNum(ovr.opacity, 10, 100, 100) / 100;
  }

  return vars as CSSProperties;
}

export function resolveHeroThemeForDevice(
  theme: PublicThemeSettings,
  device?: BuilderDeviceMode
) {
  const devCfg = device ? theme.responsive?.[device] : undefined;
  return {
    artworkLayer: devCfg?.heroArtworkLayer ?? theme.heroArtworkLayer ?? 'stage',
    artworkPosX: devCfg?.heroArtworkPosX ?? theme.heroArtworkPosX ?? 50,
    artworkPosY: devCfg?.heroArtworkPosY ?? theme.heroArtworkPosY ?? 50,
    artworkScalePercent: devCfg?.heroArtworkScalePercent ?? theme.heroArtworkScalePercent ?? 100,
    artworkOffsetX: devCfg?.heroArtworkOffsetX ?? theme.heroArtworkOffsetX ?? 0,
    artworkOffsetY: devCfg?.heroArtworkOffsetY ?? theme.heroArtworkOffsetY ?? 0,
    artworkOpacity: devCfg?.heroArtworkOpacity ?? theme.heroArtworkOpacity ?? 100,
    artworkZIndex: devCfg?.heroArtworkZIndex ?? theme.heroArtworkZIndex,
    textOffsetX: devCfg?.heroTextOffsetX ?? theme.heroTextOffsetX ?? 0,
    textOffsetY: devCfg?.heroTextOffsetY ?? theme.heroTextOffsetY ?? 0,
    textZIndex: devCfg?.heroTextZIndex ?? theme.heroTextZIndex ?? 10,
  };
}

export interface ResolvedParticipantCtaAppearance {
  styleMode: 'solid' | 'outline' | 'glass' | 'soft';
  shapeMode: 'default' | 'pill' | 'rounded' | 'square';
  displayMode: 'icon-and-label' | 'icon-only';
  showDesktopLabel: boolean;
  shapeClass: string;
  previewShapeClass: string;
  defaultFillHex: string;
  defaultTextHex: string;
  defaultBorderHex: string;
  inlineStyle: CSSProperties;
}

/**
 * Single source of truth for the Header Participant Login CTA across both live PublicLayout and Theme Builder preview.
 */
export function resolveParticipantCtaAppearance(
  theme: Partial<PublicThemeSettings>
): ResolvedParticipantCtaAppearance {
  const secondary = isValidHexColor(theme.secondaryColor) ? theme.secondaryColor.trim() : '#BA1912';
  const accent = isValidHexColor(theme.accentColor) ? theme.accentColor.trim() : '#FDBF0F';
  const navText = isValidHexColor(theme.navTextColor) ? theme.navTextColor.trim() : '#F2F3E6';

  const ctaBaseBg = isValidHexColor(theme.navCtaBgColor) ? theme.navCtaBgColor.trim() : secondary;
  const customText = isValidHexColor(theme.navCtaTextColor) ? theme.navCtaTextColor.trim() : '';
  const customBorder = isValidHexColor(theme.navCtaBorderColor) ? theme.navCtaBorderColor.trim() : '';

  const styleMode = theme.navCtaStyle || 'solid';
  const shapeMode = theme.navCtaShape || 'default';
  const displayMode = theme.navCtaDisplay || 'icon-and-label';
  const showDesktopLabel = displayMode !== 'icon-only';

  const shapeClass =
    shapeMode === 'pill'
      ? 'rounded-full'
      : shapeMode === 'rounded'
        ? 'rounded-lg'
        : shapeMode === 'square'
          ? 'rounded-sm'
          : showDesktopLabel
            ? 'rounded-full lg:rounded-md'
            : 'rounded-full';

  const previewShapeClass =
    shapeMode === 'pill'
      ? 'rounded-full'
      : shapeMode === 'rounded'
        ? 'rounded-lg'
        : shapeMode === 'square'
          ? 'rounded-sm'
          : 'rounded-md';

  const bgRgb = hexToRgbChannels(ctaBaseBg, '186, 25, 18');

  let backgroundColor = ctaBaseBg;
  let color = customText || contrastTextColor(ctaBaseBg);
  let borderColor = customBorder || 'transparent';
  let borderWidth = customBorder ? '1px' : '0px';
  let backdropFilter: string | undefined;

  if (styleMode === 'outline') {
    backgroundColor = 'transparent';
    color = customText || customBorder || ctaBaseBg;
    borderColor = customBorder || ctaBaseBg;
    borderWidth = '1.5px';
  } else if (styleMode === 'soft') {
    backgroundColor = `rgba(${bgRgb}, 0.16)`;
    color = customText || ctaBaseBg;
    borderColor = customBorder || `rgba(${bgRgb}, 0.45)`;
    borderWidth = '1px';
  } else if (styleMode === 'glass') {
    backgroundColor = 'rgba(255, 255, 255, 0.12)';
    color = customText || navText;
    borderColor = customBorder || 'rgba(255, 255, 255, 0.28)';
    borderWidth = '1px';
    backdropFilter = 'blur(10px)';
  }

  return {
    styleMode,
    shapeMode,
    displayMode,
    showDesktopLabel,
    shapeClass,
    previewShapeClass,
    defaultFillHex: ctaBaseBg,
    defaultTextHex: color,
    defaultBorderHex: isValidHexColor(borderColor) ? borderColor : accent,
    inlineStyle: {
      backgroundColor,
      color,
      borderColor,
      borderWidth,
      borderStyle: borderWidth === '0px' ? 'none' : 'solid',
      ...(backdropFilter ? { backdropFilter } : {}),
    },
  };
}
