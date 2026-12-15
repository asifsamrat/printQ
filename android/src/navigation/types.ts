import { PrintStation } from '../types/api';

export type RootStackParamList = {
  MainTabs:
    | {
        screen?: 'HomeTab' | 'StationsTab' | 'MyJobsTab' | 'FilesTab';
        params?: { files?: { uri: string; name: string; mimeType?: string }[] };
      }
    | undefined;
  HomeTab: undefined;
  StationsTab: { files?: { uri: string; name: string; mimeType?: string }[] } | undefined;
  MyJobsTab: undefined;
  FilesTab: undefined;
  CreateJob: {
    station: PrintStation;
    files?: { uri: string; name: string; mimeType?: string }[];
  };
  Account: undefined;
  Settings: undefined;
};
