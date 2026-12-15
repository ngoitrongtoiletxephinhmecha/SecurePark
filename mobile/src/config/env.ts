import { Platform } from 'react-native';
import { assertProductionHttpsUrl } from '../security/transportSecurity';

export * from './constants';

const defaultDevUrl =
  Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000';

const rawApiUrl = process.env.EXPO_PUBLIC_API_URL || defaultDevUrl;
const isDevRuntime = typeof __DEV__ !== 'undefined' ? __DEV__ : process.env.NODE_ENV !== 'production';

export const API_BASE_URL = assertProductionHttpsUrl(rawApiUrl, isDevRuntime);
