import { Platform } from 'react-native';

export * from './constants';

const defaultDevUrl =
  Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000';

export const API_BASE_URL = (process.env.EXPO_PUBLIC_API_URL || defaultDevUrl).replace(/\/+$/, '');
