import { VehicleItem, VerifiedExitQr } from '../types/api';

export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
};

export type CustomerTabParamList = {
  Home: undefined;
  Vehicles: undefined;
  History: undefined;
  Settings: undefined;
};

export type CustomerStackParamList = {
  CustomerTabs: undefined;
  QrTicket: { sessionId: string; licensePlate: string };
  VehicleForm: { vehicle?: VehicleItem };
  EditProfile: undefined;
  Sessions: undefined;
  PinSetup: undefined;
  MfaSetup: undefined;
  ChangePassword: undefined;
};

export type StaffTabParamList = {
  Overview: undefined;
  ParkingList: undefined;
  CheckIn: undefined;
  ScanQr: undefined;
  History: undefined;
};

export type StaffStackParamList = {
  StaffTabs: undefined;
  CheckOutConfirm: {
    qrToken: string;
    verification: VerifiedExitQr;
  };
  Settings: undefined;
  EditProfile: undefined;
  Sessions: undefined;
  PinSetup: undefined;
  MfaSetup: undefined;
  ChangePassword: undefined;
};

export type AdminTabParamList = {
  Overview: undefined;
  Dashboard: undefined;
  Manage: undefined;
  Logs: undefined;
  Alerts: undefined;
};

export type AdminStackParamList = {
  AdminTabs: undefined;
  CreateStaff: undefined;
  Settings: undefined;
  EditProfile: undefined;
  Sessions: undefined;
  PinSetup: undefined;
  MfaSetup: undefined;
  ChangePassword: undefined;
};
