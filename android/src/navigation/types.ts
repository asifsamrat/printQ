import { PrintStation } from '../types/api';

export type RootStackParamList = {
  MainTabs: { screen?: 'HomeTab' | 'StationsTab' | 'MyJobsTab' | 'FilesTab' } | undefined;
  HomeTab: undefined;
  StationsTab: undefined;
  MyJobsTab: undefined;
  FilesTab: undefined;
  CreateJob: { station: PrintStation };
  Account: undefined;
  Settings: undefined;
};
