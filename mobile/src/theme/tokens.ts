import { Platform } from 'react-native';

export const colors = {
  // Surfaces
  background: '#F6F8FC',
  surface: '#FFFFFF',
  surfaceMuted: '#EFF3F9',
  border: '#DCE4F0',

  // Brand & Text
  text: '#111D32',
  textMuted: '#52627A',
  textSubtle: '#6B7A90',
  navy: '#10203C',
  navyMuted: '#1E3357',
  navyTextMuted: '#CBD5E1',

  // Primary Actions
  primary: '#1D4ED8',
  primaryDark: '#1E40AF',
  primarySoft: '#E0ECFF',

  // Status
  success: '#166534',
  successSoft: '#DCFCE7',
  warning: '#92400E',
  warningSoft: '#FEF3C7',
  error: '#B91C1C',
  errorSoft: '#FEE2E2',

  // Aliases for chart accents
  info: '#1D4ED8',
  high: '#C2410C',
  highSoft: '#FFEDD5',
  white: '#FFFFFF',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  gutter: 20,
  xl: 24,
  xxl: 32,
} as const;

export const radius = {
  button: 12,
  sm: 8,
  md: 12,
  secondaryCard: 16,
  lg: 20,
  primaryCard: 20,
  full: 9999,
} as const;

export const typography = {
  screenTitle: {
    fontSize: 25,
    lineHeight: 32,
    fontWeight: '700' as const,
    color: colors.text,
  },
  sectionTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700' as const,
    color: colors.text,
  },
  body: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '400' as const,
    color: colors.text,
  },
  bodyMedium: {
    fontSize: 15,
    lineHeight: 22,
    fontWeight: '500' as const,
    color: colors.text,
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400' as const,
    color: colors.textMuted,
  },
  micro: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500' as const,
    color: colors.textMuted,
  },
  plateTicket: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '700' as const,
    letterSpacing: 0.8,
  },
} as const;

export const gradients = {
  heroNavy: ['#0B172E', '#13274B', '#1B3A6B'] as const,
  ticketNavy: ['#0E1E3B', '#152B52', '#0B172E'] as const,
  primaryBlue: ['#2563EB', '#1D4ED8'] as const,
  navyButton: ['#1A315A', '#10203C'] as const,
  staffCheckIn: ['#2563EB', '#1E40AF'] as const,
  staffScanQr: ['#0F2347', '#1E3A6D'] as const,
} as const;

export const tabularNumsStyle = {
  fontVariant: ['tabular-nums'] as ('tabular-nums')[],
};

export const elevation = {
  card: Platform.select({
    ios: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.06,
      shadowRadius: 10,
    },
    android: {
      elevation: 2,
    },
    default: {},
  }),
  floating: Platform.select({
    ios: {
      shadowColor: '#0B172E',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.16,
      shadowRadius: 20,
    },
    android: {
      elevation: 6,
    },
    default: {},
  }),
  primaryGlow: Platform.select({
    ios: {
      shadowColor: '#1D4ED8',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.25,
      shadowRadius: 12,
    },
    android: {
      elevation: 4,
    },
    default: {},
  }),
} as const;

export function getHorizontalPadding(windowWidth: number): number {
  return windowWidth < 360 ? spacing.lg : spacing.gutter;
}
